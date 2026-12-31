import * as THREE from "three";
import { cabinGeometry, glassGeometry, leafGeometry, riderIn, wallGeometry, type Extras, type Rider } from "./cabin.ts";
import { carSide, sideOpenings, type Livery } from "./carside.ts";
import type { PaintId } from "./collection.ts";
import { detail } from "./detail.ts";
import { FLEET, type TrainId } from "./fleet.ts";
import { Shown } from "./layout.ts";
import { Aboard, PassengerMaterial, Passengers, passengersGeometry, readersIn, type Motion } from "./passengers.ts";
import { getKit } from "./kit.ts";
import { lampGeometry, noseGeometry, noseSkin, type Nose } from "./nose.ts";
import { JP_FONT, canvasTexture, carFront } from "./textures.ts";
import type { Route } from "./track.ts";
import { block, cityMaterial, merge, paint, tube, weld } from "./models.ts";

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
  /** A streamlined nose at each end of the train. */
  nose?: Nose;
  /** The front swells out by this much instead, painted like a flat one. */
  dome?: number;
  /** Smooth panels cover the underside and the roof equipment, as on a bullet train. */
  sleek?: boolean;
  /** How far the lamps sit behind the very tip. */
  lampBack?: number;
  /** Colour of the roof's edges, where it isn't the same all over. */
  shoulders?: number;
  headlamps?: [x: number, y: number, r: number][];
  /** Colour of the seats inside. */
  seats: number;
  /** Paint on the boiler of a steam engine. */
  boiler?: number;
  /** A diesel engine breathes out through a pipe on the roof. */
  exhaust?: boolean;
}

/** A line of passenger cars, with pantographs on those listed. */
const coaches = (count: number, pantographs: Record<number, number[]> = {}): CarPlan[] =>
  Array.from({ length: count }, (_, i) => ({ length: 20, side: "coach", pantographs: pantographs[i] }));

/** Beyond this many metres, cars have painted windows and doors instead of real ones. */
const DETAIL = 95;
/** The same on the lowest graphics. */
const SIMPLE_DETAIL = 28;
/** Seconds that doors take to open or close. */
const DOOR_TIME = 1.7;

/** Compact, with an upright windscreen that wraps round the front. */
const EXPRESS_NOSE: Nose = {
  length: 2.7,
  crown: [[0, 3.75], [0.2, 3.71], [0.45, 3.46], [0.7, 2.98], [0.88, 2.42], [1, 2.05]],
  chin: [[0, 1], [0.5, 0.9], [1, 0.72]],
  width: [[0, 1], [0.35, 0.985], [0.7, 0.92], [1, 0.82]],
  lean: [[0, 0], [0.4, 0.05], [1, 0.16]],
  blunt: 9, tip: 1.35,
  lamp: { along: [3.02, 3.4], up: [0.98, 1.14], slant: 0.1 },
  screen: [[0.95, 0], [0.95, 0.9], [1.15, 1.42], [2.3, 1.5], [2.62, 1.1], [2.62, 0]],
  apron: 2,
};

/** Long and low. It ends between two passenger windows, so that none is cut in half. */
const BULLET_NOSE: Nose = {
  length: 6.28,
  crown: [[0, 3.75], [0.15, 3.67], [0.35, 3.2], [0.6, 2.42], [0.83, 1.86], [1, 1.5]],
  chin: [[0, 0.58], [0.6, 0.58], [1, 0.7]],
  width: [[0, 1], [0.3, 0.99], [0.6, 0.93], [0.85, 0.8], [1, 0.68]],
  lean: [[0, 0], [0.3, 0.06], [0.6, 0.18], [1, 0.3]],
  blunt: 10, tip: 1.05,
  lamp: { along: [5.35, 5.95], up: [1.42, 1.62], slant: 0.22 },
  screen: [[1.35, 0], [1.35, 0.75], [1.75, 1.28], [2.75, 1.2], [3.2, 0.9], [3.2, 0]],
  window: { along: [0.55, 1.1], up: [1.25, 1.79], slant: 0.12 },
};

