import * as THREE from "three";
import { size } from "./layout.ts";
import { BAY, FLOOR, block, buildingGeometry, cityMaterial, crownGeometry, lightFog, merge, paint, tube, woodlandGeometry } from "./models.ts";
import {
  ball, bar, clumpShape, cone, crescentPoints, drift, fireflies, flowerMaterial, gather, moving, ridge, shadowed, slab, starPoints, tint, tints, windowMaterial, type Builder,
} from "./sights.ts";
import { STREET_Y, type Site } from "./site.ts";
import { addWater, smooth } from "./terrain.ts";
import { JP_FONT, billboard, canvasTexture, grainTexture, showing, sideBySide } from "./textures.ts";

const GROUND = -0.62;
const BRIGHTS = [0xff3d9a, 0x35d4ff, 0xffd034, 0x9a5cff, 0x4dffa6, 0xff5a34];

/** A small sign with one line of text, for gates and stalls. */
const plaque = (text: string, background: string, color: string, width = 512, height = 128) => canvasTexture(width, height, (ctx) => {
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, width - 16, height - 16);
  ctx.fillStyle = color;
  ctx.font = `bold ${height * 0.58}px ${JP_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, width / 2, height * 0.53);
});

/** Hoshimachi: star-topped street gates, giant models on the walls and screens that change. */
export const neon: Builder = (site, span) => {
  const { layout, kit } = site;
  const gate = merge([
    ...[-3.5, 3.5].flatMap((x) => [tube(0.2, 6.4, x, 3.2, 0, 0xd8dbe2, 10), tube(0.34, 0.6, x, 0.3, 0, 0x3b4152, 10)]),
    ...Array.from({ length: 12 }, (_, i) => {
      const at = (k: number): [number, number, number] => [-3.5 * Math.cos((k / 12) * Math.PI), 6.3 + 1.7 * Math.sin((k / 12) * Math.PI), 0];
      return bar(at(i), at(i + 1), 0.16, 0xd8dbe2);
    }),
  ]);
  const star = slab(starPoints(0.95), 0.3, 0xffffff);
  const bulb = ball(0.13, 0, 0, 0, 0xffffff, [1, 1, 1], 6);
  const name = kit.bright(new THREE.MeshBasicMaterial({ map: plaque("星町一番街", "#1a1440", "#ffe27a") }), 0.9, 1.4);
  const board = new THREE.PlaneGeometry(4.6, 1.15);
  const lights = tints(BRIGHTS);
  for (const side of [-1, 1]) {
    for (let s = span.from + 36; s < span.to - 10; s += 54) {
      if (site.nearCrossing(s, 12) || site.blocked(s, site.out(side, 10.9), 5) || site.across.some((a) => Math.abs(a - s) < 12)) continue;
      const x = site.out(side, 10.9);
      layout.add(gate, kit.props, s, layout.place(s, x, STREET_Y));
      layout.add(star, kit.lit, s, layout.place(s, x, STREET_Y + 9), tint(0xffd034));
      for (const turn of [0, Math.PI]) layout.add(board, name, s, layout.place(s + (turn ? 0.2 : -0.2), x, STREET_Y + 6.3, turn));
      for (let i = 1; i < 12; i++) layout.add(bulb, kit.lit, s, layout.place(s, x - 3.5 * Math.cos((i / 12) * Math.PI), STREET_Y + 6.6 + 1.7 * Math.sin((i / 12) * Math.PI), 0), lights[i % 6]);
      site.glow(s, x, STREET_Y + 9, 0xffd034, 0.9);
    }
  }

  // Advertisements that take turns on every screen
  const screens = sideBySide([
    billboard("星町シネマ", "今夜は、満天の星", "#2a1470", "#c2338f"), billboard("各駅ラーメン", "一駅、一杯。", "#c92f18", "#ffb52e"),
    billboard("銀河レコード", "音は、宇宙へ", "#0b5fb0", "#25d0c0"), billboard("ほしソーダ", "はじける、夜。", "#0f9a6a", "#d8f04a"),
  ]);
  const screen = showing(new THREE.PlaneGeometry(9, 4.6), 4)[0];
  const glowing = kit.bright(new THREE.MeshBasicMaterial({ map: screens }), 0.95, 1.5);
  site.updates.push((_, time) => { screens.offset.x = Math.floor(time / 4) / 4; });
  const casing = merge([block(9.4, 5, 0.3, 0, 0, -0.2, 0x1c1f28), block(0.3, 0.3, 3, -3, 0, -1.6, 0x1c1f28), block(0.3, 0.3, 3, 3, 0, -1.6, 0x1c1f28)]);
  for (const [along, side, y] of [[112, 1, 13], [196, -1, 11.5], [290, 1, 14], [372, -1, 13], [470, 1, 12], [560, -1, 14], [640, 1, 13]]) {
    const s = span.from + along;
    if (site.blocked(s, site.out(side, 11.6), 6)) continue;
    const turn = side * -0.75;
    layout.add(screen, glowing, s, layout.place(s, site.out(side, 11.6), y, turn));
    layout.add(casing, kit.props, s, layout.place(s, site.out(side, 11.6), y, turn));
    site.glow(s, site.out(side, 11), y, 0xff8ad0, 1.6);
  }

  // Giant ramen bowl, crab and star hanging over the shops
  const bowl = merge([
    paint(new THREE.SphereGeometry(2, 22, 10, 0, 7, Math.PI / 2, Math.PI / 2).scale(1, 0.85, 1), 0xc8281c), paint(new THREE.TorusGeometry(2, 0.13, 8, 28).rotateX(Math.PI / 2), 0xf6e6c4),
    tube(1.95, 0.1, 0, -0.08, 0, 0xe0a24a, 24), tube(0.9, 0.3, 0, -1.75, 0, 0xc8281c, 16),
    ...[[-0.7, 0.5], [0.5, 0.8], [0.1, -0.7]].map(([x, z]) => cone(0.55, 0.14, x, 0.06, z, 0xf7e9e0, 14, 0.55)), ball(0.5, 0.9, 0.15, -0.3, 0xfff6dc, [1, 0.6, 1]),
    bar([-2.4, 1.5, 0.4], [1, -0.1, 0.2], 0.08, 0x7a3d22), bar([-2.3, 1.8, 0], [1.1, 0, -0.1], 0.08, 0x7a3d22),
  ]);
  const crab = merge([
    ball(1.7, 0, 0, 0, 0xd8371f, [1.15, 0.72, 0.5], 18), ...[-0.5, 0.5].flatMap((x) => [bar([x, 0.9, 0.3], [x * 1.3, 1.7, 0.4], 0.09, 0xd8371f), ball(0.2, x * 1.3, 1.8, 0.45, 0x15171a)]),
    ...[-1, 1].flatMap((x) => [
      ...[0, 1, 2].flatMap((i) => [bar([x * 1.5, -0.2 - i * 0.25, 0], [x * 2.8, 0.4 - i * 0.55, 0.1], 0.13, 0xc62f1a), bar([x * 2.8, 0.4 - i * 0.55, 0.1], [x * 3.3, -0.9 - i * 0.5, 0.1], 0.1, 0xc62f1a)]),
      bar([x * 1.5, 0.5, 0], [x * 2.7, 1.5, 0.1], 0.18, 0xc62f1a), ball(0.62, x * 2.9, 2, 0.1, 0xe0452c, [0.75, 1.1, 0.5]),
    ]),
  ]);
  const big = slab(starPoints(2.6), 0.7, 0xffffff);
  const hang = (shape: THREE.BufferGeometry, material: THREE.Material, along: number, side: number, y: number, turn = 0, color?: THREE.Color) => {
    const [s, x] = [span.from + along, site.out(side, 12.1)];
    if (!site.blocked(s, x, 5)) layout.add(shape, material, s, layout.place(s, x, y, turn), color);
  };
  hang(bowl, kit.props, 238, -1, 9.5);
  hang(crab, kit.props, 334, 1, 10, -0.5);
  hang(bowl, kit.props, 520, 1, 9.5);
  hang(crab, kit.props, 60, -1, 10, 0.5);
  hang(big, kit.lit, 160, 1, 17, -0.4, tint(0xffc62e));
  hang(big, kit.lit, 430, -1, 16, 0.4, tint(0xff5ab0));
};

/** Kawabata: a canal of white-walled storehouses, with carp streamers strung over the water. */
export const canal: Builder = (site, span) => {
  const { layout, kit, random } = site;
  const { from, to, lo, hi } = site.canal!;
  site.reserve(from - 4, to + 4, lo - 3, hi + 1);
  const depth = -3.2;
  layout.ribbon([[lo - 0.2, -0.3], [lo - 0.2, 0.05], [lo + 0.35, 0.05], [lo + 0.35, depth]], from, to, kit.concrete, 3);
  layout.ribbon([[hi - 0.35, depth], [hi - 0.35, 0.05], [hi + 0.2, 0.05], [hi + 0.2, -0.3]], from, to, kit.concrete, 3);
  layout.ribbon([[hi + 0.2, GROUND + 0.05], [-7.2, GROUND + 0.05]], from, to, kit.grass, 5);
  layout.ribbon([[lo - 5, STREET_Y + 0.1], [lo - 0.2, STREET_Y + 0.1]], from, to, kit.paving, 3);
  for (const s of [from, to]) layout.add(kit.box, kit.props, s, layout.place(s, (lo + hi) / 2, -1.6, 0, size(hi - lo, 3.2, 0.5)), tint(0xa29d93));
  addWater(site, (from + to) / 2, (lo + hi) / 2, to - from, hi - lo - 0.6, -2.1);

  // Storehouses: plaster above, tiles set in white mortar below, and a heavy tiled roof
  const kura = (length: number, height: number, plaster: number) => merge([
    block(8, height, length, 0, height / 2, 0, plaster), block(8.12, 1.7, length + 0.12, 0, 0.85, 0, 0x343a42),
    ...Array.from({ length: Math.round(length / 0.9) }, (_, i) => [-1, 1].map((x) => paint(new THREE.BoxGeometry(0.05, 2.2, 0.09).rotateX(i % 2 ? 0.8 : -0.8).translate(x * 4.07, 0.85, -length / 2 + 0.6 + i * 0.88), 0xe9e6dd))).flat(),
    block(8.3, 0.22, length + 0.3, 0, height - 0.5, 0, 0xd6d1c4), ridge(9.6, length + 1.4, 2.5, height, 0x39414a), block(0.4, 0.4, length + 1.6, 0, height + 2.5, 0, 0x2b323a),
    ...[-1, 1].flatMap((x) => [block(0.14, 2.3, 1.7, x * 4.08, 1.15, 0, 0x5a3b28), block(0.5, 0.14, 2.4, x * 4.3, 2.5, 0, 0x39414a)]),
  ]);
  const stores = [kura(9, 6.2, 0xf4f1e8), kura(12, 5.6, 0xefeade), kura(8, 7, 0xf7f4ec)];
  const lengths = [9, 12, 8];
  const panes = windowMaterial(site);
  const row = (side: number, distance: number, start: number, end: number) => {
    for (let s = start; s < end - 12;) {
      const kind = Math.floor(random() * 3);
      const middle = s + lengths[kind] / 2;
      s += lengths[kind] + site.between(1.8, 4.5);
      if (site.nearCrossing(middle, 13)) continue;
      const x = side < 0 ? -distance : site.out(1, distance);
      layout.add(stores[kind], kit.props, middle, layout.place(middle, x, STREET_Y));
      for (const d of [-2.6, 2.6]) {
        for (const face of [-1, 1]) layout.add(kit.box, panes, middle, layout.place(middle + d, x + face * 4.04, STREET_Y + 4, 0, size(0.12, 0.9, 1.1)));
      }
      site.glow(middle, x - side * 4.6, 2.2, 0xffb466, 0.5);
    }
  };
  row(-1, 33.4, from, to);
  row(1, 19, span.from + 4, span.to - 330);

  // Lanterns along the quay and arched bridges over the water
  const post = merge([tube(0.08, 2.4, 0, 1.2, 0, 0x3a2a20, 7), block(0.62, 0.1, 0.62, 0, 2.95, 0, 0x2b2f34)]);
  for (let s = from + 6; s < to; s += 13) {
    layout.add(post, kit.props, s, layout.place(s, lo - 1, STREET_Y));
    layout.add(kit.box, kit.lit, s, layout.place(s, lo - 1, STREET_Y + 2.62, 0, size(0.44, 0.52, 0.44)), tint(0xffb45e));
    layout.add(kit.flat, kit.pool, s, layout.place(s, lo - 1, STREET_Y + 0.15, 0, size(8, 1, 8)), new THREE.Color(1.4, 0.9, 0.45));
    site.glow(s, lo - 1, 2.1, 0xffb45e, 0.9);
  }
  const width = hi - lo;
  const bridge = merge(Array.from({ length: 12 }, (_, i) => {
    const y = (k: number) => 1.9 * Math.sin((k / 12) * Math.PI);
    const x = (k: number) => -width / 2 - 0.6 + (k / 12) * (width + 1.2);
    return [-1.4, 1.4].flatMap((z) => [bar([x(i), y(i) + 1, z], [x(i + 1), y(i + 1) + 1, z], 0.08, 0xa8361f), bar([x(i), y(i) - 0.2, z], [x(i), y(i) + 1, z], 0.07, 0xa8361f)])
      .concat(paint(new THREE.BoxGeometry(Math.hypot(x(1) - x(0), y(i + 1) - y(i)) + 0.05, 0.22, 3).rotateZ(Math.atan2(y(i + 1) - y(i), x(1) - x(0))).translate((x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2, 0), 0xb9a98c));
  }).flat());
  for (const s of [from + 60, from + 262, from + 372]) layout.add(bridge, kit.props, s, layout.place(s, (lo + hi) / 2, 0));

  // Punts with a boatman, drifting along
  const punt = merge([
    slab([[-3.6, 0.5], [-3, 0], [3, 0], [3.9, 0.7]], 1.3, 0x6b4a32).rotateY(Math.PI / 2), block(1.1, 0.06, 4.6, 0, 0.36, 0, 0x8f6a48), ...[-1.2, 0, 1.2].map((z) => block(1, 0.12, 0.4, 0, 0.55, z, 0xb23a2a)),
    paint(new THREE.CapsuleGeometry(0.2, 0.7, 4, 8).translate(0, 1.1, 2.4), 0x27406b), ball(0.14, 0, 1.8, 2.4, 0xe0b592), cone(0.36, 0.2, 0, 1.98, 2.4, 0xd9c08a), bar([0.35, -0.6, 2.8], [0.2, 3, 2.1], 0.03, 0x9a7a4c),
  ]);
  const punts = [0, 1, 2, 3].map((i) => ({ s: from + 30 + i * 96, x: (lo + hi) / 2 + (i % 2 ? 3 : -3), direction: i % 2 ? 1 : -1, mesh: shadowed(new THREE.Mesh(punt, kit.props)) }));
  const fleet = new THREE.Group().add(...punts.map((p) => p.mesh));
  moving(site, fleet, (from + to) / 2, 900, (dt, time) => {
    for (const p of punts) {
      p.s += p.direction * 0.9 * dt;
      if (p.s > to - 8 || p.s < from + 8) p.direction *= -1;
      layout.place(p.s, p.x, -2.12 + Math.sin(time + p.x) * 0.03, p.direction > 0 ? 0 : Math.PI).decompose(p.mesh.position, p.mesh.quaternion, p.mesh.scale);
    }
  });

  // Carp streamers, each family of colours on its own line across the canal
  const scales = canvasTexture(256, 64, (ctx) => {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = "rgba(20,20,40,0.5)";
    ctx.lineWidth = 3;
    for (let x = 60; x < 236; x += 18) for (let y = 0; y < 72; y += 16) {
      ctx.beginPath();
      ctx.arc(x, y + (x % 36 ? 8 : 0), 10, -1.6, 1.6);
      ctx.stroke();
    }
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(26, 20, 11, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#111";
    ctx.beginPath();
    ctx.arc(28, 20, 6, 0, 7);
    ctx.fill();
  });
  const fish = new THREE.CylinderGeometry(0.42, 0.2, 3, 10, 6, true);
  {
    const { position, uv } = fish.attributes;
    for (let i = 0; i < position.count; i++) {
      const down = (1.5 - position.getY(i)) / 3;
      const swell = down < 0.1 ? 0.8 : 1;
      position.setXYZ(i, position.getX(i) * swell + Math.sin(down * 5) * 0.22 * down, position.getZ(i) * swell - down * 0.7, 1.5 - position.getY(i));
      uv.setXY(i, down, uv.getX(i));
    }
    fish.computeVertexNormals();
  }
  const cloth = cityMaterial({ map: scales, side: THREE.DoubleSide, roughness: 0.7 }, 0.8, 0.2);
  const colors = tints([0x23262d, 0xd23a2a, 0x2468c0, 0x2f9a5a, 0xe0782a, 0x7a4ab0]);
  const lines = Array.from({ length: 13 }, (_, i) => from + 22 + i * 28);
  const shoal = new THREE.InstancedMesh(fish, cloth, lines.length * 6);
  const flying = lines.flatMap((s, k) => Array.from({ length: 6 }, (_, i) => ({ s, x: lo + 1.6 + i * 2.5, y: 5.6 - 1.5 * Math.sin(((i + 0.7) / 6.4) * Math.PI), phase: k * 1.3 + i * 0.8 })));
  flying.forEach((_, i) => shoal.setColorAt(i, colors[(i + Math.floor(i / 6)) % 6]));
  shoal.frustumCulled = false;
  shoal.castShadow = true;
  const mast = tube(0.09, 6.8, 0, 3.4, 0, 0x8a8f92, 7);
  for (const s of lines) {
    for (const x of [lo - 0.6, hi + 0.4]) layout.add(mast, kit.props, s, layout.place(s, x, STREET_Y));
    site.cable(s, lo - 0.6, 6.2, s, hi + 0.4, 6.2, 1.5, 8);
  }
  moving(site, shoal, (from + to) / 2, 900, (_, time) => {
    flying.forEach(({ s, x, y, phase }, i) => shoal.setMatrixAt(i, layout.place(s, x, y, Math.PI + 0.35 * Math.sin(time * 1.3 + phase)).multiply(new THREE.Matrix4().makeRotationX(0.14 * Math.sin(time * 2.1 + phase)))));
    shoal.instanceMatrix.needsUpdate = true;
  });
};

/** Pampas grass, the autumn plant of moon-viewing. */
export function pampas({ kit, random }: Site) {
  const plume = canvasTexture(128, 128, (ctx) => {
    for (let i = 0; i < 16; i++) {
      const [a, top] = [18 + random() * 92, 8 + random() * 34];
      ctx.strokeStyle = "#9aa060";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(64 + (a - 64) * 0.4, 128);
      ctx.quadraticCurveTo(64 + (a - 64) * 0.5, 70, a, top);
      ctx.stroke();
      ctx.strokeStyle = "#f0e4c8";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(a, top);
      ctx.lineTo(a + (a > 64 ? 9 : -9), top + 26);
      ctx.stroke();
    }
  });
  const grass = cityMaterial({ map: plume, alphaTest: 0.35, side: THREE.DoubleSide }, 0.7, 0.4);
  grass.userData.castShadow = false;
  kit.seasons.only(grass, ["autumn", "winter"]);
  return { tuft: clumpShape(), grass };
}

/** Tsukimidai: avenues of golden ginkgo and pampas grass, under a full moon where rabbits pound rice cakes. */
export const tower: Builder = (site, span) => {
  const { layout, kit, data, random } = site;
  const station = data.stations.find((st) => st.name === "Tsukimidai")!;
  // Both lines put it in the same spot
  const x = (site.other ? 0 : 12) + 3.8 + 23;
  const s = station.stop + 66;
  site.reserve(s - 18, s + 18, x + 1, x + 16);
  layout.ribbon([[x - 8.2, STREET_Y + 0.14], [x + 12, STREET_Y + 0.14]], s - 17, s + 17, kit.paving, 3);
  const face = canvasTexture(512, 256, (ctx) => {
    ctx.fillStyle = "#fff3cc";
    ctx.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 46; i++) {
      const [a, b, r] = [random() * 512, 30 + random() * 196, 6 + random() ** 2 * 40];
      ctx.fillStyle = `rgba(196,176,120,${0.16 + random() * 0.24})`;
      ctx.beginPath();
      ctx.arc(a, b, r, 0, 7);
      ctx.fill();
    }
  });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(6.4, 36, 24), kit.bright(new THREE.MeshBasicMaterial({ map: face }), 0.95, 1.5));
  moon.applyMatrix4(layout.place(s, x, 17.5, 1));
  layout.addMesh(moon, s);
  layout.add(merge([
    paint(new THREE.TorusGeometry(7.3, 0.28, 8, 48), 0x9fb0ba), tube(0.4, 10, 0, -12, 0, 0x9fb0ba, 12), tube(2.6, 0.7, 0, -17.2, 0, 0x8c9298, 24),
  ]), kit.props, s, layout.place(s, x, 17.5));
  site.glow(s, x, 17.5, 0xfff0b8, 9);
  layout.add(kit.flat, kit.pool, s, layout.place(s, x, STREET_Y + 0.2, 0, size(38, 1, 38)), new THREE.Color(1.6, 1.4, 0.9));

  const rabbit = merge([
    ball(0.62, 0, 0.7, 0, 0xf6f3ee, [0.9, 1.15, 0.9]), ball(0.4, 0, 1.6, -0.12, 0xf6f3ee), ...[-0.16, 0.16].map((e) => ball(0.13, e, 2.25, 0.02, 0xf0dcd8, [0.9, 3.4, 0.6], 8)),
    ball(0.16, 0, 0.5, 0.6, 0xffffff), ...[-0.15, 0.15].map((e) => ball(0.05, e, 1.68, -0.47, 0xb8322c, [1, 1, 1], 6)), bar([0.4, 1.1, -0.2], [0.7, 1.5, -1.1], 0.07, 0xf6f3ee),
  ]);
  const mortar = merge([cone(0.75, 1.1, 0, 0.55, 0, 0xa87a4c, 16, 0.85), tube(0.62, 0.1, 0, 1.12, 0, 0xfffaf0, 16)]);
  layout.add(mortar, kit.props, s, layout.place(s - 12, x - 4, STREET_Y + 0.14, 0, size(1.5, 1.5, 1.5)));
  for (const turn of [0, Math.PI]) layout.add(rabbit, kit.props, s, layout.place(s - 12 + (turn ? -2.3 : 2.3), x - 4, STREET_Y + 0.14, turn, size(1.5, 1.5, 1.5)));
  layout.add(bar([0, 0, 0], [0, 1.9, 0], 0.07, 0x8a5c36), kit.props, s, layout.place(s - 9.6, x - 2.9, 2.3, 0));
  layout.add(tube(0.3, 0.9, 0, 0, 0, 0x8a5c36, 12), kit.props, s, layout.place(s - 9.6, x - 2.9, 4.4, 0));

  const { tuft, grass } = pampas(site);

  // Two rows of ginkgo on each side, with grass between them and fallen leaves below
  const fallen = cityMaterial({ map: grainTexture("#a8923e", ["#e0b832", "#ecca4e", "#8a8a3c", "#c99f28", "#6f7a3a"], 9000, 4), side: THREE.DoubleSide }, 0.6);
  kit.seasons.tint(fallen, { spring: [0.36, 0.68, 0.9], summer: [0.26, 0.55, 0.7], winter: [0.6, 0.6, 1.1] });
  const crowns = [crownGeometry(random), crownGeometry(random)];
  const teahouse = merge([
    block(5.4, 0.5, 7.4, 0, 0.25, 0, 0x8a8478), block(4.6, 2.7, 6.4, 0, 1.8, 0, 0xf0e8d6), ...[-2.3, 2.3].flatMap((a) => [-3.2, 0, 3.2].map((z) => block(0.16, 2.9, 0.16, a, 1.9, z, 0x5a3b28))),
    ridge(7.4, 9.2, 2.3, 3.2, 0x3d4650), block(0.3, 0.3, 9.4, 0, 5.5, 0, 0x2b323a),
  ]);
  const panes = windowMaterial(site, 0xffc070);
  for (const side of [-1, 1]) {
    for (let z = span.from; z < span.to; z += 6) {
      if (site.nearCrossing(z + 3, 9)) continue;
      const free = (d: number) => !site.blocked(z + 3, site.out(side, d), 4);
      if (free(17) && free(28)) {
        const edges = [site.out(side, 14.5), site.out(side, 29)].sort((a, b) => a - b);
        layout.ribbon(edges.map((edge) => [edge, STREET_Y + 0.12] as [number, number]), z, Math.min(z + 6, span.to), fallen, 5);
      }
      for (const d of [16.4, 26.5]) {
        if (!free(d)) continue;
        const [at, scale] = [z + site.between(1.5, 4.5), site.between(1.15, 1.6)];
        layout.add(kit.trunk, kit.props, at, layout.place(at, site.out(side, d), STREET_Y, z, size(scale, scale, scale)));
        layout.add(site.pick(crowns), kit.ginkgo, at, layout.place(at, site.out(side, d), 3.1 * scale - 0.1, z, size(scale * 0.95, scale * 1.45, scale * 0.95)));
      }
      for (let i = 0; i < 7; i++) {
        const [at, d, scale] = [z + random() * 6, site.between(18.5, 24.5), site.between(1.4, 2.3)];
        if (free(d)) layout.add(tuft, grass, at, layout.place(at, site.out(side, d), STREET_Y + 0.1, random() * 6, size(scale * 0.8, scale, scale * 0.8)));
      }
    }
    for (let z = span.from + 30; z < span.to - 20; z += 74) {
      const at = site.out(side, 21.4);
      if (site.nearCrossing(z, 16) || site.blocked(z, at, 6)) continue;
      layout.add(teahouse, kit.props, z, layout.place(z, at, STREET_Y + 0.1));
      for (const face of [-1, 1]) for (const dz of [-1.6, 1.6]) layout.add(kit.box, panes, z, layout.place(z + dz, at + face * 2.32, STREET_Y + 2, 0, size(0.1, 1.5, 2.4)));
      site.glow(z, at - side * 3, 2.2, 0xffc070, 0.9);
    }
  }
  drift(site, span, [0xe0b832, 0xecca4e, 0xc99f28], ["mixed", "autumn"], 130);
  for (let i = 0; i < 150; i++) {
    const [ds, dx] = [site.between(-16, 16), site.between(-7, 11)];
    if (Math.abs(ds + 12) < 4.5 && dx < 2) continue;
    const scale = site.between(1.7, 2.9);
    layout.add(tuft, grass, s, layout.place(s + ds, x + dx, STREET_Y + 0.1, random() * 6, size(scale * 0.8, scale, scale * 0.8)));
  }
  gather(site, s, STREET_Y + 0.15, [[-15, -7, 2.2], [-14, -6.4, 2], [-7, -7, 1.7], [-6.2, -6.5, 1.8], [4, -7.2, 1.4], [5, -7, 1.6], [11, -6.8, 1.2]].map(([a, b, c]) => [a, x + b, -c]));
};

/** Hotarugaoka: cherry trees over the line, and a stream where fireflies gather. */
export const blossom: Builder = (site, span) => {
  const { layout, kit, random } = site;
  const [from, to] = [span.from + 60, span.to - 38];
  site.reserve(from, to, -40, -7.6);
  layout.ribbon([[-44, GROUND + 0.06], [-22, GROUND + 0.06], [-20.5, 0.15], [-19.4, 0.15], [-18.4, -0.52]], from - 6, to + 6, kit.grass, 6);
  layout.ribbon([[-12.8, -0.52], [-11.8, 0.15], [-10.4, 0.15], [-8, GROUND + 0.06]], from - 6, to + 6, kit.grass, 6);
  const bend = (s: number) => 0.7 * Math.sin(s * 0.05);
  layout.strip(from - 6, to + 6, (s) => -18.5 + bend(s), (s) => -12.7 + bend(s), () => -0.5, kit.water, 16);
  const crowns = [crownGeometry(random), crownGeometry(random)];
  const cherry = (s: number, x: number, scale: number) => {
    const turn = random() * 6;
    layout.add(kit.trunk, kit.props, s, layout.place(s, x, -0.5, turn, size(scale, scale, scale)));
    layout.add(site.pick(crowns), kit.foliage[1], s, layout.place(s, x, 2.75 * scale - 0.15, turn, size(scale * 1.1, scale, scale * 1.1)));
  };
  for (let s = from; s < to; s += site.between(5.5, 8)) {
    cherry(s, -10.8 + site.between(-0.3, 0.3), site.between(1.25, 1.7));
    if (random() < 0.7) cherry(s + 3, -20.4, site.between(1.4, 1.9));
  }
  const iris = flowerMaterial(site, ["#6f4fc0", "#8a68d6", "#5a3aa8", "#f0e6ff"], "#5f7d3f", { seasons: ["spring", "summer"] });
  const tuft = clumpShape();
  for (let s = from; s < to; s += 0.8) {
    const x = random() < 0.5 ? -12.4 : -18.9;
    layout.add(tuft, iris, s, layout.place(s, x + bend(s) + site.between(-0.3, 0.3), -0.45, random() * 6, size(0.8, site.between(0.9, 1.4), 0.8)));
  }
  // Stepping bridges of plain planks
  for (let s = from + 40; s < to; s += 90) {
    layout.add(kit.box, kit.props, s, layout.place(s, -15.6, 0.25, 0, size(9.6, 0.18, 2)), tint(0x8a6a48));
    for (const d of [-0.9, 0.9]) layout.add(kit.box, kit.props, s, layout.place(s + d, -15.6, 0.95, 0, size(9.6, 0.1, 0.1)), tint(0x8a6a48));
  }
  fireflies(site, 420, { from, to }, [-26, -8]);
  drift(site, span, [0xf6ced7, 0xeeb6c4, 0xfbe3e8], ["mixed", "spring"]);
};

/** Soft colours for the blocks at Subarudai: the painted end of each, then the rest of it. */
const PASTELS: [end: string, walls: number][] = [["#8fc3dc", 0xe6f1f6], ["#f0b48c", 0xfbeadb], ["#9ccfae", 0xe6f3e6], ["#f2cf7c", 0xfbf2d8], ["#eda9a6", 0xfae5e1], ["#b3aede", 0xebe9f7]];

/** Paints the windowless end of a block of flats: a picture over its whole height, with the block's number on a small plate. */
function drawBlockEnd(ctx: CanvasRenderingContext2D, number: number) {
  const { width: w, height: h } = ctx.canvas;
  const [background] = PASTELS[(number - 1) % PASTELS.length];
  const white = "#fffdf6";
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);
  const shape = (points: [number, number][], x: number, y: number, scale: number) => {
    ctx.beginPath();
    for (const [a, b] of points) ctx.lineTo(x + a * scale, y - b * scale);
    ctx.fill();
  };
  const dot = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
  };
  ctx.fillStyle = white;
  const star = starPoints(1);
  if (number % 6 === 1) {
    // The seven stars the district is named after
    for (const [x, y, r] of [[0.3, 0.36, 26], [0.52, 0.3, 18], [0.68, 0.4, 24], [0.46, 0.47, 32], [0.72, 0.56, 16], [0.27, 0.55, 17], [0.5, 0.64, 20]]) shape(star, x * w, y * h, r);
  } else if (number % 6 === 2) {
    dot(w / 2, h * 0.45, 46);
    for (let i = 0; i < 12; i++) {
      ctx.save();
      ctx.translate(w / 2, h * 0.45);
      ctx.rotate((i / 12) * Math.PI * 2);
      ctx.fillRect(-5, -80, 10, 22);
      ctx.restore();
    }
  } else if (number % 6 === 3) {
    for (const [x, y, scale] of [[0.3, 0.66, 1], [0.68, 0.7, 0.8], [0.5, 0.5, 1.25]]) {
      ctx.fillRect(x * w - 4, y * h, 8, h * 0.88 - y * h);
      for (const [dx, dy, r] of [[0, -26, 24], [-22, -6, 24], [22, -6, 24], [0, 8, 22]]) dot(x * w + dx * scale, y * h + dy * scale, r * scale);
    }
  } else if (number % 6 === 4) {
    for (const [x, y, scale] of [[0.38, 0.34, 1], [0.66, 0.5, 0.8], [0.36, 0.66, 0.7]]) {
      ctx.beginPath();
      ctx.moveTo(x * w - 58 * scale, y * h - 18 * scale);
      ctx.quadraticCurveTo(x * w - 22 * scale, y * h - 34 * scale, x * w, y * h);
      ctx.quadraticCurveTo(x * w + 22 * scale, y * h - 34 * scale, x * w + 58 * scale, y * h - 18 * scale);
      ctx.quadraticCurveTo(x * w + 24 * scale, y * h - 16 * scale, x * w, y * h + 22 * scale);
      ctx.quadraticCurveTo(x * w - 24 * scale, y * h - 16 * scale, x * w - 58 * scale, y * h - 18 * scale);
      ctx.fill();
    }
  } else if (number % 6 === 5) {
    for (const [x, y] of [[0.3, 0.6], [0.7, 0.6], [0.5, 0.44]]) {
      ctx.fillRect(x * w - 4, y * h, 8, h * 0.88 - y * h);
      shape([[-26, 34], [-13, 14], [0, 38], [13, 14], [26, 34], [24, -6], [0, -20], [-24, -6]], x * w, y * h, 1);
    }
  } else {
    shape(crescentPoints(58), w * 0.5, h * 0.44, 1);
    shape(star, w * 0.72, h * 0.36, 17);
    shape(star, w * 0.32, h * 0.62, 13);
  }
  // Grass along the bottom, and the number as it is written on the real ones
  ctx.fillStyle = "rgba(255,253,246,0.55)";
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 8) ctx.lineTo(x, h * 0.9 - 9 * Math.sin((x / w) * Math.PI * 2 + number));
  ctx.lineTo(w, h);
  ctx.fill();
  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.roundRect(w * 0.6, h * 0.05, w * 0.33, h * 0.075, 5);
  ctx.fill();
  ctx.fillStyle = "#4c5a60";
  ctx.font = `bold 18px ${JP_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`${number}号棟`, w * 0.765, h * 0.09);
}

