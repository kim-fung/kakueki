import * as THREE from "three";
import { cabinGeometry, glassGeometry, leafGeometry, wallGeometry } from "./cabin.ts";
import { carSide, sideOpenings, type Livery } from "./carside.ts";
import type { PaintId } from "./collection.ts";
import { FLEET, type TrainId } from "./fleet.ts";
import { getKit } from "./kit.ts";
import { canvasTexture, carFront } from "./textures.ts";
import type { Route } from "./track.ts";
import { block, cityMaterial, merge, paint, tube } from "./models.ts";

interface CarPlan {
  length: number;
  /** Which side texture to use, or the plain body colour. */
  side: "coach" | "lounge" | "engine";
  pantographs?: number[];
}

interface Look {
  livery: Livery;
  /** The lounge car that leads the night train, with the driver's cab at its front. */
  lounge?: Livery;
  cars: CarPlan[];
  /** Body colour used for noses, roofs and other shaped parts. */
  roof: number;
  metal: number;
  /** Length of a streamlined nose at each end of the train. */
  nose?: number;
  /** The front is one rounded face instead, painted like a flat one. */
  round?: boolean;
  /** A long, low nose like a bullet train's. */
  sleek?: boolean;
  /** How far the lamps sit behind the very tip. */
  lampBack?: number;
  /** Colours of the nose: roof, lower band, and the thin line between them. */
  noseColors?: [upper: number, band: number, line: number];
  headlamps: [x: number, y: number, r: number][];
  /** Colour of the seats inside. */
  seats: number;
}

/** A line of passenger cars, with pantographs on those listed. */
const coaches = (count: number, pantographs: Record<number, number[]> = {}): CarPlan[] =>
  Array.from({ length: count }, (_, i) => ({ length: 20, side: "coach", pantographs: pantographs[i] }));

/** Beyond this many metres, cars have painted windows and doors instead of real ones. */
const DETAIL = 95;
/** Seconds that doors take to open or close. */
const DOOR_TIME = 1.7;

const LOOKS: Record<TrainId, Look> = {
  local: {
    livery: { body: "#c4c9cd", stripes: [[8, 20, "#e4573d"], [146, 16, "#e4573d"]], ribs: true, doors: [2.5, 7.5, 12.5, 17.5], windows: "wide", label: "各駅停車", mask: "#0f1318" },
    cars: coaches(6, { 1: [-8], 4: [-8] }), seats: 0x3f6d58,
    roof: 0x9da2a6, metal: 0.55, headlamps: [[-0.93, 1.52, 0], [0.93, 1.52, 0]],
  },
  express: {
    livery: { body: "#f1f0ea", stripes: [[0, 26, "#1d3f7a"], [152, 40, "#1d3f7a"], [196, 7, "#e0a33a"]], doors: [4, 16], windows: "band", label: "急行", mask: "#10161e" },
    cars: coaches(6, { 1: [-8, 8], 4: [-8] }), seats: 0x27406e,
    roof: 0x7e8790, metal: 0.2, nose: 2.7, noseColors: [0xf1f0ea, 0x1d3f7a, 0xe0a33a], headlamps: [[-0.72, 1.62, 0], [0.72, 1.62, 0]],
  },
  bullet: {
    livery: { body: "#f3f5f8", stripes: [[0, 30, "#6a3f9c"], [150, 12, "#6a3f9c"], [165, 4, "#e58ab4"]], doors: [2.5, 17.5], windows: "ports", label: "超特急", mask: "#10141e" },
    cars: coaches(6, { 1: [-7], 4: [7] }), seats: 0x574a78,
    roof: 0x6a3f9c, metal: 0.15, nose: 6.6, sleek: true, lampBack: 0.9, noseColors: [0x6a3f9c, 0xf3f5f8, 0xe58ab4], headlamps: [[-0.74, 1.44, 0], [0.74, 1.44, 0]],
  },
  commuter: {
    livery: { body: "#cbd0d2", stripes: [[6, 12, "#7cc242"]], dots: "#7cc242", doors: [2.5, 7.5, 12.5, 17.5], windows: "wide", label: "各駅停車", mask: "#0b0e11" },
    cars: coaches(6, { 1: [-8], 4: [-8] }), seats: 0x4d8a46,
    roof: 0xa4a9ac, metal: 0.5, headlamps: [[-0.78, 3.28, 0], [0.78, 3.28, 0]],
  },
  metro: {
    livery: { body: "#d81f2e", stripes: [[0, 12, "#b01622"], [148, 34, "#f7f7f4"]], wave: "#d81f2e", doors: [3.5, 10, 16.5], windows: "round", label: "", mask: "#0f1216" },
    cars: coaches(6), seats: 0xa8322f,
    roof: 0xb9bdc0, metal: 0.1, nose: 0.95, round: true, lampBack: 0.2, headlamps: [[-0.86, 1.42, 0.14], [0.86, 1.42, 0.14]],
  },
  railcar: {
    livery: { body: "#f2e7cb", stripes: [[0, 22, "#c5432b"], [142, 114, "#c5432b"], [136, 5, "#ffffff"]], doors: [3, 17], windows: "wide", label: "普通", mask: "#171b1f" },
    cars: coaches(2), seats: 0x2f5f86,
    roof: 0x83898b, metal: 0.05, headlamps: [[-0.24, 3.5, 0.13], [0.24, 3.5, 0.13]],
  },
  steam: {
    livery: { body: "#4b2a20", stripes: [[0, 10, "#2e1a14"], [244, 12, "#2e1a14"], [142, 4, "#d8c08a"], [236, 4, "#d8c08a"]], rivets: true, doors: [2, 18], windows: "small", label: "", mask: "#1c1512", vintage: true },
    cars: [{ length: 20, side: "engine" }, ...coaches(4)], seats: 0x2f4a78,
    roof: 0x35383a, metal: 0.05, headlamps: [[0, 3.32, 0.2]],
  },
  sleeper: {
    livery: { body: "#1f3b70", stripes: [[20, 6, "#e9e4d2"], [150, 6, "#e9e4d2"], [236, 6, "#e9e4d2"]], doors: [2, 18], windows: "berths", label: "寝台特急", mask: "#141a22" },
    lounge: { body: "#1f3b70", stripes: [[8, 6, "#e9e4d2"], [236, 6, "#e9e4d2"]], doors: [], windows: "lounge", label: "すばる", mask: "#141a22", front: "#e9dfc0" },
    cars: [{ length: 17, side: "lounge", pantographs: [6.4] }, ...coaches(5)], seats: 0x6e2f2c,
    roof: 0x5c656d, metal: 0.12, headlamps: [[-0.42, 3.42, 0.14], [0.42, 3.42, 0.14]],
  },
};

