import * as THREE from "three";
import { getVehicle, vehicleColor } from "./railway.ts";
import { isAbout } from "./hours.ts";
import { STREET_Y, type Site } from "./site.ts";
import { size } from "./layout.ts";
import { SHOP_ROWS, type FacadeStyle } from "./textures.ts";
import {
  BAY, FLOOR, block, buildingGeometry, cityMaterial, crownGeometry, houseGeometry, merge, paint, palmGeometry, tube,
} from "./models.ts";
import { shrineAt } from "./life.ts";
import type { Place, Scenery, Span } from "./track.ts";

/** Districts whose buildings are all their own, so the usual streets of offices and houses stay away. */
const OWN_BUILDINGS: Place[] = ["park", "hillside", "estate", "resort", "pines", "flowers", "thatch", "maples", "foxes", "temple"];
/** Where the usual street is kept but the front row of buildings is different. */
const OWN_FRONT: Place[] = ["canal", "tower"];

/** Built-up stretches on one side of the line, clear of rivers and hills. Streets carry on beneath a building that stands over the line. */
function openSpans(site: Site, side: number, street = false): Span[] {
  const { data } = site;
  return site.except([
    // A single line has the sea on its right once it leaves the city
    ...(side > 0 && !site.other ? data.scenery.filter((z) => z.kind !== "city") : []),
    ...data.bridges.map((z) => ({ from: z.from - 8, to: z.to + 8 })),
    ...(site.deck && street ? [] : data.tunnels.map((z) => ({ from: z.from - site.cutting, to: z.to + site.cutting }))),
    ...data.scenery.filter((z) => z.kind === "wild"),
  ]);
}

/** Stretches with a street beside the line, which stops wherever another line is in the way. */
export function streetSpans(site: Site, side: number): Span[] {
  const step = 4;
  return openSpans(site, side, true).flatMap(({ from, to }) => {
    const clear: Span[] = [];
    let start: number | undefined;
    for (let s = from; s <= to; s += step) {
      const shut = [7, 12, 17].some((d) => site.blocked(s, site.out(side, d), 6));
      if (!shut) start ??= s;
      if (start !== undefined && (shut || s + step > to)) {
        if (s - start > 30) clear.push({ from: start, to: shut ? s - step : to });
        start = undefined;
      }
    }
    return clear;
  });
}

/** Which sides of the line have anything built on them. */
export const builtSides = (site: Site) => [-1, 1].filter((side) => openSpans(site, side).length > 0);

