import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { detail } from "./detail.ts";
import { STILL } from "./shadows.ts";
import type { Route } from "./track.ts";

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
/** Small objects are grouped in short stretches and long surfaces in longer ones. */
const SHORT = 160;
const LONG = 640;
/** How far away parts of different sizes stay in view, in metres. */
const REACHES = [120, 220, 420, 800, Infinity];
/** Metres of view for each metre of thickness, beyond which a part is under half a pixel wide. */
const VIEW_PER_METRE = 3600;
/** Repeated objects with fewer corners than this are joined to their neighbours, which is quicker to draw but takes more memory. */
const JOINED = 1536;
/** Beyond this many metres, shapes that have a simpler version use it. A geometry can set its own distance. */
const SIMPLER = 300;
/** On the lowest graphics, small things disappear and shapes turn simple at these shares of the usual distance. */
const EARLIER = { reach: 0.6, simpler: 0.35 };

export const size = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A cross-section, as [lateral, height] points. */
type Profile = [number, number][];
type Point = [s: number, lateral: number, y: number];

interface Batch {
  s: number;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrices: THREE.Matrix4[];
  colors: THREE.Color[];
}

interface Stretch {
  group: THREE.Group;
  from: number;
  to: number;
  reach: number;
  /** Meshes that have a simpler shape for the distance. */
  shapes: { mesh: THREE.Mesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry; simpler: number }[];
}

/** Places objects along a route, with heights measured from the rails, and hides the stretches that are too far away to see. */
export class Layout {
  readonly root = new THREE.Group();
  readonly route: Route;
  private groups = new Map<string, Stretch>();
  private batches = new Map<string, Batch>();
  private surfaces = new Map<string, { s: number; material: THREE.Material; shapes: THREE.BufferGeometry[] }>();
  private ids = new Map<object, number>();

  /** Added to every height. Street level is below the rails of a line on a viaduct. */
  base = 0;

  constructor(route: Route) {
    this.route = route;
  }

  heightAt(s: number) {
    return this.route.heightAt(s) + this.base;
  }

  /** Places things along the same line as trains on their way back see it, among everything already here. */
  turned(): Layout {
    const { route } = this;
    return Object.assign(Object.create(this) as Layout, {
      route: route.back,
      add: (geometry: THREE.BufferGeometry, material: THREE.Material, s: number, matrix: THREE.Matrix4, color?: THREE.Color) => this.add(geometry, material, route.flip(s), matrix, color),
      addMesh: <T extends THREE.Object3D>(mesh: T, s: number) => this.addMesh(mesh, route.flip(s)),
    });
  }

  private stretch(s: number, length: number, reach = Infinity) {
    const index = Math.floor(s / length);
    const key = `${length}:${index}:${reach}`;
    let entry = this.groups.get(key);
    if (!entry) {
      entry = { group: new THREE.Group(), from: index * length, to: (index + 1) * length, reach, shapes: [] };
      this.groups.set(key, entry);
      this.root.add(entry.group);
    }
    return entry;
  }

  private id(item: object) {
    if (!this.ids.has(item)) this.ids.set(item, this.ids.size);
    return this.ids.get(item);
  }

  /** Transform for an object beside the track. Local -z is forward, +x is right. */
  place(s: number, lateral: number, y: number, turn = 0, scale = ONE) {
    const p = this.route.offsetAt(s, lateral);
    const rotation = new THREE.Quaternion().setFromAxisAngle(UP, turn - p.heading);
    return new THREE.Matrix4().compose(new THREE.Vector3(p.x, y + this.heightAt(s), p.z), rotation, scale);
  }

  point([s, lateral, y]: Point) {
    const p = this.route.offsetAt(s, lateral);
    return new THREE.Vector3(p.x, y + this.heightAt(s), p.z);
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
    this.stretch(s, SHORT).group.add(mesh);
    return mesh;
  }

  /**
   * Extrudes a cross-section of [lateral, height] points along the track.
   * `shift` moves the whole section sideways as the distance changes. A section can also change shape, if it keeps the same number of points.
   */
  ribbon(profile: Profile | ((s: number) => Profile), from: number, to: number, material: THREE.Material, metres = 4, shift?: (s: number) => number) {
    for (let start = from; start < to;) {
      const end = Math.min((Math.floor(start / LONG) + 1) * LONG, to);
      this.addRibbon(profile, start, end, material, metres, shift);
      start = end;
    }
  }