/** Liveries that can be earned, as changes to a train's own look. */
const PAINTS: Record<PaintId, { livery: Partial<Livery>; lounge?: Partial<Livery>; look?: Partial<Look> }> = {
  starlight: {
    livery: { body: "#1a2350", stripes: [[8, 16, "#e8c25a"], [146, 7, "#e8c25a"]], ribs: false, flecks: "#fff0bf" }, look: { roof: 0x39426b, metal: 0.25 },
  },
  breeze: {
    livery: { body: "#f3f7f5", stripes: [[0, 26, "#1a9bab"], [152, 40, "#1a9bab"], [196, 9, "#ff9d8a"]] },
    look: { roof: 0x8aa3a8, noseColors: [0xf3f7f5, 0x1a9bab, 0xff9d8a] },
  },
  snowfall: {
    livery: { body: "#f1f4fa", stripes: [[6, 12, "#6f63c4"]], dots: "#6f63c4", flecks: "#a9b8ea" }, look: { roof: 0x8f94ac, metal: 0.2 },
  },
  bluesky: {
    livery: { body: "#f4f9fd", stripes: [[0, 30, "#2f9fe0"], [150, 12, "#2f9fe0"], [165, 4, "#ffd257"]] },
    look: { roof: 0x2f9fe0, noseColors: [0x2f9fe0, 0xf4f9fd, 0xffd257] },
  },
  meteor: {
    livery: { body: "#15171c", stripes: [[20, 6, "#dcae45"], [150, 6, "#dcae45"], [236, 6, "#dcae45"]], flecks: "#ffe2a0" },
    lounge: { body: "#15171c", stripes: [[8, 6, "#dcae45"], [236, 6, "#dcae45"]], front: "#dcae45" }, look: { roof: 0x2e3138 },
  },
};

function lookOf(id: TrainId, paint?: PaintId): Look {
  const look = LOOKS[id];
  if (!paint) return look;
  const change = PAINTS[paint];
  return { ...look, ...change.look, livery: { ...look.livery, ...change.livery }, lounge: look.lounge && { ...look.lounge, ...change.lounge } };
}

/** Cross-section of the car body: straight sides with a curved roof. */
const outline: [number, number][] = [[1.4, 1], [1.4, 3.2]];
for (let i = 1; i < 10; i++) {
  const angle = (Math.PI * i) / 10;
  outline.push([Math.sign(Math.cos(angle)) * 1.4 * Math.abs(Math.cos(angle)) ** 0.55, 3.2 + 0.55 * Math.sin(angle) ** 0.8]);
}
outline.push([-1.4, 3.2], [-1.4, 1]);

function roofGeometry(half: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  outline.slice(1, -1).forEach(([x, y], i, all) => {
    positions.push(x, y, -half, x, y, half);
    if (i < all.length - 1) {
      const n = i * 2;
      indices.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Glass panels that carry the lounge windows up over the edge of the roof. */
function skylights() {
  return merge([-1, 1].flatMap((side) => Array.from({ length: 5 }, (_, i) =>
    block(0.05, 0.42, 2.4, 0, 0, 0, 0xffffff).rotateZ(side * 0.62).translate(side * 1.29, 3.44, (i - 2) * 2.66))));
}

function endGeometry() {
  const g = new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))));
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, (position.getX(i) + 1.4) / 2.8, (position.getY(i) - 1) / 2.75);
  return g;
}