export function buildTown(site: Site) {
  const { layout, kit, route, random } = site;
  const sides = builtSides(site);
  const streets = new Map(sides.map((side) => [side, streetSpans(site, side)]));
  const isKind = (s: number, ...kinds: Scenery[]) => kinds.includes(route.sceneryAt(s));

  // Streets
  for (const side of sides) {
    const x = (d: number) => site.out(side, d);
    for (const { from, to } of streets.get(side)!) {
      const strip = (a: number, b: number, y: number, material: THREE.Material) => {
        const [l, r] = side < 0 ? [x(b), x(a)] : [x(a), x(b)];
        layout.ribbon([[l, y], [r, y]], from, to, material);
      };
      strip(5.8, 7.6, -0.45, kit.grass);
      strip(7.6, 12.7, STREET_Y, kit.asphalt);
      strip(7.9, 8.02, STREET_Y + 0.015, kit.line);
      strip(12.3, 12.42, STREET_Y + 0.015, kit.line);
      layout.ribbon(side < 0
        ? [[x(14.4), -0.34], [x(12.7), -0.34], [x(12.7), -0.5]]
        : [[x(12.7), -0.5], [x(12.7), -0.34], [x(14.4), -0.34]], from, to, kit.paving);
      // A rail closes the road off where it meets a river or a hill
      for (const s of [from + 0.6, to - 0.6]) {
        layout.add(kit.box, kit.props, s, layout.place(s, x(10.6), 0.05, 0, size(6.4, 0.24, 0.12)), new THREE.Color(0xe8e4d8));
        for (const d of [7.8, 10.6, 13.4]) layout.add(kit.box, kit.props, s, layout.place(s, x(d), -0.1, 0, size(0.14, 0.9, 0.14)), new THREE.Color(0xc05a3c));
      }
    }
  }

  buildBuildings(site, sides, isKind);
  buildHouses(site, sides, isKind);

  // Trees along the verge
  const crowns = [crownGeometry(random), crownGeometry(random)];
  const palm = palmGeometry();
  for (const { from, to } of openSpans(site, -1)) {
    for (let s = from + 6; s < to - 4; s += route.placeAt(s) === "blossom" ? site.between(3, 5) : site.between(7, 19)) {
      if (site.inStation(s, 6) || site.nearCrossing(s, 12)) continue;
      const side = site.pick(sides);
      if (!streets.get(side)!.some((z) => s > z.from && s < z.to)) continue;
      // The tracks take up the verge beside an island platform
      if (side > 0 && route.swingAt(s) > 0) continue;
      const x = site.out(side, 6.8);
      const scale = site.between(0.75, 1.2);
      const spin = random() * 6;
      const kind = random() < 0.45 ? 1 : 0;
      const place = route.placeAt(s);
      if (place === "neon") continue;
      if (place === "resort") {
        layout.add(palm.trunk, kit.props, s, layout.place(s, x, -0.45, spin, size(scale, scale, scale)));
        layout.add(palm.leaves, kit.props, s, layout.place(s, x, -0.45, spin, size(scale, scale, scale)));
        continue;
      }
      if (place === "canal" || place === "scramble") {
        layout.add(kit.trunk, kit.props, s, layout.place(s, x, -0.45, spin, size(scale, scale, scale)));
        layout.add(site.pick(crowns), kit.bambooLeaves, s, layout.place(s, x, 2.5 * scale, spin, size(scale * 1.25, scale * 1.5, scale * 1.25)), new THREE.Color(0.8, 0.95, 0.7));
        continue;
      }
      if (place === "blossom" || place === "tower") {
        const wide = scale * (place === "blossom" ? 1.45 : 1.1);
        layout.add(kit.trunk, kit.props, s, layout.place(s, x, -0.45, spin, size(wide, wide, wide)));
        layout.add(site.pick(crowns), place === "blossom" ? kit.foliage[1] : kit.ginkgo, s, layout.place(s, x, 2.75 * wide - 0.1, spin, place === "blossom" ? size(wide, wide, wide) : size(wide * 0.9, wide * 1.5, wide * 0.9)));
        continue;
      }
      layout.add(kit.trunk, kit.props, s, layout.place(s, x, -0.45, spin, size(scale, scale, scale)));
      layout.add(site.pick(crowns), kit.foliage[kind], s, layout.place(s, x, 2.75 * scale - 0.1, spin, size(scale, scale, scale)));
    }
  }

  // Street lamps and utility poles
  const utilityPole = merge([
    tube(0.16, 10, 0, 5, 0, 0x9b9891, 10),
    ...[8.4, 9.3].map((y) => block(1.7, 0.09, 0.09, 0, y, 0, 0x7e7f7d)),
    tube(0.3, 0.95, 0.5, 7.4, 0, 0x8b9193, 12),
    block(0.35, 0.5, 0.25, -0.25, 5.4, 0, 0xb9bbb8),
  ]);
  for (const side of sides) {
    const x = (d: number) => site.out(side, d);
    for (const { from, to } of streets.get(side)!) {
      for (let s = from + (side < 0 ? 14 : 28); s < to - 4; s += isKind(s, "city") ? 28 : 40) {
        if (site.nearCrossing(s, 7)) continue;
        const turn = side < 0 ? 0 : Math.PI;
        layout.add(kit.lampPost, kit.props, s, layout.place(s, x(7.75), STREET_Y, turn));
        layout.add(kit.lampHead, kit.lampLight, s, layout.place(s, x(9.65), STREET_Y + 6.24, turn));
        layout.add(kit.flat, kit.pool, s, layout.place(s, x(9.8), STREET_Y + 0.05, 0, size(12, 1, 16)), new THREE.Color(1, 0.78, 0.5));
        layout.add(kit.flat, kit.streak, s, layout.place(s, x(9.8), STREET_Y + 0.025, 0, size(1.5, 1, 24)), new THREE.Color(1.4, 1.1, 0.7));
        site.glow(s, x(9.65), STREET_Y + 6.15, 0xffd29a);
      }
      for (let s = from + 6; s < to - 3; s += 34) {
        // Cables go underground in the city centre, and where another line passes overhead
        const under = (margin: number) => site.deck > 0 || site.across.some((a) => s < a + 10 && s + margin > a - 10);
        if (under(0)) continue;
        layout.add(utilityPole, kit.props, s, layout.place(s, x(13), STREET_Y));
        if (s + 34 >= to - 3 || under(34)) continue;
        for (const [dx, y] of [[-0.7, 8.9], [0, 8.9], [0.7, 8.9], [-0.7, 8], [0.7, 8], [0.1, 6.4], [0.15, 6], [0.1, 5.7]]) {
          site.cable(s, x(13) + dx, y, s + 34, x(13) + dx, y, 0.35 + random() * 0.4);
        }
        if (random() < 0.8) site.cable(s, x(13), 6.2, s + 5, x(14.3), 5.2, 0.3, 3);
      }
    }
  }
  return buildTraffic(site, streets);
}

