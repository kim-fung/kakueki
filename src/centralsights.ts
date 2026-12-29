import * as THREE from "three";
import { size } from "./layout.ts";
import { FLOOR, block, buildingGeometry, cityMaterial, crownGeometry, merge, paint, tube } from "./models.ts";
import { Crowd, catGeometry, stride } from "./people.ts";
import { ball, bar, cone, gather, moving, pineTrunk, plantPine, ridge, shadowed, slab, starPoints, tint, tints, windowMaterial, type Builder } from "./sights.ts";
import { STREET_Y, type Site } from "./site.ts";
import { JP_FONT, billboard, canvasTexture, showing, sideBySide } from "./textures.ts";

const GROUND = -0.62;
const PAVEMENT = -0.34;

/** How far out a district may take over the ground without stopping the street. */
const BEHIND_STREET = 23.2;

/** Keeps ordinary buildings off one side of the line, from the street to a distance outwards. */
function claim(site: Site, from: number, to: number, side: number, reach: number) {
  const [a, b] = [site.out(side, BEHIND_STREET), site.out(side, reach)];
  site.reserve(from, to, Math.min(a, b), Math.max(a, b));
}

/** A strip of ground on one side, between two distances from the line. */
function yard(site: Site, from: number, to: number, side: number, near: number, far: number, y: number, material: THREE.Material, metres = 4) {
  const edges = [site.out(side, near), site.out(side, far)].sort((a, b) => a - b);
  site.layout.ribbon(edges.map((x) => [x, y] as [number, number]), from, to, material, metres);
}

/** Big screens that take turns showing the same few advertisements. */
function screens(site: Site, ads: Parameters<typeof billboard>[], seconds: number) {
  const { layout, kit } = site;
  const map = sideBySide(ads.map((ad) => billboard(...ad)));
  const picture = showing(new THREE.PlaneGeometry(1, 1), ads.length)[0];
  const material = kit.bright(new THREE.MeshBasicMaterial({ map }), 0.95, 1.4);
  site.updates.push((_, time) => { map.offset.x = Math.floor(time / seconds) / ads.length; });
  return (s: number, x: number, y: number, turn: number, width: number) => {
    const place = layout.place(s, x, y, turn, size(width, width / 2, 1));
    layout.add(picture, material, s, place);
    layout.add(kit.box, kit.props, s, layout.place(s, x, y, turn, size(width + 0.6, width / 2 + 0.6, 0.5)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.56)), tint(0x1c1f28));
    site.glow(s, x, y, 0xbfdcff, width / 6);
  };
}

