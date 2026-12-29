import * as THREE from "three";
import { size } from "./layout.ts";
import { ROLES, peopleMaterial, personGeometry, type Role } from "./figures.ts";
import { block, merge, paint, tube } from "./models.ts";
import type { Site } from "./site.ts";

const colors = (list: number[]) => list.map((c) => new THREE.Color(c));
export const COATS = colors([0x2e3a52, 0x7d3636, 0x4f6b5c, 0xcdbfa8, 0x34363c, 0xb07a45, 0x8f98a3, 0xe3dccb, 0x54708f]);
export const YUKATA = colors([0x24408f, 0xd9486a, 0xf1ead8, 0x5b3f8c, 0x2f8f86, 0xe88f3a, 0x1f2a44, 0xf0a9c0]);
const UMBRELLAS = colors([0x1d2533, 0xb8322c, 0xe8e6df, 0x2f6fae, 0xe7b93a, 0x3f7a57, 0x8c5fa8, 0x222326]);

function umbrellaGeometry() {
  const canopy = paint(new THREE.SphereGeometry(0.62, 10, 4, 0, Math.PI * 2, 0, 1.05).scale(1, 0.72, 1).translate(0.12, 1.52, -0.06), 0xffffff);
  return merge([canopy, tube(0.014, 0.95, 0.12, 1.5, -0.06, 0x8a8d90, 5)]);
}

let shapes: { near: THREE.BufferGeometry; far: THREE.BufferGeometry; umbrella: THREE.BufferGeometry } | undefined;
/** Beyond this many metres people are small enough to draw more simply. */
const FAR = 90;
/** Half-turns of the legs for each metre walked. */
const STEPS = 4.2;

/** A group of people drawn together, each of whom can be moved or hidden. */
export class Crowd {
  private people: THREE.InstancedMesh;
  private umbrellas?: THREE.InstancedMesh;
  /** How far through a step each person is, and what they are dressed as. */
  private pose: THREE.InstancedBufferAttribute;
  private site: Site;

  constructor(site: Site, count: number, options: { s?: number; umbrellas?: boolean; coats?: THREE.Color[]; role?: Role } = {}) {
    this.site = site;
    shapes ??= { near: personGeometry(), far: personGeometry(true), umbrella: umbrellaGeometry() };
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material, palette: THREE.Color[]) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      for (let i = 0; i < count; i++) mesh.setColorAt(i, site.pick(palette));
      mesh.castShadow = mesh.receiveShadow = true;
      if (options.s === undefined) {
        // People who move along the line are never all out of sight at once
        mesh.frustumCulled = false;
        site.layout.root.add(mesh);
      } else site.layout.addMesh(mesh, options.s);
      return mesh;
    };
    this.pose = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
    for (let i = 0; i < count; i++) this.pose.setY(i, ROLES[options.role ?? "passenger"]);
    // The shapes are shared, but every crowd moves in its own way
    const [near, far] = [shapes.near, shapes.far].map((shape) => {
      const own = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(shape.attributes)) own.setAttribute(name, attribute);
      return own.setAttribute("pose", this.pose);
    });
    this.people = make(near, peopleMaterial(), options.coats ?? COATS);
    const { s } = options;
    if (s !== undefined) site.updates.push((_, __, position) => { this.people.geometry = Math.abs(position - s) > FAR + 60 ? far : near; });
    if (options.umbrellas) {
      this.umbrellas = make(shapes.umbrella, site.kit.props, UMBRELLAS);
      site.kit.changes.push((c) => { this.umbrellas!.visible = c.wet > 0.6 || c.snow > 0; });
    }
    for (let i = 0; i < count; i++) this.hide(i);
  }

  private set(i: number, matrix: THREE.Matrix4) {
    this.people.setMatrixAt(i, matrix);
    this.umbrellas?.setMatrixAt(i, matrix);
  }

  /** `walked` is how far someone on the move has come, which swings their arms and legs. */
  place(i: number, s: number, lateral: number, y: number, turn: number, scale = 1, walked = 0) {
    this.pose.setX(i, walked && walked * STEPS);
    this.set(i, this.site.layout.place(s, lateral, y + Math.abs(Math.sin(walked * STEPS)) * 0.03, turn, size(scale, scale, scale)));
  }

  /** Skips drawing the whole crowd while nobody is about. */
  get visible() {
    return this.people.visible;
  }

  set visible(shown: boolean) {
    this.people.visible = shown;
  }

  hide(i: number) {
    this.set(i, new THREE.Matrix4().makeScale(0, 0, 0));
  }

  commit() {
    this.people.instanceMatrix.needsUpdate = this.pose.needsUpdate = true;
    if (this.umbrellas) this.umbrellas.instanceMatrix.needsUpdate = true;
  }

  /** Lets a crowd that stays in one place be skipped when it is out of view. */
  settle() {
    this.commit();
    this.people.computeBoundingSphere();
  }
}