/** Bedding hung over the balconies to air, and washing on poles above it, for a block of flats. */
function washing(floors: number, bays: number, depth: number, random: () => number) {
  const colors = [0xf4f1ea, 0xf0c7cb, 0xbcd6ea, 0xf3e0a4, 0xc6e0c4, 0xd8cbe8];
  const pick = () => colors[Math.floor(random() * colors.length)];
  return merge(Array.from({ length: (floors - 1) * bays * 2 }, (_, i) => {
    const [side, floor, bay] = [i % 2 ? 1 : -1, 1 + Math.floor(i / 2 / bays), Math.floor(i / 2) % bays];
    const [y, z] = [floor * FLOOR, (bay + 0.5 - bays / 2) * BAY];
    const kind = random();
    if (kind < 0.2) return [block(0.16, 0.95, 1.2, side * (depth / 2 + 1.1), y + 0.72, z + random() - 0.5, pick())];
    if (kind < 0.42) return Array.from({ length: 4 }, (_, k) => block(0.03, 0.55 + random() * 0.3, 0.42, side * (depth / 2 + 0.75), y + 1.75, z - 0.9 + k * 0.6, pick()));
    return kind < 0.55 ? [ball(0.32, side * (depth / 2 + 0.8), y + 1.15, z + random() - 0.5, 0x5f8f4c, [1, 0.8, 1.3], 6)] : [];
  }).flat());
}