/** Akariza: a crowd pours over a scramble crossing, below a clock tower, bright screens and an enormous cat. */
const scramble: Builder = (site, span) => {
  const { layout, kit, random } = site;
  const X = site.roads.find((r) => r > span.from && r < span.to)!;
  const middle = site.out(1, 32);
  claim(site, X - 24, X + 24, 1, 68);
  yard(site, X - 22, X + 22, 1, 14.4, 62, PAVEMENT, kit.paving);
  yard(site, X - 13, X + 13, 1, 19, 45, PAVEMENT + 0.04, kit.asphalt);
  const stripe = tint(0xf0eee6);
  const zebra = (from: [number, number], to: [number, number]) => {
    const [ds, dx] = [to[0] - from[0], to[1] - from[1]];
    const length = Math.hypot(ds, dx);
    for (let d = 0.6; d < length; d += 1.1) {
      const t = d / length;
      layout.add(kit.box, kit.lowProps, X, layout.place(X + from[0] + ds * t, middle + from[1] + dx * t, PAVEMENT + 0.055, Math.atan2(-dx, ds), size(3.6, 0.03, 0.55)), stripe);
    }
  };
  const e = 11;
  zebra([-e, -e], [e, e]);
  zebra([-e, e], [e, -e]);
  for (const k of [-e, e]) {
    zebra([-e + 2, k], [e - 2, k]);
    zebra([k, -e + 2], [k, e - 2]);
  }
  // Everyone waits at the edge, then sets off at once in every direction
  const corners: [number, number][] = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
  const people = Array.from({ length: 110 }, (_, i) => {
    const a = i % 4;
    const b = (a + 1 + (i % 3)) % 4;
    const spread = () => site.between(-2.4, 2.4);
    const spot = ([s, x]: [number, number]): [number, number] => [s * 14 + spread(), x * 14 + spread()];
    return { from: spot(corners[a]), to: spot(corners[b]), pace: site.between(0.82, 1.15), late: random() * 0.12, height: site.between(0.9, 1.07) };
  });
  const crowd = new Crowd(site, people.length, { s: X, umbrellas: true });
  const cycle = 30;
  const walk = (time: number) => {
    const turn = Math.floor(time / cycle);
    people.forEach(({ from, to, pace, late, height }, i) => {
      const t = Math.min(Math.max(((time % cycle) / 21 - late) * pace * 1.25, 0), 1);
      const [a, b] = turn % 2 ? [to, from] : [from, to];
      const [ds, dx] = [b[0] - a[0], b[1] - a[1]];
      crowd.place(i, X + a[0] + ds * t, middle + a[1] + dx * t, PAVEMENT + 0.05 + (t > 0 && t < 1 ? stride(t * 22) : 0), Math.atan2(-dx, ds), height);
    });
  };
  walk(0);
  crowd.settle();
  site.updates.push((_, time, position) => {
    if (position < X - 420 || position > X + 260) return;
    walk(time);
    crowd.commit();
  });

  const screen = screens(site, [
    ["灯座百貨店", "春の大感謝祭", "#7a1440", "#f0a040"], ["あかり時計", "時を灯す", "#10243f", "#3f9fd0"],
    ["ねこ放送局", "今夜八時から", "#4a1f8f", "#ff6fa8"], ["天空線", "街の上をゆく", "#0f6a5a", "#7fd68a"],
  ], 5);
  const hall = buildingGeometry({ depth: 15, floors: 12, bays: 6, balconies: false }, random);
  for (const [ds, floors] of [[-13, 1], [11, 1.25]]) {
    layout.add(hall, kit.facades.glass, X, layout.place(X + ds, site.out(1, 58), STREET_Y, 0, size(1, floors, 1)), tint(0xcfd4d6));
    screen(X + ds, site.out(1, 50.2), 21 + floors * 4, -Math.PI / 2 + 0.05, 17);
  }
  screen(X + 31, site.out(1, 15.5), 17.5, -0.55, 13);
  screen(X - 58, site.out(-1, 15.5), 18, 0.55, 12);

  // The clock tower on its corner
  claim(site, X - 42, X - 9, -1, 40);
  const cream = 0xe9dfc8;
  const clock = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = "#fffaf0";
    ctx.beginPath();
    ctx.arc(128, 128, 126, 0, 7);
    ctx.fill();
    ctx.strokeStyle = "#2a2420";
    ctx.lineCap = "round";
    for (let i = 0; i < 12; i++) {
      const [c, s] = [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)];
      ctx.lineWidth = i % 3 ? 6 : 13;
      ctx.beginPath();
      ctx.moveTo(128 + c * 96, 128 + s * 96);
      ctx.lineTo(128 + c * 114, 128 + s * 114);
      ctx.stroke();
    }
    for (const [angle, reach, width] of [[-2.6, 58, 12], [-0.52, 88, 8]]) {
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(angle) * reach, 128 + Math.sin(angle) * reach);
      ctx.stroke();
    }
  });
  const face = kit.bright(new THREE.MeshBasicMaterial({ map: clock }), 0.9, 1.3);
  const [cs, cx] = [X - 24, site.out(-1, 23.5)];
  layout.add(merge([
    block(15, 13, 24, 0, 6.5, 0, cream), paint(new THREE.CylinderGeometry(7.5, 7.5, 13, 28, 1, false, 0, Math.PI).translate(0, 6.5, 8), cream),
    ...[4, 8.4, 12.7].map((y) => block(15.6, 0.5, 24.6, 0, y, 0, 0xd2c6ab)), block(15.8, 0.9, 24.8, 0, 13.2, 0, 0xd9cdb4),
    block(6.4, 4, 6.4, 0, 15.2, 0, cream), block(7, 0.5, 7, 0, 17.3, 0, 0xd2c6ab), block(5.2, 5.6, 5.2, 0, 20, 0, cream), block(6, 0.5, 6, 0, 23, 0, 0xd2c6ab),
    cone(3.9, 2.6, 0, 24.5, 0, 0x5f8a7d, 4, 0.8).rotateY(Math.PI / 4), tube(0.1, 3, 0, 27, 0, 0xd8b04a, 6), ball(0.35, 0, 26, 0, 0xd8b04a),
  ]), kit.props, cs, layout.place(cs, cx, STREET_Y));
  for (const turn of [0, 1, 2, 3]) layout.add(new THREE.CircleGeometry(2, 28), face, cs, layout.place(cs, cx, STREET_Y + 20.2, turn * Math.PI / 2).multiply(new THREE.Matrix4().makeTranslation(0, 0, 2.63)));
  const panes = windowMaterial(site, 0xffd9a0);
  for (let d = -10; d <= 10; d += 2.9) for (const y of [2, 6.2, 10.5]) for (const f of [-1, 1]) layout.add(kit.box, panes, cs, layout.place(cs + d, cx + f * 7.5, STREET_Y + y, 0, size(0.14, 2.6, 1.6)));
  for (let d = -5.6; d <= 5.6; d += 2.8) for (const y of [6.2, 10.5]) layout.add(kit.box, panes, cs, layout.place(cs - 12, cx + d, STREET_Y + y, 0, size(1.6, 2.6, 0.14)));
  site.glow(cs, cx, STREET_Y + 20, 0xffe6b0, 3);

  // The cat on top of its own department store
  const [ks, kx] = [span.from + 330, site.out(-1, 20.5)];
  claim(site, ks - 13, ks + 13, -1, 34);
  layout.add(buildingGeometry({ depth: 12, floors: 4, bays: 6, balconies: false }, random), kit.facades.tile, ks, layout.place(ks, kx, STREET_Y), tint(0xf0c6b8));
  const cat = new THREE.Group();
  layout.place(ks, kx, STREET_Y + 4 * FLOOR + 0.3, Math.PI + 0.45, size(24, 24, 24)).decompose(cat.position, cat.quaternion, cat.scale);
  const fur = cityMaterial({ vertexColors: true, emissive: 0x8a6a50, roughness: 0.8 });
  kit.glowing(fur, 0, 0.35);
  cat.add(shadowed(new THREE.Mesh(merge([
    catGeometry(0xf7f1e6), ball(0.062, 0.045, 0.385, -0.06, 0xe08a3a), ball(0.075, -0.05, 0.2, 0.07, 0xe08a3a), ball(0.06, 0.06, 0.12, 0.08, 0x3a302c),
    ...[-0.034, 0.034].flatMap((x) => [ball(0.017, x, 0.363, -0.147, 0x2f7f5a), ball(0.008, x, 0.364, -0.163, 0x101010)]), ball(0.009, 0, 0.338, -0.163, 0xe07a7a),
    paint(new THREE.TorusGeometry(0.063, 0.01, 6, 18).rotateX(Math.PI / 2).translate(0, 0.288, -0.05), 0xc8281c), ball(0.016, 0, 0.275, -0.12, 0xf0c030),
  ]), fur)));
  const paw = shadowed(new THREE.Mesh(merge([bar([0, 0, 0], [0, 0.14, -0.05], 0.028, 0xf7f1e6, 8), ball(0.036, 0, 0.16, -0.06, 0xf7f1e6)]), fur));
  paw.position.set(0.085, 0.22, -0.09);
  cat.add(paw);
  moving(site, cat, ks, 900, (_, time) => { paw.rotation.x = -0.25 + 0.45 * Math.sin(time * 2.4); });
  site.glow(ks, kx, STREET_Y + 18, 0xffd0b0, 2);

  // Gas lamps along the pavements
  const post = merge([tube(0.07, 3.4, 0, 1.7, 0, 0x26302c, 8), tube(0.16, 0.5, 0, 0.25, 0, 0x26302c, 8), block(0.7, 0.07, 0.07, 0, 3.2, 0, 0x26302c), cone(0.3, 0.3, 0, 4.25, 0, 0x26302c, 6)]);
  for (const side of [-1, 1]) for (let s = span.from + 9; s < span.to; s += 15) {
    if (site.nearCrossing(s, 8) || site.blocked(s, site.out(side, 13), 1)) continue;
    layout.add(post, kit.props, s, layout.place(s, site.out(side, 13.1), PAVEMENT));
    layout.add(kit.box, kit.lit, s, layout.place(s, site.out(side, 13.1), PAVEMENT + 3.8, 0, size(0.34, 0.6, 0.34)), tint(0xffc877));
    site.glow(s, site.out(side, 13.1), PAVEMENT + 3.8, 0xffc877, 0.7);
  }
};

