import * as THREE from "three";
import { figureGeometry } from "./figures.ts";
import { PACKED, USUAL, waiting } from "./hours.ts";
import { STAIRS, buildIsland } from "./island.ts";
import { size } from "./layout.ts";
import { LINE_COLORS } from "./map.ts";
import { block, cityMaterial, merge, paint } from "./models.ts";
import { Crowd, catGeometry } from "./people.ts";
import { Gates, buildQueueMarks } from "./platform.ts";
import { seeded } from "./service.ts";
import type { Site } from "./site.ts";
import { canvasTexture, departureBoard, grainTexture, stationSign, stopMarker, vendingMachine } from "./textures.ts";
import { ISLAND_OFFSET, PLATFORM_BACK, PLATFORM_FRONT, TURNED, type Place } from "./track.ts";

/** Passengers usually waiting at a city platform and at a quieter one, and how many get off each train at the busiest times. */
const [BUSY, QUIET, LEAVING] = [48, 18, 42];
/** Metres walked each second, and how long boarding takes. */
const [PACE, BOARDING] = [1.5, 8];
/** Where passengers step between the platform doors, and where they are out of sight in the train. */
const [EDGE, ABOARD] = [-1.95, -0.95];
/** Busy districts whose platforms have screen doors. */
const GATED: Place[] = ["neon", "tower", "brick", "skyline", "scramble", "estate", "robot"];

interface StationLook {
  shape: "flat" | "gable" | "arch" | "butterfly";
  roof: number;
  /** Second colour of the pattern on the roof. */
  trim?: number;
  pattern?: "tiles" | "stripes" | "thatch" | "glass";
  /** Post, then its foot. */
  posts: [number, number];
  wall?: number;
}

/** Each district has a station to match. */
const STATION_LOOKS: Record<Place, StationLook> = {
  neon: { shape: "butterfly", roof: 0x3b4152, posts: [0x2c3140, 0xff3d9a] },
  canal: { shape: "gable", roof: 0x4a5159, trim: 0x343a41, pattern: "tiles", posts: [0x6b4630, 0x4a3022] },
  tower: { shape: "arch", roof: 0x9fc4d6, trim: 0xe4edf0, pattern: "glass", posts: [0xe8ecee, 0x3f7fa6] },
  blossom: { shape: "gable", roof: 0x7a5148, trim: 0x63403a, pattern: "tiles", posts: [0xf3e9e2, 0xd98aa2] },
  estate: { shape: "butterfly", roof: 0xc9cbc4, posts: [0xd8d9d3, 0x4a8f6a] },
  brick: { shape: "gable", roof: 0x5f9486, trim: 0x4f8175, pattern: "tiles", posts: [0x2f4a44, 0x8f3f2c], wall: 0xb0654c },
  park: { shape: "arch", roof: 0xf4efe4, trim: 0xe2574a, pattern: "stripes", posts: [0xf4efe4, 0x3f9fc4] },
  skyline: { shape: "arch", roof: 0xc4d3dc, trim: 0x8ea3b0, pattern: "glass", posts: [0xc9d0d5, 0x5b666e] },
  hillside: { shape: "gable", roof: 0x4f7a5c, trim: 0x416a4d, pattern: "tiles", posts: [0xf2ead6, 0x3f6a4e] },
  resort: { shape: "flat", roof: 0xf6f8f5, trim: 0x35b0b8, pattern: "stripes", posts: [0xf6f8f5, 0x35b0b8] },
  harbour: { shape: "gable", roof: 0x3f7ab0, trim: 0x35699a, pattern: "tiles", posts: [0xd9dcd8, 0x2f5f8c] },
  pines: { shape: "gable", roof: 0x7c6f5e, trim: 0x675b4c, pattern: "tiles", posts: [0x7a5c42, 0xc2412c] },
  flowers: { shape: "gable", roof: 0xc2473a, trim: 0xa83a30, pattern: "tiles", posts: [0xfaf8f2, 0x3f78b8] },
  thatch: { shape: "gable", roof: 0x9a8255, trim: 0x7d683f, pattern: "thatch", posts: [0x5a4230, 0x46331f] },
  maples: { shape: "gable", roof: 0x5a3d2e, trim: 0x452d21, pattern: "tiles", posts: [0x7a4a34, 0xb23a24] },
  spa: { shape: "gable", roof: 0x3e4650, trim: 0x2f363e, pattern: "tiles", posts: [0x5a3a28, 0xb8432f] },
  scramble: { shape: "flat", roof: 0xf2f4f5, trim: 0xe0a53a, pattern: "glass", posts: [0xf2f4f5, 0xe0a53a] },
  castle: { shape: "gable", roof: 0x4d5a63, trim: 0x3d4850, pattern: "tiles", posts: [0xf6f3ea, 0x2f3a44], wall: 0xf3efe4 },
  temple: { shape: "gable", roof: 0x3f4a4c, trim: 0x303a3c, pattern: "tiles", posts: [0xc23f28, 0x7a2418] },
  robot: { shape: "butterfly", roof: 0x2f6fc0, posts: [0xe9edf2, 0xf0c02e] },
  foxes: { shape: "gable", roof: 0x3f4a46, trim: 0x303a36, pattern: "tiles", posts: [0xd2452a, 0x23262b] },
  bamboo: { shape: "gable", roof: 0x5f7046, trim: 0x4e5e39, pattern: "thatch", posts: [0x8a9a55, 0x6b7a42] },
};