  private addRibbon(section: Profile | ((s: number) => Profile), from: number, to: number, material: THREE.Material, metres: number, shift?: (s: number) => number) {
    const grid = new Grid();
    const steps = Math.max(1, Math.ceil((to - from) / 5));
    let across = 0;
    const at = typeof section === "function" ? section : () => section;
    const profile = at(from);
    const sections = Array.from({ length: steps + 1 }, (_, i) => at(from + ((to - from) * i) / steps));
    for (let edge = 0; edge < profile.length - 1; edge++) {
      const [a, b] = [profile[edge], profile[edge + 1]];
      const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
      grid.start();
      for (let i = 0; i <= steps; i++) {
        const s = from + ((to - from) * i) / steps;
        const offset = shift?.(s) ?? 0;
        const rise = this.heightAt(s);
        grid.row([sections[i][edge], sections[i][edge + 1]].map(([lateral, y], side) => {
          const p = this.route.offsetAt(s, lateral + offset);
          return [p.x, y + rise, p.z, (across + side * width) / metres, s / metres];
        }));
      }
      across += width;
    }
    this.addSurface(grid, material, from, to);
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
        const rise = this.heightAt(s);
        grid.row(laterals.map((lateral) => {
          const p = this.route.offsetAt(s, lateral + (shift?.(s) ?? 0));
          return [p.x, height(s, lateral) + rise, p.z, lateral / metres, s / metres];
        }));
      }
      this.addSurface(grid, material, start, end);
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
          return [p.x, height(s) + this.heightAt(s), p.z, lateral / metres, s / metres];
        }));
      }
      this.addSurface(grid, material, start, end);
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
      const rise = this.heightAt(s);
      grid.row([[p.x, y + rise, p.z, s / metres, 0], [p.x, bottom + rise, p.z, s / metres, (y - bottom) / metres]]);
    }
    this.addSurface(grid, material, from, to);
  }

  /** Surfaces of the same kind are drawn together, but short ones only with their neighbours, so those out of view can still be skipped. */
  private addSurface(grid: Grid, material: THREE.Material, from: number, to: number) {
    const near = to - from > SHORT ? "long" : Math.floor(from / SHORT);
    // The order matters for see-through ones, so they stay apart
    const key = material.transparent ? `${this.surfaces.size}` : `${this.id(material)}:${Math.floor(from / LONG)}:${near}`;
    const group = this.surfaces.get(key);
    if (group) group.shapes.push(grid.build());
    else this.surfaces.set(key, { s: from, material, shapes: [grid.build()] });
  }

  /** Turns the repeated objects into as few meshes as possible. Call once everything is placed. */
  build() {
    for (const { s, material, shapes } of this.surfaces.values()) {
      const mesh = new THREE.Mesh(shapes.length > 1 ? mergeGeometries(shapes) : shapes[0], material);
      mesh.userData.ground = true;
      mesh.receiveShadow = material instanceof THREE.MeshStandardMaterial;
      mesh.castShadow = material.userData.castShadow === true;
      if (mesh.castShadow) mesh.layers.set(STILL);
      this.stretch(s, LONG).group.add(mesh);
    }
    this.surfaces.clear();
    const joined = new Map<string, Batch[]>();
    const add = (mesh: THREE.Mesh, { s, material, geometry }: Batch, reach: number, far?: THREE.BufferGeometry) => {
      const solid = material instanceof THREE.MeshStandardMaterial;
      mesh.receiveShadow = solid;
      mesh.castShadow = solid && material.userData.castShadow !== false;
      if (mesh.castShadow) mesh.layers.set(STILL);
      const { group, shapes } = this.stretch(s, SHORT, reach);
      group.add(mesh);
      if (far) shapes.push({ mesh, near: mesh.geometry, far, simpler: geometry.userData.simpler ?? SIMPLER });
    };
    const addInstanced = (b: Batch) => {
      const mesh = new THREE.InstancedMesh(b.geometry, b.material, b.matrices.length);
      b.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      b.colors.forEach((c, i) => mesh.setColorAt(i, c));
      mesh.computeBoundingSphere();
      add(mesh, b, reachOf(b), b.geometry.userData.far);
    };
    for (const b of this.batches.values()) {
      if (!canJoin(b)) {
        addInstanced(b);
        continue;
      }
      const key = `${this.id(b.material)}:${Math.floor(b.s / SHORT)}:${reachOf(b)}`;
      if (!joined.has(key)) joined.set(key, []);
      joined.get(key)!.push(b);
    }
    for (const parts of joined.values()) {
      if (parts.length === 1) {
        addInstanced(parts[0]);
        continue;
      }
      const simpler = parts.some(({ geometry }) => geometry.userData.far);
      const far = simpler ? join(parts.map((b) => ({ ...b, geometry: b.geometry.userData.far ?? b.geometry }))) : undefined;
      add(new THREE.Mesh(join(parts), parts[0].material), parts[0], reachOf(parts[0]), far);
    }
    this.batches.clear();
    this.root.updateMatrixWorld(true);
    for (const { group } of this.groups.values()) group.matrixWorldAutoUpdate = false;
  }

  /** Shows only the stretches near the train, which can see further ahead than behind. */
  show(position: number, reach: number, way = 1) {
    const early = detail.simple ? EARLIER : { reach: 1, simpler: 1 };
    for (const { group, from, to, reach: own, shapes } of this.groups.values()) {
      const [ahead, behind] = [Math.min(own * early.reach, reach), Math.min(own * early.reach, 420, reach)];
      group.visible = to > position - (way > 0 ? behind : ahead) && from < position + (way > 0 ? ahead : behind);
      if (!group.visible || !shapes.length) continue;
      const distance = Math.max(from - position, position - to);
      for (const { mesh, near, far, simpler } of shapes) mesh.geometry = distance > simpler * early.simpler ? far : near;
    }
  }

  /** Clears everything out of the graphics card's memory. It goes back by itself when shown again. */
  rest() {
    for (const { shapes } of this.groups.values()) for (const { near, far } of shapes) for (const shape of [near, far]) shape.dispose();
    this.root.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.LineSegments)) return;
      object.geometry.dispose();
      for (const material of [object.material].flat() as THREE.MeshStandardMaterial[]) for (const map of [material.map, material.emissiveMap, material.roughnessMap, material.normalMap]) map?.dispose();
    });
  }
}

