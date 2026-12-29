import * as THREE from "three";
import { size } from "./layout.ts";
import { LINE_CODES, LINE_COLORS } from "./map.ts";
import { BAY, FLOOR, block, buildingGeometry, merge, tube } from "./models.ts";
import { getVehicle, vehicleColor } from "./railway.ts";
import { tint, windowMaterial } from "./sights.ts";
import { PLATFORM_BACK, PLATFORM_FRONT, STREET_Y, type Site } from "./site.ts";
import { SHOP_ROWS, concourseFront, tunnelSign } from "./textures.ts";
import { shopFronts } from "./town.ts";
import { ROUTES, type Span } from "./track.ts";

/** Metres from one pair of legs to the next. */
const BAY_LENGTH = 24;
const UNDERSIDE = -2.7;
/** Half the width kept free of legs where a road or another line passes underneath. */
const ROAD_GAP = 6.5;
const LINE_GAP = 11;

/** Concrete beams and legs that carry the rails over the streets. Legs stay out of the given stretches. */
export function buildViaduct(site: Site, clear: Span[]) {
  const { layout, kit, data, other } = site;
  const right = (x: number) => other + x;
  layout.ribbon([[-5.7, -0.61], [right(5.7), -0.61]], 0, data.length, kit.concrete);
  layout.ribbon([
    [-5.7, 0.55], [-5.75, 0.55], [-5.75, -1.15], [-3, -1.5], [-2.2, UNDERSIDE], [right(2.2), UNDERSIDE], [right(3), -1.5], [right(5.75), -1.15], [right(5.75), 0.55], [right(5.7), 0.55],
  ], 0, data.length, kit.concrete);
  for (const { stop } of data.stations) {
    const [from, to] = [stop - PLATFORM_BACK, stop + PLATFORM_FRONT];
    for (const x of [-1, 1]) {
      const at = (d: number) => (x < 0 ? -d : right(d));
      layout.ribbon([[at(7.3), 1.1], [at(7.7), 1.1], [at(7.7), -1.3], [at(4), -1.6]], from, to, kit.concrete);
      for (const s of [from, to]) layout.add(kit.box, kit.props, s, layout.place(s, at(5.6), -0.1, 0, size(4.2, 2.4, 0.3)), tint(0xb5b1a8));
    }
  }

  const ground = -(site.deck - STREET_Y);
  const legs = (depth: number) => {
    const bottom = ground - depth;
    const middle = (bottom + UNDERSIDE) / 2;
    return merge([
      ...[-1.1, other + 1.1].map((x) => block(1.5, UNDERSIDE - bottom, 1.7, x, middle, 0, 0xb3afa6)),
      block(other + 6.6, 1.1, 2, other / 2, UNDERSIDE - 0.5, 0, 0xaeaaa1), ...(depth ? [] : [block(other + 5.4, 0.7, 2.9, other / 2, ground + 0.2, 0, 0x9d998f)]),
    ]);
  };
  const [dry, wet] = [legs(0), legs(6.5)];
  const spots: number[] = [];
  for (let s = 6; s < data.length; s += BAY_LENGTH) {
    let at = s;
    // Move to the nearer side of whatever is in the way
    const gap = clear.find((z) => s > z.from && s < z.to);
    if (gap) at = s - gap.from < gap.to - s ? gap.from : gap.to;
    if (at < 0 || at > data.length || spots.some((p) => Math.abs(p - at) < 6)) continue;
    spots.push(at);
    layout.add(site.route.onBridge(at, 4) ? wet : dry, kit.props, at, layout.place(at, 0, 0));
  }
  return spots.sort((a, b) => a - b);
}

/** Everything that belongs to a line high above the streets: its viaduct, the roads and shops below it, and the building it runs through. */
export function buildElevated(site: Site) {
  const { data } = site;
  const clear = [...site.roads.map((c) => ({ from: c - ROAD_GAP, to: c + ROAD_GAP })), ...site.across.map((s) => ({ from: s - LINE_GAP, to: s + LINE_GAP }))];
  const legs = buildViaduct(site, clear);
  site.street(() => {
    buildRoads(site);
    buildShops(site, legs, clear);
    data.stations.forEach((_, i) => buildHall(site, i));
  });
  for (const tunnel of data.tunnels) buildGate(site, tunnel);
}