/** Outlines of the platform roofs, from the edge by the track to the back. */
const ROOF_SHAPES: Record<StationLook["shape"], [number, number][]> = {
  flat: [[2.2, 4.62], [7.5, 4.95]],
  gable: [[1.95, 4.5], [4.85, 5.85], [7.75, 4.5]],
  arch: Array.from({ length: 11 }, (_, i) => [1.95 + i * 0.58, 4.5 + 1.45 * Math.sin((Math.PI * i) / 10)]),
  butterfly: [[1.95, 5.3], [4.85, 4.66], [7.7, 5.5]],
};

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

/** Roof, posts and back wall for the station in one district. */
function createStationLook(site: Site, { shape, roof, trim, pattern, posts: [post, foot], wall }: StationLook) {
  const map = trim === undefined ? undefined : canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = hex(roof);
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = hex(trim);
    if (pattern === "stripes") ctx.fillRect(0, 0, 256, 128);
    if (pattern === "tiles") {
      for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 0, 6, 256);
      for (let y = 0; y < 256; y += 16) ctx.fillRect(0, y, 256, 3);
    }
    if (pattern === "thatch") {
      for (let i = 0; i < 900; i++) {
        ctx.globalAlpha = 0.25 + (i % 5) * 0.12;
        ctx.fillRect((i * 97) % 256, (i * 53) % 256, 26 + (i % 7) * 5, 1.6);
      }
      ctx.globalAlpha = 1;
    }
    if (pattern === "glass") {
      for (let x = 0; x < 256; x += 64) ctx.fillRect(x, 0, 7, 256);
      for (let y = 0; y < 256; y += 64) ctx.fillRect(0, y, 256, 7);
    }
  });
  const canopy = cityMaterial({
    color: map ? 0xffffff : roof, emissive: 0xffe3b8, ...(map && { map, emissiveMap: map }), metalness: pattern === "glass" ? 0.3 : 0.1, roughness: pattern === "glass" ? 0.25 : 0.7, side: THREE.DoubleSide,
  });
  canopy.userData.castShadow = true;
  site.kit.glowing(canopy, 0.01, 0.07);
  const top = ROOF_SHAPES[shape];
  const { concreteMap } = site.kit;
  const back = wall === undefined ? undefined : cityMaterial({ map: concreteMap, emissive: 0xffe3b8, emissiveMap: concreteMap, color: wall, side: THREE.DoubleSide });
  if (back) site.kit.glowing(back, 0.02, 0.1);
  return {
    canopy, wall: back,
    /** Up one side and back down the other, so the roof has some thickness. */
    profile: [...top, ...[...top].reverse().map(([x, y]) => [x, y - 0.12] as [number, number]), top[0]],
    column: merge([
      block(0.2, 3.4, 0.2, 0, 1.7, 0, post), block(4.6, 0.16, 0.14, 0, 3.32, 0, post), block(0.24, 1, 0.24, 0, 0.5, 0, foot),
      ...(shape === "flat" ? [] : [block(0.12, shape === "butterfly" ? 0.3 : 1.3, 0.12, 0, shape === "butterfly" ? 3.5 : 4, 0, post)]),
    ]),
  };
}

