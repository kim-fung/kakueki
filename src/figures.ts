import * as THREE from "three";
import { block, cityMaterial, merge, paint } from "./models.ts";

/** What sets the colour of a part of a person, so that no two in a crowd look the same. */
const [FIXED, COAT, TROUSERS, HAIR, BAG, SKIN] = [0, 1, 2, 3, 4, 5];
/** Who a part belongs to. Everyone has the parts marked ALL. */
const [ALL, LONG_HAIR, LEGS, SKIRT, HANDBAG, BACKPACK, PHONE, ARM, CAP, ROBE] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** Limbs that swing when walking, with the left and right ones opposite. */
const [STILL, LEG, SLEEVE] = [0, 1, 2];

export type Role = "passenger" | "uniform" | "robe";
export const ROLES: Record<Role, number> = { passenger: 0, uniform: 1, robe: 2 };

/** A tapering tube between two points. */
export function limb(from: [number, number, number], to: [number, number, number], r0: number, r1: number, sides: number) {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const way = b.clone().sub(a);
  return new THREE.CylinderGeometry(r1, r0, way.length(), sides, 1, true).translate(0, way.length() / 2, 0)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate(a.x, a.y, a.z);
}

const ball = (r: number, x: number, y: number, z: number, wide: number, high: number, sx = 1, sy = 1, sz = 1) =>
  new THREE.SphereGeometry(r, wide, high).scale(sx, sy, sz).translate(x, y, z);

/** Hair that covers the crown and the back of the head but leaves the face open. */
const hair = (sides: number, rows: number, low: number, r = 0.112) =>
  new THREE.SphereGeometry(r, sides, rows, 0, Math.PI * 2, 0, low).scale(0.91, 1.12, 1.04).rotateX(0.78).translate(0, 1.61, 0.012);

/** Body turned on a lathe, narrower from front to back. */
const turned = (points: [number, number][], sides: number) =>
  new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides).scale(1.14, 1, 0.68);

/**
 * Someone standing and facing -z, with every kind of hair, clothes and bag on at once.
 * The material picks what each member of a crowd really wears.
 */
