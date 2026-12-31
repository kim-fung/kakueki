import * as THREE from "three";
import { detail } from "./detail.ts";
import { inView, send, size, type Seen } from "./layout.ts";
import { ROLES, peopleMaterial, personGeometry, type Role } from "./figures.ts";
import { block, merge, paint, tube, weld } from "./models.ts";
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
/** On the lowest graphics, those who move along the line are left out beyond this many metres. */
const TOO_FAR = 150;
const farFrom = () => (detail.simple ? 12 : FAR);
/** Half-turns of the legs for each metre walked. */
const STEPS = 4.2;

/** What is known about each member of a crowd. */
interface Member {
  coat: THREE.Color;
  /** What they wear instead when it is too cold for a cotton robe. */
  warm: THREE.Color;
  umbrella: THREE.Color;
  matrix: THREE.Matrix4;
  s: number;
  /** How far through a step they are, which swings their arms and legs. */
  step: number;
  about: boolean;
}

const sphere = new THREE.Sphere();
const room = new THREE.Box3();
/** Metres from someone's waist to the furthest they, or their umbrella, can reach. */
const ROOM = 2;

/** Copies of one shape for the members of a crowd who are about and in view. Nobody else is sent to be drawn. */
class Copies {
  readonly mesh: THREE.InstancedMesh;
  private members: Member[] = [];
  private who: number[] = [];
  private color: "coat" | "warm" | "umbrella" = "coat";
  private role = 0;
  /** Whether they are out at all, as umbrellas only are in the rain. */
  shown = true;
  /** Whether anyone has moved since they were last drawn. */
  private moved = false;
  /** Who is in each place, so that colours are only written when that changes. */
  private order: number[] = [];

  /** Call when members have changed colour. */
  repaint() {
    this.order = [];
  }

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, count: number) {
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    for (let i = 0; i < count; i++) this.mesh.setColorAt(i, COATS[0]);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.boundingSphere = new THREE.Sphere();
  }

  /** Says who is about. They appear the next time the scene is drawn. */
  show(members: Member[], who: number[], color: "coat" | "warm" | "umbrella", role = 0) {
    Object.assign(this, { members, who, color, role, moved: true });
  }

  /** Gets those in view ready to be drawn. */
  trim(seen: Seen) {
    const { mesh, members, order } = this;
    const { matrixWorld } = mesh.parent!;
    const who = !this.shown ? [] : this.who.filter((id) => {
      sphere.center.setFromMatrixPosition(members[id].matrix).y += 1;
      sphere.radius = ROOM;
      return inView(seen, sphere.applyMatrix4(matrixWorld));
    });
    if (this.moved || who.length !== mesh.count || who.some((id, place) => order[place] !== id)) this.fill(who);
    this.moved = false;
    mesh.visible = who.length > 0;
  }

  private fill(who: number[]) {
    const { mesh, order, members, color, role } = this;
    const pose = mesh.geometry.attributes.pose as THREE.InstancedBufferAttribute | undefined;
    let repainted = false;
    who.forEach((id, place) => {
      const member = members[id];
      mesh.setMatrixAt(place, member.matrix);
      pose?.setXYZ(place, member.step, role, id);
      if (order[place] === id) return;
      order[place] = id;
      mesh.setColorAt(place, member[color]);
      repainted = true;
    });
    mesh.count = who.length;
    if (!who.length) return;
    // Crowds wander, so where they are now decides whether shadows or the picture can do without them
    room.makeEmpty();
    for (const id of who) room.expandByPoint(sphere.center.setFromMatrixPosition(members[id].matrix));
    room.getBoundingSphere(mesh.boundingSphere!).radius += ROOM + 1;
    send(mesh.instanceMatrix, who.length);
    if (pose) send(pose, who.length);
    if (repainted) send(mesh.instanceColor!, who.length);
  }
}

/** A group of people drawn together. Those in a crowd with `s` stay near that spot, and others move along the line. */
export class Crowd {
  private site: Site;
  private role: number;
  private members: Member[];
  private wasRobed?: boolean;
  private near: Copies;
  /** Those far enough away to draw more simply, in a crowd that moves along the line. */
  private far?: Copies;
  private umbrellas?: Copies;

