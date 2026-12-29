import * as THREE from "three";
import { SIDE, type Door, type Pane } from "./carside.ts";
import { figureGeometry } from "./figures.ts";
import { block, merge, paint } from "./models.ts";
import { seeded } from "./service.ts";

/** Half the length of a car, and how far its straight sides reach towards each end. */
interface Span {
  half: number;
  ahead: number;
  behind: number;
}

interface Openings {
  windows: Pane[];
  doors: Door[];
}

const [TOP, BOTTOM] = [3.2, 1];
const [SKIN, LINING] = [1.4, 1.31];
const FLOOR = 1.04;
/** The side where passengers get on. */
const PLATFORM = -1;

// The picture of a side runs from left to right as seen from outside, so it is measured from the front on the left
// of the train and from the back on the right.
const across = (px: number, half: number) => (px / SIDE.width) * half * 2 - half;
const height = (py: number) => TOP - (py / SIDE.height) * (TOP - BOTTOM);

const range = (side: number, { ahead, behind }: Span) => (side < 0 ? [-ahead, behind] : [-behind, ahead]);

/** Stands a flat shape, drawn as seen from outside, on one side of the car. */
const stand = (g: THREE.BufferGeometry, side: number, x: number) => g.rotateY((side * Math.PI) / 2).translate(side * x, 0, 0);

const doorPane = ({ x, half }: Door): Pane => ({ x: x - half, y: SIDE.doorTop, w: half * 2, h: SIDE.doorBottom - SIDE.doorTop, r: 0 });

/** What is cut out of one side: windows, and either whole doorways or just the glass in the doors. */
function holes({ windows, doors }: Openings, side: number, span: Span) {
  const [from, to] = range(side, span);
  const fits = ({ x, w }: Pane) => across(x, span.half) > from + 0.08 && across(x + w, span.half) < to - 0.08;
  const doorways = side === PLATFORM ? doors.map(doorPane).filter(fits) : [];
  return { panes: [...windows.filter((p) => !p.curtain), ...(side === PLATFORM ? [] : doors.flatMap((d) => d.panes))].filter(fits), doorways };
}

function outline({ x, y, w, h, r }: Pane, half: number) {
  const [x0, x1, y0, y1] = [across(x, half), across(x + w, half), height(y + h), height(y)];
  const round = (r / SIDE.height) * (TOP - BOTTOM);
  const path = new THREE.Path();
  if (!round) return path.setFromPoints([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([a, b]) => new THREE.Vector2(a, b)));
  path.moveTo(x0 + round, y0).lineTo(x1 - round, y0).quadraticCurveTo(x1, y0, x1, y0 + round).lineTo(x1, y1 - round).quadraticCurveTo(x1, y1, x1 - round, y1);
  return path.lineTo(x0 + round, y1).quadraticCurveTo(x0, y1, x0, y1 - round).lineTo(x0, y0 + round).quadraticCurveTo(x0, y0, x0 + round, y0);
}

/** A flat sheet with holes in it, which shows its part of the picture of the side. */
function sheet(from: number, to: number, low: number, high: number, cuts: THREE.Path[], half: number) {
  const shape = new THREE.Shape([[from, low], [to, low], [to, high], [from, high]].map(([x, y]) => new THREE.Vector2(x, y)));
  shape.holes.push(...cuts);
  const g = new THREE.ShapeGeometry(shape, 4);
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, (position.getX(i) + half) / (half * 2), (position.getY(i) - BOTTOM) / (TOP - BOTTOM));
  return g;
}

/** Both painted sides of a car, with openings for its windows and for the doors next to the platform. */
export const wallGeometry = (shape: Openings, span: Span) => merge([-1, 1].map((side) => {
  const { panes, doorways } = holes(shape, side, span);
  const [from, to] = range(side, span);
  return stand(sheet(from, to, BOTTOM, TOP, [...panes, ...doorways].map((p) => outline(p, span.half)), span.half), side, SKIN);
}));

/** Panes set a little way into the windows. */
export const glassGeometry = (shape: Openings, span: Span) => merge([-1, 1].flatMap((side) => holes(shape, side, span).panes.map(({ x, y, w, h }) => {
  const [x0, x1, y0, y1] = [across(x, span.half), across(x + w, span.half), height(y + h), height(y)];
  return stand(new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate((x0 + x1) / 2, (y0 + y1) / 2, 0), side, SKIN - 0.03);
})));