const LOOKS: Record<TrainId, Look> = {
  local: {
    livery: { code: "KH-2104", body: "#c4c9cd", stripes: [[8, 20, "#e4573d"], [146, 16, "#e4573d"]], ribs: true, doors: [2.5, 7.5, 12.5, 17.5], windows: "wide", label: "各駅停車", mask: "#0f1318" },
    cars: coaches(6, { 1: [-8], 4: [-8] }), seats: 0x3f6d58,
    roof: 0x9da2a6, metal: 0.55, headlamps: [[-0.93, 1.52, 0], [0.93, 1.52, 0]],
  },
  express: {
    livery: { code: "KS-683", body: "#f1f0ea", stripes: [[0, 26, "#1d3f7a"], [152, 40, "#1d3f7a"], [196, 7, "#e0a33a"]], doors: [4, 16], windows: "band", label: "急行", mask: "#10161e" },
    cars: coaches(6, { 1: [-8, 8], 4: [-8] }), seats: 0x27406e,
    roof: 0x7e8790, metal: 0.2, nose: EXPRESS_NOSE,
  },
  bullet: {
    livery: { code: "KT-9001", body: "#f3f5f8", stripes: [[0, 30, "#6a3f9c"], [150, 12, "#6a3f9c"], [165, 4, "#e58ab4"]], doors: [2.5, 17.5], windows: "ports", label: "超特急", mask: "#10141e" },
    cars: coaches(6, { 1: [-7], 4: [7] }), seats: 0x574a78,
    roof: 0x6a3f9c, metal: 0.15, nose: BULLET_NOSE, sleek: true,
  },
  commuter: {
    livery: { code: "KH-3512", body: "#cbd0d2", stripes: [[6, 12, "#7cc242"]], dots: "#7cc242", doors: [2.5, 7.5, 12.5, 17.5], windows: "wide", label: "各駅停車", mask: "#0b0e11" },
    cars: coaches(6, { 1: [-8], 4: [-8] }), seats: 0x4d8a46,
    roof: 0xa4a9ac, metal: 0.5, headlamps: [[-0.78, 3.28, 0], [0.78, 3.28, 0]],
  },
  metro: {
    livery: { code: "KM-1026", body: "#d81f2e", stripes: [[0, 12, "#b01622"], [148, 34, "#f7f7f4"]], wave: "#d81f2e", doors: [3.5, 10, 16.5], windows: "round", label: "各駅停車", mask: "#0f1216" },
    cars: coaches(6), seats: 0xa8322f,
    roof: 0xb9bdc0, metal: 0.1, dome: 0.95, lampBack: 0.2, shoulders: 0xd81f2e, headlamps: [[-0.86, 1.42, 0.14], [0.86, 1.42, 0.14]],
  },
  railcar: {
    livery: { code: "KY-47", body: "#f2e7cb", stripes: [[0, 22, "#c5432b"], [142, 114, "#c5432b"], [136, 5, "#ffffff"]], doors: [3, 17], windows: "wide", label: "普通", mask: "#171b1f" },
    cars: coaches(2), seats: 0x2f5f86, exhaust: true,
    roof: 0x83898b, metal: 0.05, headlamps: [[-0.24, 3.5, 0.13], [0.24, 3.5, 0.13]],
  },
  steam: {
    livery: { code: "KY-12", body: "#4b2a20", stripes: [[0, 10, "#2e1a14"], [244, 12, "#2e1a14"], [142, 4, "#d8c08a"], [236, 4, "#d8c08a"]], rivets: true, doors: [2, 18], windows: "small", label: "", mask: "#1c1512", vintage: true },
    cars: [{ length: 20, side: "engine" }, ...coaches(4)], seats: 0x2f4a78,
    roof: 0x35383a, metal: 0.05, headlamps: [[0, 3.32, 0.2]],
  },
  sleeper: {
    livery: { code: "KN-241", body: "#1f3b70", stripes: [[20, 6, "#e9e4d2"], [150, 6, "#e9e4d2"], [236, 6, "#e9e4d2"]], doors: [2, 18], windows: "berths", label: "寝台特急", mask: "#141a22" },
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
    look: { roof: 0x8aa3a8 },
  },
  snowfall: {
    livery: { body: "#f1f4fa", stripes: [[6, 12, "#6f63c4"]], dots: "#6f63c4", flecks: "#a9b8ea" }, look: { roof: 0x8f94ac, metal: 0.2 },
  },
  bluesky: {
    livery: { body: "#f4f9fd", stripes: [[0, 30, "#2f9fe0"], [150, 12, "#2f9fe0"], [165, 4, "#ffd257"]] },
    look: { roof: 0x2f9fe0 },
  },
  meteor: {
    livery: { body: "#15171c", stripes: [[20, 6, "#dcae45"], [150, 6, "#dcae45"], [236, 6, "#dcae45"]], flecks: "#ffe2a0" },
    lounge: { body: "#15171c", stripes: [[8, 6, "#dcae45"], [236, 6, "#dcae45"]], front: "#dcae45" }, look: { roof: 0x2e3138 },
  },
  leaf: {
    livery: { body: "#f4efd8", stripes: [[0, 22, "#5f9a3c"], [142, 114, "#5f9a3c"], [136, 5, "#f2c230"]] }, look: { roof: 0x7d8a78 },
  },
  midnight: {
    livery: { body: "#17254f", stripes: [[0, 12, "#0e1838"], [148, 34, "#5fd3e6"]], wave: "#17254f", flecks: "#a8e6f0" }, look: { shoulders: 0x17254f, roof: 0x8f98ab },
  },
  evergreen: {
    livery: { body: "#1f4d3a", stripes: [[0, 10, "#12301f"], [244, 12, "#12301f"], [142, 4, "#e3c46a"], [236, 4, "#e3c46a"]] }, look: { boiler: 0x1e4f3b },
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

function roofGeometry(half: number, color: number, shoulders = color) {
  const roof = outline.slice(1, -1);
  const positions: number[] = [];
  const indices: number[] = [];
  roof.forEach(([x, y], i) => {
    positions.push(x, y, -half, x, y, half);
    if (i < roof.length - 1) {
      const n = i * 2;
      indices.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    }
  });
  const smooth = new THREE.BufferGeometry();
  smooth.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  smooth.setIndex(indices);
  // Rises out of the sides without a crease, exactly as the nose beside it does
  const normals = roof.flatMap(([x, y], i) => {
    const [before, after] = [roof[Math.max(i - 1, 0)], roof[Math.min(i + 1, roof.length - 1)]];
    const out = y <= 3.2 ? new THREE.Vector3(Math.sign(x), 0, 0) : new THREE.Vector3(after[1] - before[1], before[0] - after[0], 0).normalize();
    return [...out, ...out];
  });
  smooth.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  if (color === shoulders) return paint(smooth, color);
  // Each strip is one colour, so the two meet in a clean line
  const g = paint(smooth, color);
  const edge = new THREE.Color(shoulders);
  const { position, color: colors } = g.attributes;
  for (let i = 0; i < position.count; i += 3) {
    const middle = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
    if (Math.abs(middle) > 1.05) for (let k = i; k < i + 3; k++) colors.setXYZ(k, edge.r, edge.g, edge.b);
  }
  return g;
}

/** Panels that hide the wheels and equipment, in the plain paint along the bottom of the car's side. */
function skirtGeometry(from: number, to: number) {
  return merge([-1, 1].map((side) => {
    const g = new THREE.PlaneGeometry(to - from, 0.42).rotateY((side * Math.PI) / 2).translate(side * 1.4, 0.79, (from + to) / 2);
    g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(8).fill(0.008), 2));
    return g;
  }));
}