/** Roads that pass below the line, with crossings painted at each corner and cars waiting at the lights. */
function buildRoads(site: Site) {
  const { layout, kit, other } = site;
  const car = getVehicle(site);
  const top = -0.32;
  const stripe = tint(0xe6e4dc);
  const light = merge([tube(0.09, 5.6, 0, 2.8, 0, 0x7b8086, 8), block(0.09, 0.09, 3, 0, 5.5, -1.4, 0x7b8086), block(0.3, 0.42, 1.3, 0, 5.5, -2.6, 0x20262b)]);
  for (const c of site.roads) {
    const road = new THREE.Mesh(new THREE.BoxGeometry(200, 0.5, 8), kit.asphalt);
    road.applyMatrix4(layout.place(c, other / 2, top - 0.25));
    road.receiveShadow = true;
    layout.addMesh(road, c);
    for (const side of [-1, 1]) {
      const x = (d: number) => site.out(side, d);
      for (let i = 0; i < 5; i++) for (const d of [-6.2, 6.2]) layout.add(kit.box, kit.lowProps, c, layout.place(c + d, x(8.1 + i), STREET_Y + 0.02, 0, size(0.5, 0.03, 2.6)), stripe);
      for (let i = 0; i < 8; i++) layout.add(kit.box, kit.lowProps, c, layout.place(c - 3.5 + i, x(15.6), top + 0.005, 0, size(2.6, 0.03, 0.5)), stripe);
      for (let d = 19; d < 90; d += 6) layout.add(kit.box, kit.lowProps, c, layout.place(c, x(d), top + 0.005, 0, size(3, 0.02, 0.14)), stripe);
      layout.add(light, kit.props, c, layout.place(c - side * 4.9, x(14), STREET_Y, side < 0 ? Math.PI : 0));
      layout.add(kit.box, kit.lit, c, layout.place(c - side * 4.9 + side * 2.6, x(14) - side * 0.18, STREET_Y + 5.5, 0, size(0.06, 0.24, 0.24)), tint(0xff3a24));
      const waiting = 2 + Math.floor(site.random() * 3);
      for (let i = 0; i < waiting; i++) {
        const matrix = layout.place(c + side * 1.9, x(19.5 + i * 6.4), top, side * Math.PI / 2);
        layout.add(car.body, car.paint, c, matrix, vehicleColor(site));
        layout.add(car.trim, car.paint, c, matrix);
        layout.add(car.lamps, car.lights, c, matrix);
      }
      site.glow(c - side * 2.3, x(13.8), STREET_Y + 5.5, 0xff3a24, 0.5);
    }
  }
}

/** Small shops and parking places tucked in between the legs. */
function buildShops(site: Site, legs: number[], clear: Span[]) {
  const { layout, kit, other, random, route } = site;
  const fronts = shopFronts();
  const lights = [0xe8f4ff, 0xff9a4a, 0xe4fff0, 0x3a2a1a].map(tint);
  const walls = [0xb9b2a4, 0x8d8a86, 0xc9bda6, 0x74685f].map(tint);
  const car = getVehicle(site);
  const half = other / 2 + 4.4;
  for (let i = 0; i < legs.length - 1; i++) {
    const [from, to] = [legs[i] + 1.8, legs[i + 1] - 1.8];
    const middle = (from + to) / 2;
    if (to - from < 7 || site.inStation(from, -8) || site.inStation(to, -8) || route.onBridge(middle, 14) || clear.some((z) => z.from < to && z.to > from)) continue;
    const kind = random();
    if (kind < (route.placeAt(middle) ? 0.72 : 0.4)) {
      const units = Math.max(1, Math.round((to - from) / 6.5));
      const length = (to - from) / units;
      layout.add(kit.box, kit.props, middle, layout.place(middle, other / 2, STREET_Y + 1.9, 0, size(half * 2 - 0.5, 3.8, to - from)), site.pick(walls));
      for (let u = 0; u < units; u++) {
        const s = from + (u + 0.5) * length;
        for (const side of [-1, 1]) {
          const shop = Math.floor(random() * SHOP_ROWS);
          const face = other / 2 + side * half;
          layout.add(fronts[shop], kit.shop, s, layout.place(s, face - side * 0.15, STREET_Y + 1.65, 0, size(1, 1, length - 0.3)));
          if (shop < 3) layout.add(kit.flat, kit.pool, s, layout.place(s, face + side * 2.4, STREET_Y + 0.12, 0, size(6, 1, length * 1.2)), lights[shop]);
        }
      }
    } else if (kind < 0.85) {
      for (let s = from + 1.6; s < to - 1; s += 2.7) {
        if (random() < 0.3) continue;
        for (const x of [other / 2 - 2.7, other / 2 + 2.7]) {
          const matrix = layout.place(s, x, STREET_Y, x > other / 2 ? Math.PI / 2 : -Math.PI / 2);
          layout.add(car.body, car.paint, s, matrix, vehicleColor(site));
          layout.add(car.trim, car.paint, s, matrix);
        }
      }
    }
  }
}

