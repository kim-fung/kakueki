import * as THREE from "three";
import type { Route } from "./track.ts";

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
/** Small objects are grouped in short stretches and long surfaces in longer ones. */
const SHORT = 160;
const LONG = 640;

export const size = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

type Point = [s: number, lateral: number, y: number];

/** Places objects along a route, with heights measured from the rails, and hides the stretches that are too far away to see. */
export class Layout {
  readonly root = new THREE.Group();
  readonly route: Route;
  private groups = new Map<string, { group: THREE.Group; from: number; to: number }>();
  private batches = new Map<string, {
    s: number; geometry: THREE.BufferGeometry; material: THREE.Material;
    matrices: THREE.Matrix4[]; colors: THREE.Color[];
  }>();
  private ids = new Map<object, number>();

  constructor(route: Route) {
    this.route = route;
  }

  private group(s: number, length: number) {
    const index = Math.floor(s / length);
    const key = `${length}:${index}`;
    let entry = this.groups.get(key);
    if (!entry) {
      entry = { group: new THREE.Group(), from: index * length, to: (index + 1) * length };
      this.groups.set(key, entry);
      this.root.add(entry.group);
    }
    return entry.group;
  }

  private id(item: object) {
    if (!this.ids.has(item)) this.ids.set(item, this.ids.size);
    return this.ids.get(item);
  }

  /** Transform for an object beside the track. Local -z is forward, +x is right. */
  place(s: number, lateral: number, y: number, turn = 0, scale = ONE) {
    const p = this.route.offsetAt(s, lateral);
    const rotation = new THREE.Quaternion().setFromAxisAngle(UP, turn - p.heading);
    return new THREE.Matrix4().compose(new THREE.Vector3(p.x, y + this.route.heightAt(s), p.z), rotation, scale);
  }

  point([s, lateral, y]: Point) {
    const p = this.route.offsetAt(s, lateral);
    return new THREE.Vector3(p.x, y + this.route.heightAt(s), p.z);
  }