/** Subarudai: a housing estate of painted flats among gardens, below an observatory on its hill. */
export const estate: Builder = (site, span) => {
  const { layout, kit, data, random } = site;
  const { stop } = data.stations.find((st) => st.name === "Subarudai")!;
  const play = stop + 10;
  const flats = [5, 4, 6].map((floors) => ({
    floors, geometry: buildingGeometry({ depth: 10, floors, bays: 11, balconies: true }, random), hung: washing(floors, 11, 10, random),
  }));
  const ends = showing(new THREE.BoxGeometry(10.1, 1, 0.12), 12);
  const paintwork = cityMaterial({ map: sideBySide(Array.from({ length: 12 }, (_, i) => canvasTexture(192, 304, (ctx) => drawBlockEnd(ctx, i + 1)))) });
  const pale = tints(PASTELS.map(([, walls]) => walls));
  const hedge = merge([block(0.9, 0.9, 9, 0, 0.45, 0, 0x5d7a43), ...Array.from({ length: 26 }, (_, i) => ball(0.13, (i % 3 - 1) * 0.36, 0.86, -4.3 + i * 0.34, [0xf2a6b8, 0xfdf6ee, 0xe9c24a][i % 3], [1, 1, 1], 5))]);
  const crowns = [crownGeometry(random), crownGeometry(random)];
  let number = 0;
  for (const side of [-1, 1]) {
    // From a raised line you can see over the blocks to whatever is behind
    const lawn = [site.out(side, 14.4), site.out(side, site.deck ? 150 : 74)].sort((a, b) => a - b);
    layout.ribbon(lawn.map((x) => [x, GROUND + 0.07] as [number, number]), span.from, span.to, kit.grass, 6);
    for (let s = span.from + 12; s < span.to - 8; s += 28) {
      // One gap on the right is left for the playground
      if (side > 0 && Math.abs(s - play) < 14) continue;
      if (site.nearCrossing(s, 11) || site.blocked(s, site.out(side, 36), 9)) continue;
      const { floors, geometry, hung } = flats[(number * 2 + (side > 0 ? 1 : 0)) % 3];
      const turn = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      layout.add(geometry, kit.facades.apartment, s, layout.place(s, site.out(side, 36), STREET_Y, Math.PI / 2), pale[number % pale.length]);
      layout.add(hung, kit.props, s, layout.place(s, site.out(side, 36), STREET_Y, Math.PI / 2));
      const high = floors * FLOOR + 0.9;
      layout.add(ends[number++ % 12], paintwork, s, layout.place(s, site.out(side, 36 - 16.58), STREET_Y + high / 2, turn, size(1, high, 1)));
      layout.add(hedge, kit.props, s, layout.place(s, site.out(side, 17.9), STREET_Y, 0));
      for (let i = 0; i < 6; i++) {
        const [z, x, scale] = [s + 14 + site.between(-4, 4), site.out(side, 18 + i * 9 + random() * 4), site.between(0.9, 1.6)];
        if (site.nearCrossing(z, 7) || site.blocked(z, x, 3)) continue;
        layout.add(kit.trunk, kit.props, z, layout.place(z, x, STREET_Y, i, size(scale, scale, scale)));
        layout.add(site.pick(crowns), kit.foliage[random() < 0.2 ? 1 : 0], z, layout.place(z, x, 2.75 * scale - 0.1, i, size(scale, scale, scale)));
      }
    }
  }

  // A red octopus to climb on, slides for legs
  const octopus = merge([
    ball(2.3, 0, 4.3, 0, 0xd8432c, [1, 1.05, 1], 18), cone(2.6, 3.2, 0, 1.9, 0, 0xd8432c, 16, 1.7), ...[-0.7, 0.7].flatMap((x) => [ball(0.46, x, 4.9, -1.95, 0xffffff), ball(0.22, x, 4.9, -2.32, 0x15171a)]),
    paint(new THREE.TorusGeometry(0.42, 0.16, 8, 14).translate(0, 3.9, -2.2), 0xb8321f),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const at = (r: number, y: number): [number, number, number] => [Math.cos(a) * r, y, Math.sin(a) * r];
      return [bar(at(1.6, 2.6), at(3.8, 0.9), 0.55, 0xd8432c, 8), bar(at(3.8, 0.9), at(5.4, 0.3), 0.42, 0xd8432c, 8)];
    }).flat(),
  ]);
  const middle = site.out(1, 27);
  layout.ribbon([[middle - 11, GROUND + 0.1], [middle + 12, GROUND + 0.1]], play - 11, play + 12, cityMaterial({ color: 0xcbb48a, side: THREE.DoubleSide }), 4);
  layout.add(octopus, kit.props, play, layout.place(play, middle, STREET_Y, 0.6));
  layout.add(merge([
    ...[-2.6, 2.6].flatMap((x) => [bar([x, 0, -0.9], [x, 2.7, 0], 0.06, 0x3f86c0), bar([x, 0, 0.9], [x, 2.7, 0], 0.06, 0x3f86c0)]), bar([-2.6, 2.7, 0], [2.6, 2.7, 0], 0.06, 0x3f86c0),
    ...[-1.3, 1.3].flatMap((x) => [bar([x - 0.25, 2.7, 0], [x - 0.25, 0.6, 0.25], 0.015, 0x8a8d90, 4), bar([x + 0.25, 2.7, 0], [x + 0.25, 0.6, 0.25], 0.015, 0x8a8d90, 4), block(0.6, 0.05, 0.25, x, 0.6, 0.25, 0xe0b030)]),
  ]), kit.props, play, layout.place(play + 8, middle - 6, STREET_Y, Math.PI / 2));
  gather(site, play, STREET_Y + 0.05, [[-6, middle - 7, 1], [-5.4, middle - 6.4, 2], [2, middle - 7.5, -1.2], [6, middle + 5, 0.4], [-7, middle + 3, 2.4], [0, middle - 8.6, -1.5]], tints([0xe05a3a, 0x3f86c0, 0xf0c040, 0x5aa86a]));

  // Water tower shaped like a lollipop
  const tank = merge([cone(2.4, 27, 0, 13.5, 0, 0xe6e8e6, 20, 1.7), ball(6, 0, 30, 0, 0xf1f3f2, [1, 0.72, 1], 26), paint(new THREE.CylinderGeometry(6.03, 6.03, 0.7, 28).translate(0, 30, 0), 0x3f86c0), tube(0.06, 5, 0, 36.5, 0, 0x7a8086, 6)]);
  const tankAt = stop + (site.deck ? -140 : 165);
  layout.add(tank, kit.props, tankAt, layout.place(tankAt, -68, GROUND));
  site.glow(tankAt, -68, 38.4, 0xff2010, 1.6);

  // The observatory, in the same corner between the two lines whichever one you are on
  const [at, away, height] = site.deck ? [stop - 90, 208, 40] : [stop + 80, 165, 40];
  const hill = (r: number) => height * (1 - smooth(r / 96)) + 1.6 * Math.sin(r * 0.17);
  const mound = new THREE.CircleGeometry(100, 40).rotateX(-Math.PI / 2);
  const rings = new THREE.RingGeometry(0.1, 100, 40, 14).rotateX(-Math.PI / 2);
  for (const g of [mound, rings]) {
    const { position, uv } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const [x, z] = [position.getX(i), position.getZ(i)];
      const r = Math.hypot(x, z);
      position.setY(i, r < 12 ? hill(12) : hill(r) - (r > 98 ? 2 : 0));
      uv.setXY(i, x / 7, z / 7);
    }
    g.computeVertexNormals();
  }
  const slope = shadowed(new THREE.Mesh(rings, kit.forestFloor));
  slope.applyMatrix4(layout.place(at, away, GROUND));
  layout.addMesh(slope, at);
  const woods = [woodlandGeometry(random), woodlandGeometry(random)];
  for (let i = 0; i < 420; i++) {
    const [r, a, scale] = [18 + Math.sqrt(random()) * 78, random() * Math.PI * 2, site.between(1.9, 3.2)];
    layout.add(site.pick(woods), kit.foliage[random() < 0.1 ? 1 : 2], at, layout.place(at + Math.sin(a) * r, away + Math.cos(a) * r, GROUND + hill(r) + scale * 0.5, a, size(scale, scale, scale)));
  }
  const top = GROUND + hill(12);
  layout.add(merge([
    tube(9, 9, 0, 4.5, 0, 0xf0f1ef, 32), tube(9.5, 0.6, 0, 9, 0, 0x8c979e, 32), paint(new THREE.SphereGeometry(8.9, 32, 14, 0, 7, 0, Math.PI / 2).translate(0, 9.2, 0), 0xf8f9f8),
    paint(new THREE.SphereGeometry(9, 6, 14, -0.17, 0.34, 0, Math.PI / 2 - 0.12).translate(0, 9.2, 0), 0x1c242b), block(12, 5, 7, 12, 2.5, 2, 0xe6e8e6), tube(3.1, 5, -13, 2.5, 3, 0xf0f1ef, 20), ball(3.1, -13, 5.2, 3, 0xf8f9f8, [1, 0.9, 1], 20),
  ]), kit.props, at, layout.place(at, away, top, 0.9));
  site.glow(at, away - 9, top + 14, 0xffd9a0, 2.5);
  // The beam that steadies the telescope against the stars
  const beam = lightFog(new THREE.MeshBasicMaterial({ color: 0xffb63a, fog: false }));
  const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 420, 6, 1, true).translate(0, 210, 0).rotateX(-0.28).rotateZ(0.22), beam);
  ray.applyMatrix4(layout.place(at, away, top + 14));
  layout.addMesh(ray, at);
  kit.changes.push((c) => {
    beam.opacity = Math.max(c.night - 0.5, 0) * (c.wet || c.snow ? 0 : 0.9);
    ray.visible = beam.opacity > 0.01;
  });
};

