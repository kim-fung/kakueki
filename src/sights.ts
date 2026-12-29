import * as THREE from "three";
import { size } from "./layout.ts";
import { cityMaterial, lightFog, merge, paint } from "./models.ts";
import { Crowd } from "./people.ts";
import type { Season } from "./service.ts";
import type { Site } from "./site.ts";
import { canvasTexture, leafTexture } from "./textures.ts";
import type { Span } from "./track.ts";

/** Fills in the district around a station. */
export type Builder = (site: Site, span: Span) => void;

export const tint = (color: number) => new THREE.Color(color);
export const tints = (list: number[]) => list.map(tint);

export const cone = (r: number, height: number, x: number, y: number, z: number, color: number, segments = 12, top = 0) =>
  paint(new THREE.CylinderGeometry(top, r, height, segments).translate(x, y, z), color);

export const ball = (r: number, x: number, y: number, z: number, color: number, [sx, sy, sz] = [1, 1, 1], detail = 12) =>
  paint(new THREE.SphereGeometry(r, detail, Math.ceil(detail * 0.7)).scale(sx, sy, sz).translate(x, y, z), color);

/** A pitched roof whose ridge runs along z. */
export function ridge(width: number, length: number, rise: number, y: number, color: number, eave = 0.2) {
  const shape = new THREE.Shape([[-width / 2, 0], [width / 2, 0], [width / 2 - 0.1, eave], [0, rise], [-width / 2 + 0.1, eave]].map(([a, b]) => new THREE.Vector2(a, b)));
  return paint(new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false }).translate(0, y, -length / 2), color);
}

/** A straight round bar between two points. */
export function bar(a: [number, number, number], b: [number, number, number], r: number, color: number, segments = 6) {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const axis = to.clone().sub(from);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize());
  return paint(new THREE.CylinderGeometry(r, r, axis.length(), segments).applyQuaternion(turn).translate(...from.add(to).multiplyScalar(0.5).toArray()), color);
}

/** A flat shape given some thickness, centred on z. */
export const slab = (points: [number, number][], depth: number, color: number) =>
  paint(new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2), color);

export const starPoints = (r: number, points = 5, inner = 0.45): [number, number][] => Array.from({ length: points * 2 }, (_, i) => {
  const [angle, reach] = [(i * Math.PI) / points + Math.PI / 2, i % 2 ? r * inner : r];
  return [Math.cos(angle) * reach, Math.sin(angle) * reach];
});