export type StationStyle = ReturnType<typeof createStationLook>;
const stationLooks = new Map<Place, StationStyle>();
function lookOf(site: Site, place: Place) {
  if (!stationLooks.has(place)) stationLooks.set(place, createStationLook(site, STATION_LOOKS[place]));
  return stationLooks.get(place)!;
}

/** Shapes that are thin but worth seeing from far away. */
function farSeen(geometry: THREE.BufferGeometry) {
  geometry.userData.reach = Infinity;
  return geometry;
}

function createStationKit(site: Site) {
  const { glowing, bright, wettable, concreteMap } = site.kit;
  const platform = cityMaterial({
    map: grainTexture("#aaa59c", ["#9d988f", "#b7b2a9", "#a5a097"], 7000, 1.6, (ctx) => {
      ctx.fillStyle = "rgba(70,65,58,0.35)";
      for (let i = 0; i < 512; i += 128) {
        ctx.fillRect(i, 0, 2, 512);
        ctx.fillRect(0, i, 512, 2);
      }
    }), emissive: 0xffe3b8, side: THREE.DoubleSide,
  }, 1, 0.12, 0.5);
  platform.emissiveMap = platform.map;
  glowing(platform, 0.02, 0.2);
  wettable(platform, 0.75, 0.42, 0.85);
  const wall = cityMaterial({ map: concreteMap, emissive: 0xffe3b8, emissiveMap: concreteMap, color: 0xe9e4d8, side: THREE.DoubleSide });
  glowing(wall, 0.02, 0.13);
  const tactile = cityMaterial({
    map: grainTexture("#e2b62c", ["#f5cf4e"], 1, 1, (ctx) => {
      ctx.fillStyle = "#f8d765";
      for (let y = 20; y < 512; y += 42) for (let x = 20; x < 512; x += 42) {
        ctx.beginPath();
        ctx.arc(x, y, 13, 0, 7);
        ctx.fill();
      }
    }), emissive: 0x6b5010, side: THREE.DoubleSide,
  }, 1, 0.12, 0.4);
  glowing(tactile, 0.05, 0.7);
  return {
    platform, wall, tactile,
    tubeLight: bright(new THREE.MeshBasicMaterial(), 0.9, 2),
    sign: farSeen(new THREE.PlaneGeometry(2.8, 1.05)), board: farSeen(new THREE.PlaneGeometry(2.4, 0.75)), hanging: farSeen(new THREE.PlaneGeometry(2.2, 0.83)),
    marker: bright(new THREE.MeshBasicMaterial({ map: stopMarker(3) }), 0.95, 1),
    vending: bright(new THREE.MeshBasicMaterial({ map: vendingMachine() }), 0.7, 0.95),
    vendingGeometry: new THREE.PlaneGeometry(1.05, 1.85),
    bench: merge([
      ...[0, 0.55, 1.1].flatMap((z) => [block(0.45, 0.06, 0.46, 0, 0.44, z, 0x2f6f9f), block(0.06, 0.42, 0.46, -0.22, 0.68, z, 0x2f6f9f)]),
      block(0.08, 0.42, 1.5, 0, 0.21, 0.55, 0x4a4f54),
    ]),
    sitters: Array.from({ length: 6 }, (_, i) => figureGeometry(seeded(i * 31 + 5), true)),
    /** Three recycling bins with different lids. */
    bins: merge([[0, 0x3f7fc0], [0.52, 0x4f9a5c], [1.04, 0xd9a23a]].flatMap(([z, lid]) => [block(0.5, 0.86, 0.46, 0, 0.43, z, 0xc9cdd0), block(0.52, 0.14, 0.48, 0, 0.9, z, lid), block(0.02, 0.12, 0.26, 0.26, 0.72, z, 0x1d2024)])),
    kiosk: kioskGeometry(),
    cats: [0x1c1b1d, 0xc98a4a, 0xe9e4da].map(catGeometry),
  };
}