/** Mikazukibashi: a grand red-brick station under copper domes, and a bridge hung from a crescent moon. */
export const brick: Builder = (site) => {
  const { layout, kit, data } = site;
  const station = data.stations.find((st) => st.name === "Mikazukibashi")!;
  // The same building, seen from either line
  const x = (site.other ? 0 : 12) + 3.8 + 25;
  const s = station.stop - 6;
  const length = 104;
  site.reserve(s - 56, s + 56, x - 0.5, x + 10);
  layout.ribbon([[x - 10.5, STREET_Y + 0.14], [x - 6, STREET_Y + 0.14]], s - 54, s + 54, kit.paving, 3);
  const [red, white] = [0x9a4530, 0xeee6d6];
  const dome = (r: number, z: number, base: number) => [
    tube(r * 1.02, 2.4, 0, base + 1.2, z, red, 8), tube(r * 1.08, 0.4, 0, base + 2.5, z, white, 8), paint(new THREE.SphereGeometry(r, 8, 8, 0, 7, 0, Math.PI / 2).scale(1, 1.15, 1).translate(0, base + 2.6, z), 0x5f9486),
    tube(r * 0.2, 1.6, 0, base + 2.6 + r * 1.3, z, white, 8), cone(r * 0.26, 1.3, 0, base + 4 + r * 1.3, z, 0x5f9486, 8),
  ];
  layout.add(merge([
    block(12, 12, length, 0, 6, 0, red), ...[0.5, 4.2, 8.1, 11.9].map((y) => block(12.3, 0.5, length + 0.3, 0, y, 0, white)),
    ...[-44, 0, 44].flatMap((z) => [block(14, 14, 15, 0, 7, z, red), ...[0.5, 4.2, 8.1, 13.9].map((y) => block(14.3, 0.5, 15.3, 0, y, z, white))]),
    ridge(12.4, 74, 3, 12.1, 0x4a525a), ...dome(5.6, -44, 14), ...dome(6.8, 0, 14), ...dome(5.6, 44, 14),
    // The arched entrance
    block(0.8, 5.4, 8, -7.1, 2.7, 0, white), paint(new THREE.CylinderGeometry(3.2, 3.2, 0.5, 20).rotateZ(Math.PI / 2).translate(-7.5, 4, 0), 0x2c343b),
  ]), kit.props, s, layout.place(s, x, STREET_Y));
  const panes = windowMaterial(site);
  for (let z = -50; z <= 50; z += 2.6) {
    const wing = [-44, 0, 44].some((c) => Math.abs(z - c) < 7.5);
    for (const [floor, y] of [2.4, 6.2, 10].entries()) {
      if (!floor && Math.abs(z) < 5) continue;
      for (const face of [-1, 1]) layout.add(kit.box, panes, s, layout.place(s + z, x + face * (wing ? 7 : 6), STREET_Y + y, 0, size(0.14, 1.9, 1.15)));
    }
  }
  for (const z of [-44, 0, 44]) site.glow(s + z, x - 8, 7, 0xffc88a, 1.6);
  const crescent = slab(crescentPoints(2.6), 0.5, 0xffffff);
  layout.add(crescent, kit.lit, s, layout.place(s, x, STREET_Y + 30.5, 0), tint(0xffe08a));
  site.glow(s, x, STREET_Y + 30.5, 0xffe08a, 2.4);

  // The bridge the district is named after, which only the first line passes
  const river = data.bridges.find((z) => Math.abs(z.to - station.stop) < 500);
  if (!river) return;
  const [bridge, middle, r] = [66, (river.from + river.to) / 2, 27];
  const pale = cityMaterial({ color: 0xf4f1e8, emissive: 0xffe2a0, roughness: 0.4, metalness: 0.1 });
  kit.glowing(pale, 0.04, 1.1);
  const arch = shadowed(new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(crescentPoints(r).map(([a, b]) => new THREE.Vector2(a, b))), { depth: 2.4, bevelEnabled: true, bevelSize: 0.4, bevelThickness: 0.4 }).translate(0, 0, -1.2), pale));
  arch.applyMatrix4(layout.place(middle, bridge + 6, 19));
  layout.addMesh(arch, middle);
  layout.add(kit.box, kit.steel, middle, layout.strut([river.from - 8, bridge - 8, 0.4], [river.to + 8, bridge - 8, 0.4], 0.7, 5), new THREE.Color(1.3, 1.25, 1.2));
  for (let i = 0; i < 9; i++) {
    const angle = Math.PI * 0.62 + (i / 8) * Math.PI * 0.42;
    const [a, y] = [bridge + 6 + Math.cos(angle) * r, 19 + Math.sin(angle) * r];
    for (const way of [-1, 1]) layout.add(kit.box, kit.steel, middle, layout.strut([middle, a, y], [middle + way * (9 + i * 6), bridge - 8, 0.6], 0.09), new THREE.Color(1.5, 1.5, 1.5));
  }
  for (let d = river.from; d <= river.to; d += 8) site.glow(d, bridge - 8, 1.6, 0xffe2a0, 0.9);
  site.glow(middle, bridge - 16, 26, 0xffe2a0, 5);
};