/** Shop fronts one metre long, facing both ways. The last kind is shut. */
export const shopFronts = () => Array.from({ length: SHOP_ROWS }, (_, row) => {
  const g = paint(new THREE.BoxGeometry(0.4, 3.3, 1), 0xffffff, true);
  const { uv } = g.attributes;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 6);
    if (face < 2) uv.setXY(i, uv.getX(i), (SHOP_ROWS - 1 - row + 0.01 + uv.getY(i) * 0.98) / SHOP_ROWS);
    else uv.setXY(i, 0.004, 0.02);
  }
  return g;
});

type IsKind = (s: number, ...kinds: Scenery[]) => boolean;

function buildBuildings(site: Site, sides: number[], isKind: IsKind) {
  const { layout, kit, data, route, random } = site;
  const variant = (style: FacadeStyle, depth: number, floors: number, bays: number) => {
    const shape = { depth, floors, bays, balconies: style === "apartment" };
    return { ...shape, style, geometry: buildingGeometry(shape, random) };
  };
  const frontRow = [
    variant("apartment", 10, 5, 4), variant("tile", 10, 4, 3), variant("old", 10, 3, 4),
    variant("office", 10, 6, 3), variant("tile", 10, 6, 3), variant("apartment", 10, 8, 4), variant("old", 10, 4, 3),
  ];
  const backRows = [
    variant("apartment", 11, 9, 5), variant("office", 12, 10, 5), variant("glass", 13, 14, 5),
    variant("tile", 11, 8, 4), variant("apartment", 11, 13, 4), variant("office", 12, 7, 4), variant("glass", 14, 18, 5),
  ];
  // Districts with a skyline of their own
  const fronts: Partial<Record<Place, typeof frontRow>> = {
    neon: [variant("tile", 10, 8, 3), variant("office", 10, 9, 3), variant("old", 10, 7, 3), variant("glass", 10, 10, 4), variant("tile", 10, 6, 3)],
    brick: [variant("tile", 10, 4, 5), variant("tile", 10, 5, 4), variant("tile", 10, 3, 6)],
    scramble: [variant("tile", 10, 7, 5), variant("glass", 10, 8, 5), variant("office", 10, 7, 4), variant("old", 10, 6, 5)],
    castle: [variant("old", 10, 3, 4), variant("tile", 10, 4, 4), variant("old", 10, 4, 3)],
    robot: [variant("tile", 10, 7, 4), variant("office", 10, 8, 3), variant("old", 10, 6, 4), variant("tile", 10, 5, 5)],
    skyline: [variant("glass", 12, 20, 6), variant("glass", 12, 26, 5), variant("office", 12, 16, 6)],
  };
  const backs: Partial<Record<Place, typeof backRows>> = {
    canal: [variant("old", 11, 4, 5), variant("tile", 11, 5, 4), variant("apartment", 11, 6, 5)],
    brick: [variant("tile", 11, 5, 5), variant("tile", 11, 6, 4), variant("office", 12, 6, 4)],
    skyline: [variant("glass", 14, 24, 6), variant("glass", 14, 32, 6), variant("glass", 16, 38, 5)],
    castle: [variant("apartment", 11, 5, 5), variant("tile", 11, 6, 4), variant("old", 11, 4, 5)],
    tower: [variant("apartment", 11, 4, 6), variant("old", 11, 3, 5), variant("apartment", 11, 5, 5)],
  };
  const bricks = [0x8f3f2c, 0x9c4a33, 0x7d3526, 0xa85a3e].map((c) => new THREE.Color(c));
  const neon = [0xff3d9a, 0x35d4ff, 0xffd034, 0x9a5cff, 0x4dffa6, 0xff5a34].map((c) => new THREE.Color(c));
  const shopGeometry = shopFronts();
  const shopLight = [0xe8f4ff, 0xff9a4a, 0xe4fff0, 0x3a2a1a].map((c) => new THREE.Color(c));
  const boardFrame = merge([
    block(9.3, 4.8, 0.2, 0, 0, -0.16, 0x4d5257),
    ...[-3.5, 0, 3.5].map((x) => block(0.18, 3, 0.18, x, -3, -0.6, 0x4d5257)),
  ]);

  for (const side of sides) {
    [19.4, 36, 54, 75].forEach((row, rowIndex) => {
      for (const span of openSpans(site, side)) {
        let start = span.from + 2 + random() * 5;
        while (start < span.to - 14) {
          const place = route.placeAt(start);
          const v = site.pick(rowIndex === 0 ? fronts[place!] ?? frontRow : backs[place!] ?? backRows);
          const length = v.bays * BAY;
          const s = start + length / 2;
          if (s + length / 2 > span.to - 1) break;
          const crossing = site.roads.find((c) => Math.abs(c - s) < length / 2 + 7);
          if (crossing) {
            start = crossing + 7.5;
            continue;
          }
          start += length + 0.7 + random() * 1.6;
          if (!isKind(s, "city") || OWN_BUILDINGS.includes(route.placeAt(s)!) || (rowIndex === 0 && OWN_FRONT.includes(route.placeAt(s)!))) continue;
          // Deeper buildings in the front row stand further back, clear of the pavement
          const lateral = site.out(side, row + (rowIndex ? 0 : (v.depth - 10) / 2));
          if (site.blocked(s, lateral, v.depth / 2 + 8)) continue;
          layout.add(v.geometry, kit.facades[v.style], s, layout.place(s, lateral, STREET_Y - site.sink(s, length), random() < 0.5 ? 0 : Math.PI), site.pick(place === "brick" && v.style === "tile" ? bricks : kit.palettes[v.style]));
          const face = lateral - side * (v.depth / 2);
          if (rowIndex === 0) {
            const shop = Math.floor(random() * SHOP_ROWS);
            layout.add(shopGeometry[shop], kit.shop, s, layout.place(s, face - side * 0.2, STREET_Y + 1.65, 0, size(1, 1, length - 0.4)));
            if (shop < 3) {
              layout.add(kit.flat, kit.pool, s, layout.place(s, face - side * 3, STREET_Y + 0.17, 0, size(7, 1, length * 1.25)), shopLight[shop]);
              layout.add(kit.flat, kit.streak, s, layout.place(s, face - side * 3.6, STREET_Y + 0.03, 0, size(3.4, 1, 20)), shopLight[shop]);
            }
            if (place === "neon") {
              // Tubes of light up both corners, and signs stacked right up the building
              const height = v.floors * FLOOR;
              for (const end of [-1, 1]) {
                const color = site.pick(neon);
                layout.add(kit.box, kit.lit, s, layout.place(s + end * (length / 2 - 0.12), face - side * 0.14, STREET_Y + 3.6 + (height - 3.6) / 2, 0, size(0.16, height - 3.6, 0.16)), color);
                for (let y = 6.1; y < height - 3 && y < 24; y += 5) {
                  if (random() < 0.3) continue;
                  const sign = site.pick(kit.signs);
                  const z = s + end * (length / 2 - 0.7);
                  layout.add(sign.geometry, sign.material, z, layout.place(z, face - side * 0.8, y, 0, size(1.25, 1, 1)));
                  if (y < 12) site.glow(z, face - side * 0.8, y, sign.light.getHex(), 0.4);
                }
              }
              layout.add(kit.box, kit.lit, s, layout.place(s, face - side * 0.14, STREET_Y + height, 0, size(0.16, 0.16, length)), site.pick(neon));
              layout.add(kit.flat, kit.streak, s, layout.place(s, face - side * 3.2, STREET_Y + 0.035, 0, size(2.6, 1, 24)), site.pick(neon));
              continue;
            }
            // Offices and brick fronts are quieter
            const quiet = place === "skyline" || place === "brick";
            const count = quiet ? (random() < 0.25 ? 1 : 0) : v.floors > 3 ? 1 + Math.floor(random() * 2) : random() < 0.6 ? 1 : 0;
            for (let i = 0; i < count; i++) {
              const sign = site.pick(kit.signs);
              const z = s + (i ? -1 : 1) * (length / 2 - 0.7);
              const reach = v.balconies ? 1.8 : 0.7;
              layout.add(sign.geometry, sign.material, z, layout.place(z, face - side * reach, 6.1));
              layout.add(kit.flat, kit.streak, z, layout.place(z, face - side * 3.2, STREET_Y + 0.035, 0, size(1.8, 1, 22)), sign.light);
              site.glow(z, face - side * reach, 6, sign.light.getHex(), 0.35);
            }
          } else if (rowIndex === 1 && random() < (place === "neon" ? 0.5 : place === "tower" || place === "brick" || place === "canal" ? 0 : 0.14)) {
            const y = v.floors * FLOOR + 3.9;
            const turn = side * -0.7;
            layout.add(site.pick(kit.boards), kit.board, s, layout.place(s, face, y, turn));
            layout.add(boardFrame, kit.props, s, layout.place(s, face, y, turn));
          }
          if (v.floors > 12) site.glow(s, lateral, v.floors * FLOOR + 3.5, 0xff2010, 1.2);
        }
      }
    });
  }

  // Distant towers, kept clear of rivers, hills and the rest of the line
  if (sides.length < 2) return;
  const spans = openSpans(site, 1);
  const towers = [0, 1, 2].map((i) => variant(i === 1 ? "office" : "glass", 24, 26 + i * 8, 8));
  for (let i = 0; i < data.length / 30; i++) {
    const s = random() * data.length;
    const x = (random() < 0.5 ? -1 : 1) * site.between(125, 385);
    const p = route.offsetAt(s, x);
    if (!isKind(s, "city") && (!site.other || random() < 0.85)) continue;
    if (!spans.some((z) => s > z.from + 25 && s < z.to - 25)) continue;
    if (route.distanceToTrack(p.x, p.z) < 110 || site.blocked(s, x, 26)) continue;
    const tower = site.pick(towers);
    const stretch = 0.7 + random() * 0.6;
    layout.add(tower.geometry, kit.facades[tower.style], s, layout.place(s, x, STREET_Y, random() * 3, size(1, stretch, 1)), site.pick(kit.palettes[tower.style]));
    for (const d of [-9, 9]) site.glow(s + d, x + d, tower.floors * FLOOR * stretch + 1, 0xff2010, 1.6);
  }
}

