import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { SIDE, type Door, type Pane } from "./carside.ts";
import { figureGeometry } from "./figures.ts";
import { getKit } from "./kit.ts";
import { block, merge, paint } from "./models.ts";
import type { Place, Room } from "./passengers.ts";
import { seeded } from "./service.ts";

/** Half the length of a car, and how far its straight sides reach towards each end. */
interface Span {
  half: number;
  ahead: number;
  behind: number;
}

/** Where someone riding in a car has their eyes, and what they look towards. */
export interface Rider {
  eye: THREE.Vector3;
  target: THREE.Vector3;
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
  /** Keeps a seat free to look out from, with everything around it drawn in more detail. The people here are left out, as they move. */
  rider?: Rider;
}

/** Things with pictures on them, and room for people, in the car that can be ridden in. */
export interface Extras {
  posters: THREE.BufferGeometry[];
  screens: THREE.BufferGeometry[];
  room?: Room;
}

/** Metres between rows of seats, and how far ahead of a passenger the best window is. */
const [ROW, AHEAD] = [0.98, 0.85];

/** Where the room for passengers begins and ends, its doorways, and the stretches of seats between them. */
function plan(shape: Openings, { half, ahead, behind }: Span, cab: boolean) {
  const [front, back] = [-ahead + (cab ? Math.max(1.65 - (half - ahead), 0.05) : 0.12), behind - 0.12];
  /** Where each doorway is along the car. The doors on the two sides face each other. */
  const doorways = shape.doors.map(({ x, half: h }) => ({ z: across(x, half), reach: (h / SIDE.width) * half * 2 })).filter(({ z, reach }) => z - reach > front && z + reach < back);
  const stops = [front, ...doorways.flatMap(({ z, reach }) => [z - reach, z + reach]), back];
  const bays = stops.filter((_, i) => i % 2 === 0).map((from, i) => [from + 0.25, stops[i * 2 + 1] - 0.25]).filter(([a, b]) => b - a > 0.8);
  return { front, back, doorways, bays };
}

/** Picks a good seat in a car: by a window in a row, or at the end of a bench, looking across to the other side. */
export function riderIn(shape: Openings, span: Span, rows: boolean): Rider {
  const { bays } = plan(shape, span, false);
  const [from, to] = bays[Math.floor(bays.length / 2)];
  if (rows) {
    const count = Math.floor((to - from) / ROW);
    const start = (from + to - count * ROW) / 2 + 0.68 * ROW;
    // The best row has the middle of a window a little way ahead, which leaning helps with
    const windows = holes(shape, 1, span).panes.map(({ x, w }) => -across(x + w / 2, span.half));
    const seats = Array.from({ length: count }, (_, i) => start + i * ROW).slice(Math.floor(count * 0.4), -1)
      .map((z) => ({ z, lean: windows.map((w) => w + AHEAD - z).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a), 9) }));
    const best = seats.reduce((a, b) => (Math.abs(b.lean) < Math.abs(a.lean) - 0.05 ? b : a));
    const z = best.z + THREE.MathUtils.clamp(best.lean, -0.2, 0.2);
    return { eye: new THREE.Vector3(0.7, FLOOR + 1.38, z), target: new THREE.Vector3(1.1, FLOOR + 1.16, z - 2.4) };
  }
  const z = to - 0.3;
  return { eye: new THREE.Vector3(-0.98, FLOOR + 1.27, z), target: new THREE.Vector3(1.1, FLOOR + 1.1, z - 2.3) };
}

/** A soft block with rounded edges. */
function cushion(w: number, h: number, d: number, x: number, y: number, z: number, color: number) {
  return paint(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.35).translate(x, y, z), color);
}