/** Gingakoen: a big wheel, roller coaster and carousel across the line from a boating lake. */
export const park: Builder = (site, span) => {
  const { layout, kit, random } = site;
  const [from, to] = [span.from + 20, span.to - 10];
  site.reserve(from, to, -96, -7.6);
  site.reserve(from, to, site.out(1, 7.6), site.out(1, 104));
  layout.ribbon([[-96, GROUND + 0.05], [-6.2, GROUND + 0.05]], span.from, span.to, kit.grass, 6);
  layout.ribbon([[site.out(1, 6), GROUND + 0.05], [site.out(1, 11), GROUND + 0.05]], span.from, span.to, kit.grass, 6);
  layout.ribbon([[site.out(1, 11), GROUND + 0.08], [site.out(1, 31), GROUND + 0.08]], span.from, span.to, cityMaterial({ map: grainTexture("#c9ac86", ["#bb9d77", "#d6bb97", "#c2a47e"], 6000, 2.4), side: THREE.DoubleSide }, 0.6), 5);
  layout.ribbon([[site.out(1, 31), GROUND + 0.05], [site.out(1, 112), GROUND + 0.05]], span.from, span.to, kit.grass, 6);

  // The lake, with swan boats going round
  const [lake, lakeX, along, across] = [6480, -38, 62, 22];
  const water = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), kit.water);
  {
    const { uv } = water.geometry.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 8);
  }
  water.applyMatrix4(layout.place(lake, lakeX, GROUND + 0.16, 0, size(across, 1, along)));
  water.receiveShadow = true;
  layout.addMesh(water, lake);
  const stone = paint(new THREE.IcosahedronGeometry(1, 1), 0x8f8a80);
  for (let i = 0; i < 90; i++) {
    const [a, scale] = [(i / 90) * Math.PI * 2, site.between(0.5, 0.95)];
    layout.add(stone, kit.props, lake, layout.place(lake + Math.sin(a) * (along + 0.4), lakeX + Math.cos(a) * (across + 0.4), GROUND + 0.12, i, size(scale, scale * 0.6, scale)));
  }
  const swan = merge([
    ball(1, 0, 0.55, 0.1, 0xfafafa, [0.75, 0.6, 1.35]), ...[-0.62, 0.62].map((x) => ball(0.6, x, 0.8, 0.3, 0xf0f0f0, [0.3, 0.7, 1.4], 8)),
    bar([0, 0.8, -1.1], [0, 1.7, -1.45], 0.17, 0xfafafa, 8), bar([0, 1.7, -1.45], [0, 2.3, -1.2], 0.15, 0xfafafa, 8), ball(0.24, 0, 2.4, -1.3, 0xfafafa, [0.8, 0.8, 1.2]), cone(0.1, 0.34, 0, 0, 0, 0xf08a24, 8).rotateX(-Math.PI / 2).translate(0, 2.36, -1.7),
  ]);
  const swans = Array.from({ length: 7 }, (_, i) => ({ mesh: shadowed(new THREE.Mesh(swan, kit.props)), phase: i * 0.9, r: 0.4 + (i % 3) * 0.2, scale: 1.25 }));
  moving(site, new THREE.Group().add(...swans.map((p) => p.mesh)), lake, 700, (_, time) => {
    for (const { mesh, phase, r, scale } of swans) {
      const a = time * 0.03 + phase;
      const heading = Math.atan2(Math.sin(a) * across, Math.cos(a) * along);
      layout.place(lake + Math.sin(a) * along * r, lakeX + Math.cos(a) * across * r, GROUND + 0.2, heading, size(scale, scale, scale)).decompose(mesh.position, mesh.quaternion, mesh.scale);
    }
  });

  // Lawns with cherry trees, picnics and lamps
  const crowns = [crownGeometry(random), crownGeometry(random)];
  for (let i = 0; i < 170; i++) {
    const [s, x] = [site.between(from + 4, to - 4), -site.between(11, 92)];
    if (((s - lake) / (along + 5)) ** 2 + ((x - lakeX) / (across + 4)) ** 2 < 1) continue;
    const scale = site.between(1.1, 1.8);
    layout.add(kit.trunk, kit.props, s, layout.place(s, x, GROUND, i, size(scale, scale, scale)));
    layout.add(site.pick(crowns), kit.foliage[random() < 0.55 ? 1 : 0], s, layout.place(s, x, 2.75 * scale - 0.2, i, size(scale, scale, scale)));
  }
  // Trees around the rides, and a round lawn of flowers beside each path
  for (let i = 0; i < 120; i++) {
    const [s, d, scale] = [site.between(from + 4, to - 4), site.between(33, 106), site.between(1, 1.7)];
    if (Math.hypot(s - 6640, d - 52) < 21 || (Math.abs(s - 6440) < 66 && Math.abs(d - 58) < 32 && random() < 0.8)) continue;
    layout.add(kit.trunk, kit.props, s, layout.place(s, site.out(1, d), GROUND, i, size(scale, scale, scale)));
    layout.add(site.pick(crowns), kit.foliage[random() < 0.4 ? 1 : 0], s, layout.place(s, site.out(1, d), 2.75 * scale - 0.2, i, size(scale, scale, scale)));
  }
  const beds = [["#e8508a", "#f48ab4", "#fdfdf8"], ["#f6cf2e", "#ffe060", "#e8703a"], ["#6f7fe0", "#a67ee6", "#fdfdf8"]].map((petals) => flowerMaterial(site, petals, "#5f8a3f"));
  const tuft = clumpShape();
  for (let s = from + 6, k = 0; s < to - 6; s += 23, k++) {
    if ([6540, 6385].some((c) => Math.abs(c - s) < 11)) continue;
    layout.add(tube(3, 0.3, 0, 0.2, 0, 0xb9b2a4, 24), kit.props, s, layout.place(s, site.out(1, 27), GROUND + 0.05));
    for (let i = 0; i < 34; i++) {
      const [a, r] = [i * 2.4, Math.sqrt(i / 34) * 2.7];
      layout.add(tuft, beds[k % 3], s, layout.place(s + Math.cos(a) * r, site.out(1, 27 + Math.sin(a) * r), GROUND + 0.38, a, size(0.9, 0.9, 0.9)));
    }
  }
  const cloth = tints([0x3f7fc0, 0xd8503a, 0xf0c848, 0x5aa870]);
  for (let s = from + 14; s < to - 10; s += 32) {
    const x = -13.5 - random() * 2;
    layout.add(kit.box, kit.lowProps, s, layout.place(s, x, GROUND + 0.09, random(), size(2.4, 0.03, 2.8)), site.pick(cloth));
    gather(site, s, GROUND + 0.1, [[-1, x - 0.6, 1], [0.9, x + 0.5, 3.6], [0.3, x - 1, 2]]);
  }
  for (const [side, d] of [[-1, 9.6], [1, 12]]) {
    for (let s = from + 8; s < to; s += 26) {
      const x = site.out(side, d);
      layout.add(tube(0.07, 3.6, 0, 1.8, 0, 0x37464a, 7), kit.props, s, layout.place(s, x, GROUND));
      layout.add(ball(0.32, 0, 0, 0, 0xffffff, [1, 1, 1], 10), kit.lit, s, layout.place(s, x, GROUND + 3.8), tint(0xfff0cc));
      layout.add(kit.flat, kit.pool, s, layout.place(s, x, GROUND + 0.18, 0, size(11, 1, 11)), new THREE.Color(1, 0.92, 0.72));
      site.glow(s, x, GROUND + 3.8, 0xfff0cc, 0.9);
    }
  }

  buildWheel(site, 6640, site.out(1, 52));
  buildCoaster(site, 6440, site.out(1, 58));
  buildCarousel(site, 6540, site.out(1, 25));
  buildRingedPlanet(site, 6385, site.out(1, 25));

  // Striped tents and stalls, with strings of lights between them
  const stripes = canvasTexture(256, 64, (ctx) => {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? "#fff8ec" : "#e0483a";
      ctx.fillRect(i * 32, 0, 32, 64);
    }
  });
  const canvas = cityMaterial({ map: stripes, emissive: 0xffd9a0, emissiveMap: stripes }, 0.8, 0.6);
  kit.glowing(canvas, 0, 0.5);
  const top = new THREE.ConeGeometry(3.2, 2.2, 16, 1, true).translate(0, 3.6, 0);
  const skirt = new THREE.CylinderGeometry(3.2, 3.2, 0.6, 16, 1, true).translate(0, 2.3, 0);
  const booth = merge([tube(2.4, 1, 0, 0.5, 0, 0xf3ead8, 14), ...[0, 1, 2, 3].map((i) => tube(0.07, 2.6, Math.cos(i * 1.57) * 2.8, 1.3, Math.sin(i * 1.57) * 2.8, 0xc9ccd0, 6)), cone(0.12, 0.8, 0, 5, 0, 0xf0c030, 6)]);
  for (let s = from + 18; s < to - 12; s += 23) {
    if ([6540, 6385].some((c) => Math.abs(c - s) < 17)) continue;
    const x = site.out(1, 19);
    for (const g of [top, skirt]) layout.add(g, canvas, s, layout.place(s, x, GROUND + 0.1));
    layout.add(booth, kit.props, s, layout.place(s, x, GROUND + 0.1));
    site.glow(s, x, 3, 0xffc070, 1);
    gather(site, s, GROUND + 0.12, [[-4, x - 2.2, 1.4], [-3.4, x - 3, -1], [3.4, x - 3.2, 2.6], [4.4, x - 2.4, -0.6]]);
  }
  const bulb = ball(0.12, 0, 0, 0, 0xffffff, [1, 1, 1], 6);
  const lights = tints(BRIGHTS);
  for (let s = from + 6; s < to - 14; s += 14) {
    const x = site.out(1, 14.2);
    layout.add(tube(0.06, 4.4, 0, 2.2, 0, 0xf4efe4, 6), kit.props, s, layout.place(s, x, GROUND));
    site.cable(s, x, 3.8, s + 14, x, 3.8, 0.8, 6);
    for (let i = 1; i < 8; i++) layout.add(bulb, kit.lit, s, layout.place(s + (i / 8) * 14, x, 3.7 - 3.2 * (i / 8) * (1 - i / 8)), lights[i % 6]);
  }
  drift(site, span, [0xf6ced7, 0xeeb6c4, 0xfbe3e8], ["mixed", "spring"], 120);
};