const [RAIL, FRAME, KIOSK_SIGN] = [0xb9bfc4, 0x4a5056, 0xffe2a8].map((c) => new THREE.Color(c));

/** Small shop with papers, snacks and drinks on its counter, open towards +x. */
function kioskGeometry() {
  const goods = seeded(9);
  const colors = [0xd9483b, 0xe9b63c, 0x3f8fc9, 0x57a35c, 0xf1ede2, 0xe58ab0, 0x7a4fb0];
  return merge([
    block(1.5, 2.5, 0.08, 0, 1.25, -1.8, 0xe9e5da), block(1.5, 2.5, 0.08, 0, 1.25, 1.8, 0xe9e5da), block(0.08, 2.5, 3.6, -0.7, 1.25, 0, 0xd8d2c4), block(1.7, 0.12, 3.8, 0.05, 2.5, 0, 0x2f5f8c),
    block(0.6, 0.95, 3.5, 0.4, 0.48, 0, 0x8a5a3a), block(0.7, 0.05, 3.6, 0.42, 0.97, 0, 0xd9c7a4), block(0.7, 0.2, 3.7, 0.95, 2.32, 0, 0xc9402f), block(0.02, 0.08, 3.7, 1.3, 2.26, 0, 0xf6f3ea),
    // Shelves at the back and trays on the counter
    ...[1.1, 1.5, 1.9].map((y) => block(0.3, 0.03, 3.4, -0.5, y, 0, 0xb9ab92)),
    ...Array.from({ length: 66 }, (_, i) => block(0.16, 0.24, 0.12, -0.48, 1.24 + (i % 3) * 0.4, -1.6 + Math.floor(i / 3) * 0.152, colors[Math.floor(goods() * colors.length)])),
    ...Array.from({ length: 26 }, (_, i) => block(0.2, 0.07 + goods() * 0.09, 0.2, 0.3 + (i % 2) * 0.26, 1.04, -1.6 + (i >> 1) * 0.262, colors[Math.floor(goods() * colors.length)])),
    // Newspapers in a rack at the front
    ...Array.from({ length: 6 }, (_, i) => paint(new THREE.BoxGeometry(0.03, 0.34, 0.26).rotateZ(-0.25).translate(0.76, 0.6, -1.3 + i * 0.3), i % 2 ? 0xe8e6de : 0xd2d6d9)),
  ]);
}

export type StationKit = ReturnType<typeof createStationKit>;
let stationKit: StationKit | undefined;

const markers = new Map<number, THREE.Texture>();
/** Makes the stopping points at every platform match the length of the train. */
export function setStopMarkers(cars: number) {
  if (!stationKit) return;
  if (!markers.has(cars)) markers.set(cars, stopMarker(cars));
  stationKit.marker.map = markers.get(cars)!;
}

export interface Passengers {
  /** Fits every platform to a train: queues, floor marks and screen doors line up with its doors. */
  prepare(doors: number[], length: number): void;
  /** Moves waiting passengers onto a train whose front is at `front`; progress runs from 0 to 1. */
  setBoarding(station: number, progress: number, front: number): void;
  /** Lets passengers off the train that has just arrived. */
  alight(station: number, front: number): void;
  /** Slides the screen doors open at one station, if it has them, and shut at the rest. */
  setGates(station: number | undefined, dt: number): void;
}

export const isBusy = (site: Site, stop: number) => site.deck > 0 || site.route.sceneryAt(stop) === "city";
const signs = new Map<string, THREE.MeshBasicMaterial>();
/** The name board of a station, which looks the same everywhere it is put up. */
function nameBoard({ kit }: Site, { kanji, name }: { kanji: string; name: string }) {
  if (!signs.has(name)) signs.set(name, kit.bright(new THREE.MeshBasicMaterial({ map: stationSign(kanji, name) }), 0.9, 0.85));
  return signs.get(name)!;
}

