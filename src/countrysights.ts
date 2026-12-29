import * as THREE from "three";
import { SEA_Y } from "./coast.ts";
import { size } from "./layout.ts";
import { addSteam } from "./mountain.ts";
import {
  block, buildingGeometry, cityMaterial, crownGeometry, houseGeometry, merge, paint, palmGeometry, tube, woodlandGeometry,
} from "./models.ts";
import {
  ball, bar, clumpShape, cone, drift, flowerMaterial, gather, moving, pineTrunk, plantPine, ridge, shadowed, slab, tint, tints, windowMaterial, type Builder,
} from "./sights.ts";
import { STREET_Y } from "./site.ts";
import { smooth } from "./terrain.ts";
import { JP_FONT, canvasTexture, grainTexture } from "./textures.ts";

const GROUND = -0.62;

/** Kazamizaka: pastel Western-style houses climbing a hill on both sides, with a chapel and weathercocks. */
export const hillside: Builder = (site, span) => {
  const { layout, kit, data, random } = site;
  const { stop } = data.stations.find((st) => st.name === "Kazamizaka")!;
  const end = span.to - 90;
  /** How much of the hill there is at a point along the line. The other line runs through a valley of its own. */
  const full = (s: number) => {
    const start = span.from ? smooth((s - span.from) / 85) : 1;
    return site.across.reduce((least, a) => Math.min(least, smooth((Math.abs(s - a) - 20) / 42)), start * (1 - smooth((s - end) / 85)));
  };
  const rise = (s: number, away: number) => 27 * smooth((away - 25) / 105) * full(s);
  const ground = (s: number, lateral: number) => GROUND + 0.1 + rise(s, Math.abs(lateral));
  const away = [15.4, 25, 32, 40, 50, 60, 72, 86, 100, 116, 132, 150, 190, 250];
  for (const side of [-1, 1]) {
    const laterals = away.map((d) => side * d);
    // The far side of the hill comes back down behind the houses
    layout.surface(span.from, span.to, side < 0 ? laterals.reverse() : laterals, (s, lateral) => ground(s, lateral) - 28 * smooth((Math.abs(lateral) - 150) / 90) * full(s), kit.grass, 6, 10);
    site.reserve(span.from ? span.from + 30 : -60, span.to - 40, side < 0 ? -190 : 25, side < 0 ? -25 : 190);
  }

  // Grass carries on under a raised line where the other one passes through
  if (site.deck) for (const a of site.across) layout.ribbon([[-15.4, GROUND + 0.06], [site.out(1, 15.4), GROUND + 0.06]], a - 60, a + 60, kit.grass, 6);

  const walls = [0xecc7a6, 0xa9c8d4, 0xebdfb4, 0xbdd2ae, 0xe2b4aa, 0xcfc4dc];
  const roofs = [0x4c6f63, 0x8a4334, 0x4a5a70, 0x6b4a3a];
  const panes = windowMaterial(site);
  /** Clapboard walls, a steep roof with a cross gable, a porch and a brick chimney. */
  const villa = (kind: number) => {
    const [length, depth, height] = [[11, 9, 6.4], [9, 9, 7], [13, 8.5, 6.2]][kind % 3];
    const [wall, roof, white] = [walls[kind % 6], roofs[kind % 4], 0xfaf8f2];
    const parts = [
      block(depth, height, length, 0, height / 2, 0, wall), block(depth + 0.4, 0.8, length + 0.4, 0, 0.2, 0, 0x8f5a48), ridge(depth + 1.2, length + 1.1, 4.4, height, roof),
      ...Array.from({ length: 11 }, (_, i) => block(depth + 0.05, 0.04, length + 0.05, 0, 0.9 + i * (height - 1) / 11, 0, 0xffffff)),
      block(0.9, 3.4, 0.9, depth * 0.22, height + 3.4, -length * 0.3, 0x8f4a38), block(depth + 0.2, 0.3, length + 0.2, 0, height * 0.5, 0, white),
      ...[-1, 1].flatMap((x) => [-1, 1].map((z) => block(0.3, height, 0.3, x * depth / 2, height / 2, z * length / 2, white))),
    ];
    for (const x of [-1, 1]) {
      parts.push(ridge(4.4, 3, 3, 0, roof).rotateY(Math.PI / 2).translate(x * (depth / 2 - 0.4), height - 0.3, 0), block(1.6, 0.2, length * 0.7, x * (depth / 2 + 0.8), 2.9, 0, white));
      for (const z of [-0.33, 0, 0.33]) parts.push(tube(0.09, 2.8, x * (depth / 2 + 1.5), 1.4, z * length, white, 7));
    }
    if (kind % 2) parts.push(tube(1.9, height + 1.4, depth / 2, height / 2 + 0.6, length / 2, wall, 8), cone(2.4, 4.6, depth / 2, height + 3.6, length / 2, roof, 8), tube(0.05, 1.8, depth / 2, height + 6.6, length / 2, 0x2f3438, 5));
    return { geometry: merge(parts), length, depth, height };
  };
  const villas = Array.from({ length: 6 }, (_, i) => villa(i));
  const crown = [crownGeometry(random), crownGeometry(random)];
  const chapel = { s: stop + 240, d: 58 };
  for (const side of [-1, 1]) {
    for (const [row, d] of [20.5, 38, 56, 75, 95, 116].entries()) {
      for (let s = span.from + 4 + site.between(0, 10); s < span.to - (row ? 70 : 8); s += site.between(17, 23) + row * 1.4) {
        const lateral = side * (d + site.between(-1, 1));
        if (site.nearCrossing(s, 14) && row < 4) continue;
        if (site.across.some((a) => Math.abs(s - a) < 27)) continue;
        if (side < 0 && Math.abs(s - chapel.s) < 20 && Math.abs(d - chapel.d) < 16) continue;
        const { geometry, length, depth, height } = site.pick(villas);
        const y = ground(s, side * (d - depth / 2)) - 0.1;
        layout.add(geometry, kit.props, s, layout.place(s, lateral, y, random() < 0.5 ? 0 : Math.PI));
        // A brick base fills the gap where the hill falls away
        layout.add(kit.box, kit.props, s, layout.place(s, lateral, y - 1.1, 0, size(depth + 0.7, 2.6, length + 0.7)), tint(0x9a6652));
        for (const x of [-1, 1]) {
          for (const [z, up] of [[-0.32, 1.7], [0.32, 1.7], [-0.32, height * 0.75], [0, height * 0.75], [0.32, height * 0.75]]) {
            layout.add(kit.box, panes, s, layout.place(s + z * length, lateral + x * depth / 2, y + up, 0, size(0.16, 1.5, 1)));
          }
        }
        if (row < 3) site.glow(s, lateral - side * depth * 0.6, y + 2.4, 0xffcf90, 0.6);
        const [z, scale] = [s + length / 2 + 3.4, site.between(0.9, 1.6)];
        const [tx, ty] = [lateral + site.between(-3, 3), ground(z, lateral)];
        layout.add(kit.trunk, kit.props, z, layout.place(z, tx, ty, s, size(scale, scale, scale)));
        layout.add(site.pick(crown), kit.foliage[random() < 0.25 ? 1 : 0], z, layout.place(z, tx, ty + 2.95 * scale - 0.1, s, size(scale, scale, scale)));
      }
    }
  }

  const y = ground(chapel.s, -chapel.d + 6);
  layout.add(merge([
    block(9, 7, 17, 0, 3.5, 0, 0xfbfaf5), ridge(10.2, 18, 6.4, 7, 0x4a5a70), block(5, 15, 5, 0, 7.5, 10, 0xfbfaf5), cone(3.9, 10, 0, 20, 10, 0x4a5a70, 4).rotateY(0),
    block(0.18, 2.2, 0.18, 0, 26, 10, 0xe8c25a), block(1.1, 0.18, 0.18, 0, 26.3, 10, 0xe8c25a), block(11, 4, 19, 0, -1.8, 0, 0x9a6652),
  ]), kit.props, chapel.s, layout.place(chapel.s, -chapel.d, y));
  for (let i = -3; i <= 3; i++) for (const x of [-1, 1]) layout.add(kit.box, panes, chapel.s, layout.place(chapel.s + i * 2.3, -chapel.d + x * 4.55, y + 4, 0, size(0.14, 3, 0.9)));

  // The weathercock the hill is named after, turning with the wind on its own tower
  const [at, lateral] = [stop + 102, 40];
  const foot = ground(at, lateral);
  layout.add(merge([tube(3.2, 13, 0, 6.5, 0, 0xb0604a, 8), tube(3.5, 0.6, 0, 13, 0, 0xf4efe2, 8), cone(4, 6, 0, 16.2, 0, 0x4c6f63, 8), tube(0.09, 4, 0, 20.6, 0, 0x2f3438, 6), block(3.4, 0.1, 0.1, 0, 20.4, 0, 0x2f3438), block(0.1, 0.1, 3.4, 0, 20.4, 0, 0x2f3438)]), kit.props, at, layout.place(at, lateral, foot));
  for (const z of [-1, 1]) for (const up of [4, 9]) layout.add(kit.box, panes, at, layout.place(at + z * 3, lateral, foot + up, 0, size(1.1, 1.8, 0.3)));
  const cock = shadowed(new THREE.Mesh(slab([[-1.7, 0.1], [-2.1, 1.5], [-1.4, 1.1], [-1.2, 1.9], [-0.6, 0.9], [0.5, 0.8], [0.7, 1.7], [1, 2.1], [1.2, 1.8], [1.7, 1.6], [1.25, 1.4], [1.1, 0.3], [0.3, -0.4], [-0.9, -0.4]], 0.14, 0xe8b53a), kit.props));
  layout.place(at, lateral, foot + 22.6, 0.6, size(1.3, 1.3, 1.3)).decompose(cock.position, cock.quaternion, cock.scale);
  const facing = cock.rotation.y;
  moving(site, cock, at, 600, (_, time) => { cock.rotation.y = facing + 0.5 * Math.sin(time * 0.4) + 0.25 * Math.sin(time * 1.1); });
};