/** A square roof that flares out at the bottom. */
const pyramid = (half: number, top: number, height: number, y: number, color: number) => [
  paint(new THREE.CylinderGeometry(half * Math.SQRT2 * 0.8, half * Math.SQRT2, height * 0.32, 4, 1).rotateY(Math.PI / 4).translate(0, y + height * 0.16, 0), color),
  paint(new THREE.CylinderGeometry(top * Math.SQRT2, half * Math.SQRT2 * 0.8, height * 0.68, 4, 1).rotateY(Math.PI / 4).translate(0, y + height * 0.66, 0), color),
];

/** Shiromi: a white castle behind its moat, level with the train. */
const castle: Builder = (site, span) => {
  const { layout, kit, random } = site;
  const [from, to] = [span.from + 20, span.to - 52];
  const roof = 0x4b5862;
  const [bank, foot, brow, terrace] = [20, 38.5, 42, 8];
  claim(site, from - 4, to + 4, -1, 168);
  const stone = cityMaterial({
    map: canvasTexture(512, 512, (ctx) => {
      ctx.fillStyle = "#4e4c48";
      ctx.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 512; y += 64) for (let x = -40; x < 512; x += 85) {
        const shade = 118 + random() * 48;
        ctx.fillStyle = `rgb(${shade},${shade * 0.98},${shade * 0.92})`;
        const [a, b, w, h] = [x + (y % 128 ? 42 : 0) + random() * 8, y + 3 + random() * 4, 76 + random() * 6, 54 + random() * 6];
        ctx.beginPath();
        ctx.roundRect(a, b, w, h, 14);
        ctx.fill();
      }
    }), side: THREE.DoubleSide, roughness: 0.95,
  });
  const plaster = cityMaterial({ color: 0xf4f1e9, emissive: 0xffd9a0, side: THREE.DoubleSide });
  kit.glowing(plaster, 0.02, 0.42);
  const tiles = cityMaterial({ color: roof, side: THREE.DoubleSide, roughness: 0.6 }, 0.6);

  // Moat, stone walls and the white wall along the top
  yard(site, from, to, -1, 14.4, bank, GROUND + 0.1, kit.grass, 5);
  layout.ribbon([[-bank - 0.8, -0.6], [-bank - 0.8, 0.1], [-bank, 0.1], [-bank, -0.6]], from, to, kit.concrete);
  layout.ribbon([[-foot - 0.4, GROUND + 0.18], [-bank - 0.8, GROUND + 0.18]], from, to, kit.water, 16);
  layout.ribbon([[-brow, terrace], [-foot - 1.4, terrace * 0.45], [-foot, -0.6]], from, to, stone, 6);
  layout.ribbon([[-165, terrace], [-brow, terrace]], from, to, kit.grass, 6);
  const wall = (a: number, b: number) => {
    layout.ribbon([[-brow - 0.9, terrace], [-brow - 0.9, terrace + 1.9], [-brow - 0.4, terrace + 1.9], [-brow - 0.4, terrace]], a, b, plaster);
    layout.ribbon([[-brow - 1.5, terrace + 1.8], [-brow - 0.65, terrace + 2.5], [-brow + 0.2, terrace + 1.8]], a, b, tiles, 2);
  };
  wall(from + 10, to - 10);
  for (const s of [from, to]) layout.add(kit.box, stone, s, layout.place(s, -(foot + 165) / 2 - 1.8, terrace / 2 - 0.3, 0, size(165 - foot - 1, terrace + 0.6, 0.8)));

  /** White storeys under tiled roofs, each smaller than the one below, with a gable on some. */
  const keep = (tiers: number, wide: number, long: number) => {
    const [white, dark]: THREE.BufferGeometry[][] = [[], []];
    let y = 0;
    for (let i = 0; i < tiers; i++) {
      const k = 1 - (i / tiers) * 0.62;
      const [w, l, h] = [wide * k, long * k, i ? 3.5 : 4.6];
      white.push(new THREE.BoxGeometry(w, h, l).translate(0, y + h / 2, 0));
      dark.push(block(w + 0.1, h * 0.3, l + 0.1, 0, y + h * 0.17, 0, 0x2f2c2a));
      const windows = Math.max(2, Math.round(l / 3.4));
      for (let j = 0; j < windows; j++) for (const x of [-1, 1]) dark.push(block(0.1, 1, 1.2, x * w / 2, y + h * 0.62, ((j + 0.5) / windows - 0.5) * l * 0.9, 0x24282c));
      for (let j = 0; j < 3; j++) for (const z of [-1, 1]) dark.push(block(1.2, 1, 0.1, (j - 1) * w * 0.28, y + h * 0.62, z * l / 2, 0x24282c));
      y += h;
      const last = i === tiers - 1;
      const next = 1 - ((i + 1) / tiers) * 0.62;
      const rise = last ? 3.4 : 1.7;
      const frustum = pyramid(1, last ? 0.05 : next / (k + 0.24), rise, 0, roof);
      dark.push(...frustum.map((g) => g.scale((w + 3.4) / 2, 1, (l + 3.4) / 2).translate(0, y, 0)));
      if (last) {
        dark.push(ridge(w * 0.8, l + 2.4, 2.8, y + 0.7, roof), block(0.5, 0.6, l + 2.8, 0, y + 3.5, 0, 0x39444c));
        for (const z of [-1, 1]) dark.push(bar([0, y + 3.6, z * (l / 2 + 0.8)], [0, y + 5.2, z * (l / 2 + 1.4)], 0.22, 0xe0b040));
      } else if (i % 2 === 0) {
        dark.push(ridge(w * 0.44, l + 3.6, 2.7, y + 0.2, roof));
        white.push(new THREE.BoxGeometry(w * 0.26, 1.2, l + 3.2).translate(0, y + 0.9, 0));
      } else dark.push(ridge(l * 0.4, w + 3.6, 2.5, y + 0.2, roof).rotateY(Math.PI / 2));
      y += rise * 0.8;
    }
    return { white: merge(white), dark: merge(dark) };
  };
  const stand = (s: number, x: number, y: number, { white, dark }: ReturnType<typeof keep>, turn = 0) => {
    layout.add(white, plaster, s, layout.place(s, x, y, turn));
    layout.add(dark, kit.props, s, layout.place(s, x, y, turn));
  };
  const base = (half: number, height: number) => new THREE.CylinderGeometry(half * Math.SQRT2, (half + height * 0.3) * Math.SQRT2, height, 4, 1).rotateY(Math.PI / 4);
  const [ks, kx] = [from + 262, -84];
  const footing = base(13.5, 9);
  {
    const { uv } = footing.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 18, uv.getY(i) * 1.5);
  }
  layout.add(footing, stone, ks, layout.place(ks, kx, terrace + 4.5));
  stand(ks, kx, terrace + 9, keep(5, 23, 25), 0.12);
  layout.add(base(8, 5), stone, ks, layout.place(ks - 32, kx - 2, terrace + 2.5));
  stand(ks - 32, kx - 2, terrace + 5, keep(3, 13, 15), 0.12);
  for (const s of [from + 9, from + 160, to - 9]) stand(s, -brow - 5, terrace, keep(2, 9, 11));
  for (const x of [-14, 0, 14]) site.glow(ks + x, kx + 16, terrace + 14, 0xffd9a0, 3);

  // A wooden bridge to the gate at the foot of the wall
  const gate = to - 96;
  layout.add(merge([
    ...Array.from({ length: 10 }, (_, i) => block(2.02, 0.24, 5, -9 + i * 2, 0.9 + Math.sin((i + 0.5) / 10 * Math.PI) * 0.9, 0, 0x8a5c3a)),
    ...[-2.4, 2.4].flatMap((z) => Array.from({ length: 10 }, (_, i) => {
      const y = (k: number) => 1.9 + Math.sin(k / 10 * Math.PI) * 0.9;
      return [bar([-10 + i * 2, y(i), z], [-8 + i * 2, y(i + 1), z], 0.12, 0xa8361f), bar([-9 + i * 2, y(i) - 1.4, z], [-9 + i * 2, y(i + 0.5), z], 0.1, 0xa8361f)];
    }).flat()),
  ]), kit.props, gate, layout.place(gate, -(bank + foot) / 2 - 0.4, 0));
  layout.add(merge([
    block(3.4, 6.4, 11, 0, 3.2, 0, 0x4a3a2e), block(0.3, 4.6, 5.4, 1.7, 2.3, 0, 0x241c18), ...[-1.4, 1.4].flatMap((z) => [1.2, 2.6, 3.8].map((y) => block(0.4, 0.3, 2.2, 1.76, y, z, 0x8a7a4a))),
  ]), kit.props, gate, layout.place(gate, -foot - 0.4, STREET_Y));
  stand(gate, -brow - 3, terrace, keep(1, 8, 17));

  // Cherry trees along the bank and old pines above the walls
  const crowns = [crownGeometry(random), crownGeometry(random)];
  for (let s = from + 4; s < to - 2; s += site.between(6, 9)) {
    if (Math.abs(s - gate) < 5) continue;
    const scale = site.between(1.2, 1.7);
    layout.add(kit.trunk, kit.props, s, layout.place(s, -17.6, STREET_Y, s, size(scale, scale, scale)));
    layout.add(site.pick(crowns), kit.foliage[1], s, layout.place(s, -17.6, 2.75 * scale - 0.1, s, size(scale * 1.15, scale, scale * 1.15)));
  }
  const trunk = pineTrunk();
  for (let i = 0; i < 70; i++) {
    const [s, x] = [site.between(from + 6, to - 6), -(brow + 7 + random() ** 1.4 * 108)];
    if (Math.hypot(s - ks + 12, x - kx) < 34) continue;
    plantPine(site, trunk, crowns[i % 2], s, x, terrace, site.between(1.1, 1.8), random() * 6);
  }
  for (let i = 0; i < 26; i++) {
    const [s, scale] = [site.between(from + 6, to - 6), site.between(1.4, 2)];
    if (Math.abs(s - ks + 12) < 30) continue;
    layout.add(kit.trunk, kit.props, s, layout.place(s, -brow - 9 - random() * 22, terrace, s, size(scale, scale, scale)));
    layout.add(crowns[0], kit.foliage[1], s, layout.place(s, -brow - 9 - random() * 22, terrace + 2.75 * scale, s, size(scale * 1.1, scale, scale * 1.1)));
  }

  // Rowing boats out on the moat
  const boat = merge([slab([[-1.7, 0.45], [-1.4, 0], [1.4, 0], [1.9, 0.5]], 1.2, 0x3f7a9a).rotateY(Math.PI / 2), block(0.9, 0.06, 2.4, 0, 0.4, 0, 0xd9c8a0), paint(new THREE.CapsuleGeometry(0.2, 0.5, 4, 8).translate(0, 0.75, 0.3), 0xd8503a), ball(0.13, 0, 1.3, 0.3, 0xe0b592)]);
  const boats = Array.from({ length: 6 }, (_, i) => ({ s: from + 40 + i * 74, phase: i * 1.7, mesh: shadowed(new THREE.Mesh(boat, kit.props)) }));
  moving(site, new THREE.Group().add(...boats.map((b) => b.mesh)), (from + to) / 2, 700, (_, time) => {
    for (const { s, phase, mesh } of boats) {
      const a = time * 0.09 + phase;
      layout.place(s + Math.sin(a) * 15, -29.5 + Math.cos(a) * 5, GROUND + 0.16, Math.atan2(Math.sin(a) * 5, Math.cos(a) * 15)).decompose(mesh.position, mesh.quaternion, mesh.scale);
    }
  });
};