/** Builds the platforms at every station, with everything on them that stays put. */
export function buildStations(site: Site) {
  const { layout, kit, data } = site;
  const parts = (stationKit ??= createStationKit(site));

  data.stations.forEach((station, index) => {
    const { stop, island } = station;
    const from = stop - PLATFORM_BACK;
    const to = stop + PLATFORM_FRONT;
    const signMaterial = nameBoard(site, station);
    const look = lookOf(site, site.route.placeAt(stop)!);
    const busy = isBusy(site, stop);
    // Country platforms only have a roof over the middle, with lamps along the rest
    const [roofFrom, roofTo] = busy ? [from + 4, to - 4] : [stop - 70, stop + 10];
    const second = site.route.secondTrackAt(stop);
    const sides = island ? [] : second ? [-1, 1] : [-1];
    const lateral = (side: number) => (x: number) => (side < 0 ? -x : second + x);
    const chance = seeded(stop + 7);
    if (island) buildIsland(site, { station, second, roof: [roofFrom, roofTo], busy, parts, look, sign: signMaterial });
    for (const side of sides) {
      const at = lateral(side);
      const span = (points: [number, number][]) => {
        const mapped = points.map(([x, y]) => [at(x), y] as [number, number]);
        return side < 0 ? mapped.reverse() : mapped;
      };
      layout.ribbon(span([[1.65, -0.6], [1.65, 0.95]]), from, to, parts.wall);
      layout.ribbon(span([[1.6, 0.95], [1.6, 1.1], [7.2, 1.1]]), from, to, parts.platform);
      layout.ribbon(span([[1.62, 1.112], [1.74, 1.112]]), from, to, kit.line);
      layout.ribbon(span([[2.35, 1.114], [2.65, 1.114]]), from, to, parts.tactile, 1);
      // Leave a way round the back wall to the other line's platform
      const shared = data.transfers.some((t) => t.station === index && Math.sign(t.lateral) === side) ? 9 : 0;
      layout.ribbon(span([[7.1, 1.1], [7.1, 2.5]]), from + shared, to - shared, look.wall ?? parts.wall);
      layout.ribbon(span(look.profile), roofFrom, roofTo, look.canopy, 2.4);
      for (let s = roofFrom + 4; s < roofTo; s += 10) {
        layout.add(look.column, kit.props, s, layout.place(s, at(4.9), 1.1));
        for (const x of [3.2, 6]) layout.add(kit.box, parts.tubeLight, s, layout.place(s + 5, at(x), 4.38, 0, size(0.09, 0.05, 2.6)));
        site.glow(s + 5, at(3.2), 4.3, 0xfff0d0, 0.3);
      }
      for (let s = from + 6; s < roofFrom - 4; s += 16) {
        const turn = side < 0 ? Math.PI : 0;
        layout.add(kit.lampPost, kit.props, s, layout.place(s, at(6.5), 1.1, turn, size(0.8, 0.62, 0.8)));
        layout.add(kit.lampHead, kit.lampLight, s, layout.place(s, at(6.5 - 1.52), 1.1 + 6.27 * 0.62, turn));
        site.glow(s, at(5), 4.9, 0xffe6bd, 0.6);
      }
      // Railings across both ends
      for (const s of [from + 0.1, to - 0.1]) {
        for (const y of [0.55, 1.05]) layout.add(kit.box, kit.props, s, layout.place(s, at(4.8), 1.1 + y, 0, size(4.6, 0.05, 0.05)), RAIL);
        for (const x of [2.5, 4.8, 7]) layout.add(kit.box, kit.props, s, layout.place(s, at(x), 1.63, 0, size(0.06, 1.06, 0.06)), RAIL);
      }
      const facing = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      const wall = (s: number) => s > from + shared + 2 && s < to - shared - 2;
      for (const s of [stop - 112, stop - 86, stop - 58, stop - 28, stop + 2]) {
        layout.add(parts.sign, signMaterial, s, layout.place(s, at(7), 2.15, facing));
      }
      if (busy) for (const s of [stop - 104, stop - 76, stop - 66, stop - 41, stop - 20]) if (wall(s)) {
        const poster = Math.floor(chance() * kit.boards.length);
        layout.add(kit.box, kit.props, s, layout.place(s, at(7.06), 1.86, 0, size(0.05, 1.16, 2.2)), FRAME);
        layout.add(kit.boards[poster], kit.board, s, layout.place(s, at(7.02), 1.86, facing, size(0.232, 0.232, 1)));
      }
      const turned = side < 0 ? 0 : Math.PI;
      for (const s of [stop - 97, stop - 48, stop - 14]) {
        layout.add(parts.bench, kit.props, s, layout.place(s, at(6.6), 1.1, turned));
        for (const d of [0, 0.55, 1.1]) if (chance() < (busy ? 0.5 : 0.3)) layout.add(parts.sitters[Math.floor(chance() * parts.sitters.length)], kit.props, s, layout.place(s - d * (side < 0 ? 1 : -1), at(6.62), 1.13, side < 0 ? -Math.PI / 2 : Math.PI / 2));
      }
      for (const near of busy ? [stop - 92, stop - 36] : [stop - 36]) {
        for (const d of [0, 1.15]) {
          const s = near + d;
          layout.add(kit.box, kit.props, s, layout.place(s, at(6.6), 2.03, 0, size(0.75, 1.86, 1.08)));
          layout.add(parts.vendingGeometry, parts.vending, s, layout.place(s, at(6.21), 2.03, facing));
          site.glow(s, at(6), 2.3, 0xdcecff, 0.3);
        }
        layout.add(parts.bins, kit.props, near, layout.place(near + 2.6, at(6.75), 1.1, turned));
      }
      if (busy) {
        const s = stop - 70;
        layout.add(parts.kiosk, kit.props, s, layout.place(s, at(6.2), 1.1, turned));
        layout.add(kit.box, kit.lit, s, layout.place(s, at(5.68), 3.18, 0, size(0.06, 0.34, 3.5)), KIOSK_SIGN);
        site.glow(s, at(5.4), 2.9, 0xfff0d0, 0.6);
      }
    }
    // The station cat has a favourite bench
    if (index % 2) layout.add(parts.cats[(index >> 1) % 3], kit.props, stop - 14, island ? layout.place(stop - 12.4, second / 2 - 0.3, 1.57, -1.4) : layout.place(stop - 13.2, -6.6, 1.57, 1.4));
  });
}

