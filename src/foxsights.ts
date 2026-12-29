import * as THREE from "three";
import { size } from "./layout.ts";
import { block, cityMaterial, lightFog, merge, paint, tube } from "./models.ts";
import { ball, bar, clumpShape, cone, flowerMaterial, gather, ridge, tint, tints, windowMaterial } from "./sights.ts";
import { STREET_Y, type Site } from "./site.ts";
import { smooth } from "./terrain.ts";
import { JP_FONT, canvasTexture } from "./textures.ts";
import type { Span } from "./track.ts";

const [RED, BLACK] = [0xd8401f, 0x23262b];
/** Where the gates begin and end, sideways from the track. */
const [FOOT, TOP] = [-26, -153];

/** A shrine gate, a little wider than the path through it. */
function gateGeometry() {
  return merge([
    ...[-1.3, 1.3].flatMap((x) => [tube(0.15, 4.2, x, 1, 0, RED, 8), tube(0.19, 1.5, x, -0.4, 0, BLACK, 8)]),
    block(3.1, 0.2, 0.2, 0, 2.45, 0, RED), block(3.7, 0.24, 0.3, 0, 3.08, 0, RED), block(3.95, 0.12, 0.4, 0, 3.26, 0, BLACK),
  ]);
}

/** A white fox sitting on a plinth, facing +z, with a red bib. */
function foxGeometry() {
  const [white, stone] = [0xf6f3ea, 0x8f8a80];
  return merge([
    block(1.3, 1, 1.7, 0, 0.5, 0, stone), block(1.5, 0.16, 1.9, 0, 1.06, 0, 0x7d786f),
    ball(0.42, 0, 1.6, -0.3, white, [0.95, 1.05, 1.15]), ball(0.34, 0, 2, 0.02, white, [0.85, 1.5, 0.85]),
    ...[-0.17, 0.17].flatMap((x) => [bar([x, 2, 0.2], [x, 1.16, 0.32], 0.085, white), ball(0.11, x, 1.2, 0.4, white, [1, 0.7, 1.4], 8)]),
    ball(0.29, 0, 2.72, 0.12, white, [1, 0.92, 1]), cone(0.17, 0.42, 0, 0, 0, white, 10, 0.05).rotateX(Math.PI / 2).translate(0, 2.65, 0.5), ball(0.05, 0, 2.66, 0.73, 0x2a2422, [1, 1, 1], 6),
    ...[-0.17, 0.17].flatMap((x) => [cone(0.12, 0.42, x, 3.08, 0.05, white, 4), cone(0.07, 0.28, x, 3.04, 0.1, 0xd2654a, 4), ball(0.035, x * 0.75, 2.78, 0.38, 0xb8301c, [1.6, 0.7, 1], 6)]),
    cone(0.36, 0.4, 0, 2.28, 0.1, 0xc92a1c, 12, 0.2),
    // The tail stands up behind, ending in a point
    ball(0.26, 0, 1.95, -0.85, white, [0.9, 2, 0.9]), cone(0.21, 0.7, 0, 2.7, -0.9, white, 10),
  ]);
}

/** Pale blue flames that wander between the gates on dark nights, which stories say are lit by foxes. */
function foxfire(site: Site, spots: [s: number, lateral: number, y: number][]) {
  const { kit, layout } = site;
  const material = lightFog(new THREE.PointsMaterial({ map: kit.glow, size: 2.6, color: 0x74c4ff, vertexColors: true }));
  const [positions, colors] = [new Float32Array(spots.length * 3), new Float32Array(spots.length * 3)];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  layout.root.add(points);
  const flames = spots.map((spot) => ({ at: layout.point(spot), phase: site.random() * 7, pace: site.between(0.5, 1) }));
  let night = 0;
  kit.changes.push((c) => { night = c.night; });
  site.updates.push((_, time, position) => {
    points.visible = night > 0.35 && Math.abs(position - spots[0][0]) < 700;
    if (!points.visible) return;
    flames.forEach(({ at, phase, pace }, i) => {
      const t = time * pace * 0.4 + phase;
      positions.set([at.x + Math.sin(t) * 2.4, at.y + Math.sin(t * 1.7) * 0.6, at.z + Math.cos(t * 0.8) * 2.4], i * 3);
      colors.fill(night * (0.75 + 0.2 * Math.sin(time * 6 * pace + phase) + 0.15 * Math.sin(time * 13 + phase * 3)), i * 3, i * 3 + 3);
    });
    geometry.attributes.position.needsUpdate = geometry.attributes.color.needsUpdate = true;
  });
}