/** Glass panels that carry the lounge windows up over the edge of the roof. */
function skylights() {
  return merge([-1, 1].flatMap((side) => Array.from({ length: 5 }, (_, i) =>
    block(0.05, 0.42, 2.44, 0, 0, 0, 0xffffff).rotateZ(side * 0.62).translate(side * 1.29, 3.44, (i - 2) * 2.578))));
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

/** The locomotive and its tender, facing -z. The first part is what the driver sees ahead from the cab. */
function engineGeometry(boiler = 0x1b1d1f) {
  const [black, dark, brass, red, steel] = [boiler, 0x2b2e31, 0xc79a45, 0xa92c22, 0x8b9094];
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
    block(0.8, 0.2, 0.05, 0, 1.5, -9.36, red), block(0.72, 0.13, 0.05, 0, 1.5, -9.375, brass),
    // Smokebox door with its hinges, handles and rim
    paint(new THREE.TorusGeometry(0.6, 0.03, 6, 32).translate(0, 2.06, -9.35), steel), ...[-0.2, 0.2].map((y) => block(0.62, 0.05, 0.05, -0.3, 2.06 + y, -9.37, dark)), tube(0.045, 0.56, -0.62, 2.06, -9.35, dark, 8),
    ...[0.5, 2.3].map((turn) => paint(new THREE.BoxGeometry(0.4, 0.035, 0.035).translate(0.12, 0, 0).rotateZ(turn).translate(0, 2.06, -9.48), steel)),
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
    paint(new THREE.TorusGeometry(r - 0.06, 0.07, 6, 28).rotateY(Math.PI / 2).translate(x, 0, 0), 0x5d6266), paint(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 12).rotateZ(Math.PI / 2).translate(x, 0, 0), 0x7c2a22),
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

/** Length of the rod from each cylinder to the driving wheels, and how high the cylinders are. */
const PISTON = { long: 2.9, y: 0.95 };
/** The rod that turns the wheels, from the crank to the block that slides behind the cylinder. */
const pistonGeometry = () => merge([
  block(0.08, 0.13, PISTON.long, 0, 0, -PISTON.long / 2, 0xc3c8cb), paint(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 12).rotateZ(Math.PI / 2), 0xc3c8cb),
  block(0.12, 0.24, 0.3, 0, 0, -PISTON.long, 0x7d8286), paint(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 8).rotateX(Math.PI / 2).translate(0, 0, -PISTON.long - 0.4), 0xdfe3e5),
]);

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