/** Every door leaf on the platform side that slides the same way, and how far they slide. */
export function leafGeometry(shape: Openings, span: Span, way: number) {
  const [from, to] = range(PLATFORM, span);
  const { half } = span;
  const leaves = shape.doors.filter(({ x, half: h }) => across(x - h, half) > from + 0.08 && across(x + h, half) < to - 0.08)
    .flatMap((door) => door.leaves.filter((l) => Math.sign(l.slide) === way).map((leaf) => ({ leaf, panes: door.panes.filter((p) => p.x > leaf.from && p.x < leaf.to) })));
  if (!leaves.length) return undefined;
  const geometry = merge(leaves.flatMap(({ leaf, panes }) => [0, 1].map((back) => {
    const g = sheet(across(leaf.from, half), across(leaf.to, half), height(SIDE.doorBottom), height(SIDE.doorTop), panes.map((p) => outline(p, half)), half);
    if (back) {
      const { array } = g.index!;
      for (let i = 0; i < array.length; i += 3) [array[i], array[i + 1]] = [array[i + 1], array[i]];
      g.computeVertexNormals();
    }
    return stand(g, PLATFORM, SKIN - (back ? 0.065 : 0.04));
  })));
  const panes = merge(leaves.flatMap(({ panes: list }) => list.map(({ x, y, w, h }) => {
    const [x0, x1, y0, y1] = [across(x, half), across(x + w, half), height(y + h), height(y)];
    return stand(new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate((x0 + x1) / 2, (y0 + y1) / 2, 0), PLATFORM, SKIN - 0.05);
  })));
  return { geometry, panes, slide: (leaves[0].leaf.slide / SIDE.width) * half * 2 };
}

interface Fittings {
  seats: number;
  /** Rows that face forwards, rather than long benches with their backs to the windows. */
  rows: boolean;
  seed: number;
  /** The driver's compartment is behind a wall at the front. */
  cab: boolean;
  vintage: boolean;
}