/** Shiomi: a beach resort of white hotels, palms, parasols and windsurfers. */
export const resort: Builder = (site, span) => {
  const { layout, kit, random } = site;
  const sand = (d: number) => GROUND - 1.5 - 5.5 * smooth(d / 48);
  const at = (d: number) => 5.2 + d;
  const hotels = [
    { bays: 7, geometry: buildingGeometry({ depth: 11, floors: 7, bays: 7, balconies: true }, random) },
    { bays: 6, geometry: buildingGeometry({ depth: 11, floors: 10, bays: 6, balconies: true }, random) },
    { bays: 9, geometry: buildingGeometry({ depth: 11, floors: 5, bays: 9, balconies: true }, random) },
  ];
  const white = tints([0xfaf8f2, 0xf4f8f8, 0xfdf4ea]);
  const awning = tints([0x35b0b8, 0xf08a5a, 0xf2c94c]);
  for (const [row, d] of [[0, 21], [1, 43]]) {
    for (let s = span.from + 8; s < span.to - 30;) {
      const hotel = site.pick(hotels);
      const middle = s + hotel.bays * 1.5;
      s += hotel.bays * 3 + site.between(6, 13);
      if (site.nearCrossing(middle, 20)) continue;
      layout.add(hotel.geometry, kit.facades.apartment, middle, layout.place(middle, -d - row * 2, STREET_Y), site.pick(white));
      if (!row) {
        layout.add(kit.box, kit.props, middle, layout.place(middle, -d + 6.7, 2.9, 0, size(2.4, 0.18, hotel.bays * 2.8)), site.pick(awning));
        site.glow(middle, -d + 7, 2.2, 0xffd9a0, 0.8);
      }
    }
  }

  const palm = palmGeometry();
  const tree = (s: number, x: number, y: number, scale: number, turn: number) => {
    for (const part of [palm.trunk, palm.leaves]) layout.add(part, kit.props, s, layout.place(s, x, y, turn, size(scale, scale, scale)));
  };
  for (let s = span.from + 6; s < span.to; s += 15) tree(s, at(2.4), sand(2.4) - 0.2, site.between(0.9, 1.15), random() * 6);
  for (let s = span.from + 10; s < span.to; s += 11) tree(s, -30 + site.between(-2, 2), STREET_Y, site.between(0.8, 1.2), random() * 6);

  const summer = cityMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const parasol = merge([tube(0.04, 2.3, 0, 1.15, 0, 0xf4f1ea, 6), ...Array.from({ length: 8 }, (_, i) => paint(new THREE.ConeGeometry(1.5, 0.6, 1, 1, true, (i / 8) * Math.PI * 2, Math.PI / 4).translate(0, 2.3, 0), i % 2 ? 0xffffff : 0xa0a0a0))]);
  const lounger = merge([block(0.65, 0.08, 1.4, 0, 0.32, 0, 0xffffff), paint(new THREE.BoxGeometry(0.65, 0.08, 0.7).rotateX(0.7).translate(0, 0.54, 0.9), 0xffffff), block(0.6, 0.3, 0.06, 0, 0.15, -0.5, 0xb0a894), block(0.6, 0.3, 0.06, 0, 0.15, 0.5, 0xb0a894)]);
  const bright = tints([0xff6b5a, 0x35b0b8, 0xffd23e, 0x5a9af0, 0xff9ac0, 0x6ccf7a]);
  for (let s = span.from + 12; s < span.to - 6; s += site.between(5, 8)) {
    for (const d of [5.5, 10, 14.5]) {
      if (random() < 0.3) continue;
      const [z, x] = [s + site.between(-1.5, 1.5), at(d + site.between(-1, 1))];
      layout.add(parasol, summer, z, layout.place(z, x, sand(x - 5.2) - 0.1, random() * 6), site.pick(bright));
      for (const side of [-1, 1]) layout.add(lounger, summer, z, layout.place(z + side * 0.9, x + 0.4, sand(x - 5.2), Math.PI / 2 + 0.15 * side), site.pick(bright));
    }
  }
  const bathers = [gather(site, (span.from + span.to) / 2 - 60, sand(9), Array.from({ length: 24 }, () => [site.between(-110, 40), at(site.between(6, 12)), random() * 6] as [number, number, number]), bright),
  gather(site, (span.from + span.to) / 2 + 110, sand(9), Array.from({ length: 18 }, () => [site.between(-50, 60), at(site.between(6, 12)), random() * 6] as [number, number, number]), bright)];
  // Summer things are put away in the cold months and when it snows, and nobody lies on the beach
  let snowing = false;
  const tidy = () => {
    summer.visible = !snowing && kit.seasons.has(["spring", "summer"]);
    for (const crowd of bathers) crowd.visible = summer.visible;
  };
  kit.seasons.follow(tidy);
  kit.changes.push((c) => { snowing = c.snow > 0; tidy(); });

  // Beach houses on stilts, surfboards and the lifeguard's chair
  const hut = merge([
    block(5, 0.2, 8, 0, 1.1, 0, 0xb98f5e), ...[-2.2, 2.2].flatMap((x) => [-3.6, 0, 3.6].map((z) => tube(0.12, 4.2, x, 1.2, z, 0x9a744a, 6))), block(2.4, 2.1, 7.4, -1.1, 2.2, 0, 0xf6f1e2),
    paint(new THREE.CylinderGeometry(0.6, 4.4, 1.7, 4, 1).rotateY(Math.PI / 4).scale(0.95, 1, 1.4).translate(0, 4.1, 0), 0xc9a868), block(0.1, 0.8, 7.4, 2.4, 1.6, 0, 0x35b0b8),
  ]);
  const boards = merge([0, 1, 2, 3, 4].map((i) => paint(new THREE.SphereGeometry(1, 10, 8).scale(0.27, 1.25, 0.05).rotateX(0.18).translate(i * 0.62, 1.2, 0), [0xff6b5a, 0xf6f8f5, 0x35b0b8, 0xffd23e, 0x5a9af0][i])));
  for (const s of [2255, 2425, 2468, 2580]) {
    layout.add(hut, kit.props, s, layout.place(s, at(7), sand(7) - 0.4));
    layout.add(boards, summer, s, layout.place(s + 6.5, at(5.5), sand(6) - 0.1, 1.2));
    site.glow(s, at(8), sand(7) + 2.6, 0xffd9a0, 1.2);
  }
  layout.add(merge([...[-0.7, 0.7].flatMap((x) => [bar([x, 0, -0.9], [x * 0.7, 3, -0.4], 0.07, 0xf4f1ea), bar([x, 0, 0.9], [x * 0.7, 3, 0.4], 0.07, 0xf4f1ea)]), block(1.4, 0.12, 1.1, 0, 3, 0, 0xe0483a), block(0.12, 1, 1.1, -0.6, 3.5, 0, 0xe0483a), tube(0.03, 3, 0.6, 5, 0.5, 0xf4f1ea, 5), block(0.04, 0.7, 1, 0.6, 6.2, 0, 0xffd23e)]), summer, 2395, layout.place(2395, at(13), sand(13)));

  // A pier with a pavilion at the end
  const pier = 2640;
  layout.add(kit.box, kit.props, pier, layout.strut([pier, at(0.4), -0.7], [pier, 78, -0.7], 0.3, 4), tint(0xb0885a));
  for (let x = 12; x < 78; x += 6) for (const d of [-1.7, 1.7]) layout.add(tube(0.16, 9, 0, -4, 0, 0x7a5c3e, 6), kit.props, pier, layout.place(pier + d, x, -0.6));
  for (const d of [-1.9, 1.9]) layout.add(kit.box, kit.props, pier, layout.strut([pier + d, at(0.4), 0.4], [pier + d, 78, 0.4], 0.1), tint(0xfaf8f2));
  layout.add(merge([tube(5, 0.4, 0, 0, 0, 0xb0885a, 8), ...Array.from({ length: 8 }, (_, i) => tube(0.13, 3.4, Math.cos((i / 8) * 6.283) * 4.2, 1.8, Math.sin((i / 8) * 6.283) * 4.2, 0xfaf8f2, 6)), cone(5.4, 2.6, 0, 4.8, 0, 0x35b0b8, 8)]), kit.props, pier, layout.place(pier, 80, -0.6));
  for (let x = 14; x < 82; x += 11) site.glow(pier, x, 1, 0xffe0a8, 1);

  // Windsurfers tacking to and fro
  const sails = merge([paint(new THREE.SphereGeometry(1, 10, 6).scale(0.35, 0.09, 1.5), 0xf6f8f5), slab([[-0.2, 0.3], [1.9, 0.9], [2.1, 1.9], [0, 4.6]], 0.05, 0xffffff).rotateY(Math.PI / 2), paint(new THREE.CapsuleGeometry(0.16, 0.8, 3, 7).rotateX(0.35).translate(0.5, 0.9, 0.2), 0x2a3440)]);
  const surfers = new THREE.InstancedMesh(sails, summer, 12);
  const riders = Array.from({ length: 12 }, (_, i) => ({ s: site.between(span.from, span.to), x: site.between(34, 92), phase: i * 1.7, reach: site.between(20, 45) }));
  riders.forEach((_, i) => surfers.setColorAt(i, bright[i % 6]));
  surfers.frustumCulled = false;
  moving(site, surfers, (span.from + span.to) / 2, 800, (_, time) => {
    riders.forEach(({ s, x, phase, reach }, i) => {
      const t = time * 0.12 + phase;
      surfers.setMatrixAt(i, layout.place(s + Math.sin(t) * reach, x + Math.sin(t * 0.7) * 6, SEA_Y + 0.12 + 0.08 * Math.sin(time * 1.4 + phase), Math.cos(t) > 0 ? 0.3 : Math.PI - 0.3).multiply(new THREE.Matrix4().makeRotationZ(0.16 * Math.sin(time * 0.8 + phase))));
    });
    surfers.instanceMatrix.needsUpdate = true;
  });
};