/** Moves a unit on the roof away from the ends of the straight part of the body. */
const onRoof = (z: number, reach: number, ahead: number, behind: number) => Math.min(Math.max(z, reach + 0.35 - ahead), behind - reach - 0.35);

function underframe(length: number, pantographs: number[], look: Look, [ahead, behind]: [number, number], [first, last]: [boolean, boolean]) {
  const { livery, roof, sleek } = look;
  const vintage = livery.vintage === true;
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
      block(2.3, high, long, 0, 0.96 - high / 2, z, color), ...[-1.155, 1.155].flatMap((x) => [block(0.02, high * 0.86, 0.03, x, 0.96 - high / 2, z - long * 0.44, 0x6a7077), block(0.02, 0.07, 0.05, x, 0.96 - high * 0.5, z + long * 0.42, 0xc9b23e)]),
      // Cooling slots and a hatch on each cabinet
      ...[-1.16, 1.16].flatMap((x) => [0.3, 0.45, 0.6].map((d) => block(0.02, 0.03, long * 0.7, x, 0.96 - high * d - 0.05, z, 0x15171a))),
    ]),
    ...[-0.75, 0.75].map((x) => paint(new THREE.CylinderGeometry(0.17, 0.17, 1.3, 10).rotateX(Math.PI / 2).translate(x, 0.72, bogie - 2.7), 0x5b6066)),
    // Rain gutters along the edge of the roof
    ...(sleek ? [] : [-1.41, 1.41].map((x) => block(0.05, 0.05, ahead + behind, x, 3.2, (behind - ahead) / 2, roof))),
    // Gangways between the cars, folded like bellows, and the couplers under them
    ...[[-1, first], [1, last]].flatMap(([end, outer]) => (outer ? [] : [
      paint(endGeometry().rotateY(end === 1 ? 0 : Math.PI).translate(0, 0, Number(end) * (end === 1 ? behind : ahead)), 0x34383d),
      ...[0.05, 0.13, 0.21].map((d) => block(1.24, 2.1, 0.05, 0, 2.12, Number(end) * ((end === 1 ? behind : ahead) + d), 0x24272b)),
      block(1.1, 1.98, 0.26, 0, 2.12, Number(end) * ((end === 1 ? behind : ahead) + 0.12), 0x141618), block(0.3, 0.26, 0.5, 0, 0.78, Number(end) * ((end === 1 ? behind : ahead) + 0.05), 0x2a2d31),
    ])),
    block(2.7, 0.1, ahead + behind - 0.1, 0, 0.98, (behind - ahead) / 2, 0x4b5055),
    ...(vintage
      // Rows of round ventilators instead of air conditioning
      ? Array.from({ length: 6 }, (_, i) => [-0.45, 0.45].map((x) => tube(0.17, 0.22, x, 3.82, -length / 2 + 3 + i * 2.8, 0x6b7173, 10))).flat()
      : sleek
        // Low covers in the colour of the roof, sloping at each end
        ? [3.4, -2.6].map((z) => onRoof(z, 1.7, ahead, behind)).flatMap((z) => [
          paint(new THREE.CylinderGeometry(0.72, 0.98, 0.2, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 2.45).translate(0, 3.8, z), roof),
          ...[-0.5, 0, 0.5].map((x) => block(0.2, 0.012, 1.7, x * 0.76, 3.902, z, 0x22262c)),
        ])
        : [3.4, -2.6].map((z) => onRoof(z, 1.7, ahead, behind)).flatMap((z) => [
        block(1.9, 0.3, 3.4, 0, 3.85, z, 0xb7bcc0), block(1.7, 0.08, 3.1, 0, 4.03, z, 0xc6cbce),
        // Two round fans on top, and slots along the sides
        ...[-0.8, 0.8].flatMap((d) => [tube(0.5, 0.03, 0, 4.08, z + d, 0x3a3f44, 18), tube(0.12, 0.05, 0, 4.09, z + d, 0xaab0b4, 8)]),
        ...[-0.955, 0.955].map((x) => block(0.01, 0.12, 2.8, x, 3.86, z, 0x5b6166)),
      ])),
    ...(look.exhaust ? [
      tube(0.12, 0.62, 0.6, 3.98, 5.4, 0x4a4d50, 12), tube(0.15, 0.05, 0.6, 4.27, 5.4, 0x2a2c2e, 12), block(1.1, 0.1, 1.3, -0.25, 3.79, 6.3, 0x6d7375),
      ...[-0.45, -0.15, 0.15, 0.45].map((d) => block(0.9, 0.012, 0.12, -0.25, 3.846, 6.3 + d, 0x1f2224)),
    ] : []),
    ...pantographs.flatMap((z) => [
      // Insulators, and the box beside them
      ...[-0.5, 0.5].flatMap((x) => [-0.6, 0.6].map((d) => tube(0.07, 0.26, x, 3.86, z + d, 0xd9d4c6, 8))), block(0.5, 0.2, 0.9, -0.7, 3.82, z + (z < 0 ? 1.7 : -1.7), 0x8b9196),
      block(1.2, 0.12, 1.5, 0, 4, z, 0x55595d), arm(z + 0.3, 0.75), arm(z + 0.25, -0.75),
      block(1.7, 0.05, 0.09, 0, 5.12, z, 0x3a3d40), block(1.7, 0.05, 0.09, 0, 5.12, z + 0.3, 0x3a3d40),
    ]),
  ]);
}