  /** Transform that stretches a unit box between two points. */
  strut(a: Point, b: Point, thickness: number, width = thickness) {
    const [from, to] = [this.point(a), this.point(b)];
    const direction = to.clone().sub(from);
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, direction.clone().normalize());
    return new THREE.Matrix4().compose(from.add(to).multiplyScalar(0.5), turn, size(width, direction.length(), thickness));
  }

  /** Adds one copy of a repeated object. */
  add(geometry: THREE.BufferGeometry, material: THREE.Material, s: number, matrix: THREE.Matrix4, color = new THREE.Color(1, 1, 1)) {
    const key = `${this.id(geometry)}:${this.id(material)}:${Math.floor(s / SHORT)}`;
    let batch = this.batches.get(key);
    if (!batch) this.batches.set(key, (batch = { s, geometry, material, matrices: [], colors: [] }));
    batch.matrices.push(matrix);
    batch.colors.push(color);
  }

  addMesh<T extends THREE.Object3D>(mesh: T, s: number): T {
    this.group(s, SHORT).add(mesh);
    return mesh;
  }

  /**
   * Extrudes a cross-section of [lateral, height] points along the track.
   * `shift` moves the whole section sideways as the distance changes.
   */
  ribbon(profile: [number, number][], from: number, to: number, material: THREE.Material, metres = 4, shift?: (s: number) => number) {
    for (let start = from; start < to;) {
      const end = Math.min((Math.floor(start / LONG) + 1) * LONG, to);
      this.addRibbon(profile, start, end, material, metres, shift);
      start = end;
    }
  }

  private addRibbon(profile: [number, number][], from: number, to: number, material: THREE.Material, metres: number, shift?: (s: number) => number) {
    const grid = new Grid();
    const steps = Math.max(1, Math.ceil((to - from) / 5));
    let across = 0;
    for (let edge = 0; edge < profile.length - 1; edge++) {
      const [a, b] = [profile[edge], profile[edge + 1]];
      const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
      grid.start();
      for (let i = 0; i <= steps; i++) {
        const s = from + ((to - from) * i) / steps;
        const offset = shift?.(s) ?? 0;
        const rise = this.route.heightAt(s);
        grid.row([a, b].map(([lateral, y], side) => {
          const p = this.route.offsetAt(s, lateral + offset);
          return [p.x, y + rise, p.z, (across + side * width) / metres, s / metres];
        }));
      }
      across += width;
    }
    this.addSurface(grid, material, from);
  }

  /** A height field across the given lateral positions, which run from left to right. */
  surface(from: number, to: number, laterals: number[], height: (s: number, lateral: number) => number, material: THREE.Material, metres = 6, step = 8, shift?: (s: number) => number) {
    for (let start = from; start < to;) {
      const end = Math.min((Math.floor(start / LONG) + 1) * LONG, to);
      const steps = Math.max(1, Math.ceil((end - start) / step));
      const grid = new Grid();
      grid.start();
      for (let i = 0; i <= steps; i++) {
        const s = start + ((end - start) * i) / steps;
        const rise = this.route.heightAt(s);
        grid.row(laterals.map((lateral) => {
          const p = this.route.offsetAt(s, lateral + (shift?.(s) ?? 0));
          return [p.x, height(s, lateral) + rise, p.z, lateral / metres, s / metres];
        }));
      }
      this.addSurface(grid, material, start);
      start = end;
    }
  }

  /** A strip whose edges can wander from side to side. */
  strip(from: number, to: number, left: (s: number) => number, right: (s: number) => number, height: (s: number) => number, material: THREE.Material, metres = 4) {
    for (let start = from; start < to;) {
      const end = Math.min((Math.floor(start / LONG) + 1) * LONG, to);
      const grid = new Grid();
      const steps = Math.max(1, Math.ceil((end - start) / 5));
      for (let i = 0; i <= steps; i++) {
        const s = start + ((end - start) * i) / steps;
        grid.row([left(s), right(s)].map((lateral) => {
          const p = this.route.offsetAt(s, lateral);
          return [p.x, height(s) + this.route.heightAt(s), p.z, lateral / metres, s / metres];
        }));
      }
      this.addSurface(grid, material, start);
      start = end;
    }
  }

  /** An upright wall beside the track whose top can rise and fall. */
  wall(from: number, to: number, lateral: number, bottom: number, top: (s: number) => number, material: THREE.Material, metres = 4) {
    const grid = new Grid();
    const steps = Math.max(1, Math.ceil((to - from) / 5));
    for (let i = 0; i <= steps; i++) {
      const s = from + ((to - from) * i) / steps;
      const p = this.route.offsetAt(s, lateral);
      const y = top(s);
      const rise = this.route.heightAt(s);
      grid.row([[p.x, y + rise, p.z, s / metres, 0], [p.x, bottom + rise, p.z, s / metres, (y - bottom) / metres]]);
    }
    this.addSurface(grid, material, from);
  }

  private addSurface(grid: Grid, material: THREE.Material, s: number) {
    const mesh = new THREE.Mesh(grid.build(), material);
    mesh.receiveShadow = material instanceof THREE.MeshStandardMaterial;
    mesh.castShadow = material.userData.castShadow === true;
    this.group(s, LONG).add(mesh);
  }

  /** Turns the repeated objects into instanced meshes. Call once everything is placed. */
  build() {
    for (const b of this.batches.values()) {
      const mesh = new THREE.InstancedMesh(b.geometry, b.material, b.matrices.length);
      b.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      b.colors.forEach((c, i) => mesh.setColorAt(i, c));
      mesh.computeBoundingSphere();
      const solid = b.material instanceof THREE.MeshStandardMaterial;
      mesh.receiveShadow = solid;
      mesh.castShadow = solid && b.material.userData.castShadow !== false;
      this.group(b.s, SHORT).add(mesh);
    }
    this.batches.clear();
    this.root.updateMatrixWorld(true);
    for (const { group } of this.groups.values()) group.matrixWorldAutoUpdate = false;
  }

  /** Shows only the stretches near the train. */
  show(position: number, reach: number) {
    for (const { group, from, to } of this.groups.values()) group.visible = to > position - 420 && from < position + reach;
  }
}

/** Builds strips of quads out of rows of [x, y, z, u, v] points. */
class Grid {
  private positions: number[] = [];
  private uvs: number[] = [];
  private indices: number[] = [];
  private fresh = true;

  start() {
    this.fresh = true;
  }

  row(points: number[][]) {
    const base = this.positions.length / 3;
    for (const [x, y, z, u, v] of points) {
      this.positions.push(x, y, z);
      this.uvs.push(u, v);
    }
    if (!this.fresh) {
      const last = base - points.length;
      for (let i = 0; i < points.length - 1; i++) {
        this.indices.push(last + i, last + i + 1, base + i, last + i + 1, base + i + 1, base + i);
      }
    }
    this.fresh = false;
  }

  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}