function buildWheel(site: Site, s: number, x: number) {
  const { layout, kit } = site;
  const [r, height, cabins] = [30, 34, 24];
  const hub = new THREE.Group();
  layout.place(s, x, height).decompose(hub.position, hub.quaternion, hub.scale);
  const wheel = new THREE.Group();
  const spokes = Array.from({ length: cabins }, (_, i) => {
    const a = (i / cabins) * Math.PI * 2;
    return [-1.5, 1.5].map((z) => bar([0, 0, z * 1.4], [Math.cos(a) * r, Math.sin(a) * r, z], 0.09, 0xf2f4f6, 5));
  }).flat();
  const rims = [-1.5, 1.5].flatMap((z) => [r, r - 2.6].map((radius) => paint(new THREE.TorusGeometry(radius, 0.17, 6, 72).translate(0, 0, z), 0xf2f4f6)));
  wheel.add(shadowed(new THREE.Mesh(merge([...spokes, ...rims, tube(1.6, 5, 0, 0, 0, 0xe0504a, 16).rotateX(Math.PI / 2)]), kit.props)));
  // Rings of light that change colour as the evening goes on
  const glow = new THREE.MeshBasicMaterial();
  const strips = merge([r + 0.3, r * 0.66, r * 0.33].map((radius) => new THREE.TorusGeometry(radius, 0.2, 5, 90).translate(0, 0, 1.8)));
  const ring = new THREE.Mesh(strips, glow);
  const rays = new THREE.Mesh(merge(Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return bar([Math.cos(a) * 3, Math.sin(a) * 3, 1.9], [Math.cos(a) * r, Math.sin(a) * r, 1.7], 0.14, 0xffffff, 5);
  })), glow);
  wheel.add(ring, rays);
  hub.add(wheel);
  const cabin = merge([tube(1.25, 1.5, 0, -1.9, 0, 0xffffff, 12), paint(new THREE.SphereGeometry(1.3, 12, 5, 0, 7, 0, Math.PI / 2).translate(0, -1, 0), 0xffffff), tube(1.27, 0.75, 0, -1.55, 0, 0x26323c, 12), bar([0, 0.2, 0], [0, -0.4, 0], 0.1, 0x9aa2a8)]);
  const cars = shadowed(new THREE.InstancedMesh(cabin, kit.props, cabins));
  const colors = tints([0xe8504a, 0xf0a030, 0xf0d84a, 0x5ac070, 0x3fa0dc, 0x9a6ad8]);
  for (let i = 0; i < cabins; i++) cars.setColorAt(i, colors[i % 6]);
  cars.frustumCulled = false;
  hub.add(cars);
  layout.add(merge([-1, 1].flatMap((z) => [-1, 1].map((side) => bar([0, height, z * 3.4], [side * 13, 0, z * 5], 0.5, 0xf2f4f6, 8))).concat(block(32, 0.8, 14, 0, 0.4, 0, 0xc9c4b8), bar([0, height, -3.6], [0, height, 3.6], 0.6, 0xe0504a, 12))), kit.props, s, layout.place(s, x, GROUND));
  let night = 0;
  kit.changes.push((c) => { night = c.night; });
  const turn = new THREE.Matrix4();
  moving(site, hub, s, 1100, (_, time) => {
    const spin = time * 0.045;
    wheel.rotation.z = spin;
    for (let i = 0; i < cabins; i++) {
      const a = spin + (i / cabins) * Math.PI * 2;
      cars.setMatrixAt(i, turn.makeTranslation(Math.cos(a) * r, Math.sin(a) * r, 0));
    }
    cars.instanceMatrix.needsUpdate = true;
    glow.color.setHSL((time * 0.03) % 1, 1, 0.5).multiplyScalar(0.6 + night * 1.3);
  });
  site.glow(s, x, height, 0xff9ad0, 7);
}