/** A plate below the front of a train with a flat face, with room for the coupler. */
const apronGeometry = () => merge([
  block(2.74, 0.2, 0.1, 0, 0.92, 0.12, 0x53595f), ...[-1, 1].flatMap((x) => [block(0.92, 0.4, 0.1, x * 0.9, 0.66, 0.12, 0x53595f), block(0.3, 0.05, 0.05, x * 0.9, 0.5, 0.06, 0x2a2d31)]),
]);
/** Coupler and snow guard at an outer end of the train, facing -z. */
const couplerGeometry = () => merge([
  block(0.28, 0.26, 0.5, 0, 0.72, -0.16, 0x2a2d31), block(0.34, 0.34, 0.16, 0, 0.72, -0.42, 0x3d4147),
  block(2.5, 0.34, 0.1, 0, 0.44, 0.18, 0x4a4f55), ...[-0.62, 0.62].map((x) => paint(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 6).rotateX(0.5).translate(x, 0.72, -0.06), 0x15171a)),
]);

function createParts(look: Look) {
  const { nose } = look;
  const side = (livery: Livery) => ({ map: carSide(livery), emissiveMap: carSide(livery, true) });
  const front = look.lounge ?? look.livery;
  const lamps = (look.headlamps ?? []).map(([x, y, r]) => paint(r
    ? new THREE.CylinderGeometry(r, r, 0.12, 16).rotateX(Math.PI / 2).translate(x, y, 0)
    : new THREE.BoxGeometry(0.42, 0.17, 0.05).translate(x, y, 0), 0xffffff));
  return {
    look,
    /** How much of the car is nose rather than body. */
    tip: nose?.length ?? look.dome ?? 0,
    side: side(look.livery), lounge: look.lounge && side(look.lounge),
    front: { map: carFront(front), emissiveMap: carFront(front, true) },
    /** The night train ends in a plain sleeping car. */
    back: look.lounge && { map: carFront(look.livery), emissiveMap: carFront(look.livery, true) },
    end: endGeometry(),
    face: look.dome ? domeGeometry(look.dome) : undefined,
    nose: nose && { shape: noseGeometry(nose, outline), skin: noseSkin(nose, look.livery, look.roof, outline), lamps: lampGeometry(nose, outline) },
    lamps: lamps.length ? merge(lamps) : undefined,
    tails: merge([-0.93, 0.93].map((x) => paint(new THREE.BoxGeometry(0.34, 0.16, 0.05).translate(x, 1.5, 0), 0xffffff))),
  };
}

/** The inside is lit by its own lamps, so it stands out at night and looks dim on a sunny day. */
function createMaterials(look: Look, parts: ReturnType<typeof createParts>) {
  const { nose } = parts;
  const shiny = (options: THREE.MeshStandardMaterialParameters) =>
    cityMaterial({ metalness: look.metal, roughness: 0.36, emissive: 0xffffff, emissiveIntensity: 0.9, ...options }, 0.6);
  const front = shiny(parts.front);
  return {
    painting: shiny(parts.side), lounge: parts.lounge && shiny(parts.lounge), front, back: parts.back ? shiny(parts.back) : front,
    skylight: cityMaterial({ color: 0x1a232c, roughness: 0.12, metalness: 0.2, emissive: 0xffc878, emissiveIntensity: 0.4 }, 0.2, 0.2),
    // The roof of a streamlined train is painted together with its nose
    roof: cityMaterial({ vertexColors: true, roughness: nose ? 0.36 : 0.5, metalness: look.metal * (nose ? 1 : 0.7), side: THREE.DoubleSide }, nose ? 0.6 : 0.3),
    shell: nose && cityMaterial({ map: nose.skin, metalness: look.metal, roughness: 0.36 }, 0.6),
  };
}