function buildHouses(site: Site, sides: number[], isKind: IsKind) {
  const { layout, kit, data, random } = site;
  const houses = [houseGeometry(random, 3, 8, false), houseGeometry(random, 4, 7, false), houseGeometry(random, 3, 7, false), houseGeometry(random, 4, 9, false)];
  const cottages = [houseGeometry(random, 3, 7, true), houseGeometry(random, 4, 8, true), houseGeometry(random, 5, 8, true)];
  const flats = [
    { bays: 5, geometry: buildingGeometry({ depth: 9, floors: 3, bays: 5, balconies: true }, random) },
    { bays: 4, geometry: buildingGeometry({ depth: 9, floors: 4, bays: 4, balconies: true }, random) },
  ];
  const crown = crownGeometry(random);
  const hedge = paint(new THREE.BoxGeometry(0.7, 1.15, 1), 0xffffff);
  const greens = [0x44592f, 0x55693a, 0x3a4d2b].map((c) => new THREE.Color(c));
  /** Boards bleached by salt wind. */
  const weathered = [0x8d8a80, 0x6f7f86, 0xa39a86, 0x5f6e74].map((c) => new THREE.Color(c));

  for (const side of sides) {
    [19, 33, 47, 62, 80].forEach((row, rowIndex) => {
      for (const span of openSpans(site, side)) {
        let s = span.from + site.between(6, 14);
        while (s < span.to - 9) {
          const village = isKind(s, "village");
          const clear = site.roads.find((c) => Math.abs(c - s) < 15);
          if (clear) {
            s = clear + 15.5;
            continue;
          }
          if (!isKind(s, "suburb", "village") || OWN_BUILDINGS.includes(site.route.placeAt(s)!) || (village && (rowIndex > 2 || random() < 0.12 + rowIndex * 0.2))) {
            s += 12;
            continue;
          }
          // Leave room for the shrine and its approach
          if (side < 0 && rowIndex < 3 && data.festival && Math.abs(s - shrineAt(data.festival)) < 13) {
            s = shrineAt(data.festival) + 13.5;
            continue;
          }
          const lateral = site.out(side, row + site.between(-0.8, 0.8));
          if (site.blocked(s, lateral, 10)) {
            s += 8;
            continue;
          }
          const turn = random() < 0.5 ? 0 : Math.PI;
          if (!village && random() < 0.13) {
            const flat = site.pick(flats);
            layout.add(flat.geometry, kit.facades.apartment, s, layout.place(s, lateral, STREET_Y, turn), site.pick(kit.palettes.apartment));
            s += flat.bays * BAY + site.between(3, 6);
            continue;
          }
          const geometry = site.pick(village && random() < 0.6 ? cottages : houses);
          const quarter = random() < 0.35 ? Math.PI / 2 : 0;
          const tints = site.route.placeAt(s) === "harbour" ? weathered : kit.palettes.house;
          layout.add(geometry, kit.facades.old, s, layout.place(s, lateral, STREET_Y - site.sink(s, 12), turn + quarter), site.pick(tints));
          if (rowIndex === 0) {
            const edge = lateral - side * 5.1;
            layout.add(hedge, kit.lowProps, s, layout.place(s + 2, edge, STREET_Y + 0.72, 0, size(1, site.between(0.8, 1.2), 7)), site.pick(greens));
            layout.add(kit.box, kit.lowProps, s, layout.place(s - 3.6, edge, STREET_Y + 0.6, 0, size(0.18, 1.1, 3)), new THREE.Color(0xc9c1b2));
          }
          if (random() < 0.5) {
            const scale = site.between(0.7, 1.25);
            const z = s + 7.5;
            const x = lateral + site.between(-3, 3);
            const spin = random() * 6;
            layout.add(kit.trunk, kit.props, z, layout.place(z, x, STREET_Y, spin, size(scale, scale, scale)));
            layout.add(crown, kit.foliage[random() < 0.3 ? 1 : 0], z, layout.place(z, x, 2.75 * scale - 0.2, spin, size(scale, scale, scale)));
          }
          s += site.between(13.5, 18);
        }
      }
    });
  }
}