export function catGeometry(color: number) {
  const ball = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
    paint(new THREE.SphereGeometry(r, 10, 8).scale(sx, sy, sz).translate(x, y, z), color);
  const ear = (x: number) => paint(new THREE.ConeGeometry(0.03, 0.06, 5).translate(x, 0.43, -0.09), color);
  return merge([
    ball(0.12, 0, 0.13, 0.03, 0.85, 1.1, 1.1), ball(0.08, 0, 0.35, -0.08), ball(0.085, 0, 0.24, -0.03, 0.8, 1.2, 0.8),
    ear(-0.04), ear(0.04),
    paint(new THREE.TorusGeometry(0.13, 0.018, 5, 10, 3).rotateX(Math.PI / 2).translate(0.03, 0.04, 0.1), color),
    ...[-0.028, 0.028].map((x) => block(0.016, 0.016, 0.01, x, 0.365, -0.157, 0xe8d24a)),
  ]);
}

/** Someone riding a city bicycle, facing -z. */
export function cyclistGeometry() {
  const dark = 0x23262b;
  const wheel = (z: number) => paint(new THREE.TorusGeometry(0.33, 0.022, 6, 20).rotateY(Math.PI / 2).translate(0, 0.35, z), dark);
  const bar = (from: [number, number], to: [number, number], color: number, r = 0.02) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const angle = Math.atan2(to[0] - from[0], to[1] - from[1]);
    return paint(new THREE.CylinderGeometry(r, r, length, 6).rotateX(angle).translate(0, (from[1] + to[1]) / 2, (from[0] + to[0]) / 2), color);
  };
  const body = (from: [number, number], to: [number, number], r: number, color: number, x = 0) => bar(from, to, color, r).translate(x, 0, 0);
  return merge([
    wheel(-0.52), wheel(0.52),
    bar([-0.52, 0.35], [-0.4, 0.98], 0x4d7f8f), bar([0.52, 0.35], [0.05, 0.35], 0x4d7f8f), bar([0.05, 0.35], [0.22, 0.85], 0x4d7f8f),
    bar([-0.43, 0.75], [0.05, 0.38], 0x4d7f8f), block(0.5, 0.03, 0.03, 0, 1, -0.38, dark), block(0.14, 0.06, 0.26, 0, 0.88, 0.24, dark),
    block(0.32, 0.22, 0.26, 0, 0.84, -0.62, 0x8f7a5a),
    body([0.22, 0.92], [0.02, 1.42], 0.16, 0xb7c4cc), body([0.2, 0.9], [-0.12, 0.62], 0.07, 0x2b3040, -0.09), body([-0.12, 0.62], [0.02, 0.2], 0.06, 0x2b3040, -0.09),
    body([0.2, 0.9], [-0.18, 0.76], 0.07, 0x2b3040, 0.09), body([-0.18, 0.76], [-0.02, 0.4], 0.06, 0x2b3040, 0.09),
    body([0.03, 1.36], [-0.36, 1.05], 0.045, 0xb7c4cc, -0.2), body([0.03, 1.36], [-0.36, 1.05], 0.045, 0xb7c4cc, 0.2),
    paint(new THREE.SphereGeometry(0.11, 10, 8).translate(0, 1.62, -0.06), 0xe0b592),
    paint(new THREE.SphereGeometry(0.125, 10, 6, 0, 7, 0, 1.6).translate(0, 1.64, -0.045), 0x1b1716),
  ]);
}