function buildCoaster(site: Site, s: number, x: number) {
  const { layout, kit } = site;
  const points = [[-60, 0, 3], [-45, -14, 4], [-20, -20, 24], [-6, -20, 27], [12, -19, 6], [28, -16, 17], [44, -8, 7], [52, 8, 14], [40, 22, 20], [18, 24, 5], [0, 14, 13], [-18, 16, 5], [-38, 22, 16], [-56, 16, 8]];
  // Laid out beside a straight stretch, so its own shape can be flat
  const curve = new THREE.CatmullRomCurve3(points.map(([along, away, y]) => new THREE.Vector3(away, y, -along)), true, "catmullrom", 0.6);
  const root = new THREE.Group();
  layout.place(s, x, GROUND).decompose(root.position, root.quaternion, root.scale);
  const rail = cityMaterial({ color: 0xe23f5c, roughness: 0.45, metalness: 0.2 }, 0.6, 0.4);
  const legs: THREE.BufferGeometry[] = [];
  const steps = 90;
  const [up, side] = [new THREE.Vector3(0, 1, 0), new THREE.Vector3()];
  const rails = [-0.55, 0.55].map((offset) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: steps }, (_, i) => {
    const t = i / steps;
    side.crossVectors(curve.getTangentAt(t), up).normalize();
    return curve.getPointAt(t).addScaledVector(side, offset);
  }), true), 260, 0.11, 5, true));
  for (let i = 0; i < steps; i++) {
    const p = curve.getPointAt(i / steps);
    if (i % 3 === 0 && p.y > 2) legs.push(bar([p.x, 0, p.z], [p.x, p.y - 0.3, p.z], 0.17, 0xf4f1ea, 6), bar([p.x + p.y * 0.16, 0, p.z], [p.x, p.y - 0.6, p.z], 0.1, 0xf4f1ea, 5));
    side.crossVectors(curve.getTangentAt(i / steps), up).normalize();
    legs.push(bar([p.x - side.x * 0.6, p.y - 0.12, p.z - side.z * 0.6], [p.x + side.x * 0.6, p.y - 0.12, p.z + side.z * 0.6], 0.07, 0xf4f1ea, 4));
  }
  root.add(shadowed(new THREE.Mesh(merge(rails), rail)), shadowed(new THREE.Mesh(merge(legs), kit.props)));
  const car = merge([block(1.5, 0.7, 2.3, 0, 0.55, 0, 0xffffff), block(1.3, 0.6, 0.3, 0, 1.1, 0.8, 0x2a2f36), ...[-0.35, 0.35].map((a) => ball(0.2, a, 1.35, 0.3, 0x3a2c22, [1, 1, 1], 8)), ball(0.75, 0, 0.55, -1.15, 0xffffff, [1, 0.5, 0.5], 10)]);
  const cars = shadowed(new THREE.InstancedMesh(car, kit.props, 6));
  const colors = tints([0xf0c030, 0x3fa0dc]);
  for (let i = 0; i < 6; i++) cars.setColorAt(i, colors[i % 2]);
  cars.frustumCulled = false;
  root.add(cars);
  const total = curve.getLength();
  let at = 0;
  const look = new THREE.Matrix4();
  moving(site, root, s, 900, (dt) => {
    // Quick at the bottom and slow over the top
    const { y } = curve.getPointAt((at / total) % 1);
    at = (at + Math.sqrt(Math.max(30 - y, 1.5) * 13) * dt * 0.75) % total;
    for (let i = 0; i < 6; i++) {
      const t = (((at - i * 2.6) / total) % 1 + 1) % 1;
      const p = curve.getPointAt(t);
      look.lookAt(p, p.clone().add(curve.getTangentAt(t)), up).setPosition(p);
      cars.setMatrixAt(i, look);
    }
    cars.instanceMatrix.needsUpdate = true;
  });
}