/** Kamomegaura: a working fishing port with a market hall, drying squid and flags for a good catch. */
export const harbour: Builder = (site) => {
  const { layout, kit, random } = site;
  const quay = -0.75;
  // Market hall: open sides under a wide blue roof
  const [from, to] = [3302, 3392];
  const hall = merge([
    ...Array.from({ length: 7 }, (_, i) => [-3.3, 3.3].map((x) => tube(0.13, 4.6, x, 2.3, -14.4 + i * 4.8, 0xe4e7e6, 7))).flat(), ridge(8.6, 30, 1.7, 4.6, 0x2f6fae), block(8.2, 0.16, 29.8, 0, 4.6, 0, 0xdfe5e6),
    ...Array.from({ length: 22 }, (_, i) => block(1, 0.42, 0.7, -2 + (i % 4) * 1.25, 0.2 + (i % 3 === 0 ? 0.42 : 0), -13 + i * 1.2, [0x3f8fd0, 0xf4f4f0, 0xe0a52e][i % 3])),
    ...Array.from({ length: 14 }, (_, i) => ball(0.2, -2 + (i % 4) * 1.25, 0.46, -13 + i * 1.9, i % 2 ? 0xc4553f : 0xb8c4cc, [2, 0.5, 0.8], 6)),
  ]);
  for (const s of [from + 15, to - 14]) {
    layout.add(hall, kit.props, s, layout.place(s, 10, quay));
    for (const d of [-9, 0, 9]) {
      layout.add(kit.box, kit.lit, s, layout.place(s + d, 10, quay + 4.4, 0, size(0.14, 0.08, 3)), tint(0xeaf4ff));
      site.glow(s + d, 10, quay + 4.2, 0xdcecff, 0.8);
    }
  }
  gather(site, 3347, quay, Array.from({ length: 16 }, () => [site.between(-42, 42), site.between(7.6, 12.4), random() * 6] as [number, number, number]), tints([0x2a5f9a, 0xf0a030, 0x3a3f46, 0xe8ecec]));

  // Squid drying on lines in the sun
  const squid = slab([[0, 0.5], [0.2, 0.28], [0.13, 0.2], [0.14, -0.2], [0.24, -0.5], [0.06, -0.3], [0, -0.55], [-0.06, -0.3], [-0.24, -0.5], [-0.14, -0.2], [-0.13, 0.2], [-0.2, 0.28]], 0.03, 0xf3dcc4).rotateY(Math.PI / 2);
  for (let s = 3402; s < 3458; s += 6) {
    for (const x of [8.2, 10.4]) {
      for (const [d, tall] of [[0, 2.5], [6, 2.5]]) layout.add(tube(0.05, tall, 0, tall / 2, 0, 0x8f7a5c, 5), kit.props, s, layout.place(s + d, x, quay));
      layout.add(kit.box, kit.lowProps, s, layout.place(s + 3, x, quay + 2.4, 0, size(0.03, 0.03, 6)), tint(0x8f7a5c));
      for (let i = 0; i < 9; i++) layout.add(squid, kit.props, s, layout.place(s + 0.7 + i * 0.6, x, quay + 1.84, site.between(-0.5, 0.5)));
    }
  }

  // Big-catch flags on every mast, and squid boats hung with lamps
  const banner = canvasTexture(256, 160, (ctx) => {
    const stripes = ["#d8331f", "#f5c52a", "#1f66b8", "#1f9a5a"];
    stripes.forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, i * 40, 256, 40);
    });
    ctx.fillStyle = "#fff8ea";
    ctx.beginPath();
    ctx.arc(128, 80, 62, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#c4281a";
    ctx.font = `bold 58px ${JP_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("大漁", 128, 84);
  });
  const flag = new THREE.PlaneGeometry(3, 1.9, 8, 1).translate(1.5, 0, 0);
  const cloth = cityMaterial({ map: banner, side: THREE.DoubleSide }, 0.7, 0.2);
  const poles = Array.from({ length: 12 }, (_, i) => 3304 + i * 13.5);
  const pole = tube(0.06, 7.4, 0, 3.7, 0, 0xd9dcd8, 6);
  for (const s of poles) layout.add(pole, kit.props, s, layout.place(s, 14.7, quay));
  const flags = new THREE.InstancedMesh(flag, cloth, poles.length);
  flags.frustumCulled = false;
  const { position } = flag.attributes;
  moving(site, flags, 3380, 700, (_, time) => {
    // Ripples run along the cloth
    for (let i = 0; i < position.count; i++) position.setZ(i, Math.sin(position.getX(i) * 2.4 - time * 5) * 0.2 * (position.getX(i) / 3));
    position.needsUpdate = true;
    poles.forEach((s, i) => flags.setMatrixAt(i, layout.place(s, 14.7, quay + 6.3, -0.4 + 0.2 * Math.sin(time * 0.8 + i))));
    flags.instanceMatrix.needsUpdate = true;
  });
  const lamp = ball(0.24, 0, 0, 0, 0xffffff, [1, 1.25, 1], 8);
  const trawler = merge([
    slab([[-9, 3.4], [-7, 0], [7, 0], [8, 2.4]], 4.4, 0xf4f3ee).rotateY(-Math.PI / 2), block(4.5, 0.3, 15.4, 0, 2.3, 0, 0x2a6fa8), block(3.4, 3, 4.4, 0, 3.9, 2.6, 0xfaf9f4), block(3.5, 0.9, 3.9, 0, 4.4, 2.5, 0x1b242c), block(3.8, 0.24, 5, 0, 5.5, 2.6, 0x2a6fa8),
    tube(0.12, 7, 0, 7, 0.4, 0xc9ccd0, 6), bar([-1.9, 5.7, -6.4], [-1.9, 5.7, 5.4], 0.04, 0xc9ccd0), bar([1.9, 5.7, -6.4], [1.9, 5.7, 5.4], 0.04, 0xc9ccd0), ...[-1.9, 1.9].flatMap((x) => [tube(0.05, 3.4, x, 4, -6.4, 0xc9ccd0, 5)]),
  ]);
  for (const [i, s] of [3322, 3366, 3412, 3452].entries()) {
    layout.add(trawler, kit.props, s, layout.place(s, 31 + (i % 2) * 9, SEA_Y - 0.6, i % 2 ? 0.1 : Math.PI + 0.08));
    for (let k = 0; k < 9; k++) for (const x of [-1.9, 1.9]) layout.add(lamp, kit.lit, s, layout.place(s - 5.8 + k * 1.35, 31 + (i % 2) * 9 + x, SEA_Y + 4.8), tint(0xeafff6));
    site.glow(s, 31 + (i % 2) * 9, SEA_Y + 5, 0xe6fff4, 2.2);
  }

  // Crates, floats and folded nets waiting along the quay
  const crates = merge(Array.from({ length: 11 }, (_, i) => block(1.1, 0.42, 0.75, (i % 2) * 1.2, 0.21 + Math.floor(i / 4) * 0.43, (i % 4) * 0.85, [0x3f8fd0, 0xf0a52e, 0xe8503a, 0xf4f4f0][(i * 7) % 4])));
  const floats = merge(Array.from({ length: 12 }, (_, i) => ball(0.42, (i % 3) * 0.8, 0.4 + Math.floor(i / 6) * 0.62, (i % 6) * 0.42, [0xf08a24, 0xf2d03a, 0xe8503a][i % 3], [1, 1, 1], 9)));
  const net = merge([ball(1.3, 0, 0.1, 0, 0x2f7f78, [1, 0.6, 1.3], 10), ball(1, 1.3, 0.05, 0.8, 0x2f6f9a, [1, 0.6, 1.2], 10)]);
  for (let s = 3396, i = 0; s < 3456; s += 4.6, i++) layout.add([crates, floats, net][i % 3], kit.props, s, layout.place(s, 12 + (i % 2) * 1.2, quay, site.between(-0.3, 0.3)));

  // Ice tower and net store behind the station
  site.reserve(3536, 3580, -34, -21);
  layout.add(merge([block(9, 17, 9, 0, 8.5, 0, 0xeaf1f3), block(9.2, 1.2, 9.2, 0, 14.6, 0, 0x2f6fae), block(9.6, 0.5, 9.6, 0, 17.2, 0, 0x8fa4ae), bar([4.4, 14, 0], [13, 3.4, 0], 0.7, 0x8fa4ae, 8)]), kit.props, 3546, layout.place(3546, -28, STREET_Y));
  const ice = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), kit.bright(new THREE.MeshBasicMaterial({ map: canvasTexture(128, 128, (ctx) => {
    ctx.fillStyle = "#eaf1f3";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#1f66b8";
    ctx.font = `bold 104px ${JP_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("氷", 64, 68);
  }) }), 0.85, 0.8));
  ice.applyMatrix4(layout.place(3541.4, -28, 9.6).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.06)));
  layout.addMesh(ice, 3546);
};