/** A front that swells out towards its middle, facing +z. */
function domeGeometry(depth: number) {
  const edge = outline.flatMap(([x, y], i) => {
    const [nx, ny] = outline[(i + 1) % outline.length];
    const pieces = Math.max(1, Math.round(Math.hypot(nx - x, ny - y) / 0.3));
    return Array.from({ length: pieces }, (_, k) => [x + ((nx - x) * k) / pieces, y + ((ny - y) * k) / pieces]);
  });
  const rings = 10;
  const [positions, uvs, indices]: number[][] = [[], [], []];
  for (let k = 0; k <= rings; k++) {
    const t = Math.sin((k / rings) * (Math.PI / 2));
    for (const [ex, ey] of edge) {
      const [x, y] = [ex * t, 2.25 + (ey - 2.25) * t];
      positions.push(x, y, depth * Math.sqrt(1 - t ** 3));
      uvs.push((x + 1.4) / 2.8, (y - 1) / 2.75);
    }
  }
  const n = edge.length;
  for (let k = 0; k < rings; k++) for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [k * n + i, k * n + ((i + 1) % n), (k + 1) * n + i, (k + 1) * n + ((i + 1) % n)];
    indices.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Streamlined nose that narrows and drops towards -z, with a wraparound windscreen. */
function noseGeometry(length: number, [upper, band, line]: [number, number, number], sleek = false) {
  const positions: number[] = [];
  const colors: number[] = [];
  const steps = sleek ? 22 : 18;
  const point = ([x, y]: [number, number], t: number) => {
    if (sleek) {
      const d = Math.sin((t * Math.PI) / 2);
      const dip = Math.min(d / 0.8, 1);
      const lower = 1 - 0.64 * dip * dip * (3 - 2 * dip);
      const round = Math.sqrt(Math.max(1 - d ** 7, 0));
      return [x * (1 - 0.4 * d ** 2.6) * round, 1 + (y - 1) * lower * round + (1 - round) * 0.4 - 0.25 * d * d * round, -length * d];
    }
    const lower = 1 - 0.56 * t ** 1.7;
    const narrow = 1 - 0.24 * t ** 2.2;
    return [x * narrow, 1 + (y - 1) * lower - 0.12 * t * t, -length * Math.sin((t * Math.PI) / 2) ** 0.9];
  };
  const push = (color: THREE.Color, ...points: number[][]) => {
    // Each triangle is turned to face outwards, which keeps shadows off the lit side
    for (const p of points.map((_, i) => points[i - (i % 3) + ((3 - (i % 3)) % 3)])) {
      positions.push(...p);
      colors.push(color.r, color.g, color.b);
    }
  };
  const [white, navy, glass, gold] = [upper, band, 0x0e141b, line].map((c) => new THREE.Color(c));
  for (let k = 0; k < steps; k++) {
    const [t0, t1] = [k / steps, (k + 1) / steps];
    for (let i = 0; i < outline.length - 1; i++) {
      const [a, b] = [outline[i], outline[i + 1]];
      const height = (a[1] + b[1]) / 2;
      if (height < 2.2) {
        // Carry the painted bands of the side round the front
        const levels: [number, THREE.Color][] = sleek ? [[1, navy], [1.95, gold], [2.02, white], [2.2, navy], [3, white], [3.2, white]] : [[1, navy], [1.52, gold], [1.6, navy], [1.95, white], [3.2, white]];
        const flip = a[1] > b[1];
        for (let n = 0; n < levels.length - 1; n++) {
          const [low, high] = [levels[n][0], levels[n + 1][0]];
          const [p, q] = flip ? [[a[0], high], [a[0], low]] : [[a[0], low], [a[0], high]];
          const quad = [point(p as [number, number], t0), point(q as [number, number], t0), point(p as [number, number], t1), point(q as [number, number], t1)];
          push(levels[n][1], quad[0], quad[1], quad[2], quad[1], quad[3], quad[2]);
        }
        continue;
      }
      const color = (sleek ? k >= 2 && k <= 5 && Math.abs(a[0] + b[0]) < 2.4 : k >= 4 && k <= 13) ? glass : white;
      const quad = [point(a, t0), point(b, t0), point(a, t1), point(b, t1)];
      push(color, quad[0], quad[1], quad[2], quad[1], quad[3], quad[2]);
    }
  }
  const tip = outline.map((p) => point(p, 1));
  const middle = [0, 1.5, tip[0][2]];
  for (let i = 0; i < tip.length - 1; i++) push(navy, middle, tip[i], tip[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  g.computeVertexNormals();
  // Shares normals between the pieces, so the long nose is one smooth surface
  const { position, normal } = g.attributes;
  const shared = new Map<string, THREE.Vector3>();
  const keys = Array.from({ length: position.count }, (_, i) => [position.getX(i), position.getY(i), position.getZ(i)].map((n) => n.toFixed(3)).join());
  keys.forEach((key, i) => shared.set(key, (shared.get(key) ?? new THREE.Vector3()).add(new THREE.Vector3().fromBufferAttribute(normal, i))));
  keys.forEach((key, i) => { const n = shared.get(key)!.clone().normalize(); normal.setXYZ(i, n.x, n.y, n.z); });
  return g;
}

/** The locomotive and its tender, facing -z. The first part is what the driver sees ahead from the cab. */
function engineGeometry() {
  const [black, dark, brass, red, steel] = [0x1b1d1f, 0x2b2e31, 0xc79a45, 0xa92c22, 0x8b9094];
  const along = (r: number, from: number, to: number, y: number, color: number, r2 = r, segments = 28) =>
    paint(new THREE.CylinderGeometry(r2, r, to - from, segments).rotateX(Math.PI / 2).translate(0, y, (from + to) / 2), color);
  const ahead = merge([
    along(0.74, -7.7, 1.25, 2.06, black), along(0.8, -9.2, -7.5, 2.06, dark), along(0.7, -9.34, -9.2, 2.06, black, 0.8), along(0.1, -9.46, -9.3, 2.06, brass, 0.1, 12),
    ...[-6.2, -4.3, -2.4, -0.5].map((z) => along(0.757, z - 0.04, z + 0.04, 2.06, brass)),
    // Chimney, sand box, steam dome, whistle
    tube(0.23, 0.95, 0, 3.2, -8.35, black, 18), tube(0.3, 0.14, 0, 3.7, -8.35, dark, 18), tube(0.36, 0.16, 0, 2.84, -8.35, dark, 18),
    paint(new THREE.SphereGeometry(0.46, 18, 10, 0, 7, 0, Math.PI / 2).scale(1, 1.2, 1.5).translate(0, 2.7, -5.4), black), paint(new THREE.SphereGeometry(0.4, 18, 10, 0, 7, 0, Math.PI / 2).scale(1, 1.5, 1.1).translate(0, 2.7, -3.3), brass),
    tube(0.05, 0.4, 0.3, 2.95, -0.4, brass, 8),
    // Running boards, handrails and smoke deflectors
    ...[-1, 1].flatMap((x) => [
      block(0.62, 0.07, 10.2, x * 1.05, 1.62, -3.9, dark), block(0.05, 0.16, 10.2, x * 1.35, 1.55, -3.9, red), paint(new THREE.CylinderGeometry(0.025, 0.025, 8.6, 6).rotateX(Math.PI / 2).translate(x * 0.8, 2.5, -4), steel),
      block(0.05, 1.25, 1.9, x * 1.16, 2.32, -8.3, black), block(0.06, 0.05, 1.9, x * 1.16, 2.96, -8.3, brass),
      paint(new THREE.CylinderGeometry(0.36, 0.36, 1.35, 18).rotateX(Math.PI / 2).translate(x * 1.12, 0.98, -7.9), dark), block(0.3, 0.5, 1.2, x * 1, 1.35, -7.9, dark),
      paint(new THREE.CylinderGeometry(0.17, 0.17, 0.4, 12).rotateX(Math.PI / 2).translate(x * 0.62, 1.1, -9.95), steel),
      block(0.35, 0.3, 1.6, x * 1.1, 1.85, -1.4, dark),
    ]),
    block(1.5, 0.5, 10.6, 0, 1.12, -3.9, black), block(2.5, 0.42, 0.18, 0, 1.12, -9.72, red), block(1.9, 0.3, 0.5, 0, 0.62, -9.4, dark), block(0.34, 0.3, 0.3, 0, 3, -8.95, dark),
    // Number plate on the front
    block(0.8, 0.2, 0.05, 0, 1.5, -9.36, red),
  ]);
  const behind = merge([
    // Cab, with open windows
    ...[-1, 1].flatMap((x) => [block(0.08, 1.05, 2.4, x * 1.32, 1.85, 2.4, black), block(0.08, 1.2, 0.35, x * 1.32, 2.9, 1.38, black), block(0.08, 1.2, 0.5, x * 1.32, 2.9, 3.35, black), block(0.1, 0.06, 2.5, x * 1.33, 2.38, 2.4, brass)]),
    block(2.66, 2.1, 0.08, 0, 2.4, 1.25, black), paint(new THREE.CylinderGeometry(1.9, 1.9, 3, 20, 1, false, -0.78, 1.56).rotateX(-Math.PI / 2).rotateZ(0).scale(1, 0.75, 1).translate(0, 2.2, 2.6), dark), block(2.6, 0.14, 3, 0, 1.32, 2.5, dark),
    block(0.9, 0.5, 0.1, 0, 2, 1.32, 0xff8a34),
    // Tender piled with coal
    block(2.6, 1.7, 5.5, 0, 2, 6.9, black), block(2.7, 0.12, 5.6, 0, 1.12, 6.9, dark), block(2.66, 0.08, 5.56, 0, 2.86, 6.9, brass), block(1.4, 0.4, 6, 0, 0.9, 6.8, dark),
    ...Array.from({ length: 34 }, (_, i) => paint(new THREE.DodecahedronGeometry(0.34 + (i % 4) * 0.05).rotateX(i).translate(-0.9 + (i % 5) * 0.45, 2.85 + ((i * 7) % 5) * 0.06, 4.7 + (i % 7) * 0.6), i % 3 ? 0x101112 : 0x232527)),
    ...[5.1, 6.4, 8, 9.1].flatMap((z) => [-0.55, 0.55].map((x) => paint(new THREE.CylinderGeometry(0.43, 0.43, 0.13, 18).rotateZ(Math.PI / 2).translate(x, 0.43, z), 0x5a5654))), ...[-0.72, 0.72].map((x) => block(0.12, 0.3, 5, x, 0.6, 7.1, black)),
  ]);
  return { ahead, behind };
}

const DRIVING = { r: 0.8, crank: 0.3, axles: [-5.7, -3.95, -2.2] };
/** A pair of spoked wheels on an axle, turning about their centre. */
function wheelGeometry(r: number) {
  return merge([-0.6, 0.6].flatMap((x) => [
    paint(new THREE.TorusGeometry(r - 0.06, 0.07, 6, 28).rotateY(Math.PI / 2).translate(x, 0, 0), 0x9a9fa3), paint(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 12).rotateZ(Math.PI / 2).translate(x, 0, 0), 0x7c2a22),
    ...Array.from({ length: 6 }, (_, i) => paint(new THREE.BoxGeometry(0.07, r * 1.86, 0.08).rotateX((i * Math.PI) / 6).translate(x, 0, 0), 0x7c2a22)),
  ]).concat(paint(new THREE.CylinderGeometry(0.09, 0.09, 1.2, 8).rotateZ(Math.PI / 2), 0x2b2e31)));
}

/** The bar that joins the driving wheels on one side. */
function rodGeometry() {
  const [front, , rear] = DRIVING.axles;
  return merge([
    block(0.09, 0.16, rear - front + 0.3, 0, 0, 0, 0xb4b9bd),
    ...DRIVING.axles.map((z) => paint(new THREE.CylinderGeometry(0.15, 0.15, 0.13, 12).rotateZ(Math.PI / 2).translate(0, 0, z - (front + rear) / 2), 0xb4b9bd)),
  ]);
}

/** Puffs that rise from a chimney, growing and thinning out as they go. */
class Smoke {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private puffs: { at: THREE.Vector3; way: THREE.Vector3; age: number; life: number; strength: number }[];
  private next = 0;
  private due = 0;

  private tint: number;
  private strength: number;

  constructor(tint: number, strength: number, count: number) {
    this.tint = tint;
    this.strength = strength;
    const map = canvasTexture(64, 64, (ctx) => {
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
      g.addColorStop(0, "rgba(255,255,255,0.9)");
      g.addColorStop(0.5, "rgba(255,255,255,0.45)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 4).fill(1), 4));
    geometry.setAttribute("grow", new THREE.BufferAttribute(new Float32Array(count), 1));
    const material = new THREE.PointsMaterial({ map, size: 1, vertexColors: true, transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace("uniform float size;", "uniform float size;\nattribute float grow;").replace("gl_PointSize = size;", "gl_PointSize = size * grow;");
    };
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.puffs = Array.from({ length: count }, () => ({ at: new THREE.Vector3(), way: new THREE.Vector3(), age: 1, life: 1, strength: 0 }));
  }

  update(dt: number, from: THREE.Vector3, along: THREE.Vector3, power: number, night: number) {
    this.points.material.color.setHex(this.tint).multiplyScalar(1 - night * 0.72);
    this.due += dt * (7 + power * 26);
    for (; this.due > 1; this.due--) {
      const puff = this.puffs[this.next++ % this.puffs.length];
      puff.at.copy(from).addScaledVector(along, -Math.random() * dt);
      puff.way.set(Math.random() - 0.5, 1.6 + power * 4 + Math.random(), Math.random() - 0.5).addScaledVector(along, 0.3);
      Object.assign(puff, { age: 0, life: 1.6 + Math.random() * 1.6, strength: this.strength * (0.35 + power * 0.65) });
    }
    const { position, color, grow } = this.points.geometry.attributes;
    this.puffs.forEach((puff, i) => {
      puff.age += dt;
      const t = Math.min(puff.age / puff.life, 1);
      puff.way.multiplyScalar(Math.exp(-dt * 1.1));
      puff.at.addScaledVector(puff.way, dt);
      puff.at.toArray(position.array, i * 3);
      grow.setX(i, 0.7 + t * 4.6);
      color.setW(i, puff.strength * (1 - t) ** 1.4 * Math.min(t * 12, 1));
    });
    position.needsUpdate = color.needsUpdate = grow.needsUpdate = true;
  }
}

function underframe(length: number, pantographs: number[], vintage: boolean, [ahead, behind]: [number, number], [first, last]: [boolean, boolean], roof: number) {
  const bogie = length / 2 - 3.5;
  const wheels = [-1, 1].flatMap((end) => [-1.05, 1.05].flatMap((d) => [-0.55, 0.55].map((x) =>
    paint(new THREE.CylinderGeometry(0.43, 0.43, 0.13, 20).rotateZ(Math.PI / 2).translate(x, 0.43, end * bogie + d), 0x5a5654))));
  const arm = (z: number, tilt: number) => paint(new THREE.BoxGeometry(0.07, 0.07, 1.25).rotateX(tilt).translate(0, 4.5, z), 0x7d8286);
  return merge([
    ...wheels,
    ...[-bogie, bogie].flatMap((z) => [
      ...[-0.92, 0.92].flatMap((x) => [
        block(0.12, 0.22, 2.9, x, 0.56, z, 0x33363b), block(0.2, 0.3, 0.7, x, 0.62, z, 0x3d4147),
        // Axle boxes, and the air springs that carry the car
        ...[-1.05, 1.05].map((d) => block(0.2, 0.26, 0.34, x, 0.45, z + d, 0x44484e)), tube(0.24, 0.2, x * 0.98, 0.84, z, 0x1d1f22, 10),
      ]),
      block(1.9, 0.3, 0.6, 0, 0.6, z, 0x2a2d31),
    ]),
    ...([[-2.8, 1.9, 0.62, 0x3b3f44], [-0.9, 1.2, 0.5, 0x4a4e53], [0.6, 1.3, 0.58, 0x33363b], [2.5, 1.9, 0.6, 0x42474c]] as const).flatMap(([z, long, high, color]) => [
      block(2.3, high, long, 0, 0.96 - high / 2, z, color),
      // Cooling slots and a hatch on each cabinet
      ...[-1.16, 1.16].flatMap((x) => [0.3, 0.45, 0.6].map((d) => block(0.02, 0.03, long * 0.7, x, 0.96 - high * d - 0.05, z, 0x15171a))),
    ]),
    ...[-0.75, 0.75].map((x) => paint(new THREE.CylinderGeometry(0.17, 0.17, 1.3, 10).rotateX(Math.PI / 2).translate(x, 0.72, bogie - 2.7), 0x5b6066)),
    // Rain gutters along the edge of the roof
    ...[-1.41, 1.41].map((x) => block(0.05, 0.05, ahead + behind, x, 3.2, (behind - ahead) / 2, roof)),
    // Gangways between the cars, folded like bellows, and the couplers under them
    ...[[-1, first], [1, last]].flatMap(([end, outer]) => (outer ? [] : [
      paint(endGeometry().rotateY(end === 1 ? 0 : Math.PI).translate(0, 0, Number(end) * (end === 1 ? behind : ahead)), 0x34383d),
      ...[0.05, 0.13, 0.21].map((d) => block(1.24, 2.1, 0.05, 0, 2.12, Number(end) * ((end === 1 ? behind : ahead) + d), 0x24272b)),
      block(1.1, 1.98, 0.26, 0, 2.12, Number(end) * ((end === 1 ? behind : ahead) + 0.12), 0x141618), block(0.3, 0.26, 0.5, 0, 0.78, Number(end) * ((end === 1 ? behind : ahead) + 0.05), 0x2a2d31),
    ])),
    block(2.7, 0.12, ahead + behind - 0.1, 0, 1, (behind - ahead) / 2, 0x4b5055),
    ...(vintage
      // Rows of round ventilators instead of air conditioning
      ? Array.from({ length: 6 }, (_, i) => [-0.45, 0.45].map((x) => tube(0.17, 0.22, x, 3.82, -length / 2 + 3 + i * 2.8, 0x6b7173, 10))).flat()
      : [3.4, -2.6].flatMap((z) => [
        block(1.9, 0.3, 3.4, 0, 3.85, z, 0xb7bcc0), block(1.7, 0.08, 3.1, 0, 4.03, z, 0xc6cbce),
        // Two round fans on top, and slots along the sides
        ...[-0.8, 0.8].flatMap((d) => [tube(0.5, 0.03, 0, 4.08, z + d, 0x3a3f44, 18), tube(0.12, 0.05, 0, 4.09, z + d, 0xaab0b4, 8)]),
        ...[-0.955, 0.955].map((x) => block(0.01, 0.12, 2.8, x, 3.86, z, 0x5b6166)),
      ])),
    ...pantographs.flatMap((z) => [
      block(1.2, 0.12, 1.5, 0, 4, z, 0x55595d), arm(z + 0.3, 0.75), arm(z + 0.25, -0.75),
      block(1.7, 0.05, 0.09, 0, 5.12, z, 0x3a3d40), block(1.7, 0.05, 0.09, 0, 5.12, z + 0.3, 0x3a3d40),
    ]),
  ]);
}

let coupler: THREE.BufferGeometry | undefined;
/** Coupler and snow guard at an outer end of the train, facing -z. */
const couplerGeometry = () => (coupler ??= merge([
  block(0.28, 0.26, 0.5, 0, 0.72, -0.16, 0x2a2d31), block(0.34, 0.34, 0.16, 0, 0.72, -0.42, 0x3d4147),
  block(2.5, 0.34, 0.1, 0, 0.44, 0.18, 0x4a4f55), ...[-0.62, 0.62].map((x) => paint(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 6).rotateX(0.5).translate(x, 0.72, -0.06), 0x15171a)),
]));

function createParts(look: Look) {
  const side = (livery: Livery) => ({ map: carSide(livery), emissiveMap: carSide(livery, true) });
  const front = look.lounge ?? look.livery;
  const nose = look.nose ?? 0;
  const lamps = look.headlamps.map(([x, y, r]) => (r
    ? new THREE.CylinderGeometry(r, r, 0.12, 16).rotateX(Math.PI / 2).translate(x, y, 0)
    : new THREE.BoxGeometry(look.sleek ? 0.24 : 0.42, look.sleek ? 0.13 : 0.17, look.sleek ? 0.6 : 0.05).translate(x, y, 0)));
  return {
    look, nose,
    side: side(look.livery), lounge: look.lounge && side(look.lounge),
    front: { map: carFront(front), emissiveMap: carFront(front, true) },
    /** The night train ends in a plain sleeping car. */
    back: look.lounge && { map: carFront(look.livery), emissiveMap: carFront(look.livery, true) },
    end: endGeometry(),
    face: look.round ? domeGeometry(nose) : undefined,
    noseShape: nose && !look.round ? noseGeometry(nose, look.noseColors!, look.sleek) : undefined,
    lamps: merge(lamps.map((g) => paint(g, 0xffffff))),
    tails: merge((look.sleek ? [-0.74, 0.74] : [-0.93, 0.93]).map((x) => paint(new THREE.BoxGeometry(look.sleek ? 0.24 : 0.34, look.sleek ? 0.13 : 0.16, look.sleek ? 0.6 : 0.05).translate(x, look.sleek ? 1.44 : 1.5, 0), 0xffffff))),
  };
}

let cabin: { inside: THREE.MeshBasicMaterial; glass: THREE.MeshStandardMaterial } | undefined;
/** The inside is lit by its own lamps, so it stands out at night and looks dim on a sunny day. */
const cabinMaterials = () => (cabin ??= {
  inside: getKit().bright(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.62, 1),
  glass: cityMaterial({ color: 0x8fa3b0, roughness: 0.06, metalness: 0.9, transparent: true, opacity: 0.3, depthWrite: false }, 0.1, 0),
});

const partsById = new Map<string, ReturnType<typeof createParts>>();
const getParts = (id: TrainId, paint?: PaintId) => {
  const key = paint ?? id;
  if (!partsById.has(key)) partsById.set(key, createParts(lookOf(id, paint)));
  return partsById.get(key)!;
};

export class Train {
  root = new THREE.Group();
  /** Turning parts of a steam engine. */
  private wheels: THREE.Mesh[] = [];
  private rods: THREE.Mesh[] = [];
  /** The part of an engine behind the driver's window, hidden when looking out of it. */
  private cabin?: THREE.Object3D;
  private smoke?: { cloud: Smoke; chimney: THREE.Vector3 };
  private cars: { group: THREE.Group; length: number; offset: number }[] = [];
  /** Leaves of the doors, and how far each set slides. */
  private leaves: { mesh: THREE.Mesh; slide: number }[] = [];
  /** How far open the doors are, from 0 to 1. */
  private ajar = 0;

  constructor(id: TrainId, paint?: PaintId) {
    const parts = getParts(id, paint);
    const { look, nose } = parts;
    const shiny = (options: THREE.MeshStandardMaterialParameters) =>
      cityMaterial({ metalness: look.metal, roughness: 0.36, emissive: 0xffffff, emissiveIntensity: 0.9, ...options }, 0.6);
    const painting = shiny(parts.side);
    const loungeSide = parts.lounge && shiny(parts.lounge);
    const skylight = cityMaterial({ color: 0x1a232c, roughness: 0.12, metalness: 0.2, emissive: 0xffc878, emissiveIntensity: 0.5 }, 0.2, 0.2);
    const front = shiny(parts.front);
    const back = parts.back ? shiny(parts.back) : front;
    const roof = cityMaterial({ color: look.roof, roughness: 0.5, metalness: look.metal * 0.7, side: THREE.DoubleSide }, 0.3);
    const painted = cityMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.1, side: THREE.DoubleSide }, 0.6);
    const equipment = cityMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.3 }, 0.5);
    const { inside, glass } = cabinMaterials();
    const headlamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.6, 3.8) });
    const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.1) });

    let offset = 0;
    look.cars.forEach((plan, i) => {
      const group = new THREE.Group();
      const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, turn = 0) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.rotation.y = turn;
        mesh.castShadow = mesh.receiveShadow = material instanceof THREE.MeshStandardMaterial;
        group.add(mesh);
      };
      const first = i === 0;
      const last = i === look.cars.length - 1;
      if (plan.side === "engine") {
        const { ahead, behind } = engineGeometry();
        add(ahead, equipment);
        add(behind, equipment);
        this.cabin = group.children[1];
        const wheel = wheelGeometry(DRIVING.r);
        for (const z of DRIVING.axles) add(wheel, equipment, 0, DRIVING.r, z);
        this.wheels = group.children.slice(-3) as THREE.Mesh[];
        add(wheelGeometry(0.42), equipment, 0, 0.42, -7.9);
        add(wheelGeometry(0.5), equipment, 0, 0.5, 0.2);
        const [front, , rear] = DRIVING.axles;
        const rod = rodGeometry();
        for (const x of [-0.78, 0.78]) add(rod, equipment, x, DRIVING.r, (front + rear) / 2);
        this.rods = group.children.slice(-2) as THREE.Mesh[];
        add(parts.lamps, headlamp, 0, 0, -9.16);
        this.cars.push({ group, length: plan.length, offset: offset + plan.length / 2 });
        offset += plan.length;
        this.root.add(group);
        return;
      }
      const half = plan.length / 2 - 0.25;
      // The body stops short of the end of the car where there is a nose
      const [ahead, behind] = [first ? half - nose : half, last ? half - nose : half];
      const middle = (behind - ahead) / 2;
      const lounge = plan.side === "lounge" && loungeSide;
      for (const side of [-1, 1]) {
        const panel = new THREE.PlaneGeometry(ahead + behind, 2.2);
        // A nose takes the place of part of the side, rather than squashing it
        const { uv } = panel.attributes;
        const [from, to] = [(half - ahead) / (half * 2), 1 - (half - behind) / (half * 2)];
        for (let k = 0; k < uv.count; k++) uv.setX(k, side < 0 ? from + uv.getX(k) * (to - from) : 1 - to + uv.getX(k) * (to - from));
        add(panel, lounge || painting, side * 1.4, 2.1, middle, (side * Math.PI) / 2);
      }
      if (!lounge) {
        // The painted sides are only for the distance
        const far = new THREE.Group().add(...group.children.splice(-2));
        const near = new THREE.Group();
        const span = { half, ahead, behind };
        const put = (geometry: THREE.BufferGeometry, material: THREE.Material, solid = true) => {
          const mesh = new THREE.Mesh(geometry, material);
          mesh.castShadow = mesh.receiveShadow = solid;
          near.add(mesh);
          return mesh;
        };
        const shape = sideOpenings(look.livery);
        put(wallGeometry(shape, span), painting);
        put(cabinGeometry(shape, span, { seats: look.seats, rows: shape.doors.length < 3 && look.livery.windows !== "wide", seed: i + 1, cab: first, vintage: look.livery.vintage === true }), inside, false);
        put(glassGeometry(shape, span), glass, false);
        for (const way of [-1, 1]) {
          const leaves = leafGeometry(shape, span, way);
          if (leaves) this.leaves.push({ mesh: put(leaves.geometry, painting), slide: leaves.slide });
        }
        const lod = new THREE.LOD();
        lod.addLevel(near, 0);
        lod.addLevel(far, DETAIL);
        group.add(lod);
      }
      if (lounge) add(skylights(), skylight);
      add(roofGeometry((ahead + behind) / 2), roof, 0, 0, middle);
      add(underframe(plan.length, plan.pantographs ?? [], look.livery.vintage === true, [ahead, behind], [first, last], look.roof), equipment);
      if (first) add(parts.noseShape ?? parts.face ?? parts.end, parts.noseShape ? painted : front, 0, 0, -ahead, parts.noseShape ? 0 : Math.PI);
      if (last) add(parts.noseShape ?? parts.face ?? parts.end, parts.noseShape ? painted : back, 0, 0, behind, parts.noseShape ? Math.PI : 0);
      for (const [end, at] of [...(first ? [[-1, half]] : []), ...(last ? [[1, half]] : [])]) if (!look.sleek) add(couplerGeometry(), equipment, 0, 0, end * at, end < 0 ? 0 : Math.PI);
      if (first) add(parts.lamps, headlamp, 0, 0, -half - 0.02 + (look.lampBack ?? 0));
      if (last) add(parts.tails, tail, 0, 0, half + 0.02 - (look.lampBack ?? 0));
      this.cars.push({ group, length: plan.length, offset: offset + plan.length / 2 });
      offset += plan.length;
      this.root.add(group);
    });
    const { engine } = FLEET[id];
    if (engine) {
      const cloud = engine === "steam" ? new Smoke(0xe9eaec, 0.62, 100) : new Smoke(0x55585c, 0.16, 30);
      this.smoke = { cloud, chimney: engine === "steam" ? new THREE.Vector3(0, 3.8, -8.35) : new THREE.Vector3(0.6, 4.1, 5.4) };
      this.root.add(cloud.points);
    }
  }

  /** Lets smoke out of the chimney of trains that have one. */
  breathe(dt: number, speed: number, power: number, night: number, covered: boolean) {
    if (!this.smoke) return;
    const { cloud, chimney } = this.smoke;
    const { group } = this.cars[0];
    group.updateMatrix();
    cloud.points.visible = !covered;
    cloud.update(dt, chimney.clone().applyMatrix4(group.matrix), new THREE.Vector3(0, 0, -speed).applyQuaternion(group.quaternion), power, night);
  }

  /** `front` is the leading end's distance along the track; direction is 1 or -1. */
  update(route: Route, front: number, lateral: number | ((s: number) => number) = 0, direction = 1) {
    const at = (s: number) => ({ ...route.offsetAt(s, typeof lateral === "number" ? lateral : lateral(s)), y: route.heightAt(s) });
    for (const { group, length, offset } of this.cars) {
      const centre = front - direction * offset;
      const bogie = length / 2 - 3.5;
      const a = at(centre + direction * bogie);
      const b = at(centre - direction * bogie);
      group.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      group.rotation.set(Math.atan2(a.y - b.y, bogie * 2), Math.atan2(b.x - a.x, b.z - a.z), 0, "YXZ");
    }
    if (!this.wheels.length) return;
    const turn = (-direction * front) / DRIVING.r;
    for (const wheel of this.wheels) wheel.rotation.x = turn;
    this.rods.forEach((rod, i) => {
      // The two sides are a quarter turn apart
      const angle = turn + (i * Math.PI) / 2;
      rod.position.y = DRIVING.r + Math.cos(angle) * DRIVING.crank;
      rod.position.z = (DRIVING.axles[0] + DRIVING.axles[2]) / 2 + Math.sin(angle) * DRIVING.crank;
    });
  }

  /** Slides the doors on the platform side towards open or shut. */
  setDoors(open: boolean, dt: number) {
    this.ajar = THREE.MathUtils.clamp(this.ajar + ((open ? 1 : -1) * dt) / DOOR_TIME, 0, 1);
    const eased = THREE.MathUtils.smoothstep(this.ajar, 0, 1);
    for (const { mesh, slide } of this.leaves) mesh.position.z = slide * eased;
  }

  setLeadingCarVisible(visible: boolean) {
    (this.cabin ?? this.cars[0].group).visible = visible;
  }
}