const MAX_CARS = 56;
const MAX_BUSES = 6;

/** City bus facing -z. */
function busGeometry() {
  const windows = [-3.6, -1.8, 0, 1.8, 3.6].flatMap((z) => [-1.16, 1.16].map((x) => block(0.03, 0.85, 1.6, x, 1.95, z, 0x1a222a)));
  return merge([
    block(2.3, 2.35, 9.8, 0, 1.6, 0, 0xf2efe4), block(2.32, 0.5, 9.82, 0, 1.05, 0, 0x2f8f5b), block(2.32, 0.12, 9.82, 0, 1.4, 0, 0xe7a93a),
    block(2.1, 0.18, 8.6, 0, 2.86, 0, 0xd9d6cc), block(2, 1.1, 0.04, 0, 1.95, -4.91, 0x141b22), block(1.7, 0.6, 0.04, 0, 2.05, 4.91, 0x141b22),
    ...windows,
    ...[-3.1, 2.9].flatMap((z) => [-1.02, 1.02].map((x) => paint(new THREE.CylinderGeometry(0.46, 0.46, 0.26, 14).rotateZ(Math.PI / 2).translate(x, 0.46, z), 0x15171a))),
  ]);
}

function busLights() {
  return merge([
    block(1.5, 0.24, 0.05, 0, 2.68, -4.93, 0xffa62b),
    ...[-0.85, 0.85].flatMap((x) => [block(0.32, 0.2, 0.05, x, 0.8, -4.93, 0xfff2d0), block(0.2, 0.36, 0.05, x, 1, 4.93, 0xff2a18)]),
  ]);
}