/** Isonoki: wind-bent pines, a sacred tree on a rock in the sea and oyster rafts offshore. */
export const pines: Builder = (site, span) => {
  const { layout, kit, data, random } = site;
  const trunk = pineTrunk();
  const crown = woodlandGeometry(random);
  const shore = (s: number) => 5.2 + 8.2 * smooth((s - data.loop!.from + 70) / 60) * smooth((data.loop!.to + 70 - s) / 60);
  for (let s = span.from; s < span.to + 20; s += site.between(6, 11)) {
    const d = site.between(1.8, 6.5);
    plantPine(site, trunk, crown, s, shore(s) + d, GROUND - 1.7 - d * 0.05, site.between(0.85, 1.35), site.between(-0.5, 0.5));
  }
  for (let i = 0; i < 230; i++) {
    const [s, x] = [site.between(span.from, span.to), -site.between(17, 62)];
    if (site.nearCrossing(s, 6) || (Math.abs(s - 4760) < 15 && x > -46)) continue;
    plantPine(site, trunk, crown, s, x, GROUND, site.between(1.1, 2), random() * 6);
  }
  // A few fishermen's huts under the trees
  const huts = [0, 1].map(() => houseGeometry(random, 3, 7, true));
  for (let s = span.from + 20; s < span.to - 10; s += 47) {
    if (Math.abs(s - 4760) < 26) continue;
    layout.add(site.pick(huts), kit.facades.old, s, layout.place(s, -21 - random() * 5, STREET_Y, random() < 0.5 ? 0 : Math.PI), tint(0x9a8a72));
  }

  // The rock with the sacred pine, its rope and a red gate
  const [at, lateral] = [4808, 40];
  const rock = new THREE.IcosahedronGeometry(1, 4);
  {
    const { position } = rock.attributes;
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      const lump = 1 + 0.15 * Math.sin(x * 6 + z * 4) + 0.1 * Math.cos(z * 10 + y * 7) + 0.05 * Math.sin(x * 19 - y * 13);
      position.setXYZ(i, x * lump, Math.min(y * lump, 0.7 + 0.04 * lump), z * lump);
    }
    rock.computeVertexNormals();
  }
  const stone = kit.wettable(cityMaterial({ map: grainTexture("#6f6a62", ["#5e5952", "#827c72", "#4f4b45", "#8f887c"], 7000, 6) }, 0.3, 0.7), 0.95, 0.45);
  layout.add(rock, stone, at, layout.place(at, lateral, SEA_Y, 0.5, size(14, 9, 17)));
  layout.add(rock, stone, at, layout.place(at + 21, lateral + 9, SEA_Y, 2, size(5, 3.4, 5)));
  layout.add(rock, stone, at, layout.place(at - 19, lateral - 7, SEA_Y, 4, size(4, 2.4, 5)));
  const top = SEA_Y + 6;
  plantPine(site, trunk, crown, at, lateral + 1, top, 3.6, 2.6);
  const rope = merge([
    paint(new THREE.TorusGeometry(1.15, 0.24, 8, 20).rotateX(Math.PI / 2), 0xd9c48a), ...Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2;
      return slab([[-0.2, 0], [0.2, 0], [0.32, -0.5], [0, -0.5], [0.2, -1], [-0.2, -1], [-0.12, -0.55], [-0.3, -0.45]], 0.03, 0xfdfcf8).rotateY(-a + Math.PI / 2).translate(Math.cos(a) * 1.35, -0.2, Math.sin(a) * 1.35);
    }),
  ]);
  layout.add(rope, kit.props, at, layout.place(at, lateral + 0.4, top + 3.6));
  const red = 0xd2452a;
  const gate = merge([...[-1.7, 1.7].map((x) => tube(0.2, 4.4, x, 2.2, 0, red, 10)), block(4.4, 0.28, 0.3, 0, 3.4, 0, red), block(5.6, 0.36, 0.46, 0, 4.5, 0, red), block(6, 0.18, 0.6, 0, 4.76, 0, 0x23262b)]);
  layout.add(gate, kit.props, at, layout.place(at - 6, lateral - 7, top - 0.2, -Math.PI / 4));
  site.glow(at - 6, lateral - 7, top + 2, 0xffb060, 1.8);
  site.glow(at, lateral, top + 1, 0xffc27a, 2.4);

  // Oyster rafts in rows
  const raft = merge([...Array.from({ length: 9 }, (_, i) => tube(0.12, 11, 0, 0, 0, 0xa08a5e, 6).rotateX(Math.PI / 2).translate(-4 + i, 0.1, 0)), ...[-4.6, -1.5, 1.5, 4.6].map((z) => tube(0.13, 9, 0, 0, 0, 0x8f7a52, 6).rotateZ(Math.PI / 2).translate(0, 0.3, z)), ...[-3.6, 3.6].flatMap((x) => [-4.4, 4.4].map((z) => ball(0.5, x, 0, z, 0x2f3438, [1, 0.8, 1], 8)))]);
  for (let i = 0; i < 26; i++) {
    const [s, x] = [span.from - 30 + (i % 9) * 62 + Math.floor(i / 9) * 20, 82 + Math.floor(i / 9) * 26 + site.between(-3, 3)];
    if (Math.abs(s - 4370) < 30) continue;
    layout.add(raft, kit.props, s, layout.place(s, x, SEA_Y, site.between(-0.12, 0.12)));
  }
};