/** Kitsunebi: red gates climbing through cedars to a shrine guarded by white foxes, across the line from a slope of red lilies. */
export function buildFoxShrine(site: Site, span: Span, land: (s: number, lateral: number) => number, cedar: { geometry: THREE.BufferGeometry; material: THREE.Material }) {
  const { layout, kit, data, random } = site;
  const { stop } = data.stations.find((st) => st.name === "Kitsunebi")!;
  // Beside the back of the platform, where there is no roof in the way, and midway between two utility poles
  const start = stop - 80;
  site.reserve(span.from + 10, span.to - 20, -215, -25);

  /** Where the path is at a distance sideways from the track. */
  const bend = (x: number) => start + 9 * Math.sin((x - FOOT) / 38);
  const terrace = land(bend(TOP), -160) + 2;
  const climb = (x: number) => {
    const slope = land(bend(x), x) + 0.6;
    return slope + (terrace - slope) * smooth((-132 - x) / 20);
  };

  const step = paint(new THREE.BoxGeometry(2.9, 1.8, 0.95).translate(0, -0.9, 0), 0x9d978b);
  const gate = gateGeometry();
  const lantern = merge([block(0.62, 0.16, 0.62, 0, 0.08, 0, 0x8a867e), tube(0.13, 1, 0, 0.6, 0, 0x8a867e, 8), block(0.5, 0.4, 0.5, 0, 1.28, 0, 0x8a867e), cone(0.55, 0.36, 0, 1.66, 0, 0x7b776f, 4)]);
  let walked = 0;
  for (let x = FOOT; x > TOP; x -= 0.5) {
    const [s, y] = [bend(x), climb(x)];
    const turn = Math.atan2(0.5, bend(x - 0.5) - s);
    layout.add(step, kit.props, s, layout.place(s, x, y, turn));
    const before = Math.floor(walked / 1.45);
    walked += Math.hypot(0.5, bend(x - 0.5) - s);
    const now = Math.floor(walked / 1.45);
    if (now === before) continue;
    layout.add(gate, kit.props, s, layout.place(s, x, y, turn));
    if (now % 6) continue;
    for (const side of [-1, 1]) layout.add(lantern, kit.props, s, layout.place(s + side * 2.4, x, land(s + side * 2.4, x) + 0.2));
    layout.add(kit.box, kit.lit, s, layout.place(s, x, y + 2.86, turn, size(0.3, 0.42, 0.3)), tint(0xff9a4a));
    site.glow(s, x, y + 2.7, 0xffa050, 1.3);
  }

  // The great gate on the street, with a fox on each side
  layout.add(gate, kit.props, start, layout.place(start, -17, STREET_Y + 0.9, Math.PI / 2, size(2.5, 2.7, 2.5)));
  layout.add(kit.box, kit.props, start, layout.place(start, -20.5, STREET_Y + 0.02, 0, size(12, 0.2, 5)), tint(0xb9b4a8));
  const fox = foxGeometry();
  for (const side of [-1, 1]) {
    layout.add(fox, kit.props, start, layout.place(start + side * 5.6, -18.4, STREET_Y, Math.PI / 2 - side * 0.2, size(1.5, 1.5, 1.5)));
    layout.add(fox, kit.props, start, layout.place(bend(TOP) + side * 5, TOP - 1.4, terrace, Math.PI / 2, size(1.2, 1.2, 1.2)));
  }
  site.glow(start, -18, 5, 0xffb060, 2.2);

  // The shrine stands on a terrace cut into the hill
  const hill = bend(TOP);
  const panes = windowMaterial(site, 0xffc070);
  layout.add(kit.box, kit.props, hill, layout.place(hill, TOP - 8, terrace - 5, 0, size(16.4, 10, 25)), tint(0x8d877b));
  layout.add(merge([
    block(11, 1, 9, 0, 0.5, 0, 0x9d978b), block(8.6, 4.2, 6.4, 0, 3, 0, 0xf1e8d4), ...[-4.2, -1.5, 1.5, 4.2].map((x) => tube(0.22, 4.4, x, 3.1, 3.9, RED, 8)),
    block(9.2, 0.36, 0.4, 0, 4.9, 3.9, RED), block(9.4, 0.3, 7.4, 0, 1.15, 0.4, 0x7a4a30), ridge(14.4, 12, 4.4, 5.2, 0x3b4a44), block(0.4, 0.4, 12.4, 0, 9.6, 0, 0xc9a040),
    ridge(5.4, 3, 2.2, 5.1, 0x3b4a44).translate(0, 0, 5.6), block(2.8, 0.7, 1.3, 0, 1.6, 5, 0x7b4a2c),
  ]), kit.props, hill, layout.place(hill, TOP - 9, terrace, Math.PI / 2, size(1.35, 1.35, 1.35)));
  for (const d of [-3.8, 0, 3.8]) layout.add(kit.box, panes, hill, layout.place(hill + d, TOP - 4.62, terrace + 4, 0, size(0.12, 3.1, 2)));
  site.glow(hill, TOP - 3.4, terrace + 3.4, 0xffb060, 3.4);

  // Tea houses along the street, and banners that lead to the gate
  const shop = merge([
    block(6, 3.4, 9, 0, 1.7, 0, 0x5a3f2c), ridge(8, 10.4, 2.7, 3.4, 0x3f4750), block(1.8, 0.14, 9.6, 3.8, 2.9, 0, 0x3f4750), block(0.05, 0.8, 7, 3.4, 2.35, 0, 0xc2401f),
    ...Array.from({ length: 7 }, (_, i) => block(0.12, 3.4, 0.12, 3.04, 1.7, -4.2 + i * 1.4, 0x3a281c)), block(0.7, 0.42, 2.4, 4.1, 0.22, 2.4, 0xb8261f),
  ]);
  for (let s = span.from + 14; s < span.to - 24; s += site.between(12, 16)) {
    if (Math.abs(s - start) < 17 || site.nearCrossing(s, 12)) continue;
    layout.add(shop, kit.props, s, layout.place(s, -21, STREET_Y));
    for (const d of [-2.8, 0, 2.8]) layout.add(kit.box, panes, s, layout.place(s + d, -17.96, STREET_Y + 1.25, 0, size(0.08, 1.3, 1.2)));
    site.glow(s, -16.6, 2, 0xffb866, 1);
  }
  const cloth = cityMaterial({
    side: THREE.DoubleSide, map: canvasTexture(64, 256, (ctx) => {
      ctx.fillStyle = "#c8281a";
      ctx.fillRect(0, 0, 64, 256);
      ctx.fillStyle = "#fff8ea";
      ctx.font = `bold 44px ${JP_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      [..."狐火稲荷"].forEach((letter, i) => ctx.fillText(letter, 32, 38 + i * 60));
    }),
  }, 0.7, 0.3);
  const banner = new THREE.PlaneGeometry(0.62, 2.5).translate(0.36, 0, 0);
  const pole = tube(0.04, 3.6, 0, 1.8, 0, 0xe9e4d6, 6);
  for (const side of [-1, 1]) {
    for (let d = 9; d < 48; d += 3.2) {
      const s = start + side * d;
      layout.add(pole, kit.props, s, layout.place(s, -15.2, STREET_Y));
      layout.add(banner, cloth, s, layout.place(s, -15.2, STREET_Y + 2.2, Math.PI / 2 + site.between(-0.2, 0.2)));
    }
  }
  gather(site, start, STREET_Y + 0.1, Array.from({ length: 16 }, () => [site.between(-26, 26), -site.between(14.8, 16.4), random() * 6] as [number, number, number]));
  gather(site, start, STREET_Y + 0.35, [[-1.4, -21.4, 1.4], [0.9, -22.6, 1.6], [1.8, -20.2, -1.5]], tints([0xf0a9c0, 0x24408f, 0xf1ead8]));

  // Red spider lilies, which stories link with foxes, in drifts across the slope opposite
  const lilies = flowerMaterial(site, ["#d8261a", "#ee4630", "#b81a14"], "#5f7f3f", { count: 26, size: 6.5, seasons: ["autumn"] });
  const tuft = clumpShape();
  for (let i = 0; i < 6500; i++) {
    const [s, x] = [site.between(span.from - 60, span.to + 40), 5.6 + random() ** 1.5 * 46];
    if (site.nearCrossing(s, 6) || Math.sin(s * 0.09 + x * 0.16) + 0.6 * Math.sin(s * 0.035 - x * 0.1) < -0.35) continue;
    const scale = site.between(0.8, 1.25);
    layout.add(tuft, lilies, s, layout.place(s, x, land(s, x) - 0.04, random() * 6, size(scale, scale * 0.85, scale)));
  }

  // Cedars crowd in on the gates and cover the hill
  for (let i = 0; i < 620; i++) {
    const x = -site.between(29, 214);
    const s = i % 3 ? site.between(span.from, span.to) : bend(Math.max(x, TOP)) + (random() < 0.5 ? -1 : 1) * site.between(4.6, 13);
    const top = x < TOP + 6 && x > TOP - 24;
    if (Math.abs(s - bend(Math.max(x, TOP))) < (top ? 18 : 4.5)) continue;
    // Lower in front of the shrine, so it can be seen from the train
    const scale = site.between(0.6, 1) * (x > -90 ? 0.75 : 1.1);
    layout.add(cedar.geometry, cedar.material, s, layout.place(s, x, land(s, x) - 0.5, random() * 6, size(scale, scale * site.between(0.9, 1.2), scale)));
  }

  foxfire(site, Array.from({ length: 30 }, () => {
    const x = -site.between(24, 150);
    const s = bend(x) + (random() < 0.5 ? -1 : 1) * site.between(2.6, 12);
    return [s, x, land(s, x) + site.between(1.6, 4.6)];
  }));
}