/** Teramachi: a sea of tiled roofs around tall pagodas and a temple with a great red lantern. */
const temple: Builder = (site, span) => {
  const { layout, kit, random } = site;
  const [red, white, roof, gold] = [0xb8371f, 0xf1ead9, 0x3f494d, 0xe0b040];
  const pagoda = (tiers: number) => {
    const parts: THREE.BufferGeometry[] = [block(12, 1.4, 12, 0, 0.7, 0, 0x9a958a), block(9.6, 0.5, 9.6, 0, 1.6, 0, 0x6b3a28)];
    let y = 1.8;
    for (let i = 0; i < tiers; i++) {
      const half = 3.7 - i * 0.34;
      parts.push(
        block(half * 2 - 0.4, 3, half * 2 - 0.4, 0, y + 1.5, 0, white), block(half * 2 + 1.5, 0.2, half * 2 + 1.5, 0, y + 0.1, 0, red), block(half * 2 + 0.5, 0.5, half * 2 + 0.5, 0, y + 2.9, 0, red),
        ...[-1, -0.34, 0.34, 1].flatMap((a) => [-1, 1].flatMap((b) => [tube(0.17, 3, a * (half - 0.2), y + 1.5, b * (half - 0.2), red, 6), tube(0.17, 3, b * (half - 0.2), y + 1.5, a * (half - 0.2), red, 6)])),
        ...[-1, 1].flatMap((a) => [block(half * 2 + 1.5, 0.12, 0.12, 0, y + 0.9, a * (half + 0.7), red), block(0.12, 0.12, half * 2 + 1.5, a * (half + 0.7), y + 0.9, 0, red)]),
        ...[-1, 1].flatMap((a) => [block(1.5, 2.1, 0.1, 0, y + 1.3, a * (half - 0.18), 0x5a2418), block(0.1, 2.1, 1.5, a * (half - 0.18), y + 1.3, 0, 0x5a2418)]),
        ...pyramid(half + 2.4, i === tiers - 1 ? 0.4 : half - 0.7, i === tiers - 1 ? 2.6 : 1.7, y + 3.1, roof),
        ...[[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => bar([a * (half + 1.7), y + 3.5, b * (half + 1.7)], [a * (half + 2.7), y + 3.55, b * (half + 2.7)], 0.13, gold)),
      );
      y += 4.5;
    }
    y += 0.9;
    parts.push(tube(0.12, 8, 0, y + 4, 0, gold, 7), ...Array.from({ length: 8 }, (_, i) => paint(new THREE.TorusGeometry(0.62 - i * 0.045, 0.08, 5, 14).rotateX(Math.PI / 2).translate(0, y + 1.4 + i * 0.62, 0), gold)), ball(0.3, 0, y + 7.9, 0, gold));
    return merge(parts);
  };
  const [ps, px] = [span.from + 356, site.out(-1, 39)];
  const [qs, qx] = [span.from + 604, site.out(1, 48)];
  claim(site, ps - 15, ps + 15, -1, 56);
  claim(site, qs - 12, qs + 12, 1, 60);
  const lamp = cityMaterial({ vertexColors: true, emissive: 0xff9a50 });
  kit.glowing(lamp, 0, 0.22);
  const taller = size(1.35, 1.35, 1.35);
  layout.add(pagoda(5), lamp, ps, layout.place(ps, px, STREET_Y, 0, taller));
  layout.add(pagoda(3), lamp, qs, layout.place(qs, qx, STREET_Y, 0, taller));
  yard(site, ps - 14, ps + 14, -1, 14.4, 56, PAVEMENT, kit.paving, 3);
  yard(site, qs - 11, qs + 11, 1, 14.4, 60, PAVEMENT, kit.paving, 3);
  for (const [s, x] of [[ps, px], [qs, qx]]) for (const y of [6, 15]) site.glow(s, x, y, 0xffb070, 2.6);

  // Temple hall, with stalls along the path from its lantern gate
  const [hs, reach] = [span.from + 118, 92];
  claim(site, hs - 19, hs + 19, 1, reach);
  yard(site, hs - 18, hs + 18, 1, 14.4, reach, PAVEMENT, kit.paving, 3);
  const pillars = (count: number, wide: number, x: number, height: number, r: number) => Array.from({ length: count }, (_, i) => tube(r, height, x, height / 2 + 1, -wide / 2 + (i / (count - 1)) * wide, red, 10));
  layout.add(merge([
    block(22, 1.4, 27, 0, 0.7, 0, 0x9a958a), ...[0, 1, 2, 3].map((i) => block(1.1, 1.3 - i * 0.3, 9, -11.5 - i, 0.65 - i * 0.15, 0, 0xa8a398)), block(15, 6.4, 22, 1, 4.2, 0, white),
    ...pillars(8, 24, -8.6, 7, 0.36), ...pillars(8, 24, 9.4, 7, 0.36), block(19, 0.8, 25.4, 0.4, 7.6, 0, red), block(0.2, 4.4, 8, -6.6, 3.6, 0, 0x4a2018),
    ...pyramid(1, 0.55, 3.4, 0, roof).map((g) => g.scale(13.8, 1, 17).translate(0.4, 8, 0)), ridge(15.4, 22, 5.6, 11, roof), block(0.7, 0.9, 23, 0.4, 16.7, 0, 0x30393d), ...[-1, 1].map((z) => bar([0.4, 16.8, z * 11.2], [0.4, 18.6, z * 12], 0.28, gold)),
  ]), lamp, hs, layout.place(hs, site.out(1, 72), STREET_Y));
  const lantern = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = "#c8281c";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "rgba(60,0,0,0.35)";
    for (let y = 0; y < 256; y += 16) ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = "#14100e";
    ctx.font = `900 92px ${JP_FONT}`;
    ctx.textAlign = "center";
    for (const x of [64, 192]) {
      ctx.fillText("寺", x, 118);
      ctx.fillText("町", x, 212);
    }
  });
  const paper = kit.bright(new THREE.MeshBasicMaterial({ map: lantern }), 0.85, 1.25);
  const bulge = new THREE.CylinderGeometry(1.75, 1.75, 3.6, 24, 6, true);
  {
    const { position } = bulge.attributes;
    for (let i = 0; i < position.count; i++) {
      const k = Math.sqrt(1 - (position.getY(i) / 2.5) ** 2);
      position.setX(i, position.getX(i) * k);
      position.setZ(i, position.getZ(i) * k);
    }
  }
  const gate = site.out(1, 18.4);
  layout.add(merge([
    ...[-6.4, -2.6, 2.6, 6.4].flatMap((z) => [-1.5, 1.5].map((x) => tube(0.42, 7.4, x, 3.7, z, red, 12))), ...[-4.5, 4.5].map((z) => block(3, 4.4, 3.4, 0, 2.6, z, 0x9a2f1c)), block(4.4, 0.8, 15.4, 0, 7.4, 0, red), block(3.6, 1.2, 14.6, 0, 8.4, 0, white),
    ...pyramid(1, 0.5, 1.8, 0, roof).map((g) => g.scale(4.6, 1, 10).translate(0, 9, 0)), ridge(5, 13, 2.7, 10.5, roof), block(0.4, 0.5, 13.6, 0, 13.2, 0, 0x30393d),
    ...[-1.7, 1.7].map((y) => tube(1.4, 0.36, 0, 4.8 + y, 0, 0x1a1614, 20)),
  ]), lamp, hs, layout.place(hs, gate, STREET_Y));
  layout.add(bulge, paper, hs, layout.place(hs, gate, STREET_Y + 4.8));
  site.glow(hs, gate - 2, STREET_Y + 5, 0xff5a34, 2.6);
  const awnings = tints([0xd8432c, 0x2f62a0, 0x2f8f5b, 0xe0a030, 0x7a4ab0]);
  const stall = merge([block(3.4, 2.4, 3, 0, 1.2, 0, 0x7a5638), block(3.5, 0.9, 0.2, 0, 1.1, -1.55, 0xd9c8a0)]);
  const shade = new THREE.BoxGeometry(3.8, 0.14, 2.4).rotateX(-0.3);
  paint(shade, 0xffffff);
  const small = ball(0.24, 0, 0, 0, 0xffffff, [1, 1.25, 1], 8);
  for (let x = 25; x < 57; x += 4.2) {
    for (const side of [-1, 1]) {
      const [s, turn] = [hs + side * 7.6, side > 0 ? 0 : Math.PI];
      layout.add(stall, kit.props, hs, layout.place(s, site.out(1, x), PAVEMENT, turn));
      layout.add(shade, kit.props, hs, layout.place(s - side * 2, site.out(1, x), PAVEMENT + 2.7, turn), site.pick(awnings));
      layout.add(small, kit.lit, hs, layout.place(s - side * 3.2, site.out(1, x), PAVEMENT + 3), tint(0xff5a34));
      site.glow(s - side * 3, site.out(1, x), PAVEMENT + 2.8, 0xff8a50, 0.6);
    }
  }
  gather(site, hs, PAVEMENT, Array.from({ length: 46 }, () => [site.between(-4.2, 4.2), site.out(1, site.between(21, 59)), site.pick([-Math.PI / 2, Math.PI / 2]) + site.between(-0.5, 0.5)]));

  // Wooden town houses, packed close together under tiled roofs
  const house = (depth: number, length: number, height: number, cross: boolean, plain: number, tiles: number) => merge([
    block(depth, height, length, 0, height / 2, 0, plain), ...[-1, 1].flatMap((x) => [
      block(0.12, height * 0.36, length - 0.6, x * depth / 2, height * 0.24, 0, 0x4a3426), ...Array.from({ length: Math.floor(length / 0.7) }, (_, i) => block(0.2, height * 0.34, 0.12, x * depth / 2, height * 0.24, -length / 2 + 0.6 + i * 0.7, 0x7a5638)),
      block(1.5, 0.16, length, x * (depth / 2 + 0.6), height * 0.47, 0, 0x4d565b),
    ]),
    cross ? ridge(length + 0.9, depth + 1.5, 2.3, height, tiles).rotateY(Math.PI / 2) : ridge(depth + 1.5, length + 0.8, 2.6, height, tiles), cross ? block(depth + 1.7, 0.3, 0.36, 0, height + 2.25, 0, 0x343c42) : block(0.36, 0.3, length + 1, 0, height + 2.55, 0, 0x343c42),
  ]);
  const shapes = [[9, 7, 6, 0, 0xcbbd9f, 0x59636b], [9, 8.5, 6.4, 0, 0x8a6a4c, 0x4a5359], [8.4, 6.4, 5.6, 1, 0xd8cdb4, 0x646a6c], [9.4, 10, 6.8, 0, 0x74563e, 0x525b62], [8.6, 7.6, 5.2, 1, 0xa98a66, 0x6a5e54]].map(([depth, length, height, cross, plain, tiles]) => ({ length, geometry: house(depth, length, height, cross > 0, plain, tiles) }));
  const shades = tints([0xffffff, 0xe6e9ec, 0xd6d2cc, 0xf4ead8, 0xc8d0d0]);
  const panes = windowMaterial(site, 0xffb866);
  const crowns = [crownGeometry(random), crownGeometry(random)];
  for (const side of [-1, 1]) {
    for (const [row, d] of [20, 32, 44, 57, 70, 84, 99].entries()) {
      for (let s = span.from + random() * 5; s < span.to - 6;) {
        const { length, geometry } = site.pick(shapes);
        const at = s + length / 2;
        s += length + (random() < 0.12 ? site.between(3, 6) : 1);
        const x = site.out(side, d + site.between(-0.6, 0.6));
        if (site.nearCrossing(at, length / 2 + 5.5) || site.blocked(at, x, 5.5)) continue;
        layout.add(geometry, kit.props, at, layout.place(at, x, STREET_Y), site.pick(shades));
        for (const face of row ? [-side] : [-1, 1]) layout.add(kit.box, panes, at, layout.place(at, x + face * 4.72, STREET_Y + 4.2, 0, size(0.1, 1.1, length * 0.55)));
        if (!row) {
          layout.add(small, kit.lit, at, layout.place(at + length / 2 - 0.5, site.out(side, 14.7), STREET_Y + 2.6), tint(0xffa050));
          site.glow(at, site.out(side, 14.4), STREET_Y + 2.5, 0xffa050, 0.6);
        } else if (random() < 0.2) {
          const scale = site.between(1.2, 1.9);
          layout.add(kit.trunk, kit.props, at, layout.place(at, site.out(side, d - 6), STREET_Y, at, size(scale, scale, scale)));
          layout.add(site.pick(crowns), random() < 0.4 ? kit.maple : random() < 0.5 ? kit.ginkgo : kit.foliage[0], at, layout.place(at, site.out(side, d - 6), 2.75 * scale, at, size(scale, scale, scale)));
        }
      }
    }
  }
};