/** Todaimae: striped flower fields on the cape, with white cottages under red roofs. */
export const flowers: Builder = (site, span) => {
  const { layout, kit, random } = site;
  const bands = [
    { d: 16.5, petals: ["#4f86e0", "#6fa4f0", "#3a6cc8", "#a8ccff"], ground: "#5b8fe0" },
    { d: 25.5, petals: ["#fdfdf8", "#f1f0e4", "#ffffff"], ground: "#e9eadc" },
    { d: 34.5, petals: ["#e8508a", "#f48ab4", "#d03a74"], ground: "#dc5f92" },
    { d: 43.5, petals: ["#f6cf2e", "#ffe060", "#e6b81c"], ground: "#e8c234" },
    { d: 52.5, petals: ["#8a5ad0", "#a67ee6", "#6f42b4"], ground: "#8a62cc" },
  ];
  const [from, to] = [Math.max(span.from + 24, 24), span.to - 56];
  site.reserve(from, to, -62, -16);
  const tuft = clumpShape();
  // Another line can run through the fields, and crossings need their road
  const clear = (s: number, x: number) => !site.nearCrossing(s, 7) && !site.obstacles.some((o) => {
    const p = site.route.offsetAt(s, x);
    return Math.hypot(o.x - p.x, o.z - p.z) < 8.5;
  });
  layout.ribbon([[-63, GROUND + 0.05], [-14.6, GROUND + 0.05]], from, to, kit.grass, 6);
  for (const { d, petals, ground } of bands) {
    const soil = cityMaterial({ map: grainTexture(ground, [...petals, "#5f7f3f", "#4f6f35"], 9000, 3.4), side: THREE.DoubleSide }, 0.6, 0.8);
    // Bare earth once the flowers are over
    kit.seasons.follow((season) => soil.color.set(season === "winter" ? 0x6e5a48 : 0xffffff));
    const material = flowerMaterial(site, petals, "#5f8a3f", { count: 34, size: 6 });
    for (let s = from; s < to; s += 9) {
      const x = -d - 4;
      if (!clear(s + 4.5, x)) continue;
      layout.ribbon([[x - 4, GROUND + 0.12], [x - 3.8, GROUND + 0.42], [x + 3.8, GROUND + 0.42], [x + 4, GROUND + 0.12]], s, s + 9, soil, 5);
      for (let i = 0; i < (d < 30 ? 26 : 12); i++) {
        const scale = site.between(0.8, 1.3);
        layout.add(tuft, material, s, layout.place(s + random() * 9, x + site.between(-3.9, 3.9), GROUND + 0.34, random() * 6, size(scale, scale * 0.8, scale)));
      }
    }
  }

  // On the first line that comes here, sunflowers face the sea and bright rowing boats rest on the sand
  if (!site.data.grades) {
    const sunflower = flowerMaterial(site, ["#f7c22a", "#ffd545", "#f0ae1c"], "#4f7f36", { count: 8, size: 13, tall: true, centre: "#5a3416", seasons: ["summer"] });
    for (let s = span.from + 10; s < span.to - 30; s += 0.75) {
      for (const d of [6.3, 7.5]) layout.add(tuft, sunflower, s, layout.place(s + random(), d + random() * 0.8, GROUND, random() * 6, size(1.15, site.between(1.7, 2.2), 1.15)));
    }
    const boat = merge([
      slab([[-2.5, 0.75], [-2, 0], [1.9, 0], [2.7, 0.95]], 1.3, 0xffffff).rotateY(Math.PI / 2), block(1.05, 0.05, 3.9, 0, 0.77, 0, 0x7a5c3e), ...[-1, 0.4].map((z) => block(1.3, 0.09, 0.35, 0, 0.84, z, 0xd9b98a)), bar([0.5, 0.95, -1.8], [0.2, 0.95, 1.8], 0.045, 0xd9b98a),
    ]);
    const paints = tints([0xe8503a, 0x3f86d0, 0xf2c838, 0x4fae72, 0xf4f1ea, 0xf08ab0]);
    for (let s = span.from + 40, i = 0; s < span.to - 40; s += site.between(9, 15), i++) {
      const d = site.between(4.5, 8.5);
      layout.add(boat, kit.props, s, layout.place(s, 6.4 + d, GROUND - 1.5 - 5.5 * smooth(d / 48) + 0.1, Math.PI / 2 + site.between(-0.5, 0.5)), paints[i % 6]);
    }
  }

  // Cottages, and a white fence along the road
  const cottage = merge([
    block(7, 3.4, 9, 0, 1.7, 0, 0xfbfaf5), ridge(8.2, 10, 2.8, 3.4, 0xc2473a), block(0.8, 2.2, 0.8, 1.6, 5.4, -2.6, 0xfbfaf5), block(0.9, 0.24, 0.9, 1.6, 6.5, -2.6, 0xc2473a),
    ...[-1, 1].flatMap((x) => [block(0.12, 2.1, 1, x * 3.52, 1.05, 0, 0x3f78b8), ...[-2.8, 2.8].flatMap((z) => [block(0.1, 1.3, 0.4, x * 3.54, 1.9, z - 0.85, 0x3f78b8), block(0.1, 1.3, 0.4, x * 3.54, 1.9, z + 0.85, 0x3f78b8)])]),
  ]);
  const panes = windowMaterial(site);
  for (let s = from + 8; s < to; s += 39) {
    if (!clear(s, -70) || !clear(s, -66)) continue;
    layout.add(cottage, kit.props, s, layout.place(s, -69, GROUND + 0.2));
    for (const z of [-2.8, 2.8]) layout.add(kit.box, panes, s, layout.place(s + z, -65.5, GROUND + 2.1, 0, size(0.12, 1.2, 1.2)));
    site.glow(s, -64.6, 2, 0xffd9a0, 0.8);
  }
  const fence = merge([...[0.35, 0.8].map((y) => block(0.05, 0.1, 3, 0, y, 0, 0xfcfbf7)), ...Array.from({ length: 6 }, (_, i) => block(0.06, 1.1, 0.14, 0, 0.55, -1.25 + i * 0.5, 0xfcfbf7))]);
  for (let s = from; s < to; s += 3) if (clear(s, -15.4)) layout.add(fence, kit.lowProps, s, layout.place(s + 1.5, -15.4, GROUND + 0.05));
};