/** Everything seen through the windows and doors: floor, seats, lamps and passengers. */
export function cabinGeometry(shape: Openings, span: Span, { seats, rows, seed, cab, vintage }: Fittings) {
  const random = seeded(seed * 97);
  const { half, ahead, behind } = span;
  const [front, back] = [-ahead + (cab ? Math.max(1.65 - (half - ahead), 0.05) : 0.12), behind - 0.12];
  const [middle, long] = [(front + back) / 2, back - front];
  const wood = vintage ? 0x7a4e2e : 0xe4dfd3;
  // The walls at the ends are panelled in wood on trains for longer trips
  const end = rows ? (vintage ? 0x7a4e2e : 0xa98a66) : wood;
  const parts: THREE.BufferGeometry[] = [
    block(LINING * 2, 0.02, long, 0, FLOOR - 0.01, middle, vintage ? 0x5a3f2a : 0x807a72), block(LINING * 2, 0.02, long, 0, 3.24, middle, vintage ? 0xd9ccb0 : 0xf2f1ec),
    block(LINING * 2, 2.2, 0.04, 0, 2.14, front, end), ...(cab ? [block(LINING * 2, 2.2, 0.02, 0, 2.14, front - 0.04, 0x3c444a)] : []), block(LINING * 2, 2.2, 0.04, 0, 2.14, back, end),
    ...[front + 0.03, back - 0.03].map((z) => block(0.8, 1.9, 0.02, 0, 2, z, vintage ? 0x5f3a20 : 0xaab2b6)),
  ];
  const rim = (p: Pane, side: number, color: number) => {
    const points = outline(p, half).getPoints(3);
    const g = new THREE.BufferGeometry();
    const positions = points.slice(1).flatMap((b, i) => {
      const a = points[i];
      return [a.x, a.y, 0, b.x, b.y, 0, b.x, b.y, -(SKIN - LINING), a.x, a.y, 0, b.x, b.y, -(SKIN - LINING), a.x, a.y, -(SKIN - LINING)];
    });
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    g.computeVertexNormals();
    return stand(paint(g, color), side, SKIN);
  };
  for (const side of [-1, 1]) {
    const { panes, doorways } = holes(shape, side, span);
    const [from, to] = side < 0 ? [front, back] : [-back, -front];
    const inside = [...panes, ...doorways].filter(({ x, w }) => across(x, half) > from + 0.02 && across(x + w, half) < to - 0.02);
    parts.push(stand(paint(sheet(from, to, BOTTOM, TOP, inside.map((p) => outline(p, half)), half), wood), side, LINING));
    parts.push(...panes.map((p) => rim(p, side, vintage ? 0x5f3a20 : 0x3b4147)), ...doorways.map((p) => rim(p, side, 0x8f979c)));
  }

  /** Where each doorway is along the car. The doors on the two sides face each other. */
  const doorways = shape.doors.map(({ x, half: h }) => ({ z: across(x, half), reach: (h / SIDE.width) * half * 2 })).filter(({ z, reach }) => z - reach > front && z + reach < back);
  for (const { z, reach } of doorways) {
    parts.push(...[-1, 1].map((x) => block(0.3, 0.012, reach * 2, x * 1.16, FLOOR + 0.008, z, 0xd2b23c)));
    if (vintage) continue;
    for (const x of [-1, 1]) for (const d of [-1, 1]) parts.push(block(0.035, 2.1, 0.035, x * 0.95, 2.1, z + d * (reach + 0.12), 0xd5dadd));
    // Screens above the doors
    parts.push(...[-1, 1].map((x) => block(0.03, 0.2, 0.5, x * (LINING - 0.02), 3.05, z, 0x7fc4e8)));
  }
  const stops = [front, ...doorways.flatMap(({ z, reach }) => [z - reach, z + reach]), back];
  const bays = stops.filter((_, i) => i % 2 === 0).map((from, i) => [from + 0.25, stops[i * 2 + 1] - 0.25]).filter(([a, b]) => b - a > 0.8);
  const passenger = (sitting: boolean, x: number, z: number, turn: number) => parts.push(figureGeometry(random, sitting).rotateY(turn).translate(x, FLOOR, z));
  const cloth = new THREE.Color(seats);
  for (const [from, to] of bays) {
    if (rows) {
      const count = Math.floor((to - from) / 0.98);
      const start = (from + to - count * 0.98) / 2;
      for (let i = 0; i < count; i++) for (const x of [-0.82, 0.82]) {
        const z = start + (i + 0.62) * 0.98;
        parts.push(block(0.9, 0.12, 0.48, x, FLOOR + 0.4, z, seats), block(0.9, 0.78, 0.12, x, FLOOR + 0.8, z + 0.28, cloth.clone().multiplyScalar(0.82).getHex()), block(0.8, 0.14, 0.13, x, FLOOR + 1.16, z + 0.28, 0xefece2), block(0.7, 0.36, 0.3, x, FLOOR + 0.18, z, 0x4b4f54));
        for (const d of [-0.22, 0.22]) if (random() < 0.42) passenger(true, x + d, z + 0.08, 0);
      }
      continue;
    }
    for (const side of [-1, 1]) {
      const [z, length] = [(from + to) / 2, to - from];
      parts.push(
        block(0.5, 0.13, length, side * 1.05, FLOOR + 0.4, z, seats), block(0.12, 0.5, length, side * 1.25, FLOOR + 0.72, z, cloth.clone().multiplyScalar(0.85).getHex()), block(0.4, 0.3, length, side * 1.08, FLOOR + 0.17, z, 0x565b60),
        block(0.03, 0.03, length, side * 0.86, FLOOR + 1.98, z, 0xd5dadd), block(0.34, 0.03, length, side * 1.12, FLOOR + 1.93, z, 0xb9c0c4),
      );
      for (const end of [from, to]) parts.push(block(0.5, 0.8, 0.03, side * 1.05, FLOOR + 0.75, end, 0xc9d3d8));
      const places = Math.floor(length / 0.47);
      for (let i = 0; i < places; i++) if (random() < 0.5) passenger(true, side * 1.08, from + ((i + 0.5) * length) / places, side * (Math.PI / 2));
      // Straps to hold, and advertisements above the windows
      for (let d = 0.25; d < length; d += 0.42) parts.push(block(0.012, 0.2, 0.025, side * 0.86, FLOOR + 1.87, from + d, 0xb7bcc0), block(0.015, 0.1, 0.09, side * 0.86, FLOOR + 1.72, from + d, 0xf5f3ea));
      for (let d = 0.4; d < length - 0.3; d += 0.62) parts.push(block(0.01, 0.2, 0.54, side * (LINING - 0.015), 3.05, from + d, [0xe8b84a, 0x4a90c8, 0xd9604f, 0x6fae6a, 0xf0ede4][Math.floor(random() * 5)]));
    }
  }
  if (!rows) {
    for (const { z, reach } of doorways) for (const x of [-0.55, 0.5]) if (random() < 0.6) passenger(false, x, z + (random() - 0.5) * reach * 1.6, random() < 0.7 ? Math.PI / 2 : random() * 6);
    for (let z = front + 1.6; z < back - 1; z += 2.5) {
      if (random() < 0.4) passenger(false, random() < 0.5 ? -0.42 : 0.42, z, random() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
      parts.push(block(1.1, 0.34, 0.012, 0, 2.98, z + 0.6, [0xf2efe4, 0xe06a52, 0x5d9ed1, 0xf0c24e][Math.floor(random() * 4)]));
    }
  }

  // Darker towards the floor and under the seats, which stands in for shadows
  const all = merge(parts);
  const { position, color } = all.attributes;
  for (let i = 0; i < position.count; i++) {
    const shade = 0.46 + 0.46 * THREE.MathUtils.smoothstep(position.getY(i), FLOOR, 2.9);
    color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade * 0.98, color.getZ(i) * shade * 0.92);
  }
  const lamps = merge(vintage
    ? Array.from({ length: 5 }, (_, i) => paint(new THREE.SphereGeometry(0.13, 10, 6).translate(0, 3.12, front + ((i + 0.5) * long) / 5), 0xffd38a))
    : [-0.45, 0.45].map((x) => block(0.16, 0.03, long - 0.6, x, 3.21, middle, 0xffffff)));
  const { color: light } = lamps.attributes;
  for (let i = 0; i < light.count; i++) light.setXYZ(i, light.getX(i) * 2.4, light.getY(i) * 2.3, light.getZ(i) * 2.1);
  return merge([all, lamps]);
}