let common: ReturnType<typeof createCommon> | undefined;
/** What all trains share. */
const createCommon = () => ({
  equipment: cityMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.3 }, 0.5),
  inside: getKit().bright(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.62, 1),
  glass: cityMaterial({ color: 0x8fa3b0, roughness: 0.06, metalness: 0.9, transparent: true, opacity: 0.3, depthWrite: false }, 0.1, 0),
  headlamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.6, 3.8) }),
  tail: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.1) }),
  coupler: couplerGeometry(), apron: apronGeometry(), nextStop: createNextStop(),
});

/** What the screens inside show: the station, whether it is next, close or here, and the colour of the line. */
export interface StopNotice {
  when: "next" | "soon" | "here";
  kanji: string;
  name: string;
  last: boolean;
  color: string;
}

/** The picture on the screens over the doors, shared by all of them. */
function createNextStop() {
  const [width, height] = [640, 240];
  let shown = "";
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return {
    material: new THREE.MeshBasicMaterial({ map: texture, color: 0xd8d8d8 }),
    show({ when, kanji, name, last, color }: StopNotice) {
      const key = [when, kanji, last, color].join();
      if (key === shown) return;
      shown = key;
      ctx.fillStyle = "#f7f8f8";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#1a2230";
      ctx.fillRect(0, 0, width, 66);
      ctx.fillStyle = color;
      ctx.fillRect(0, 66, width, 9);
      const write = (words: string, x: number, y: number, size: number, ink: string, align: CanvasTextAlign) => {
        ctx.font = `bold ${size}px ${JP_FONT}`;
        ctx.fillStyle = ink;
        ctx.textAlign = align;
        ctx.fillText(words, x, y, width - 40);
      };
      const [japanese, english] = { next: ["次は", "Next"], soon: ["まもなく", "Arriving at"], here: ["ただいま", "Now at"] }[when];
      write(japanese, 22, 48, 40, "#fff", "left");
      write(last ? `${english} · 終点 Terminus` : english, width - 22, 46, 28, "#d5dbe2", "right");
      write(kanji, width / 2, 168, 86, "#12161c", "center");
      write(name, width / 2, 220, 38, "#3a424c", "center");
      texture.needsUpdate = true;
    },
  };
}

/** Changes the screens over the doors. */
export const showNextStop = (notice: StopNotice) => common?.nextStop.show(notice);

/** Which car someone watching from a seat rides in. */
const ridden = ({ cars }: Look) => Math.min(2, cars.length - 1);

/** Every shape in one car, made once and used by each train that has such a car. */
function createCar(look: Look, i: number) {
  const plan = look.cars[i];
  const [first, last] = [i === 0, i === look.cars.length - 1];
  const tip = look.nose?.length ?? look.dome ?? 0;
  const half = plan.length / 2 - 0.25;
  // The body stops short of the end of the car where there is a nose
  const [ahead, behind] = [first ? half - tip : half, last ? half - tip : half];
  const span = { half, ahead, behind };
  const sides = merge([-1, 1].map((side) => {
    const panel = new THREE.PlaneGeometry(ahead + behind, 2.2);
    // A nose takes the place of part of the side, rather than squashing it
    const { uv } = panel.attributes;
    const [from, to] = [(half - ahead) / (half * 2), 1 - (half - behind) / (half * 2)];
    for (let k = 0; k < uv.count; k++) uv.setX(k, side < 0 ? from + uv.getX(k) * (to - from) : 1 - to + uv.getX(k) * (to - from));
    return panel.rotateY((side * Math.PI) / 2).translate(side * 1.4, 2.1, (behind - ahead) / 2);
  }));
  const shape = sideOpenings(look.livery);
  const lounge = plan.side === "lounge";
  const rows = shape.doors.length < 3 && look.livery.windows !== "wide";
  const rider = i === ridden(look) ? riderIn(shape, span, rows) : undefined;
  const extras: Extras = { posters: [], screens: [] };
  const cabin = weld(cabinGeometry(shape, span, { seats: look.seats, rows, seed: i + 1, cab: first, vintage: look.livery.vintage === true, rider }, rider && extras));
  const { posters, screens, room } = extras;
  return {
    half, ahead, behind, sides, rider,
    roof: roofGeometry((ahead + behind) / 2, look.roof, look.shoulders).translate(0, 0, (behind - ahead) / 2),
    underframe: weld(underframe(plan.length, plan.pantographs ?? [], look, [ahead, behind], [first, last])),
    skirts: look.sleek ? skirtGeometry(-ahead, behind) : undefined,
    near: lounge ? undefined : {
      wall: wallGeometry(shape, span), glass: glassGeometry(shape, span),
      cabin, posters: posters.length ? merge(posters) : undefined, screens: screens.length ? merge(screens) : undefined,
      crowd: room && { room, shape: passengersGeometry(room), readers: readersIn(room) },
      doors: [-1, 1].flatMap((side) => {
        const leaves = [-1, 1].flatMap((way) => leafGeometry(shape, span, side, way) ?? []);
        return leaves.length ? [{ side, leaves, shut: { geometry: merge(leaves.map((l) => l.geometry)), panes: merge(leaves.map((l) => l.panes)) } }] : [];
      }),
    },
  };
}