/** Kasumidani: steep thatched farmhouses in the valley mist. */
export const thatch: Builder = (site, span) => {
  const { layout, kit, random } = site;
  const straw = cityMaterial({ map: grainTexture("#8f7a50", ["#7d6a43", "#a18b5e", "#6b5a3a", "#b39c6c"], 9000, 3), side: THREE.DoubleSide }, 0.7);
  const roof = (w: number, length: number, rise: number) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape([[-w / 2, 0], [-w / 2 + 0.9, 0], [0, rise - 1.5], [w / 2 - 0.9, 0], [w / 2, 0], [0.35, rise], [-0.35, rise]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2);
    const { uv, position } = g.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getZ(i) / 3, position.getY(i) / 3);
    return g;
  };
  const kinds = [[11, 13, 10.5], [9.5, 11, 9]].map(([w, length, rise]) => ({
    roof: roof(w + 2, length + 1.6, rise).translate(0, 2.7, 0), length,
    walls: merge([
      block(w - 1, 3, length, 0, 1.5, 0, 0x6b5138), block(w - 0.94, 1.1, length + 0.06, 0, 2.1, 0, 0xe6dcc4), slab([[-w / 2 + 0.6, 0], [w / 2 - 0.6, 0], [0, rise - 2]], length - 0.4, 0x7a5f43).translate(0, 2.8, 0),
      ...Array.from({ length: 6 }, (_, i) => block(0.14, 3, length + 0.12, -w / 2 + 1.2 + i * (w - 2.4) / 5, 1.5, 0, 0x4a3524)), tube(0.3, length + 2.4, 0, 0, 0, 0x6f5d3c, 8).rotateX(Math.PI / 2).translate(0, rise + 2.75, 0),
    ]), rise,
  }));
  const panes = windowMaterial(site, 0xffc070);
  const persimmon = [crownGeometry(random), crownGeometry(random)];
  for (const [row, d] of [22, 41, 60].entries()) {
    for (let s = span.from + 14 + row * 9; s < span.to - 8; s += site.between(23, 32)) {
      if (site.nearCrossing(s, 15)) continue;
      const kind = site.pick(kinds);
      const x = -d + site.between(-1.5, 1.5);
      layout.add(kind.roof, straw, s, layout.place(s, x, STREET_Y));
      layout.add(kind.walls, kit.props, s, layout.place(s, x, STREET_Y));
      for (const end of [-1, 1]) {
        for (const [dx, y] of [[-2, 1.7], [2, 1.7], [-1.1, 5], [1.1, 5], [0, 7.6]]) layout.add(kit.box, panes, s, layout.place(s + end * (kind.length / 2 + 0.03), x + dx, STREET_Y + y, 0, size(1.1, 1.1, 0.14)));
      }
      site.glow(s, x + 5.6, 1.8, 0xffb866, 0.8);
      const [z, scale] = [s + 11, site.between(0.9, 1.4)];
      layout.add(kit.trunk, kit.props, z, layout.place(z, x + 3, STREET_Y, s, size(scale, scale, scale)));
      layout.add(site.pick(persimmon), random() < 0.4 ? kit.maple : kit.foliage[0], z, layout.place(z, x + 3, 2.75 * scale - 0.15, s, size(scale, scale, scale)));
    }
  }

  // Water wheel turning beside the road
  const [at, wheelX] = [1562, -16.6];
  const wheel = shadowed(new THREE.Mesh(merge([
    ...[-0.5, 0.5].map((z) => paint(new THREE.TorusGeometry(2.1, 0.12, 6, 28).rotateY(Math.PI / 2).translate(z, 0, 0), 0x5a4230)), tube(0.16, 2, 0, 0, 0, 0x4a3524, 8).rotateZ(Math.PI / 2),
    ...Array.from({ length: 12 }, (_, i) => [paint(new THREE.BoxGeometry(1, 0.7, 0.07).translate(0, 1.95, 0).rotateX((i / 12) * Math.PI * 2), 0x7a5c40), ...[-0.5, 0.5].map((x) => paint(new THREE.BoxGeometry(0.08, 2, 0.08).translate(x, 1, 0).rotateX((i / 12) * Math.PI * 2), 0x5a4230))]).flat(),
  ]), kit.props));
  const pivot = new THREE.Group().add(wheel);
  layout.place(at, wheelX, 1.7).decompose(pivot.position, pivot.quaternion, pivot.scale);
  moving(site, pivot, at, 400, (dt) => { wheel.rotation.x += dt * 0.6; });
  layout.add(merge([block(3, 2.6, 4, 0, 1.3, 0, 0x6b5138), ridge(4.4, 5, 2.2, 2.6, 0x8f7a50)]), kit.props, at, layout.place(at, wheelX - 2.8, STREET_Y));

  // Scarecrows watching the paddies
  const scarecrow = merge([bar([0, 0, 0], [0, 2.1, 0], 0.05, 0x7a5c40), bar([-0.9, 1.5, 0], [0.9, 1.5, 0], 0.05, 0x7a5c40), block(0.7, 0.8, 0.22, 0, 1.25, 0, 0x3f5f9a), block(0.5, 0.3, 0.2, -0.6, 1.45, 0, 0x3f5f9a), block(0.5, 0.3, 0.2, 0.6, 1.45, 0, 0x3f5f9a), ball(0.2, 0, 1.95, 0, 0xf0e4c4, [1, 1.1, 1], 8), cone(0.42, 0.26, 0, 2.2, 0, 0xd0b070, 10)]);
  for (const [i, s] of [1362, 1404, 1470, 1522, 1575, 1624].entries()) {
    const step = i % 3;
    layout.add(scarecrow, kit.props, s, layout.place(s, 10.6 + step * 11, GROUND - step * 2.1 + 0.1, i));
  }

  // Mist lying along the valley
  addSteam(site, Array.from({ length: 12 }, (_, i) => ({ s: span.from - 20 + i * 38, lateral: i % 2 ? 44 : 74, y: -9 - (i % 3) * 2, spread: 30, rise: 5, count: 7 })), 46, 0.16);
  addSteam(site, Array.from({ length: 9 }, (_, i) => ({ s: span.from + i * 50, lateral: -86, y: 7 + (i % 3) * 3, spread: 26, rise: 4, count: 5 })), 42, 0.13);
};