function buildCarousel(site: Site, s: number, x: number) {
  const { layout, kit } = site;
  const root = new THREE.Group();
  layout.place(s, x, GROUND).decompose(root.position, root.quaternion, root.scale);
  const spin = new THREE.Group();
  const lit = kit.bright(new THREE.MeshBasicMaterial({ color: 0xffe2a8 }), 0.9, 2.2);
  const wedge = (i: number) => {
    const g = new THREE.ConeGeometry(7.4, 2.6, 2, 1, true, (i / 16) * Math.PI * 2, Math.PI / 8).translate(0, 6.9, 0);
    return paint(g, i % 2 ? 0xfaf3e4 : 0x3f6fc4);
  };
  const horse = (turn: number, y: number, color: number) => merge([
    ball(0.5, 0, 0, 0, color, [0.6, 0.7, 1.3], 10), bar([0, 0.2, -0.5], [0, 0.95, -0.85], 0.17, color, 7), ball(0.22, 0, 1.02, -1.02, color, [0.7, 0.8, 1.5], 8), block(0.5, 0.12, 0.5, 0, 0.36, 0.05, 0xd8432c),
    ...[-0.18, 0.18].flatMap((a) => [bar([a, -0.2, -0.45], [a, -0.85, -0.75], 0.08, color, 5), bar([a, -0.2, 0.5], [a, -0.85, 0.75], 0.08, color, 5)]), bar([0, -1.6, 0], [0, 3.6, 0], 0.04, 0xe8c25a, 6),
  ]).translate(5.2, y, 0).rotateY(turn);
  spin.add(shadowed(new THREE.Mesh(merge([
    ...Array.from({ length: 16 }, (_, i) => wedge(i)), tube(6.9, 0.35, 0, 0.5, 0, 0xe8d9b0, 32), tube(1.6, 5.4, 0, 3, 0, 0xf3e3bc, 16), paint(new THREE.CylinderGeometry(7.4, 7.2, 0.8, 32, 1, true).translate(0, 5.4, 0), 0xe0a83a),
    ...Array.from({ length: 10 }, (_, i) => horse((i / 10) * Math.PI * 2, 2.2 + (i % 2) * 0.55, [0xfaf6ee, 0x7a5236, 0x2f3238, 0xe9d3a8][i % 4])), ball(0.4, 0, 8.5, 0, 0xe8c25a),
  ]), kit.props)));
  spin.add(new THREE.Mesh(merge(Array.from({ length: 28 }, (_, i) => new THREE.SphereGeometry(0.12, 6, 5).translate(Math.cos((i / 28) * 6.283) * 7.45, 5.4, Math.sin((i / 28) * 6.283) * 7.45))), lit));
  root.add(spin);
  moving(site, root, s, 500, (dt) => { spin.rotation.y += dt * 0.5; });
  site.glow(s, x, 5, 0xffd080, 3.4);
  gather(site, s, GROUND + 0.12, [[-9, x - 5, 2], [-9.6, x - 3.6, 2.4], [-8, x - 7, 1.6], [8.4, x - 6, 0.6], [9.2, x - 4.4, 0.2]]);
}

function buildRingedPlanet(site: Site, s: number, x: number) {
  const { layout, kit } = site;
  const bands = canvasTexture(64, 256, (ctx) => ["#f0b45a", "#e08a3e", "#f6cf86", "#c96a34", "#f3bf6a", "#e79a4c", "#f8dca0", "#d27a3a"].forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, i * 32, 64, 32);
  }));
  const surface = cityMaterial({ map: bands, emissive: 0xffc070, emissiveMap: bands, roughness: 0.5 });
  kit.glowing(surface, 0.05, 0.8);
  const planet = new THREE.Group();
  layout.place(s, x, 8.2).decompose(planet.position, planet.quaternion, planet.scale);
  const tilted = new THREE.Group();
  tilted.rotation.set(0.35, 0, 0.32);
  tilted.add(shadowed(new THREE.Mesh(new THREE.SphereGeometry(3.6, 28, 18), surface)), shadowed(new THREE.Mesh(paint(new THREE.RingGeometry(4.7, 6.6, 48).rotateX(-Math.PI / 2), 0xf2e2c0), cityMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x8a6a3a, emissiveIntensity: 0.4 }))));
  const pods = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2;
    return [ball(0.8, Math.cos(a) * 7.4, 0, Math.sin(a) * 7.4, [0xe8504a, 0x3fa0dc, 0xf0d84a][i % 3], [1, 0.8, 1], 10), bar([Math.cos(a) * 3.4, 0, Math.sin(a) * 3.4], [Math.cos(a) * 7, 0, Math.sin(a) * 7], 0.1, 0xd8dde2)];
  }).flat();
  tilted.add(shadowed(new THREE.Mesh(merge(pods), kit.props)));
  planet.add(tilted);
  layout.add(merge([cone(2.4, 5.4, 0, 2.7, 0, 0x46308a, 16, 0.7), tube(9, 0.3, 0, 0.15, 0, 0x5a43a8, 32)]), kit.props, s, layout.place(s, x, GROUND));
  moving(site, planet, s, 600, (dt) => { tilted.rotateY(dt * 0.45); });
  site.glow(s, x, 8, 0xffc070, 3);
}

/** Shin-Hoshimi: glass towers, with the bullet train passing overhead. */
export const skyline: Builder = (site) => {
  const { layout, kit, data } = site;
  const { stop } = data.stations.find((st) => st.name === "Shin-Hoshimi")!;
  const [s, deck, reach] = [stop + 92, 11.4, 430];
  site.reserve(s - 9, s + 9, -reach, -24);
  site.reserve(s - 9, s + 9, site.out(1, 24), reach);
  const pale = tint(0xc4c6c2);
  const span = (y: number, width: number, height: number, color: THREE.Color, along = 0) =>
    layout.add(kit.box, kit.props, s, layout.place(s + along, 0, y, 0, size(reach * 2, height, width)), color);
  span(deck - 0.7, 10.5, 1.1, pale);
  span(deck - 1.7, 5, 1, tint(0xaeb0ac));
  for (const d of [-5.2, 5.2]) span(deck + 0.5, 0.25, 1.4, tint(0xd5d7d3), d);
  for (const d of [-3.2, -1.8, 1.8, 3.2]) span(deck - 0.06, 0.1, 0.14, tint(0x7a7d80), d);
  const pier = merge([block(2.4, 11, 3, 0, 4.4, 0, 0xb6b8b4), block(2.8, 1.3, 9, 0, 9.4, 0, 0xb6b8b4)]);
  for (let x = -reach + 10; x < reach; x += 26) {
    // The piers stand clear of the tracks and streets
    const clear = x > -20 && x < 24 ? undefined : x;
    if (clear !== undefined) layout.add(pier, kit.props, s, layout.place(s, clear, GROUND));
  }
  for (const x of [-15.6, site.out(1, 15.6)]) layout.add(pier, kit.props, s, layout.place(s, x, GROUND));
  const mast = merge([tube(0.13, 6.4, 0, 3.2, 0, 0x9aa0a4, 7), block(0.1, 0.1, 4, 0, 6, 2, 0x9aa0a4)]);
  for (let x = -reach + 20; x < reach; x += 40) for (const turn of [0, Math.PI]) layout.add(mast, kit.props, s, layout.place(s + (turn ? 4.9 : -4.9), x, deck, turn ? 0 : Math.PI));

  // Sixteen metres of nose, and windows in one long line
  const rounded = (w: number, h: number, r: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0);
    shape.lineTo(w / 2, 0);
    shape.lineTo(w / 2, h - r);
    shape.quadraticCurveTo(w / 2, h, w / 2 - r, h);
    shape.lineTo(-w / 2 + r, h);
    shape.quadraticCurveTo(-w / 2, h, -w / 2, h - r);
    return shape;
  };
  const cars = 8;
  const total = cars * 25;
  const nose = (way: number) => {
    const g = new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2);
    const { position } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), -position.getZ(i)];
      const drop = 1 - 0.5 * z ** 1.4;
      position.setXYZ(i, x * 1.68 * (1 - 0.25 * z * z), 0.25 + Math.max((y + 1) / 2, 0) * 3.35 * drop, -z * 11);
    }
    g.computeVertexNormals();
    return paint(g.rotateY(way > 0 ? 0 : Math.PI).translate(0, 0, way > 0 ? -total / 2 + 0.2 : total / 2 - 0.2), 0xf6f8f8);
  };
  const body = merge([
    paint(new THREE.ExtrudeGeometry(rounded(3.36, 3.6, 1), { depth: total, bevelEnabled: false, curveSegments: 6 }).translate(0, 0.2, -total / 2), 0xf6f8f8), nose(1), nose(-1),
    ...[-1, 1].flatMap((x) => [block(0.05, 0.34, total + 6, x * 1.69, 1.28, 0, 0x1f4fa8), block(0.05, 0.1, total + 6, x * 1.69, 0.98, 0, 0x1f4fa8)]), block(2.9, 0.5, total - 2, 0, 0.1, 0, 0x5a6066),
    ...[-1, 1].map((way) => paint(new THREE.SphereGeometry(1, 12, 8).scale(1.02, 0.55, 2).translate(0, 2.75, way * (total / 2 + 3)), 0x1a2026)),
    ...Array.from({ length: cars - 1 }, (_, i) => block(3.4, 3.2, 0.24, 0, 1.9, -total / 2 + (i + 1) * 25, 0x3a4046)),
  ]);
  const panes = windowMaterial(site, 0xfff0cc);
  const windows = merge(Array.from({ length: cars * 18 }, (_, i) => [-1, 1].map((x) => new THREE.BoxGeometry(0.06, 0.58, 0.8).translate(x * 1.69, 2.3, -total / 2 + 2.6 + Math.floor(i / 18) * 25 + (i % 18) * 1.18))).flat());
  const train = new THREE.Group();
  train.name = "bullet";
  train.add(shadowed(new THREE.Mesh(body, cityMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.1 }, 0.4, 0.3))), new THREE.Mesh(windows, panes));
  const lamps = new THREE.Mesh(merge([-0.8, 0.8].map((x) => new THREE.BoxGeometry(0.5, 0.2, 0.2).translate(x, 1.5, -total / 2 - 8.6))), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.6, 3.8) }));
  train.add(lamps);
  let [at, way, wait] = [-reach, 1, 2];
  moving(site, train, s, 900, (dt) => {
    wait -= dt;
    train.visible = wait <= 0;
    if (wait > 0) return;
    at += 58 * dt * way;
    if (Math.abs(at) > reach + 260) {
      [way, wait] = [-way, 11];
      at = -way * (reach + 240);
    }
    // Lines up with the viaduct, which crosses at right angles
    layout.place(s + way * 2.5, at, deck, way > 0 ? -Math.PI / 2 : Math.PI / 2).decompose(train.position, train.quaternion, train.scale);
  });
};

export const cityPlaces = { neon, canal, tower, blossom, estate, brick, park, skyline };