/** Ticket hall at street level, with the station's name along both sides. */
function buildHall(site: Site, index: number) {
  const { layout, kit, data, other } = site;
  const { stop, kanji, name } = data.stations[index];
  const lines = [data, ...data.transfers.filter((t) => t.station === index).map((t) => ROUTES[t.line].data)];
  const [from, to] = [stop - 60, stop + 6];
  const [middle, length] = [(from + to) / 2, to - from];
  const half = other / 2 + 5.2;
  const top = site.deck + UNDERSIDE - STREET_Y - 1.2;
  layout.add(kit.box, kit.props, middle, layout.place(middle, other / 2, STREET_Y + top / 2, 0, size(half * 2 - 0.3, top, length)), tint(0xd8d5cb));
  const panes = windowMaterial(site, 0xffe6bd);
  const fronts = shopFronts();
  const board = kit.bright(new THREE.MeshBasicMaterial({ map: concourseFront(kanji, name, lines.map(({ id, kanji }) => ({ kanji, code: LINE_CODES[id], color: LINE_COLORS[id] }))) }), 0.85, 1.05);
  for (const side of [-1, 1]) {
    const face = other / 2 + side * half;
    for (let s = from + 3; s < to; s += 6) {
      const entrance = Math.abs(s - middle) < 7;
      if (entrance) layout.add(kit.box, kit.lit, s, layout.place(s, face, STREET_Y + 1.6, 0, size(0.12, 3, 5.4)), tint(0xffe9c4));
      else layout.add(fronts[Math.floor(site.random() * 3)], kit.shop, s, layout.place(s, face - side * 0.12, STREET_Y + 1.65, 0, size(1, 1, 5.7)));
      layout.add(kit.box, panes, s, layout.place(s, face, STREET_Y + 5.2, 0, size(0.12, 1.5, 5.2)));
      layout.add(kit.flat, kit.pool, s, layout.place(s, face + side * 2.6, STREET_Y + 0.12, 0, size(7, 1, 9)), tint(entrance ? 0xffe9c4 : 0xe8f4ff));
    }
    layout.add(kit.box, kit.props, middle, layout.place(middle, face + side * 1.1, STREET_Y + 3.6, 0, size(2.4, 0.22, 20)), tint(0x59636b));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(22, 2.3), board);
    sign.applyMatrix4(layout.place(middle, site.out(side, 7.76), site.deck - 0.1, side * Math.PI / 2));
    layout.addMesh(sign, middle);
    site.glow(middle, site.out(side, 8), site.deck, 0xdfe8ff, 1);
  }
}

/** An office tower with a hole through its middle for the trains. */
function buildGate(site: Site, { from, to }: Span) {
  const { layout, kit, other, random } = site;
  const length = to - from;
  const middle = (from + to) / 2;
  const centre = other / 2;
  const inner = centre + 5.9;
  const ceiling = 7.4;
  const ground = STREET_Y - site.deck;
  const bays = Math.round(length / BAY);
  const pale = tint(0xcfd8dc);
  const add = (x: number, y: number, depth: number, floors: number, style: "glass" | "office") => layout.add(
    buildingGeometry({ depth, floors, bays, balconies: false }, random), kit.facades[style], middle, layout.place(middle, x, y, 0, size(1, 1, length / (bays * BAY))), pale);
  // A wing on each side of the street, joined above the rails
  const outer = 37;
  for (const side of [-1, 1]) {
    const a = site.out(side, 15);
    const b = centre + side * outer;
    add((a + b) / 2, ground, Math.abs(b - a), 6, "office");
    // Over the street, between the wing and the rails
    const c = centre + side * inner;
    layout.add(kit.box, kit.props, middle, layout.place(middle, (a + c) / 2, (ceiling - 2.4) / 2, 0, size(Math.abs(a - c), ceiling + 2.4, length)), tint(0x8d989e));
  }
  add(centre, ceiling, outer * 2, 13, "glass");
  layout.add(kit.box, kit.props, middle, layout.place(middle, centre, ceiling + 13 * FLOOR + 3, 0, size(26, 6, length * 0.5)), tint(0x7d888e));
  layout.ribbon([[-5.7, -0.6], [-5.7, ceiling - 0.2], [other + 5.7, ceiling - 0.2], [other + 5.7, -0.6]], from + 0.1, to - 0.1, kit.lining);
  const lamp = new THREE.BoxGeometry(0.14, 0.12, 3);
  const lampLight = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.8, 2.4), fog: false });
  for (let s = from + 5; s < to; s += 10) for (const x of [centre - 4, centre + 4]) layout.add(lamp, lampLight, s, layout.place(s, x, ceiling - 0.3));
  // A bright frame round each opening
  for (const s of [from - 0.2, to + 0.2]) {
    layout.add(kit.box, kit.props, s, layout.place(s, centre, ceiling + 0.7, 0, size(inner * 2 + 1.6, 1.8, 0.8)), tint(0xe9edf0));
    for (const side of [-1, 1]) {
      layout.add(kit.box, kit.props, s, layout.place(s, centre + side * (inner + 0.4), ceiling / 2 - 1, 0, size(0.8, ceiling + 2, 0.8)), tint(0xe9edf0));
      layout.add(kit.box, kit.lit, s, layout.place(s, centre + side * (inner - 0.05), ceiling / 2 - 0.4, 0, size(0.1, ceiling, 0.9)), tint(0x8fd8ff));
    }
    layout.add(kit.box, kit.lit, s, layout.place(s, centre, ceiling - 0.15, 0, size(inner * 2, 0.1, 0.9)), tint(0x8fd8ff));
  }
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), kit.bright(new THREE.MeshBasicMaterial({ map: tunnelSign("天空門") }), 0.9, 1));
  plate.applyMatrix4(layout.place(from - 0.65, centre, ceiling + 0.75));
  layout.addMesh(plate, from);
  for (const x of [-30, 0, 30]) site.glow(middle, centre + x, ceiling + 13 * FLOOR + 1, 0xff2010, 1.4);
}