function buildTraffic(site: Site, streets: Map<number, Span[]>) {
  const { layout, data } = site;
  const vehicle = getVehicle(site);
  const cars = [...streets].flatMap(([side, spans]) => spans.flatMap((span) => {
    const spacing = data.scenery.find((z) => span.from < z.to && span.to > z.from)?.kind === "village" ? 190 : 95;
    const count = Math.floor((span.to - span.from) / spacing);
    return Array.from({ length: count }, (_, i) => ({
      side, span, bus: i % 5 === 3, s: span.from + (i + site.random() * 0.5) * spacing, speed: 7.5 + (side < 0 ? 1.2 : 0), color: vehicleColor(site),
    }));
  }));
  const meshes = [
    new THREE.InstancedMesh(vehicle.body, vehicle.paint, MAX_CARS),
    new THREE.InstancedMesh(vehicle.trim, vehicle.paint, MAX_CARS),
    new THREE.InstancedMesh(vehicle.lamps, vehicle.lights, MAX_CARS),
  ];
  meshes[0].setColorAt(0, new THREE.Color());
  for (const mesh of meshes) mesh.frustumCulled = false;
  meshes[0].castShadow = true;
  layout.root.add(...meshes);
  const buses = [
    new THREE.InstancedMesh(busGeometry(), vehicle.paint, MAX_BUSES), new THREE.InstancedMesh(busLights(), vehicle.lights, MAX_BUSES),
  ];
  for (const mesh of buses) mesh.frustumCulled = false;
  buses[0].castShadow = true;
  layout.root.add(...buses);

  return (dt: number, position: number) => {
    let shown = 0;
    let shownBuses = 0;
    for (const [i, car] of cars.entries()) {
      if (!isAbout(i, site.traffic)) continue;
      const direction = car.side < 0 ? 1 : -1;
      const { from, to } = car.span;
      car.s += direction * car.speed * dt;
      if (car.s > to - 4) car.s = from + 4;
      if (car.s < from + 4) car.s = to - 4;
      if (!site.near(position, { from: car.s, to: car.s }, 650, 160)) continue;
      if (car.bus ? shownBuses >= MAX_BUSES : shown >= MAX_CARS) continue;
      const matrix = layout.place(car.s, site.out(car.side, 10), STREET_Y, direction > 0 ? 0 : Math.PI);
      if (car.bus) {
        for (const mesh of buses) mesh.setMatrixAt(shownBuses, matrix);
        shownBuses++;
        continue;
      }
      for (const mesh of meshes) mesh.setMatrixAt(shown, matrix);
      meshes[0].setColorAt(shown, car.color);
      shown++;
    }
    for (const mesh of meshes) {
      mesh.count = shown;
      mesh.instanceMatrix.needsUpdate = true;
    }
    meshes[0].instanceColor!.needsUpdate = true;
    for (const mesh of buses) {
      mesh.count = shownBuses;
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
}

/** Beside Tsukimidai, inside the bend of the line that joins there. */
const LANDMARK = { s: 2170, lateral: -260 };

/** A red and white broadcasting tower standing over the city. */
export function buildLandmark(site: Site, at = LANDMARK) {
  const { layout, kit, route } = site;
  const tower = new THREE.Group();
  const red = cityMaterial({ color: 0xd8482a, emissive: 0xff5a24, roughness: 0.6 });
  const white = cityMaterial({ color: 0xf0ebe2, emissive: 0xffc080, roughness: 0.6 });
  kit.glowing(red, 0, 0.9);
  kit.glowing(white, 0, 0.8);
  const beams: THREE.Matrix4[][] = [[], []];
  const up = new THREE.Vector3(0, 1, 0);
  const halfWidth = (y: number) => 1 + 23 * Math.exp(-y / 42);
  const strut = (a: THREE.Vector3, b: THREE.Vector3, thickness: number, kind: number) => {
    const direction = b.clone().sub(a);
    const turn = new THREE.Quaternion().setFromUnitVectors(up, direction.clone().normalize());
    beams[kind].push(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), turn, size(thickness, direction.length(), thickness)));
  };
  const corner = (i: number, y: number) => {
    const w = halfWidth(y);
    return new THREE.Vector3([w, w, -w, -w][i % 4], y, [w, -w, -w, w][i % 4]);
  };
  for (let level = 0; level < 20; level++) {
    const y = level * 7.5;
    const kind = Math.floor(level / 3) % 2;
    for (let i = 0; i < 4; i++) {
      strut(corner(i, y), corner(i, y + 7.5), 1.3 - level * 0.045, kind);
      strut(corner(i, y), corner(i + 1, y + 7.5), 0.45, kind);
      strut(corner(i + 1, y), corner(i, y + 7.5), 0.45, kind);
      strut(corner(i, y), corner(i + 1, y), 0.5, kind);
    }
  }
  const unit = new THREE.BoxGeometry(1, 1, 1);
  beams.forEach((matrices, kind) => {
    const mesh = new THREE.InstancedMesh(unit, kind ? white : red, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    tower.add(mesh);
  });
  for (const [y, w, h] of [[62, 15, 7], [118, 6, 4]]) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), white);
    deck.position.y = y;
    tower.add(deck);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 1, 38, 8), red);
  mast.position.y = 168;
  tower.add(mast);
  const p = route.offsetAt(at.s, at.lateral);
  tower.position.set(p.x, layout.heightAt(at.s) - 0.6, p.z);
  layout.root.add(tower);
  for (const x of [-20, 0, 20]) for (const z of [-20, 0, 20]) site.obstacles.push(new THREE.Vector3(p.x + x, 0, p.z + z));
}