export function personGeometry(simple = false) {
  const [round, rows, small] = simple ? [5, 4, 4] : [9, 7, 6];
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: number, kind = FIXED, when = ALL, moves = STILL) => {
    const painted = paint(g, color);
    const { count } = painted.attributes.position;
    const tags = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) tags.set([kind, when, moves], i * 3);
    painted.setAttribute("part", new THREE.BufferAttribute(tags, 3));
    parts.push(painted);
  };
  for (const x of [-1, 1]) {
    const hip = x * 0.082;
    add(limb([hip, 0.86, 0], [hip, 0.07, 0.01], 0.08, 0.056, round), 0xffffff, TROUSERS, LEGS, x * LEG);
    add(limb([hip * 0.9, 0.6, 0], [hip * 0.9, 0.07, 0.01], 0.062, 0.038, round), 0x3a3230, FIXED, SKIRT, x * LEG);
    add(ball(0.062, hip, 0.045, -0.045, small, 4, 0.85, 0.7, 2.1), 0x17181a, FIXED, ALL, x * LEG);
    add(ball(0.06, x * 0.19, 1.355, 0, small, 4), 0xf4f4f4, COAT, ALL, -x * SLEEVE);
    if (x > 0) continue;
    add(limb([-0.195, 1.37, 0], [-0.235, 1.1, 0.015], 0.056, 0.047, round), 0xf4f4f4, COAT, ALL, -SLEEVE);
    add(limb([-0.235, 1.12, 0.015], [-0.228, 0.86, -0.03], 0.047, 0.037, round), 0xf4f4f4, COAT, ALL, -SLEEVE);
    add(ball(0.04, -0.228, 0.82, -0.035, small, 4, 0.75, 1.2, 1), 0xffffff, SKIN, ALL, -SLEEVE);
  }
  // The right arm hangs, or holds up a phone
  add(limb([0.195, 1.37, 0], [0.235, 1.1, 0.015], 0.056, 0.047, round), 0xf4f4f4, COAT, ALL, SLEEVE);
  add(limb([0.235, 1.12, 0.015], [0.228, 0.86, -0.03], 0.047, 0.037, round), 0xf4f4f4, COAT, ARM, SLEEVE);
  add(ball(0.04, 0.228, 0.82, -0.035, small, 4, 0.75, 1.2, 1), 0xffffff, SKIN, ARM, SLEEVE);
  add(limb([0.235, 1.1, 0.015], [0.09, 1.21, -0.24], 0.047, 0.036, round), 0xf4f4f4, COAT, PHONE);
  add(ball(0.04, 0.075, 1.225, -0.265, small, 4), 0xffffff, SKIN, PHONE);
  add(new THREE.BoxGeometry(0.075, 0.15, 0.01).rotateX(-0.5).translate(0.06, 1.285, -0.29), 0x1a2028, FIXED, PHONE);

  add(turned([[0, 0.8], [0.168, 0.77], [0.16, 0.92], [0.147, 1.06], [0.168, 1.24], [0.17, 1.34], [0.13, 1.405], [0.062, 1.44], [0, 1.45]], round), 0xffffff, COAT);
  add(turned([[0.21, 0.5], [0.185, 0.7], [0.15, 0.9]], round), 0xffffff, TROUSERS, SKIRT);
  add(turned([[0.17, 0.09], [0.175, 0.5], [0.165, 0.84], [0.15, 1]], round), 0xffffff, COAT, ROBE);
  add(turned([[0.158, 0.93], [0.156, 1.08]], round), 0xd8c9a4, FIXED, ROBE);
  // Shirt collar, neck and head
  if (!simple) add(new THREE.ConeGeometry(0.058, 0.17, 3).rotateX(Math.PI).rotateY(Math.PI).scale(1, 1, 0.35).translate(0, 1.345, -0.112), 0xe9ebec);
  add(limb([0, 1.4, 0], [0, 1.53, -0.008], 0.05, 0.046, round), 0xffffff, SKIN);
  add(ball(0.1, 0, 1.6, -0.008, round, rows, 0.88, 1.17, 0.98), 0xffffff, SKIN);
  if (!simple) {
    add(ball(0.018, 0, 1.585, -0.108, 4, 3, 0.8, 1.1, 1), 0xffffff, SKIN);
    for (const x of [-1, 1]) add(ball(0.022, x * 0.09, 1.595, 0.004, 4, 3, 0.5, 1.2, 0.9), 0xffffff, SKIN);
  }
  add(hair(round, rows, 1.86, simple ? 0.122 : 0.114), 0xffffff, HAIR);
  add(new THREE.CylinderGeometry(0.1, 0.125, 0.3, round, 1, true, -1.75, 3.5).scale(1, 1, 0.8).translate(0, 1.475, 0.026), 0xffffff, HAIR, LONG_HAIR);
  add(new THREE.CylinderGeometry(0.118, 0.112, 0.085, round).translate(0, 1.7, 0.005), 0xffffff, COAT, CAP);
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.012, round, 1, false, Math.PI / 2, Math.PI).scale(0.95, 1, 1.5).translate(0, 1.662, -0.03), 0x14161a, FIXED, CAP);

  add(new THREE.BoxGeometry(0.1, 0.27, 0.32).translate(0.295, 0.8, 0.01), 0xffffff, BAG, HANDBAG);
  add(new THREE.BoxGeometry(0.02, 0.62, 0.03).rotateZ(-0.12).translate(0.245, 1.17, 0), 0x2b2622, FIXED, HANDBAG);
  add(ball(0.17, 0, 1.17, 0.18, round, rows, 0.88, 1.3, 0.55), 0xffffff, BAG, BACKPACK);
  return merge(parts);
}

let material: THREE.MeshStandardMaterial | undefined;