/**
 * Everything on the platforms that belongs to trains going one way: their stopping points, departure boards, screen doors and passengers.
 * For trains on their way back, give it the turned site.
 */
export function buildPassengers(site: Site, destination?: string): Passengers & { show(on: boolean): void } {
  const { layout, kit, data, random, route } = site;
  const parts = (stationKit ??= createStationKit(site));
  const terminus = data.stations[data.stations.length - 1];
  const boardMaterial = kit.bright(new THREE.MeshBasicMaterial({ map: departureBoard(destination ?? terminus.kanji) }), 1.1, 1.8);
  const back = route.way < 0;
  /** Whether the player's train is one of these. */
  let running = !back;

  const platforms = data.stations.map((station) => {
    const { stop, island = false } = station;
    /** Everyone's places are worked out for a platform on the left, and mirrored for one on the right. */
    const hand = -route.doorSideAt(stop);
    const place = route.placeAt(stop)!;
    const busy = isBusy(site, stop);
    /** Where the roof of a country platform is, as in `buildStations`. */
    const roof = back ? [-10 - TURNED, 70 - TURNED] : [-70, 10];
    const covered = (s: number) => busy || (s > stop + roof[0] && s < stop + roof[1]);
    const x = island ? route.secondTrackAt(stop) / 2 : -4.1 * hand;
    for (const s of [stop - 104, stop - 50]) {
      if (covered(s)) layout.add(parts.board, boardMaterial, s, layout.place(s, x, 3.95));
      if (covered(s + 24)) layout.add(parts.hanging, nameBoard(site, station), s + 24, layout.place(s + 24, x, 3.95));
    }

    const marker = new THREE.Mesh(kit.plate, parts.marker);
    marker.applyMatrix4(layout.place(stop + 5, -2 * hand, 2.7));
    layout.addMesh(marker, stop);
    layout.add(kit.post, kit.props, stop, layout.place(stop + 5.06, -2 * hand, 1.1, 0, size(1, 1.7, 1)));
    layout.add(kit.box, kit.props, stop, layout.place(stop, 0, -0.12, 0, size(1, 0.06, 0.3)), new THREE.Color(0xff8a1f));

    // A member of staff watches the train in, clear of the stairs on an island
    const staff = new Crowd(site, 1, { s: stop, coats: [new THREE.Color(0x1d2947)], role: "uniform" });
    staff.place(0, stop + (back && island ? 8.6 : 6.5), -3.4 * hand, 1.1, (-Math.PI / 2 - 0.5) * hand, 1.03);
    staff.commit();

    // Trains both ways share the platforms of a single line, but stop in different places
    const shared = !data.otherTrack && !island;
    // Trains that call at the other line's platforms have doors in different places, so screen doors wouldn't fit them
    const gates = !destination && GATED.includes(place) ? new Gates(site, stop, -hand, LINE_COLORS[data.id], () => running || !shared) : undefined;
    const usual = busy ? BUSY : QUIET;
    const count = Math.ceil(usual * PACKED);
    const people = Array.from({ length: count }, () => ({
      // Most queue, and the rest stand about near a door
      queues: random() < 0.7, door: random(), aside: (random() - 0.5) * 7, back: random(), delay: random(), height: 0.94 + random() * 0.12, turn: (random() - 0.5),
      s: 0, x: 0, facing: 0, gate: 0, wait: 0,
    }));
    return { stop, hand, island, people, usual, gates, mark: buildQueueMarks(site, stop, hand, () => running), crowd: new Crowd(site, count, { s: stop }) };
  });

  // The same few passengers get off at whichever station the train has reached
  const leaving = new Crowd(site, LEAVING);
  let [leavingBy, onIsland] = [1, false];
  /** The stairs of an island are behind a stopped train, or just ahead of one on its way back. */
  let toExit = -1;
  const leavers = Array.from({ length: LEAVING }, () => ({
    s: 0, x: 0, gate: 0, delay: 0, exit: 0, lane: 0, walked: 0, active: false, height: site.between(0.92, 1.06), speed: site.between(1.15, 1.6),
  }));
  site.updates.push((dt) => {
    leaving.visible = leavers.some((p) => p.active);
    if (!leaving.visible) return;
    leavers.forEach((p, i) => {
      if (!p.active) return;
      p.delay -= dt;
      if (p.delay > 0) return;
      const step = p.speed * dt;
      p.walked += step;
      const far = (p.exit - p.s) * toExit;
      const outward = p.x > p.lane && (toExit > 0 || far > 8);
      if (outward) {
        // Through the gap in the screen doors, even if the train stopped a little way off
        if (p.x > EDGE) p.s += (p.gate - p.s) * Math.min(step / (p.x - EDGE), 1);
        p.x -= step;
      } else {
        // They head for the stairs at the back of the platform
        p.s += step * toExit;
        if (onIsland && far < 8) p.x += (-ISLAND_OFFSET / 2 + (p.lane + 3.4) * 0.4 - p.x) * Math.min(step / 3, 1);
      }
      if (far < 0 && !outward) {
        p.active = false;
        leaving.hide(i);
      } else leaving.place(i, p.s, p.x * leavingBy, 1.1, outward ? (Math.PI / 2) * leavingBy : toExit < 0 ? Math.PI : 0, p.height, p.walked);
    });
    leaving.commit();
  });

  let doors: number[] = [];
  const prepare: Passengers["prepare"] = (next, length) => {
    doors = next;
    platforms.forEach(({ stop, island, people, gates, mark, crowd }, station) => {
      gates?.fit(doors, length);
      mark(doors);
      const queues = doors.map(() => 0);
      for (const p of people) {
        const door = Math.floor(p.door * doors.length);
        p.gate = stop - doors[door];
        if (p.queues && queues[door] < (island ? 4 : 6)) {
          // Two short lines, one on each side of the door
          const place = queues[door]++;
          const row = place >> 1;
          const aside = place % 2 ? 1 : -1;
          p.gate += aside * 0.27;
          Object.assign(p, { s: p.gate + aside * 0.28, x: -3.02 - row * 0.74, facing: -Math.PI / 2 + p.turn * 0.35, wait: 0.2 + row * 0.08 + p.delay * 0.05 });
        } else Object.assign(p, { s: Math.min(p.gate + p.aside, stop + (back && island ? -1 : 8)), x: island ? (p.back < 0.7 ? -3.1 - p.back * 0.7 : -4.1 - p.back * 2) : -3.9 - p.back * 2.1, facing: p.turn * Math.PI * 2, wait: 0.12 + p.delay * 0.2 });
      }
      setBoarding(station, 0, stop);
      crowd.commit();
    });
  };

  const alight: Passengers["alight"] = (station, front) => {
    const { stop, island, hand } = platforms[station];
    [leavingBy, onIsland, toExit] = [hand, island, back && island ? 1 : -1];
    leavers.forEach((p, i) => {
      leaving.hide(i);
      p.active = false;
      if (i >= LEAVING * (site.bustle ?? USUAL)) return;
      const door = doors[i % doors.length];
      const wander = (random() - 0.5) * 0.5;
      Object.assign(p, {
        active: true, s: front - door + wander, gate: stop - door + wander, x: ABOARD, delay: 0.9 + random() * 1.6,
        // Along the near side of an island, clear of the seats and posts in its middle
        lane: -3.1 - random() * (island ? 0.45 : 2.6), exit: stop + (!island ? 1 - PLATFORM_BACK : back ? TURNED - STAIRS + 1.5 : -STAIRS - 1.5), walked: random() * 5,
      });
    });
    leaving.commit();
  };

  const setBoarding: Passengers["setBoarding"] = (station, progress, front) => {
    const { stop, hand, crowd, people, usual } = platforms[station];
    const about = usual * waiting(site.bustle);
    const put = (i: number, s: number, x: number, facing: number, height: number, walked = 0) => crowd.place(i, s, x * hand, 1.1, facing * hand, height, walked);
    people.forEach((p, i) => {
      if (i >= about) {
        crowd.hide(i);
        return;
      }
      const seconds = (progress - p.wait) * BOARDING;
      if (seconds <= 0) {
        put(i, p.s, p.x, p.facing, p.height);
        return;
      }
      // First to the gap in front of the door, then across it
      const [ds, dx] = [p.gate - p.s, EDGE - p.x];
      const first = Math.hypot(ds, dx);
      const offset = front - stop;
      const across = Math.hypot(offset, ABOARD - EDGE);
      const pace = Math.max(PACE, (first + across) / ((0.97 - p.wait) * BOARDING));
      const walked = seconds * pace;
      if (walked >= first + across) crowd.hide(i);
      else if (walked < first) put(i, p.s + (ds * walked) / first, p.x + (dx * walked) / first, Math.atan2(-dx, ds), p.height, walked);
      else {
        const t = (walked - first) / across;
        put(i, p.gate + offset * t, EDGE + (ABOARD - EDGE) * t, -Math.PI / 2, p.height, walked);
      }
    });
    crowd.commit();
  };

  const setGates: Passengers["setGates"] = (station, dt) => platforms.forEach(({ gates }, i) => gates?.slide(i === station, dt));
  const show = (on: boolean) => {
    running = on;
    for (const { crowd } of platforms) crowd.visible = on;
    if (!on) for (const p of leavers) p.active = false;
  };
  return { prepare, setBoarding, alight, setGates, show };
}