const corner = new THREE.Vector3();

/** How far away a batch can be before its parts are too thin to see. A geometry can set its own limit. */
function reachOf({ geometry, matrices }: Batch): number {
  const own = geometry.userData.reach as number | undefined;
  if (own) return own;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { x, y, z } = geometry.boundingBox!.getSize(corner);
  let thickness = 0;
  for (const { elements: e } of matrices) {
    const sides = [x * Math.hypot(e[0], e[1], e[2]), y * Math.hypot(e[4], e[5], e[6]), z * Math.hypot(e[8], e[9], e[10])].sort((a, b) => a - b);
    thickness = Math.max(thickness, sides[1]);
  }
  return REACHES.find((reach) => reach >= thickness * VIEW_PER_METRE)!;
}

/** Joined parts share one set of corners, so their colours have to be kept there. */
function canJoin({ geometry, material, matrices, colors }: Batch): boolean {
  const { position, normal, uv, color } = geometry.attributes;
  if (!normal || !uv || (geometry.index?.count ?? position.count) * matrices.length > JOINED) return false;
  return material.vertexColors ? color !== undefined : colors.every((c) => c.r === 1 && c.g === 1 && c.b === 1);
}

/** Makes one shape out of every copy of several objects. */
function join(parts: Batch[]) {
  const count = parts.reduce((sum, { geometry, matrices }) => sum + (geometry.index?.count ?? geometry.attributes.position.count) * matrices.length, 0);
  const [positions, normals, colors] = [0, 1, 2].map(() => new Float32Array(count * 3));
  const uvs = new Float32Array(count * 2);
  const tinted = parts[0].material.vertexColors;
  const turn = new THREE.Matrix3();
  let at = 0;
  for (const { geometry, matrices, colors: tints } of parts) {
    const { position, normal, uv, color } = geometry.attributes;
    const { index } = geometry;
    const corners = index?.count ?? position.count;
    matrices.forEach((matrix, copy) => {
      turn.getNormalMatrix(matrix);
      const { r, g, b } = tints[copy];
      for (let i = 0; i < corners; i++, at++) {
        const from = index ? index.getX(i) : i;
        corner.fromBufferAttribute(position, from).applyMatrix4(matrix).toArray(positions, at * 3);
        corner.fromBufferAttribute(normal, from).applyMatrix3(turn).normalize().toArray(normals, at * 3);
        uvs[at * 2] = uv.getX(from);
        uvs[at * 2 + 1] = uv.getY(from);
        if (!tinted) continue;
        colors[at * 3] = color.getX(from) * r;
        colors[at * 3 + 1] = color.getY(from) * g;
        colors[at * 3 + 2] = color.getZ(from) * b;
      }
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  if (tinted) geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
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