/** Everything seen through the windows and doors: floor, seats, lamps and passengers. */
export function cabinGeometry(shape: Openings, span: Span, { seats, rows, seed, cab, vintage, rider }: Fittings, extras?: Extras) {
  const random = seeded(seed * 97);
  const { half } = span;
  const { front, back, doorways, bays } = plan(shape, span, cab);
  const [middle, long] = [(front + back) / 2, back - front];
  /** One of the city's advertisements, twice as wide as it is high. */
  const poster = (high: number, turn: number, x: number, y: number, z: number) => {
    const { boards } = getKit();
    extras?.posters.push(boards[Math.floor(random() * boards.length)].clone().scale(high / 4.5, high / 4.5, 1).rotateY(turn).translate(x, y, z));
  };
  const screen = (turn: number, x: number, y: number, z: number) => extras?.screens.push(new THREE.PlaneGeometry(0.6, 0.225).rotateY(turn).translate(x, y, z));
  const wood = vintage ? 0x7a4e2e : 0xe4dfd3;
  // The walls at the ends are panelled in wood on trains for longer trips
  const end = rows ? (vintage ? 0x7a4e2e : 0xa98a66) : wood;
  const parts: THREE.BufferGeometry[] = [
    block(LINING * 2, 0.02, long, 0, FLOOR - 0.01, middle, vintage ? 0x5a3f2a : 0x807a72), block(LINING * 2, 0.02, long, 0, 3.24, middle, vintage ? 0xd9ccb0 : 0xf2f1ec),
    block(LINING * 2, 2.2, 0.04, 0, 2.14, front, end), ...(cab ? [block(LINING * 2, 2.2, 0.02, 0, 2.14, front - 0.04, 0x3c444a)] : []), block(LINING * 2, 2.2, 0.04, 0, 2.14, back, end),
    // Trim where the walls meet the ceiling
    ...[-1, 1].map((x) => block(0.07, 0.08, long, x * (LINING - 0.01), 3.21, middle, vintage ? 0x5f3a20 : 0xdedcd4)),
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
    const { panes, doorways: open } = holes(shape, side, span);
    const [from, to] = side < 0 ? [front, back] : [-back, -front];
    const inside = [...panes, ...open].filter(({ x, w }) => across(x, half) > from + 0.02 && across(x + w, half) < to - 0.02);
    parts.push(stand(paint(sheet(from, to, BOTTOM, TOP, inside.map((p) => outline(p, half)), half), wood), side, LINING));
    parts.push(...panes.map((p) => rim(p, side, vintage ? 0x5f3a20 : 0x3b4147)), ...open.map((p) => rim(p, side, 0x8f979c)));
  }

  for (const { z, reach } of doorways) {
    parts.push(...[-1, 1].map((x) => block(0.3, 0.012, reach * 2, x * 1.16, FLOOR + 0.008, z, 0xd2b23c)));
    if (vintage) continue;
    for (const x of [-1, 1]) for (const d of [-1, 1]) parts.push(block(0.035, 2.1, 0.035, x * 0.95, 2.1, z + d * (reach + 0.12), 0xd5dadd));
    // Screens above the doors
    parts.push(...[-1, 1].map((x) => (rider ? block(0.05, 0.255, 0.64, x * (LINING - 0.02), 3.035, z, 0x23272b) : block(0.03, 0.2, 0.5, x * (LINING - 0.02), 3.05, z, 0x7fc4e8))));
    for (const x of [-1, 1]) screen(-x * (Math.PI / 2), x * (LINING - 0.05), 3.035, z);
  }
  const places: Place[] = [];
  const straps: Room["straps"] = [];
  /** Someone sits or stands here, if `chance` allows. Where people move about, it is only a place they could be. */
  const passenger = (chance: number, sitting: boolean, x: number, z: number, turn: number) => {
    if (!rider) {
      if (random() < chance) parts.push(figureGeometry(random, sitting).rotateY(turn).translate(x, FLOOR, z));
      return;
    }
    // Nobody sits in the free seat or stands right in front of it
    if (Math.hypot(x - rider.eye.x, z - rider.eye.z) >= (!sitting ? 2.4 : rows ? 0.6 : 1.3)) places.push({ x, z, turn, sitting });
  };
  const cloth = new THREE.Color(seats);
  for (const [from, to] of bays) {
    if (rows) {
      const count = Math.floor((to - from) / ROW);
      const start = (from + to - count * ROW) / 2;
      for (let i = 0; i < count; i++) for (const x of [-0.82, 0.82]) {
        const z = start + (i + 0.62) * ROW;
        const dark = cloth.clone().multiplyScalar(0.82).getHex();
        parts.push(block(0.9, 0.12, 0.48, x, FLOOR + 0.4, z, seats), block(0.7, 0.36, 0.3, x, FLOOR + 0.18, z, 0x4b4f54));
        if (!rider) parts.push(block(0.9, 0.78, 0.12, x, FLOOR + 0.8, z + 0.28, dark), block(0.8, 0.14, 0.13, x, FLOOR + 1.16, z + 0.28, 0xefece2));
        else {
          // Two separate seats with linen on the headrests, folding tables and pockets
          for (const d of [-0.225, 0.225]) {
            parts.push(
              cushion(0.42, 0.8, 0.12, x + d, FLOOR + 0.8, z + 0.28, dark), cushion(0.34, 0.2, 0.135, x + d, FLOOR + 1.12, z + 0.28, 0xe9e5d9),
              block(0.34, 0.23, 0.014, x + d, FLOOR + 0.84, z + 0.348, vintage ? 0x6b452a : 0x9a9c9c), block(0.05, 0.03, 0.012, x + d, FLOOR + 0.975, z + 0.35, 0x3a3e42),
              block(0.34, 0.2, 0.02, x + d, FLOOR + 0.56, z + 0.35, cloth.clone().multiplyScalar(0.55).getHex()),
            );
          }
          for (const d of [-0.46, 0, 0.46]) parts.push(block(0.045, 0.045, 0.42, x + d, FLOOR + 0.63, z + 0.04, vintage ? 0x6b452a : 0x3a3e42), block(0.035, 0.2, 0.05, x + d, FLOOR + 0.52, z + 0.16, 0x4b4f54));
        }
        for (const d of [-0.22, 0.22]) passenger(0.42, true, x + d, z + 0.08, 0);
      }
      // Racks along both sides, with a few bags on them
      if (rider) for (const side of [-1, 1]) {
        const [z, length] = [(from + to) / 2, to - from];
        parts.push(block(0.4, 0.015, length, side * 1.1, FLOOR + 1.84, z, 0xaab0b4), block(0.03, 0.05, length, side * 0.9, FLOOR + 1.86, z, vintage ? 0xb98d4a : 0xd5dadd));
        for (let d = 0.6; d < length - 0.5; d += 0.9) if (random() < 0.4) {
          const bag = [0x6b3f2a, 0x2f3d55, 0x8a2f2f, 0x4c5a45, 0xb79a6a][Math.floor(random() * 5)];
          parts.push(cushion(0.28, 0.2 + random() * 0.06, 0.4 + random() * 0.15, side * 1.12, FLOOR + 1.97, from + d, bag));
        }
      }
      continue;
    }
    for (const side of [-1, 1]) {
      const [z, length] = [(from + to) / 2, to - from];
      parts.push(
        block(0.5, 0.13, length, side * 1.05, FLOOR + 0.4, z, seats), block(0.12, 0.5, length, side * 1.25, FLOOR + 0.72, z, cloth.clone().multiplyScalar(0.85).getHex()), block(0.4, 0.3, length, side * 1.08, FLOOR + 0.17, z, 0x565b60),
        block(0.03, 0.03, length, side * 0.86, FLOOR + 1.98, z, 0xd5dadd), ...(rider ? [] : [block(0.34, 0.03, length, side * 1.12, FLOOR + 1.93, z, 0xb9c0c4)]),
      );
      for (const end of [from, to]) parts.push(block(0.5, 0.8, 0.03, side * 1.05, FLOOR + 0.75, end, 0xc9d3d8));
      const places = Math.floor(length / 0.47);
      for (let i = 0; i < places; i++) passenger(0.5, true, side * 1.08, from + ((i + 0.5) * length) / places, side * (Math.PI / 2));
      // Straps to hold, and advertisements above the windows
      for (let d = 0.25; d < length; d += 0.42) {
        if (rider) straps.push([side * 0.86, FLOOR + 1.97, from + d]);
        else parts.push(block(0.012, 0.2, 0.025, side * 0.86, FLOOR + 1.87, from + d, 0xb7bcc0), block(0.015, 0.1, 0.09, side * 0.86, FLOOR + 1.72, from + d, 0xf5f3ea));
      }
      // Seams between the places on the bench
      if (rider) for (let i = 1; i < places; i++) parts.push(block(0.5, 0.006, 0.012, side * 1.05, FLOOR + 0.466, from + (i * length) / places, cloth.clone().multiplyScalar(0.5).getHex()), block(0.006, 0.48, 0.012, side * 1.189, FLOOR + 0.72, from + (i * length) / places, cloth.clone().multiplyScalar(0.45).getHex()));
      for (let d = 0.4; d < length - 0.3; d += 0.62) if (rider) poster(0.24, -side * (Math.PI / 2), side * (LINING - 0.02), 3.03, from + d);
      else parts.push(block(0.01, 0.2, 0.54, side * (LINING - 0.015), 3.05, from + d, [0xe8b84a, 0x4a90c8, 0xd9604f, 0x6fae6a, 0xf0ede4][Math.floor(random() * 5)]));
    }
  }
  if (!rows) {
    for (const { z, reach } of doorways) for (const x of [-0.55, 0.5]) {
      // Beside the doorway next to the platform, so there is room to get in and out
      const along = rider && x < 0 ? (random() < 0.5 ? -1 : 1) * reach * 0.95 : (random() - 0.5) * reach * 1.6;
      passenger(0.6, false, x, z + along, random() < 0.7 ? Math.PI / 2 : random() * 6);
    }
    for (let z = front + 1.6; z < back - 1; z += 2.5) {
      passenger(0.4, false, random() < 0.5 ? -0.42 : 0.42, z, random() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
      if (rider) {
        parts.push(block(1.3, 0.33, 0.008, 0, 2.98, z + 0.6, 0xf2efe4), block(1.32, 0.02, 0.03, 0, 3.15, z + 0.6, 0xaab0b4), ...[-0.5, 0.5].map((x) => block(0.012, 0.08, 0.012, x, 3.19, z + 0.6, 0xaab0b4)));
        for (const x of [-0.32, 0.32]) for (const face of [0, 1]) poster(0.31, face * Math.PI, x, 2.98, z + 0.6 + (face ? -0.006 : 0.006));
        continue;
      }
      parts.push(block(1.1, 0.34, 0.012, 0, 2.98, z + 0.6, [0xf2efe4, 0xe06a52, 0x5d9ed1, 0xf0c24e][Math.floor(random() * 4)]));
    }
  }

  // Trains with rows of seats have a screen over the door at each end instead
  if (rows && !vintage && rider) {
    for (const [z, turn] of [[front + 0.06, 0], [back - 0.06, Math.PI]]) {
      parts.push(block(0.66, 0.27, 0.05, 0, 3.07, z - (turn ? -0.02 : 0.02), 0x23272b));
      screen(turn, 0, 3.07, z + (turn ? -0.012 : 0.012));
    }
  }

  if (extras) extras.room = { places, doors: doorways.map(({ z }) => z), floor: FLOOR, rows, straps, focus: rider ? rider.eye.z - 2.4 : middle };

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