/** Outline of a crescent moon, open towards +x. */
export function crescentPoints(r: number, inner = 0.82, shift = 0.36): [number, number][] {
  const [small, away] = [r * inner, r * shift];
  // Where the two circles cross
  const x = (r * r - small * small + away * away) / (2 * away);
  const [outerTip, innerTip] = [Math.acos(x / r), Math.acos((x - away) / small)];
  const arc = (radius: number, centre: number, from: number, to: number, steps: number) => Array.from({ length: steps + 1 }, (_, i): [number, number] => {
    const angle = from + ((to - from) * i) / steps;
    return [centre + Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
  return [...arc(r, 0, outerTip, Math.PI * 2 - outerTip, 32), ...arc(small, away, Math.PI * 2 - innerTip, innerTip, 28).slice(1, -1)];
}

/** Windows that are dark by day and lit at night. */
export function windowMaterial(site: Site, color = 0xffcf8a) {
  const material = cityMaterial({ color: 0x2c343b, emissive: color, roughness: 0.25, metalness: 0.2 }, 0.2, 0);
  site.kit.glowing(material, 0.03, 0.95);
  return material;
}

/** Adds something that moves, and only shows and updates it while the train is near. */
export function moving(site: Site, object: THREE.Object3D, s: number, reach: number, tick: (dt: number, time: number) => void) {
  site.layout.root.add(object);
  site.updates.push((dt, time, position) => {
    object.visible = s > position - 420 && s < position + reach;
    if (object.visible) tick(dt, time);
  });
}

export function shadowed<T extends THREE.Mesh>(mesh: T): T {
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** People who stay where they are, at a distance along from s, sideways, and the way they face. */
export function gather(site: Site, s: number, y: number, spots: [along: number, lateral: number, turn: number][], coats?: THREE.Color[]) {
  const crowd = new Crowd(site, spots.length, { s, coats });
  spots.forEach(([along, lateral, turn], i) => crowd.place(i, s + along, lateral, y, turn, site.between(0.9, 1.05)));
  crowd.settle();
  return crowd;
}

/** Petals or leaves drifting down around the train while it passes through, in some seasons only. */
export function drift(site: Site, span: Span, colors: number[], seasons: Season[], count = 200) {
  const map = canvasTexture(32, 32, (ctx) => {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.ellipse(16, 16, 14, 8, 0.7, 0, 7);
    ctx.fill();
  });
  const material = new THREE.PointsMaterial({ map, size: 0.17, alphaTest: 0.5, vertexColors: true });
  site.kit.changes.push((c) => material.color.setScalar(1 - c.night * 0.75));
  const positions = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: count }, (_, i) => tint(colors[i % colors.length]).toArray()).flat(), 3));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  site.layout.root.add(points);
  const pieces = Array.from({ length: count }, () => ({ s: site.random() * 90, x: site.between(-13, 17), phase: site.random(), speed: site.between(0.09, 0.17), sway: site.random() * 7 }));
  site.updates.push((_, time, position) => {
    points.visible = seasons.includes(site.kit.seasons.now) && position > span.from - 60 && position < span.to + 40 && !site.route.inTunnel(position);
    if (!points.visible) return;
    const start = position - 45;
    pieces.forEach((p, i) => {
      const fall = (time * p.speed + p.phase) % 1;
      // They stay put as the train goes by, and are used again further on
      const s = Math.min(Math.max(start + ((((p.s - start) % 90) + 90) % 90), span.from), span.to);
      site.layout.point([s + Math.sin(time * 0.7 + p.sway) * 0.8, p.x + Math.sin(time * 1.1 + p.sway) * 0.7, 8.5 - fall * 9]).toArray(positions, i * 3);
    });
    geometry.attributes.position.needsUpdate = true;
  });
}

/** What falls from the trees all along the line in spring and autumn. */
export function buildFalling(site: Site) {
  const line = { from: 0, to: site.data.length };
  drift(site, line, [0xf6ced7, 0xeeb6c4, 0xfbe3e8, 0xffffff], ["spring"], 130);
  drift(site, line, [0xc4361f, 0xe2803a, 0xe8a13c, 0xa8622a, 0xe0b832], ["autumn"], 90);
}

/** Small lights that wander over the grass on warm, dry nights. */
export function fireflies(site: Site, count: number, span: Span, lateral: [number, number]) {
  const { kit } = site;
  const material = lightFog(new THREE.PointsMaterial({ map: kit.glow, size: 0.85, color: 0xc9ff5c, vertexColors: true }));
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  site.layout.root.add(points);
  const flies = Array.from({ length: count }, () => ({
    at: site.layout.point([site.between(span.from, span.to), site.between(...lateral), site.between(0, 2.6)]), phase: site.random() * 7, pace: site.between(0.5, 1.2),
  }));
  let out = false;
  kit.changes.push((c) => { out = c.night > 0.35 && c.wet === 0 && c.snow === 0; });
  site.updates.push((_, time, position) => {
    points.visible = out && kit.seasons.has(["summer"]) && position > span.from - 260 && position < span.to + 120;
    if (!points.visible) return;
    flies.forEach(({ at, phase, pace }, i) => {
      const t = time * pace * 0.45 + phase;
      positions.set([at.x + Math.sin(t) * 2.2 + Math.sin(t * 2.3) * 0.6, at.y + Math.sin(t * 1.7 + phase) * 0.5, at.z + Math.cos(t * 0.8) * 2.2], i * 3);
      colors.fill(3 * Math.max(Math.sin(time * 1.6 * pace + phase * 3) + 0.3, 0) ** 2, i * 3, i * 3 + 3);
    });
    geometry.attributes.position.needsUpdate = geometry.attributes.color.needsUpdate = true;
  });
}