const partsById = new Map<string, { parts: ReturnType<typeof createParts>; materials: ReturnType<typeof createMaterials>; cars: Map<number, ReturnType<typeof createCar>> }>();
function getParts(id: TrainId, paint?: PaintId) {
  const key = paint ?? id;
  if (!partsById.has(key)) {
    const parts = createParts(lookOf(id, paint));
    partsById.set(key, { parts, materials: createMaterials(parts.look, parts), cars: new Map() });
  }
  return partsById.get(key)!;
}

export class Train {
  root = new Shown();
  /** Turning parts of a steam engine. */
  private wheels: THREE.Mesh[] = [];
  private rods: THREE.Mesh[] = [];
  private pistons: THREE.Mesh[] = [];
  /** The part of an engine behind the driver's window, hidden when looking out of it. */
  private cabin?: THREE.Object3D;
  private smoke?: { cloud: Smoke; chimney: THREE.Vector3 };
  private cars: { group: THREE.Group; length: number; offset: number }[] = [];
  /** The doors along one side of a car: leaves that slide and the glass in them, and all of them as one while they are shut. */
  private doors: { side: number; leaves: { mesh: THREE.Mesh; slide: number }[]; shut: THREE.Mesh[] }[] = [];
  /** The side whose doors open, or last did. */
  private doorSide = -1;
  /** The car with a free seat to watch from, and where that seat is in it. */
  ride!: { car: THREE.Object3D; seat: Rider };
  /** Those who share that car. */
  private crowd?: { people: Passengers; material: PassengerMaterial; aboard: Aboard };
  /** Cars that show what is inside them up close. */
  private sides: THREE.LOD[] = [];
  /** How far open the doors are, from 0 to 1. */
  private ajar = 0;
  /** How the doors were last put in place. */
  private placed = { ajar: NaN, side: 0 };