/** Dresses each member of a crowd differently and moves their arms and legs. */
export function peopleMaterial() {
  if (material) return material;
  material = cityMaterial({ vertexColors: true, roughness: 0.8 });
  const base = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec3 part;
        attribute vec3 pose; // How far through a step, what they are dressed as, and which member of the crowd this is`)
      .replace("#include <color_vertex>", `#include <color_vertex>
        // A few numbers that stay the same for each person
        float who = fract(sin(pose.z * 12.9898 + dot(instanceColor.rgb, vec3(41.3, 17.7, 93.1))) * 43758.5453);
        #define CHANCE(n) fract(who * n)
        vec3 dye = color.rgb;
        float pick = part.x;
        if (pick == 1.0) dye *= instanceColor.rgb;
        else if (pick == 2.0) { float c = CHANCE(37.3); dye *= c < 0.35 ? vec3(0.018, 0.022, 0.045) : c < 0.6 ? vec3(0.035) : c < 0.8 ? vec3(0.32, 0.25, 0.17) : vec3(0.055, 0.1, 0.2); }
        else if (pick == 3.0) { float c = CHANCE(51.7); dye *= c < 0.68 ? vec3(0.012, 0.01, 0.01) : c < 0.9 ? vec3(0.06, 0.028, 0.014) : vec3(0.3, 0.29, 0.28); }
        else if (pick == 4.0) { float c = CHANCE(67.1); dye *= c < 0.4 ? vec3(0.03) : c < 0.65 ? vec3(0.2, 0.09, 0.04) : c < 0.85 ? vec3(0.05, 0.1, 0.22) : vec3(0.55, 0.48, 0.38); }
        else if (pick == 5.0) dye *= mix(vec3(0.62, 0.36, 0.23), vec3(0.8, 0.54, 0.39), CHANCE(83.9));
        vColor.rgb = dye;
        float role = pose.y;
        bool woman = role != 1.0 && CHANCE(5.1) < 0.5;
        bool longHair = woman && CHANCE(31.1) < 0.8;
        bool skirt = woman && role == 0.0 && CHANCE(19.7) < 0.5;
        bool phone = role == 0.0 && pose.x == 0.0 && CHANCE(23.9) < 0.42;
        float bag = role == 0.0 ? CHANCE(13.3) : 0.5;
        float when = part.y;
        bool worn = when == 0.0 || (when == 1.0 && longHair) || (when == 2.0 && !skirt && role != 2.0) || (when == 3.0 && skirt)
          || (when == 4.0 && bag < 0.36) || (when == 5.0 && bag > 0.72) || (when == 6.0 && phone) || (when == 7.0 && !phone) || (when == 8.0 && role == 1.0) || (when == 9.0 && role == 2.0);`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        if (!worn) transformed = vec3(0.0, 1.0, 0.0);
        else if (pose.x != 0.0 && part.z != 0.0) {
          bool leg = abs(part.z) < 1.5;
          float reach = max((leg ? 0.88 : 1.37) - position.y, 0.0);
          float swing = sin(pose.x) * sign(part.z) * (leg ? (role == 2.0 ? 0.2 : 0.38) : 0.3);
          transformed.z += swing * reach;
          transformed.y += swing * swing * 0.5 * reach;
        }`);
  };
  material.customProgramCacheKey = () => "people";
  return material;
}

const CLOTHES = [0x2e3a52, 0x7d3636, 0x4f6b5c, 0xcdbfa8, 0x34363c, 0xb07a45, 0x8f98a3, 0xe3dccb, 0x54708f, 0x23262d];
const TROUSER_COLORS = [0x23283a, 0x2f3134, 0x8a7a62, 0x3a4c66];
const HAIR_COLORS = [0x1b1716, 0x1b1716, 0x3b2519, 0x8d8a86];

/**
 * One simple passenger in plain colours, for the seats of trains and platforms. Sitting ones have their back at z = 0.1.
 * `close` ones are rounder and have a face. They are made of the same parts whether they sit or stand, so one can turn into the other.
 */
export function figureGeometry(random: () => number, sitting: boolean, close = false) {
  const pick = (list: number[]) => list[Math.floor(random() * list.length)];
  const [coat, legs, top, skin] = [pick(CLOTHES), pick(TROUSER_COLORS), pick(HAIR_COLORS), pick([0xdcae8c, 0xe6bd9c, 0xcf9f7c])];
  const long = random() < 0.4;
  const reading = random() < 0.5;
  // Everything above the hips is the same whether sitting or standing
  const drop = sitting ? 0.4 : 0;
  const [round, arm] = close ? [14, 9] : [7, 5];
  const upper = [
    paint(turned([[0, 0.8], [0.155, 0.82], [0.145, 1.05], [0.17, 1.3], [0.12, 1.41], [0, 1.45]], round), coat),
    paint(limb([0, 1.4, 0], [0, 1.53, 0], 0.05, 0.046, arm), skin),
    paint(ball(0.1, 0, 1.6, -0.008, round, close ? 10 : 5, 0.88, 1.17, 0.98), skin),
    paint(close ? hair(round, 8, 1.86, 0.114) : hair(7, 4, 1.8, 0.121), top),
    ...(close ? [
      // Hair down to the ears and the nape of the neck
      paint(new THREE.SphereGeometry(0.111, 12, 8, -0.2, Math.PI + 0.4, 0, 1.95).scale(0.93, 1.13, 1.06).translate(0, 1.606, 0.006), top),
      paint(ball(0.016, 0, 1.585, -0.108, 6, 4, 0.8, 1.1, 1), skin), block(0.03, 0.004, 0.004, 0, 1.548, -0.1, 0x9a5b4c),
      ...[-1, 1].flatMap((x) => [paint(ball(0.022, x * 0.09, 1.595, 0.004, 6, 4, 0.5, 1.2, 0.9), skin), paint(ball(0.009, x * 0.034, 1.612, -0.099, 6, 4, 1, 1.15, 0.6), 0x1a1614), block(0.026, 0.004, 0.006, x * 0.034, 1.635, -0.1, top)]),
    ] : []),
    ...(long ? [paint(new THREE.CylinderGeometry(0.1, 0.125, 0.28, 6, 1, true, -1.75, 3.5).scale(1, 1, 0.8).translate(0, 1.48, 0.026), top)] : []),
    ...[-1, 1].flatMap((x) => [
      paint(ball(0.06, x * 0.19, 1.355, 0, arm, close ? 6 : 3), coat), paint(limb([x * 0.195, 1.37, 0], [x * 0.235, 1.1, 0], 0.056, 0.047, arm), coat),
      paint(sitting || (reading && x > 0) ? limb([x * 0.235, 1.12, 0], [x * 0.08, reading ? 1.16 : 0.98, -0.25], 0.047, 0.04, arm) : limb([x * 0.235, 1.12, 0], [x * 0.228, 0.82, -0.03], 0.047, 0.037, arm), coat),
      ...(close ? [paint(sitting || (reading && x > 0) ? ball(0.04, x * 0.07, reading ? 1.17 : 0.98, -0.27, 8, 6) : ball(0.04, x * 0.228, 0.79, -0.035, 8, 6, 0.75, 1.2, 1), skin)] : []),
    ]),
    ...(reading ? [block(0.08, 0.14, 0.012, 0.03, 1.2, -0.29, 0x9fb7cc)] : []),
  ].map((g) => g.translate(0, -drop, 0));
  const lower = [-1, 1].flatMap((x) => (sitting
    ? [paint(limb([x * 0.09, 0.47, 0], [x * 0.1, 0.48, -0.42], 0.085, 0.07, 6), legs), paint(limb([x * 0.1, 0.48, -0.42], [x * 0.1, 0.06, -0.4], 0.065, 0.05, 6), legs), block(0.09, 0.08, 0.24, x * 0.1, 0.04, -0.46, 0x17181a)]
    : [...(close
      ? [paint(limb([x * 0.088, 0.88, 0], [x * 0.088, 0.47, -0.01], 0.085, 0.07, 6), legs), paint(limb([x * 0.088, 0.47, -0.01], [x * 0.088, 0.06, 0], 0.07, 0.055, 6), legs)]
      : [paint(limb([x * 0.088, 0.88, 0], [x * 0.088, 0.06, 0], 0.085, 0.055, 6), legs)]), block(0.09, 0.08, 0.24, x * 0.088, 0.04, -0.05, 0x17181a)]));
  return merge([...upper, ...lower]);
}

/** The driver, sitting with their back at z = 0.1, on a tall chair. Their arms move, so they are added separately. */
export function driverGeometry() {
  const [navy, gold, skin, hairs] = [0x1d2947, 0xd8b04a, 0xdcae8c, 0x1b1716];
  const body = [
    paint(turned([[0, 0.8], [0.16, 0.82], [0.15, 1.05], [0.175, 1.3], [0.125, 1.41], [0.06, 1.445], [0, 1.45]], 18), navy),
    ...[-1, 1].flatMap((x) => [paint(ball(0.063, x * 0.19, 1.355, 0, 12, 8), navy), block(0.09, 0.012, 0.055, x * 0.165, 1.413, 0, gold), paint(ball(0.022, x * 0.09, 1.595, 0.004, 8, 6, 0.5, 1.2, 0.9), skin)]),
    paint(new THREE.CylinderGeometry(0.056, 0.064, 0.05, 16).translate(0, 1.45, 0), 0xf1f2f2), paint(limb([0, 1.4, 0], [0, 1.53, 0], 0.05, 0.046, 12), skin),
    paint(ball(0.1, 0, 1.6, -0.008, 18, 12, 0.88, 1.17, 0.98), skin), paint(hair(18, 10, 1.86, 0.112), hairs),
    // Peaked cap with a gold band
    paint(new THREE.CylinderGeometry(0.112, 0.106, 0.05, 24).translate(0, 1.675, 0), 0x131a30), paint(new THREE.CylinderGeometry(0.1135, 0.1125, 0.014, 24).translate(0, 1.668, 0), gold),
    paint(new THREE.CylinderGeometry(0.128, 0.112, 0.045, 24).translate(0, 1.72, 0), navy), paint(new THREE.CylinderGeometry(0.1, 0.1, 0.01, 18, 1, false, Math.PI / 2, Math.PI).scale(0.95, 1, 1.5).translate(0, 1.655, -0.045), 0x101114),
  ].map((g) => g.translate(0, -0.4, 0));
  return merge([
    ...body,
    ...[-1, 1].flatMap((x) => [paint(limb([x * 0.09, 0.47, 0], [x * 0.1, 0.48, -0.36], 0.088, 0.072, 10), 0x1a2136), paint(limb([x * 0.1, 0.48, -0.36], [x * 0.1, 0.06, -0.33], 0.066, 0.05, 10), 0x1a2136)]),
    block(0.5, 0.1, 0.46, 0, 0.35, -0.04, 0x2a2f35), block(0.46, 0.62, 0.09, 0, 0.7, 0.2, 0x2a2f35), block(0.4, 0.5, 0.012, 0, 0.7, 0.25, 0x3c434a), paint(new THREE.CylinderGeometry(0.05, 0.07, 0.6, 12).translate(0, 0, 0), 0x555b61),
  ]);
}