  constructor(site: Site, count: number, options: { s?: number; umbrellas?: boolean; coats?: THREE.Color[]; role?: Role } = {}) {
    this.site = site;
    this.role = ROLES[options.role ?? "passenger"];
    shapes ??= { near: weld(personGeometry()), far: weld(personGeometry(true)), umbrella: umbrellaGeometry() };
    const coats = Array.from({ length: count }, () => site.pick(options.coats ?? COATS));
    this.members = coats.map((coat, i) => ({ coat, warm: COATS[(i * 5) % COATS.length], umbrella: options.umbrellas ? site.pick(UMBRELLAS) : coat, matrix: new THREE.Matrix4(), s: 0, step: 0, about: false }));
    const { s } = options;
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const copies = new Copies(geometry, material, count);
      if (s === undefined) site.layout.root.add(copies.mesh);
      else site.layout.addMesh(copies.mesh, s);
      site.layout.whenDrawn((seen) => copies.trim(seen), s);
      return copies;
    };
    // The shapes are shared, but every crowd moves in its own way
    const own = (shape: THREE.BufferGeometry, pose: THREE.InstancedBufferAttribute) => {
      const geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
      return geometry.setIndex(shape.index).setAttribute("pose", pose);
    };
    const pose = () => new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    const shared = pose();
    const [near, far] = [own(shapes.near, shared), own(shapes.far, s === undefined ? pose() : shared)];
    this.near = add(near, peopleMaterial());
    if (s === undefined) this.far = add(far, peopleMaterial());
    else site.updates.push((_, __, position) => { this.near.mesh.geometry = detail.simple || Math.abs(position - s) > FAR + 60 ? far : near; });
    if (options.umbrellas) {
      const umbrellas = (this.umbrellas = add(shapes.umbrella, site.kit.props));
      site.kit.changes.push((c) => { umbrellas.shown = c.wet > 0.6 || c.snow > 0; });
    }
  }

  /** Cotton robes are for summer, and for places that are known for them. */
  private get robed() {
    return this.role === ROLES.robe && this.site.kit.seasons.has(["summer"]);
  }

  /** `walked` is how far someone on the move has come. */
  place(i: number, s: number, lateral: number, y: number, turn: number, scale = 1, walked = 0) {
    const matrix = this.site.layout.place(s, lateral, y + Math.abs(Math.sin(walked * STEPS)) * 0.03, turn, size(scale, scale, scale));
    Object.assign(this.members[i], { s, matrix, step: walked && walked * STEPS, about: true });
  }

  /** Skips drawing the whole crowd while nobody is about. */
  get visible() {
    return this.near.shown;
  }

  set visible(shown: boolean) {
    this.near.shown = shown;
    if (this.far) this.far.shown = shown;
  }

  hide(i: number) {
    this.members[i].about = false;
  }

  /** Shows everyone where they have been placed. People far from `position`, if given, are drawn more simply. */
  commit(position?: number) {
    const { members, robed } = this;
    const changing = this.role === ROLES.robe && robed !== this.wasRobed;
    if (changing) for (const copies of [this.near, this.far]) copies?.repaint();
    this.wasRobed = robed;
    const cold = this.role === ROLES.robe && !robed;
    const role = cold ? ROLES.passenger : this.role;
    const color = cold ? "warm" : "coat";
    const unseen = (m: Member) => detail.simple && position !== undefined && Math.abs(m.s - position) > TOO_FAR;
    const about = members.flatMap((m, i) => (m.about && !unseen(m) ? [i] : []));
    const distant = (i: number) => this.far !== undefined && position !== undefined && Math.abs(members[i].s - position) > farFrom();
    this.near.show(members, about.filter((i) => !distant(i)), color, role);
    this.far?.show(members, about.filter(distant), color, role);
    this.umbrellas?.show(members, about, "umbrella");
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