/** Clumps of flowers on crossed cards, in one mix of colours. They are out from spring to autumn unless told otherwise. */
export function flowerMaterial(site: Site, petals: string[], stem: string, { count = 30, size: head = 5.5, tall = false, centre = "", seasons = ["spring", "summer", "autumn"] as Season[] } = {}) {
  const { random } = site;
  const map = canvasTexture(128, 128, (ctx) => {
    for (let i = 0; i < count; i++) {
      const x = 12 + random() * 104;
      const top = (tall ? 12 : 40) + random() * (tall ? 36 : 60);
      ctx.strokeStyle = stem;
      ctx.lineWidth = tall ? 4 : 2.6;
      ctx.beginPath();
      ctx.moveTo(x + (random() - 0.5) * 14, 128);
      ctx.lineTo(x, top);
      ctx.stroke();
      ctx.fillStyle = petals[i % petals.length];
      ctx.beginPath();
      ctx.arc(x, top, head * (0.7 + random() * 0.6), 0, 7);
      ctx.fill();
      if (!centre) continue;
      ctx.fillStyle = centre;
      ctx.beginPath();
      ctx.arc(x, top, head * 0.42, 0, 7);
      ctx.fill();
    }
  });
  const material = cityMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide }, 0.6, 0.5);
  material.userData.castShadow = false;
  site.kit.seasons.only(material, seasons);
  return material;
}

export const clumpShape = () => merge([0, 1.05, 2.1].map((turn) => new THREE.PlaneGeometry(1.25, 0.85).translate(0, 0.42, 0).rotateY(turn)));

/** Trunk and cloud-like tiers of a Japanese black pine, leaning towards +x. */
export function pineTrunk() {
  const bark = 0x5c4334;
  return merge([
    bar([0, -0.4, 0], [0.35, 1.7, 0.1], 0.2, bark, 7), bar([0.35, 1.7, 0.1], [0.05, 3.1, -0.1], 0.16, bark, 7), bar([0.05, 3.1, -0.1], [0.55, 4.7, 0], 0.11, bark, 6),
    bar([0.2, 2, 0], [1.6, 2.8, 0.4], 0.07, bark, 5), bar([0.1, 2.9, 0], [-1.35, 3.6, -0.4], 0.07, bark, 5), bar([0.3, 3.9, 0], [1.3, 4.3, -0.6], 0.05, bark, 5),
  ]);
}
const PINE_TIERS = [[1.7, 3, 0.45, 1.15], [-1.4, 3.8, -0.4, 1.05], [1.35, 4.5, -0.6, 0.85], [0.55, 5.1, 0.1, 1.15], [-0.35, 4.5, 0.8, 0.8]];
let needles: THREE.MeshStandardMaterial | undefined;

export function plantPine(site: Site, trunk: THREE.BufferGeometry, crown: THREE.BufferGeometry, s: number, lateral: number, y: number, scale: number, turn: number) {
  needles ??= cityMaterial({ map: leafTexture(["#2f4a2c", "#3b5a34", "#22381f", "#48683c"], { narrow: true, twig: "#4a3a2c" }), alphaTest: 0.5, alphaToCoverage: true, roughness: 0.95, vertexColors: true }, 0.7, 0.75);
  const { layout, kit } = site;
  const place = layout.place(s, lateral, y, turn, size(scale, scale, scale));
  layout.add(trunk, kit.props, s, place);
  for (const [x, up, z, wide] of PINE_TIERS) {
    layout.add(crown, needles, s, place.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, up, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), x * 5), size(wide, wide * 0.42, wide))));
  }
}