/** Karakuricho: an electric town of gadgets, watched over by a giant robot that waves at the trains. */
const robot: Builder = (site, span) => {
  const { layout, kit } = site;
  const [rs, rx] = [span.from + 182, site.out(1, 29)];
  claim(site, rs - 17, rs + 17, 1, 48);
  yard(site, rs - 16, rs + 16, 1, 14.4, 48, PAVEMENT, kit.paving, 3);
  const [cream, teal, orange, yellow, dark] = [0xf4ecda, 0x1f9a94, 0xe8703a, 0xf6c83a, 0x3a4048];
  const shell = cityMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.25, emissive: 0x7088a8 }, 0.8, 0.5);
  kit.glowing(shell, 0, 0.4);
  const mesh = (parts: THREE.BufferGeometry[]) => shadowed(new THREE.Mesh(merge(parts), shell));
  const giant = new THREE.Group();
  // It stands facing the trains as they come in
  layout.place(rs, rx, PAVEMENT, Math.PI - 0.5).decompose(giant.position, giant.quaternion, giant.scale);
  giant.add(mesh([
    ...[-1, 1].flatMap((x) => [
      block(3, 1.6, 5, x * 2.3, 0.8, -0.4, orange), block(2.6, 5, 2.9, x * 2.2, 4.2, 0, cream), block(2.7, 1.3, 3.2, x * 2.2, 6.9, -0.1, teal), block(2.1, 3.6, 2.2, x * 2, 9, 0, 0xc9ced4), block(1.4, 1.2, 0.5, x * 2.2, 4.8, -1.5, yellow),
      block(2.4, 2.6, 0.5, x * 2.2, 11.2, -1.75, cream),
    ]),
    block(6, 2, 3.4, 0, 11.4, 0, dark), block(1.6, 1.8, 0.6, 0, 11.4, -1.8, orange), block(5, 2, 3.2, 0, 13, 0, 0xc9ced4), block(8, 4.4, 4.4, 0, 16, 0, teal), tube(1.5, 0.5, 0, 0, 0, cream, 24).rotateX(Math.PI / 2).translate(0, 16.4, -2.3), slab(starPoints(1.1), 0.3, yellow).translate(0, 16.4, -2.6),
    ...[-1, 1].flatMap((x) => [block(1.2, 2.6, 0.4, x * 2.9, 16.4, -2.3, cream), block(3, 3, 3.6, x * 5.3, 17.2, 0, cream), block(3.2, 0.5, 3.8, x * 5.3, 18.8, 0, orange), tube(0.5, 3.4, x * 2, 17.6, 3, dark, 10)]),
    block(4.6, 4.4, 1.8, 0, 16.4, 2.8, 0xc9ced4), tube(0.9, 1, 0, 18.7, 0, dark, 12),
  ]));
  const head = new THREE.Group();
  head.position.set(0, 19.1, 0);
  // A round tin head with a grille for a mouth and a bobble on its aerial
  head.add(mesh([
    tube(1.75, 1.7, 0, 0.95, 0, cream, 24), paint(new THREE.SphereGeometry(1.75, 24, 10, 0, 7, 0, Math.PI / 2).scale(1, 0.72, 1).translate(0, 1.8, 0), teal), tube(1.82, 0.22, 0, 1.8, 0, orange, 24),
    ...[-0.5, -0.17, 0.17, 0.5].map((x) => block(0.14, 0.45, 0.3, x, 0.55, -1.62, dark)), ...[-1, 1].map((x) => tube(0.6, 0.5, 0, 0, 0, orange, 16).rotateZ(Math.PI / 2).translate(x * 1.9, 1.2, 0)),
    tube(0.09, 1.5, 0, 3.6, 0, dark, 8), ball(0.42, 0, 4.5, 0, yellow, [1, 1, 1], 14),
  ]));
  const eyes = new THREE.MeshBasicMaterial({ color: tint(0x6fffd8).multiplyScalar(3) });
  head.add(new THREE.Mesh(merge([-0.6, 0.6].map((x) => new THREE.SphereGeometry(0.34, 16, 12).translate(x, 1.28, -1.52))), eyes));
  const arm = (x: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(x * 6.4, 17, 0);
    shoulder.add(mesh([block(1.9, 4, 2, x * 0.6, -2, 0, 0xc9ced4)]));
    const elbow = new THREE.Group();
    elbow.position.set(x * 0.6, -4, 0);
    elbow.add(mesh([block(2.2, 4.2, 2.5, 0, -2, 0, cream), block(2.3, 0.8, 2.6, 0, -3.4, 0, teal), block(1.6, 1.4, 1.7, 0, -4.8, 0, dark), ...[-0.55, 0, 0.55].map((f) => block(0.42, 1.2, 0.6, f, -6, -0.3, dark))]));
    shoulder.add(elbow);
    giant.add(shoulder);
    return { shoulder, elbow };
  };
  const [left, right] = [arm(-1), arm(1)];
  giant.add(head);
  left.shoulder.rotation.z = -0.12;
  moving(site, giant, rs, 1000, (_, time) => {
    head.rotation.y = 0.35 * Math.sin(time * 0.5);
    right.shoulder.rotation.z = 2.35 + 0.08 * Math.sin(time * 1.2);
    right.elbow.rotation.z = 0.42 * Math.sin(time * 2.6);
    left.elbow.rotation.x = 0.25 + 0.12 * Math.sin(time * 0.8);
  });
  site.glow(rs, rx - 3, 18, 0x8fe8ff, 3);
  gather(site, rs, PAVEMENT, Array.from({ length: 24 }, () => [site.between(-14, -6), site.out(1, site.between(15.5, 34)), site.between(-0.9, 0.4)]));

  // The clockwork house, with its gears on the outside
  const [gs, gx] = [span.from + 392, site.out(-1, 22)];
  claim(site, gs - 16, gs + 16, -1, 38);
  const tall = 26;
  layout.add(merge([
    block(14, tall, 28, 0, tall / 2, 0, 0x5a3b2c), ...[0.5, 9, 17.5, tall].map((y) => block(14.6, 0.7, 28.6, 0, y, 0, 0xc79a45)), ...[-1, 1].flatMap((x) => [-13.6, -4.7, 4.7, 13.6].map((z) => block(0.5, tall, 0.8, x * 7, tall / 2, z, 0xc79a45))),
    ...pyramid(1, 0.35, 5.4, 0, 0x3f6a62).map((g) => g.scale(8.4, 1, 15.4).translate(0, tall + 0.2, 0)), block(5, 3.4, 6, 0, tall + 6.6, 0, 0x5a3b2c), ...pyramid(3.8, 0.1, 4, tall + 8.2, 0x3f6a62), ball(0.6, 0, tall + 12.6, 0, 0xe0b040),
  ]), kit.props, gs, layout.place(gs, gx, STREET_Y));
  const gear = (r: number, teeth: number, color: number) => {
    const shape = new THREE.Shape(Array.from({ length: teeth * 4 }, (_, i) => {
      const [a, out] = [(i / (teeth * 4)) * Math.PI * 2, i % 4 < 2 ? r : r * 0.86];
      return new THREE.Vector2(Math.cos(a) * out, Math.sin(a) * out);
    }));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      shape.holes.push(new THREE.Path().absarc(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, r * 0.2, 0, Math.PI * 2, true));
    }
    return merge([paint(new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -0.25), color), tube(r * 0.16, 0.9, 0, 0, 0, 0x3a2a20, 12).rotateX(Math.PI / 2)]);
  };
  const brass = cityMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.7, emissive: 0x6a4210 }, 0.7, 0.3);
  kit.glowing(brass, 0.05, 0.6);
  const works = new THREE.Group();
  layout.place(gs, gx, STREET_Y).decompose(works.position, works.quaternion, works.scale);
  const wheels = ([[4.2, 24, 0xe0ae4a, 0, 19.5], [2.8, 16, 0xc8803a, 6.5, 16.6], [2.1, 12, 0xd8c47a, -5.7, 22], [1.75, 10, 0xb86a34, -5.2, 16.6], [2.45, 14, 0xe0ae4a, 10.5, 20]] as const).map(([r, teeth, color, z, y], i) => {
    const group = [1, -1].map((face) => {
      const wheel = shadowed(new THREE.Mesh(gear(r, teeth, color), brass));
      // One set faces the line and the other the approaching train
      if (face > 0) wheel.position.set(7.5 + (i % 2) * 0.55, y, z);
      else wheel.position.set(z * 0.55, y, 14.6 + (i % 2) * 0.55);
      wheel.rotation.y = face > 0 ? Math.PI / 2 : 0;
      works.add(wheel);
      return wheel;
    });
    return { group, speed: (i ? -1 : 1) * (0.32 * 4.2) / r };
  });
  moving(site, works, gs, 800, (_, time) => {
    for (const { group, speed } of wheels) for (const wheel of group) wheel.rotation.z = time * speed;
  });
  site.glow(gs - 15, gx + 4, 19, 0xffc060, 3);
  const panes = windowMaterial(site, 0xffb050);
  for (const z of [-9, 0, 9]) for (const y of [4.8, 13]) layout.add(kit.box, panes, gs, layout.place(gs + z, gx + 7.05, STREET_Y + y, 0, size(0.14, 4.6, 4.4)));

  // Tall painted advertisements for every kind of gadget
  const posters = ([
    ["からくり電機", "#ffd21f", "#c8281c"], ["ロボ本舗", "#1f6fd0", "#ffffff"], ["電脳横丁", "#7a2fb8", "#7dffe0"], ["ゲームの館", "#ff4f8a", "#fff6c0"], ["歯車堂", "#1d8f5a", "#ffe27a"], ["発明通り", "#101a3a", "#4fd8ff"],
  ] as const).map(([text, background, ink]) => canvasTexture(256, 512, (ctx) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 256, 512);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.moveTo(128, 180);
      ctx.arc(128, 180, 420, i * 0.7, i * 0.7 + 0.35);
      ctx.fill();
    }
    // A friendly robot's face
    ctx.fillStyle = "#f4f6f8";
    ctx.beginPath();
    ctx.roundRect(52, 100, 152, 130, 26);
    ctx.fill();
    ctx.fillRect(122, 62, 12, 40);
    ctx.fillStyle = ink === "#ffffff" ? "#ffd21f" : ink;
    ctx.beginPath();
    ctx.arc(128, 58, 15, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#1a2230";
    ctx.beginPath();
    ctx.roundRect(68, 124, 120, 60, 18);
    ctx.fill();
    ctx.fillStyle = "#5dffd0";
    for (const x of [100, 156]) {
      ctx.beginPath();
      ctx.arc(x, 154, 13, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = "#1a2230";
    ctx.fillRect(100, 202, 56, 8);
    ctx.fillStyle = ink;
    ctx.textAlign = "center";
    const letters = [...text];
    const split = letters.length > 4 ? Math.ceil(letters.length / 2) : letters.length;
    const lines = [letters.slice(0, split), letters.slice(split)].filter((l) => l.length).map((l) => l.join(""));
    ctx.font = `900 ${Math.min(224 / split, 92)}px ${JP_FONT}`;
    lines.forEach((line, i) => ctx.fillText(line, 128, (lines.length > 1 ? 330 : 370) + i * 96));
  }));
  const poster = showing(new THREE.PlaneGeometry(5, 10), posters.length);
  const board = kit.bright(new THREE.MeshBasicMaterial({ map: sideBySide(posters) }), 0.9, 1.15);
  const casing = merge([block(5.3, 10.3, 0.3, 0, 0, -0.2, 0x2a2f36), block(0.3, 0.3, 2.4, 0, 3, -1.3, 0x4a5058), block(0.3, 0.3, 2.4, 0, -3, -1.3, 0x4a5058)]);
  let k = 0;
  for (const side of [-1, 1]) {
    for (let s = span.from + (side < 0 ? 24 : 44); s < span.to - 10; s += 41) {
      const x = site.out(side, 12.8);
      // Nothing stands between the robot and the trains coming towards it
      if (site.nearCrossing(s, 8) || site.inStation(s, 4) || site.blocked(s, x, 4) || (side > 0 && s > rs - 90 && s < rs)) continue;
      const y = site.between(13, 16);
      layout.add(poster[k++ % poster.length], board, s, layout.place(s, x, y, side * -0.5));
      layout.add(casing, kit.props, s, layout.place(s, x, y, side * -0.5));
      site.glow(s, x, y, 0xcfe0ff, 1.2);
    }
  }
  const screen = screens(site, [["からくり町", "未来はここから", "#0a2a6a", "#28d0ff"], ["ロボ祭り", "毎週日曜日", "#c8281c", "#ffb030"], ["新型発売", "手のひらロボ", "#4a1f8f", "#ff6fd0"], ["歯車体操", "一、二、三", "#0f7a5a", "#d8f04a"]], 3.5);
  screen(span.from + 100, site.out(-1, 15), 18, 0.5, 13);
  screen(span.from + 520, site.out(1, 15), 18, -0.5, 13);
  screen(span.from + 610, site.out(-1, 15), 17, 0.5, 12);

  // Delivery drones going round over the roofs
  const drone = merge([block(0.9, 0.35, 0.9, 0, 0, 0, cream), block(0.7, 0.6, 0.7, 0, -0.5, 0, 0xb98a55), ...[-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [bar([0, 0, 0], [x * 0.9, 0.12, z * 0.9], 0.06, dark), tube(0.5, 0.03, x * 0.9, 0.22, z * 0.9, 0x9aa4ac, 10)]))]);
  const fleet = shadowed(new THREE.InstancedMesh(drone, kit.props, 9));
  fleet.frustumCulled = false;
  const centre = (span.from + span.to) / 2;
  moving(site, fleet, centre, 800, (_, time) => {
    for (let i = 0; i < fleet.count; i++) {
      const a = time * (0.1 + (i % 3) * 0.03) * (i % 2 ? 1 : -1) + i * 2.1;
      const s = span.from + 60 + i * 70 + Math.sin(a) * 45;
      fleet.setMatrixAt(i, layout.place(s, site.out(i % 2 ? 1 : -1, 17 + Math.cos(a) * 7), 24 + (i % 4) * 2.4 + Math.sin(time * 1.3 + i) * 0.4, a));
    }
    fleet.instanceMatrix.needsUpdate = true;
  });
};

export const centralPlaces = { scramble, castle, temple, robot };