/** Takinoue: a valley of scarlet maples, with a tea garden and a rope bridge over the gorge. */
export const maples: Builder = (site, span) => {
  const { layout, kit, data, random } = site;
  const crowns = [crownGeometry(random), crownGeometry(random)];
  const shades = tints([0xffffff, 0xffe0b0, 0xffd0c0, 0xf6c890]);
  const tree = (s: number, x: number, y: number, scale: number) => {
    layout.add(kit.trunk, kit.props, s, layout.place(s, x, y, s, size(scale, scale, scale)));
    layout.add(site.pick(crowns), kit.maple, s, layout.place(s, x, y + 2.95 * scale - 0.1, s, size(scale * 1.15, scale, scale * 1.15)), site.pick(shades));
  };
  const [from, to] = [2640, data.bridges[0].from - 14];
  for (let s = from; s < to; s += site.between(6, 10)) {
    if (!site.inStation(s, 4)) tree(s, -site.between(9, 12), GROUND, site.between(1.2, 1.9));
    if (Math.abs(s - 2852) > 34) tree(s + 3, site.between(9.5, 14), GROUND, site.between(1.1, 1.8));
  }
  for (let i = 0; i < 130; i++) tree(site.between(from, 2900), -site.between(17, 60), GROUND, site.between(1.3, 2.4));

  // Inns of dark wood between the trees
  const inn = merge([
    block(8, 5.6, 14, 0, 2.8, 0, 0x4e3626), ridge(10.4, 16, 3.4, 5.6, 0x3a4048), ...[-1, 1].flatMap((x) => [block(1.4, 0.16, 15, x * 4.7, 2.9, 0, 0x3a4048), ...Array.from({ length: 8 }, (_, i) => block(0.12, 5.6, 0.12, x * 4.03, 2.8, -6.6 + i * 1.88, 0x33231a))]),
  ]);
  const panes = windowMaterial(site, 0xffc070);
  for (const [s, x] of [[2690, -26], [2742, -31], [2800, -26], [2868, -29]]) {
    layout.add(inn, kit.props, s, layout.place(s, x, STREET_Y));
    for (const side of [-1, 1]) for (let i = 0; i < 7; i++) for (const y of [1.4, 4.2]) layout.add(kit.box, panes, s, layout.place(s - 5.66 + i * 1.88, x + side * 4.02, STREET_Y + y, 0, size(0.1, 1.5, 1.4)));
    site.glow(s, x + 5.4, 2, 0xffb866, 1.2);
  }

  /** Fallen leaves, which are only grass outside autumn. */
  const carpet = (options: THREE.MeshStandardMaterialParameters, glow: number) => {
    const material = cityMaterial(options, glow);
    kit.seasons.tint(material, { spring: [0.42, 1.25, 0.9], summer: [0.3, 1, 0.7], winter: [0.8, 1, 1.4] });
    return material;
  };

  // Red parasols and felt-covered benches facing the valley
  const garden = 2852;
  const parasol = merge([tube(0.05, 2.9, 0, 1.45, 0, 0x2a1c14, 7), cone(1.9, 0.75, 0, 2.95, 0, 0xc42a22, 20), tube(0.16, 0.2, 0, 3.4, 0, 0x2a1c14, 8), paint(new THREE.TorusGeometry(1.45, 0.03, 4, 24).rotateX(Math.PI / 2).translate(0, 2.8, 0), 0xf4e8d0)]);
  const bench = merge([block(2, 0.1, 1, 0, 0.46, 0, 0xb8261f), block(1.9, 0.3, 0.06, 0, 0.26, -0.42, 0x4a3022), block(1.9, 0.3, 0.06, 0, 0.26, 0.42, 0x4a3022), tube(0.07, 0.12, 0.3, 0.57, 0, 0xf4f1e6, 8), tube(0.07, 0.12, -0.4, 0.57, 0.1, 0x4f7a4a, 8)]);
  for (const [i, d] of [-26, -13, 0, 13, 26].entries()) {
    const x = 11.5 + (i % 2) * 3.4;
    layout.add(parasol, kit.props, garden, layout.place(garden + d, x, GROUND));
    for (const side of [-1, 1]) layout.add(bench, kit.props, garden, layout.place(garden + d + side * 1.9, x, GROUND, Math.PI / 2));
    site.glow(garden + d, x, 2, 0xffb866, 0.9);
  }
  gather(site, garden, GROUND, [[-24, 13.6, -1.6], [-22.6, 13.4, -1.8], [-9, 12.2, -1.4], [2.4, 13.4, -1.5], [10, 12.4, 0.4], [16, 16.4, -1.6], [17, 16, -1.5], [29, 13.2, -1.8]]);
  layout.ribbon([[5.6, GROUND + 0.1], [17, GROUND + 0.1]], garden - 36, garden + 36, carpet({ map: grainTexture("#8a4a2c", ["#c4442a", "#d9702f", "#a8351f", "#6b4a2a", "#e0a040"], 6000, 4), side: THREE.DoubleSide }, 0.5), 4);
  layout.ribbon([[-15, GROUND + 0.07], [-8, GROUND + 0.07]], from, to, carpet({ map: grainTexture("#7a5a30", ["#c4442a", "#d9702f", "#a8351f", "#6b6a3a", "#e0a040"], 6000, 4), side: THREE.DoubleSide }, 0.5), 5);

  // Rope bridge, sagging over the drop
  const [{ from: near, to: far }] = data.bridges;
  const y = (s: number) => 0.2 - 7 * Math.sin((Math.PI * (s - near + 6)) / (far - near + 12));
  const wood = tint(0x9a7a54);
  for (let s = near - 6; s < far + 6; s += 2) {
    layout.add(kit.box, kit.lowProps, s, layout.strut([s, 24, y(s)], [s + 1.8, 24, y(s + 1.8)], 0.08, 1.7), wood);
    for (const x of [23.1, 24.9]) {
      layout.add(kit.box, kit.lowProps, s, layout.strut([s, x, y(s) + 1.1], [s + 2, x, y(s + 2) + 1.1], 0.07), tint(0xc9b48a));
      layout.add(kit.box, kit.lowProps, s, layout.strut([s, x, y(s)], [s, x, y(s) + 1.1], 0.04), tint(0xc9b48a));
    }
  }
  drift(site, { from: span.from, to: span.to }, [0xc4361f, 0xe2803a, 0xe8a13c], ["mixed", "autumn"]);
};

export const countryPlaces = { hillside, resort, harbour, pines, flowers, thatch, maples };