  constructor(id: TrainId, paint?: PaintId) {
    const { parts, materials, cars } = getParts(id, paint);
    const { look, nose } = parts;
    const { painting, roof, shell, front, back, skylight } = materials;
    const { equipment, inside, glass, headlamp, tail, coupler, apron, nextStop } = (common ??= createCommon());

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
      this.cars.push({ group, length: plan.length, offset: offset + plan.length / 2 });
      offset += plan.length;
      this.root.add(group);
      if (plan.side === "engine") {
        const { ahead, behind } = engineGeometry(look.boiler);
        add(ahead, equipment);
        add(behind, equipment);
        this.cabin = group.children[1];
        const wheel = wheelGeometry(DRIVING.r);
        for (const z of DRIVING.axles) add(wheel, equipment, 0, DRIVING.r, z);
        this.wheels = group.children.slice(-3) as THREE.Mesh[];
        add(wheelGeometry(0.42), equipment, 0, 0.42, -7.9);
        add(wheelGeometry(0.5), equipment, 0, 0.5, 0.2);
        const [first, , rear] = DRIVING.axles;
        const rod = rodGeometry();
        for (const x of [-0.78, 0.78]) add(rod, equipment, x, DRIVING.r, (first + rear) / 2);
        this.rods = group.children.slice(-2) as THREE.Mesh[];
        const piston = pistonGeometry();
        for (const x of [-0.9, 0.9]) add(piston, equipment, x, DRIVING.r, DRIVING.axles[1]);
        this.pistons = group.children.slice(-2) as THREE.Mesh[];
        add(parts.lamps!, headlamp, 0, 0, -9.16);
        return;
      }
      const [first, last] = [i === 0, i === look.cars.length - 1];
      if (!cars.has(i)) cars.set(i, createCar(look, i));
      const { half, ahead, behind, sides, near: detail, underframe: below, roof: top, skirts, rider } = cars.get(i)!;
      if (rider) this.ride = { car: group, seat: rider };
      if (detail) {
        const near = new THREE.Group();
        const put = (geometry: THREE.BufferGeometry, material: THREE.Material, solid = true) => {
          const mesh = new THREE.Mesh(geometry, material);
          mesh.castShadow = mesh.receiveShadow = solid;
          near.add(mesh);
          return mesh;
        };
        put(detail.wall, painting);
        put(detail.cabin, inside, false);
        put(detail.glass, glass, false);
        if (detail.posters) put(detail.posters, getKit().board, false);
        if (detail.screens) put(detail.screens, nextStop.material, false);
        if (detail.crowd) {
          const { room, shape, readers } = detail.crowd;
          this.crowd = { people: new Passengers(room, readers, i + 7), material: new PassengerMaterial(inside.color, room.floor), aboard: new Aboard(shape) };
          this.showCrowd();
          // People step outside it, and the whole car is hidden far away in any case
          put(this.crowd!.aboard.shape, this.crowd!.material.material, false).frustumCulled = false;
        }
        for (const { side, leaves, shut } of detail.doors) this.doors.push({
          side, shut: [put(shut.geometry, painting), put(shut.panes, glass, false)],
          leaves: leaves.flatMap(({ geometry, panes, slide }) => [put(geometry, painting), put(panes, glass, false)].map((mesh) => {
            mesh.visible = false;
            return { mesh, slide };
          })),
        });
        // The painted sides are only for the distance
        const far = new THREE.Mesh(sides, painting);
        far.castShadow = far.receiveShadow = true;
        const lod = new THREE.LOD();
        lod.addLevel(near, 0);
        lod.addLevel(far, DETAIL);
        this.sides.push(lod);
        group.add(lod);
      } else {
        add(sides, materials.lounge!);
        add(skylights(), skylight);
      }
      add(top, roof);
      add(below, equipment);
      if (skirts) add(skirts, painting);
      for (const [end, there, paintwork, lit] of [[-1, first, front, headlamp], [1, last, back, tail]] as const) {
        if (!there) continue;
        const [z, turn] = [end < 0 ? -ahead : behind, end < 0 ? 0 : Math.PI];
        if (nose) {
          add(nose.shape, shell!, 0, 0, z, turn);
          add(nose.lamps, lit, 0, 0, z, turn);
        } else {
          add(parts.face ?? parts.end, paintwork, 0, 0, z, Math.PI - turn);
          add(end < 0 ? parts.lamps! : parts.tails, lit, 0, 0, end * (half + 0.02 - (look.lampBack ?? 0)));
          if (!look.livery.vintage && !look.dome) add(apron, equipment, 0, 0, end * half, turn);
        }
        // Tucked in under a nose that curves away
        if (!look.sleek) add(coupler, equipment, 0, 0, end * (half - (nose ? 0.42 : 0)), turn);
      }
    });
    const { engine } = FLEET[id];
    if (engine) {
      const cloud = engine === "steam" ? new Smoke(0xe9eaec, 0.62, 100) : new Smoke(0x55585c, 0.16, 30);
      this.smoke = { cloud, chimney: engine === "steam" ? new THREE.Vector3(0, 3.8, -8.35) : new THREE.Vector3(0.6, 4.3, 5.4) };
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
    for (const { levels } of this.sides) levels[1].distance = detail.simple ? SIMPLE_DETAIL : DETAIL;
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
      const piston = this.pistons[i];
      piston.position.y = rod.position.y;
      piston.position.z = DRIVING.axles[1] + Math.sin(angle) * DRIVING.crank;
      piston.rotation.x = Math.asin((PISTON.y - rod.position.y) / PISTON.long);
    });
  }

  /** Slides the doors on one side towards open or shut: -1 for the left of the train and 1 for the right. */
  setDoors(open: boolean, dt: number, side = -1) {
    if (open) this.doorSide = side;
    this.ajar = THREE.MathUtils.clamp(this.ajar + ((open ? 1 : -1) * dt) / DOOR_TIME, 0, 1);
    // Most of the time they are shut, or stay as open as they were
    if (this.ajar === this.placed.ajar && this.doorSide === this.placed.side) return;
    this.placed = { ajar: this.ajar, side: this.doorSide };
    const eased = THREE.MathUtils.smoothstep(this.ajar, 0, 1);
    for (const { side: here, leaves, shut } of this.doors) {
      const moving = this.ajar > 0 && here === this.doorSide;
      for (const mesh of shut) mesh.visible = !moving;
      for (const { mesh, slide } of leaves) {
        mesh.visible = moving;
        mesh.position.z = slide * eased;
      }
    }
  }

  /** Fills the car for a new trip, to a share of how busy it can get. */
  board(busy: number, seed: number) {
    this.crowd?.people.reset(busy, seed);
    this.showCrowd();
  }

  /** Lets the people on board move with the train, and get on and off. */
  carry(dt: number, motion: Omit<Motion, "open">) {
    if (!this.crowd) return;
    this.crowd.people.update(dt, { ...motion, open: this.ajar > 0.7 });
    this.showCrowd();
  }

  private showCrowd() {
    if (!this.crowd) return;
    const { people, material, aboard } = this.crowd;
    material.show(people);
    aboard.show(people);
  }

  setLeadingCarVisible(visible: boolean) {
    (this.cabin ?? this.cars[0].group).visible = visible;
  }
}
