import * as THREE from "three";
import { SEA_Y, buildLighthouse } from "./coast.ts";
import { size } from "./layout.ts";
import { block, cityMaterial, leafCard, merge, paint, tube, woodlandGeometry } from "./models.ts";
import { Crowd, YUKATA } from "./people.ts";
import { buildFoxShrine } from "./foxsights.ts";
import type { Site } from "./site.ts";
import { addWater, buildTunnels, smooth } from "./terrain.ts";
import { canvasTexture, grainTexture } from "./textures.ts";
import { RUNOUT, type Scenery, type Span } from "./track.ts";

const FLAT = -0.62;
/** How far below the bridge the gorge is, and how high its waterfall stands. */
const GORGE = 46;
const FALLS = { lateral: -116, height: 52 };
const TERRACE = { from: 1200, to: 1720, start: 8, width: 11, drop: 2.1, steps: 6 };
const TOWN: Span = { from: 4160, to: 4620 };
/** Level ground where the line comes down into the city, before it climbs again. */
const CITY: Span = { from: 6470, to: 8070 };
/** The sea lies to the right of this line, measured from the first station. */
const SHORE_X = 17.2;

const lerp = THREE.MathUtils.lerp;
/** 1 inside a stretch, easing to 0 outside it. */
const within = ({ from, to }: Span, s: number, margin: number) => smooth((s - from) / margin) * smooth((to - s) / margin);

type Ground = (s: number, lateral: number) => number;

/** Hills on the left and a valley on the right, from the sea up to snow country and down to the city, then into the hills on its far side. */
export function buildMountains(site: Site) {
  const { layout, kit, data } = site;
  const end = data.length;
  const rock = kit.wettable(cityMaterial({ map: grainTexture("#7a746c", ["#716b63", "#837d74", "#69635c", "#8a847a"], 7000, 6), side: THREE.DoubleSide }, 0.3), 0.95, 0.45);
  const land = shapeLand(site);

  const left = [460, 400, 340, 290, 245, 205, 175, 150, 130, 121, 116, 100, 84, 70, 56, 44, 33, 24, 17, 13, 8, 3.2].map((x) => -x);
  const steps = Array.from({ length: TERRACE.steps }, (_, i) => TERRACE.start + (i + 1) * TERRACE.width).flatMap((x) => [x - 0.1, x + 0.1]);
  const right = [3.2, 5, 8, 13, 24, 36, 38, 46, 48, 50, 57, 68, 84, 96, 110, 126, 145, 165, 190, 220, 255, 295, 340, 400, 460, ...steps].sort((a, b) => a - b);
  const [gorge] = data.bridges;
  for (const [from, to, material, step] of [
    [-RUNOUT, gorge.from - 40, kit.forestFloor, 10], [gorge.from - 40, gorge.to + 40, rock, 5], [gorge.to + 40, CITY.from, kit.forestFloor, 10], [CITY.from, CITY.to, kit.ground, 20], [CITY.to, end, kit.forestFloor, 10],
  ] as const) layout.surface(from, to, [...left, ...right], land, material, 7, step);
  for (const { from, to } of site.except([...data.bridges.map((z) => ({ from: z.from - 4, to: z.to + 4 })), CITY], 0, -RUNOUT)) {
    layout.ribbon([[-11, FLAT + 0.04], [7.5, FLAT + 0.04]], from, to, kit.grass, 6);
  }

  // A river winds along the foot of the valley
  const [tunnel] = data.tunnels;
  for (const [from, to] of [[1840, gorge.from - 30], [gorge.to + 30, tunnel.from - 130], [4760, 5400]]) {
    const bend = (s: number) => 118 + 9 * Math.sin(s * 0.013) + 4 * Math.sin(s * 0.031);
    layout.strip(from, to, (s) => bend(s) - 9, (s) => bend(s) + 9, (s) => land(s, bend(s)) + 1.5, kit.water, 16);
  }

  buildShore(site, rock);
  buildTunnels(site, { crest: 34, names: ["雪見トンネル"] });
  const tree = cedar();
  plantWoods(site, land, tree);
  buildPeaks(site);
  buildTerraces(site);
  buildGorge(site, land);
  buildHotSprings(site);
  buildBamboo(site, land);
  for (const place of data.places) if (place.kind === "foxes") buildFoxShrine(site, place, land, tree);
  return land;
}

/** Height of the ground beside the track, measured from the rails. */
function shapeLand({ data, route }: Site): Ground {
  const share = (kinds: Scenery[], s: number) => {
    let sum = 0;
    for (const d of [-50, -25, 0, 25, 50]) sum += kinds.includes(route.sceneryAt(Math.min(Math.max(s + d, 0), data.length - 1))) ? 0.2 : 0;
    return smooth(sum);
  };
  const [gorge] = data.bridges;
  const [tunnel] = data.tunnels;

  /** How completely the gorge has cut away the ground, which narrows towards the waterfall. */
  const cut = (s: number, lateral: number) => {
    const away = Math.abs(lateral);
    const inset = lateral < 0 ? 52 * smooth((away - 30) / 86) : 0;
    const edge = Math.min(s - gorge.from, gorge.to - s) - inset;
    return smooth(edge / 48) * (lateral < 0 ? 1 - smooth((away - 300) / 120) : 1 - smooth((away - 190) / 90));
  };

  const hillside = (s: number, away: number) => {
    const start = 13 + 52 * share(["village", "suburb"], s) + 500 * share(["city"], s);
    const bumps = 6 * Math.sin(s * 0.017 + away * 0.012) * Math.cos(away * 0.023 - s * 0.006) + 5 * Math.sin(s * 0.0062 + 1);
    return FLAT + (100 + 24 * Math.sin(s * 0.0023 + 1)) * smooth((away - start) / 230) + bumps * smooth((away - start) / 70);
  };

  const valley = (s: number, away: number) => {
    const height = route.heightAt(s);
    const city = share(["city"], s);
    const town = within(TOWN, s, 60);
    const shelf = 7 + 14 * share(["village"], s) + 30 * share(["suburb"], s) + 500 * city + 80 * town;
    const open = (1 - city) * (1 - within({ from: tunnel.from - 150, to: tunnel.to + 150 }, s, 110)) * (1 - 0.8 * town);
    const depth = Math.min(GORGE, height * 0.78) * open;
    const far = (depth + 74 + 22 * Math.sin(s * 0.0031)) * smooth((away - shelf - 150) / 230);
    const bumps = 4 * Math.sin(s * 0.019 + away * 0.017) * Math.cos(away * 0.031 - s * 0.008) * smooth((away - shelf) / 60) * (1 - city);
    let y = FLAT - depth * smooth((away - shelf) / 80) + far + bumps;

    const terraced = within(TERRACE, s, 55);
    const lowest = TERRACE.start + TERRACE.steps * TERRACE.width;
    if (terraced > 0) {
      const step = Math.min(Math.max(Math.floor((away - TERRACE.start) / TERRACE.width), 0), TERRACE.steps);
      y = lerp(y, FLAT - TERRACE.drop * step, terraced * (1 - smooth((away - lowest) / 40)));
    }
    // A stream runs through the hot spring town between stone banks
    y -= 3.4 * town * smooth((away - 36) / 2) * smooth((50 - away) / 2);

    const seaside = (1 - smooth((s - 420) / 330)) * smooth((away - 4) / 8);
    if (seaside > 0) {
      const { x } = route.offsetAt(s, away);
      y = lerp(y, lerp(FLAT - 0.1, -9, smooth((x - 4) / 9)) - height, seaside);
    }
    return y;
  };

  return (s, lateral) => {
    const away = Math.abs(lateral);
    const y = lateral < 0 ? hillside(s, away) : valley(s, away);
    const carved = cut(s, lateral);
    if (carved <= 0) return y;
    const floor = lateral < 0 ? FALLS.height * smooth((away + FALLS.lateral) / 5) + Math.max(away + FALLS.lateral - 5, 0) * 0.22 - GORGE : -GORGE;
    return lerp(y, Math.min(y, floor), carved);
  };
}

/** The sea wall, rocks and lighthouse at the first station, where the line leaves the coast. */
function buildShore(site: Site, rock: THREE.Material) {
  const { layout, kit, route, data } = site;
  const start = data.stations[0].stop;
  addWater(site, start, SHORE_X + 1500, 3600, 3000, SEA_Y);
  const length = 1680;
  const centre = start + 40;
  const flat = (width: number, x: number, y: number, material: THREE.Material, bumps?: (x: number, z: number) => number) => {
    const g = new THREE.PlaneGeometry(width, length, bumps ? 10 : 1, bumps ? 280 : 1).rotateX(-Math.PI / 2);
    const { position, uv } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, position.getX(i) / 6, position.getZ(i) / 6);
      if (bumps) position.setY(i, bumps(position.getX(i) + width / 2, position.getZ(i)));
    }
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.position.set(x, y, -centre);
    mesh.receiveShadow = true;
    layout.root.add(mesh);
  };
  flat(SHORE_X - 3, (SHORE_X + 3) / 2, FLAT - 0.02, kit.grass);
  flat(44, SHORE_X + 22, 0, rock, (x, z) => -2.1 - 6 * smooth(x / 26) + Math.sin(z * 0.41 + x) * Math.cos(x * 0.8 - z * 0.13) * 0.8 * smooth(x / 4));
  const wall = new THREE.BoxGeometry(0.5, 4.4, length);
  const { uv } = wall.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * length) / 4, uv.getY(i));
  const mesh = new THREE.Mesh(wall, kit.concrete);
  mesh.position.set(SHORE_X, -2.5, -centre);
  layout.root.add(mesh);

  // The same lighthouse that stands beyond the end of the Shiokaze Line
  const [x, z] = [56, -(start + 390)];
  let best = { s: 0, lateral: 0, gap: Infinity };
  for (let s = 0; s < 1000; s += 2) {
    const p = route.trackAt(s);
    const gap = Math.hypot(p.x - x, p.z - z);
    if (gap < best.gap) best = { s, gap, lateral: (x - p.x) * Math.cos(p.heading) + (z - p.z) * Math.sin(p.heading) };
  }
  buildLighthouse(site, best.s, rock, best.lateral + 14);
}

const CEDAR_HEIGHT = 12;

/** A tall cedar: a picture of the whole tree on crossed cards, with sloping branches added when it is near. */
function cedar() {
  // The whole tree is on the left of the picture and one branch, seen from above, on the right
  const map = canvasTexture(512, 512, (ctx) => {
    let seed = 3;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const greens = ["#24402a", "#2f5133", "#1c3423", "#3d6038", "#284a30", "#4a6b40"];
    /** A twig with needles along both sides, from its root to its tip. */
    const twig = (x: number, y: number, tipX: number, tipY: number, needles: number) => {
      const angle = Math.atan2(tipY - y, tipX - x);
      const length = Math.hypot(tipX - x, tipY - y);
      ctx.strokeStyle = "#3d2f25";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      for (let along = 0.12; along <= 1; along += 3 / length) {
        for (const side of [-1, 1]) {
          const reach = needles * (1.1 - along * 0.6) * (0.6 + random() * 0.6);
          const [px, py] = [x + (tipX - x) * along, y + (tipY - y) * along];
          ctx.strokeStyle = greens[Math.min(Math.floor(random() * 4 + along * 2.4), 5)];
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + Math.cos(angle + side * 0.75) * reach, py + Math.sin(angle + side * 0.75) * reach);
          ctx.stroke();
        }
      }
    };
    ctx.fillStyle = "#3d2f25";
    ctx.beginPath();
    ctx.moveTo(128, 20);
    ctx.lineTo(136, 512);
    ctx.lineTo(120, 512);
    ctx.fill();
    for (let y = 474; y > 12; y -= 7) {
      const reach = 6 + ((y - 12) / 462) ** 0.8 * 100;
      for (const side of [-1, 1]) {
        const length = reach * (0.62 + random() * 0.45);
        twig(128, y - length * 0.12, 128 + side * length, y + length * 0.3, 8 + reach * 0.13);
      }
    }
    for (let i = 0; i < 15; i++) {
      const y = 490 - i * 31;
      const reach = 112 * Math.sin(Math.PI * (0.2 + 0.72 * (1 - i / 15)));
      for (const side of [-1, 1]) twig(384, y, 384 + side * reach, y - reach * 0.75, 20);
    }
    twig(384, 500, 384, 10, 18);
  });
  const material = cityMaterial({ map, alphaTest: 0.45, alphaToCoverage: true, roughness: 0.95, vertexColors: true }, 0.4, 0.42);
  const outward = (p: THREE.Vector3) => new THREE.Vector3(p.x, 2.2, p.z).normalize();
  const light = (p: THREE.Vector3) => 0.55 + 0.3 * Math.min(Math.hypot(p.x, p.z) / 2.4, 1) + 0.3 * (p.y / CEDAR_HEIGHT);
  const half = (card: THREE.BufferGeometry, right: number) => {
    const { uv } = card.attributes;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + right) / 2);
    return card;
  };
  const whole = [0, 1, 2].flatMap((i) => leafCard(half(new THREE.PlaneGeometry(5.4, CEDAR_HEIGHT), 0).translate(0, CEDAR_HEIGHT / 2, 0).rotateY((i * Math.PI) / 3), outward, light));
  const branches = Array.from({ length: 30 }, (_, i) => {
    const up = 0.1 + (i / 30) * 0.8;
    const reach = 2.75 * (1 - up) ** 0.8 + 0.35;
    const card = half(new THREE.PlaneGeometry(reach * 0.95, reach), 1).translate(0, reach / 2, 0).rotateX(-Math.PI / 2 - 0.42);
    return leafCard(card.rotateY(i * 2.4).translate(0, up * CEDAR_HEIGHT + reach * 0.2, 0), outward, light);
  }).flat();
  const geometry = merge([...whole, ...branches]);
  geometry.userData.far = merge(whole);
  geometry.userData.simpler = 130;
  return { geometry, material };
}

/** Cedars on the high ground with leafy trees lower down, thinned out where they would hide the valley. */
function plantWoods(site: Site, land: Ground, { geometry, material }: ReturnType<typeof cedar>) {
  const { layout, kit, data, route, random } = site;
  const { grove } = data;
  const [gorge] = data.bridges;
  const woods = [woodlandGeometry(random), woodlandGeometry(random)];
  const leafy = [0xffffff, 0xd6dcc0, 0xc2cfae, 0xe6d9b4].map((c) => new THREE.Color(c));
  const dark = [0xffffff, 0xdfe6d8, 0xc8d4c6, 0xeef0dc].map((c) => new THREE.Color(c));
  const [first, second] = [CITY.from + 30, data.length - CITY.to];
  for (let i = 0; i < 26000 * (1 + second / first); i++) {
    const s = i < 26000 ? random() * first : CITY.to + random() * second;
    const side = random() < 0.55 ? -1 : 1;
    const away = 15 + random() ** 1.4 * 420;
    const lateral = side * away;
    if (route.inTunnel(s, 72) || route.sceneryAt(s) === "city") continue;
    if (s > gorge.from - 6 && s < gorge.to + 6 && away < 330 && land(s, lateral) < -20) continue;
    const y = land(s, lateral);
    const height = route.heightAt(s);
    if (side < 0) {
      if (y < 1) continue;
    } else {
      if (y + height < 1 || (within(TERRACE, s, 1) > 0 && away < 90) || (s > TOWN.from - 20 && s < TOWN.to && away < 104)) continue;
      // Leave the view across the valley open
      if (y > -13 && away < 150 && random() < (away < 30 ? 0.93 : 0.6)) continue;
    }
    if ((s > grove!.from && s < grove!.to && away < 70) || (side < 0 && away < 215 && route.placeAt(s) === "foxes")) continue;
    const high = smooth((height + y - 8) / 50);
    const autumn = route.placeAt(s) === "maples";
    if (random() < (autumn && height + y < 78 ? 0.2 : 0.3 + high * 0.6)) {
      const scale = site.between(0.7, 1.45);
      layout.add(geometry, material, s, layout.place(s, lateral, y - 0.5, random() * 6, size(scale, scale * site.between(0.85, 1.25), scale)), site.pick(dark));
    } else if (random() < (autumn ? 0.95 : 0.6)) {
      const scale = site.between(2, 3.8);
      const blossom = height < 40 && random() < 0.08;
      layout.add(site.pick(woods), autumn ? kit.maple : kit.foliage[blossom ? 1 : 2], s, layout.place(s, lateral, y + scale * 0.5, random() * 6, size(scale, scale * site.between(0.9, 1.3), scale)), site.pick(leafy));
    }
  }
}

/** Snowy summits standing behind the hills. */
function buildPeaks(site: Site) {
  const { layout, kit } = site;
  const peak = (seed: number) => {
    const g = new THREE.ConeGeometry(1, 1, 72, 26, true).translate(0, 0.5, 0);
    const { position } = g.attributes;
    // A lower shoulder on one side keeps it from looking like a perfect cone
    const shoulder = (angle: number, y: number) => 0.34 * Math.max(Math.cos(angle - seed * 2.1), 0) ** 3 * Math.sin(Math.PI * Math.min(y * 1.5, 1));
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      const angle = Math.atan2(z, x);
      const ridge = 1 + 0.2 * Math.sin(angle * 3 + seed) + 0.16 * Math.sin(angle * 7 + seed * 2 + y * 3) + 0.1 * Math.sin(angle * 13 + y * 11 + seed)
        + 0.05 * Math.sin(angle * 29 - y * 17) + shoulder(angle, y);
      const lean = (1 - y) * y * 0.8;
      const crag = 0.022 * Math.sin(angle * 5 + y * 23 + seed) * Math.sin(y * Math.PI);
      position.setXYZ(i, x * ridge + lean * Math.sin(seed), y ** 1.12 + crag, z * ridge + lean * 0.5 * Math.cos(seed * 3));
    }
    g.computeVertexNormals();
    return g;
  };
  const shapes = [peak(1), peak(3), peak(6)];
  [[500, -700, 250], [1150, 760, 290], [1750, -760, 340], [2450, 780, 330], [2950, -800, 420], [3600, 760, 380], [4300, -740, 360], [4850, 780, 400], [5400, -800, 300], [8750, -840, 380], [9850, 160, 270]].forEach(([s, lateral, height], i) => {
    layout.add(shapes[i % 3], kit.forestFloor, s, layout.place(s, lateral, -70, i, size(height * 1.25, height, height * 1.25)), new THREE.Color(0.8, 0.86, 0.95));
  });
}

/** Rice paddies stepping down into the valley. */
function buildTerraces(site: Site) {
  const { layout, kit, random } = site;
  const rice = cityMaterial({ map: grainTexture("#6f8f3c", ["#7fa046", "#5d7d30", "#8bab52"], 9000, 2.4), side: THREE.DoubleSide }, 0.4);
  const paddy = cityMaterial({ color: 0x5d6f72, roughness: 0.12, metalness: 0.15, normalMap: kit.water.normalMap, normalScale: new THREE.Vector2(0.16, 0.16), side: THREE.DoubleSide }, 0.1, 0.4);
  // Flooded in spring, green in summer, golden before the harvest and stubble after it
  kit.seasons.tint(rice, { spring: [1, 1.15, 0.9], summer: [0.8, 1.15, 0.7], autumn: [2.4, 1.35, 0.75], winter: [1.6, 1.05, 1] });
  kit.seasons.follow((season) => {
    const grown = { summer: 0x6f9a38, autumn: 0xc79a3c, winter: 0x7a6448 }[season as string];
    paddy.color.set(grown ?? 0x5d6f72);
    paddy.roughness = grown ? 0.95 : 0.12;
    paddy.normalScale.setScalar(grown ? 0 : 0.16);
  });
  for (let step = 0; step < TERRACE.steps; step++) {
    const y = FLAT - TERRACE.drop * step;
    const inner = TERRACE.start + step * TERRACE.width + (step ? 0.9 : 3);
    const outer = TERRACE.start + (step + 1) * TERRACE.width - 0.9;
    let s = TERRACE.from + 60;
    while (s < TERRACE.to - 70) {
      const to = Math.min(s + site.between(26, 48), TERRACE.to - 58);
      if (!site.nearCrossing((s + to) / 2, 4) || step) {
        layout.strip(s, to, () => inner, () => outer, () => y + 0.08, random() < 0.62 ? paddy : rice);
        // Grassy banks hold the water in
        for (const x of [inner - 0.25, outer + 0.25]) layout.add(kit.box, kit.lowProps, s, layout.strut([s, x, y + 0.1], [to, x, y + 0.1], 0.35, 0.5), new THREE.Color(0x6f7a44));
        layout.add(kit.box, kit.lowProps, s, layout.strut([to + 0.4, inner, y + 0.1], [to + 0.4, outer, y + 0.1], 0.35, 0.5), new THREE.Color(0x6f7a44));
      }
      s = to + 0.8;
    }
    const top = y + 0.25;
    layout.ribbon([[outer + 1, top], [outer + 1, top - TERRACE.drop - 0.4]], TERRACE.from + 60, TERRACE.to - 58, kit.concrete, 3);
  }
}

/** A red arch bridge over a deep gorge, with a waterfall upstream. */
function buildGorge(site: Site, land: Ground) {
  const { layout, kit, data, random } = site;
  const [{ from, to }] = data.bridges;
  const centre = (from + to) / 2;
  const red = cityMaterial({ color: 0xb8402c, roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide }, 0.4, 0.5);

  layout.ribbon([[-3.1, -0.95], [-3.1, -0.4], [3.1, -0.4], [3.1, -0.95], [-3.1, -0.95]], from - 3, to + 3, red);
  const pale = new THREE.Color(0xd8d4c8);
  for (const x of [-2.95, 2.95]) {
    for (let s = from; s < to; s += 3) layout.add(kit.box, kit.lowProps, s, layout.place(s, x, 0.1, 0, size(0.06, 1.1, 0.06)), pale);
    for (const y of [0.2, 0.62]) for (let s = from; s < to; s += 9) layout.add(kit.box, kit.lowProps, s, layout.strut([s, x, y], [Math.min(s + 9, to), x, y], 0.05), pale);
  }
  const foot = 30;
  const span = to - from - foot * 2;
  const rise = (s: number) => -31 + 28.8 * Math.sin((Math.PI * (s - from - foot)) / span) ** 0.85;
  const add = (a: [number, number, number], b: [number, number, number], thickness: number) => layout.add(kit.box, red, a[0], layout.strut(a, b, thickness));
  const pieces = 20;
  const at = (i: number) => from + foot + (i / pieces) * span;
  for (const x of [-2.6, 2.6]) {
    for (let i = 0; i < pieces; i++) {
      const [s, next] = [at(i), at(i + 1)];
      add([s, x, rise(s)], [next, x, rise(next)], 0.85);
      add([s, x, rise(s) - 2.6], [next, x, rise(next) - 2.6], 0.6);
      add([s, x, rise(s) - 2.6], [next, x, rise(next)], 0.26);
      if (i && rise(s) < -1.6) add([s, x, rise(s)], [s, x, -0.9], 0.36);
    }
    for (const s of [from + 6, from + 14, from + 22, to - 6, to - 14, to - 22]) add([s, x, land(s, x) - 1], [s, x, -0.9], 0.5);
  }
  for (let i = 0; i <= pieces; i++) {
    const s = at(i);
    add([s, -2.6, rise(s)], [s, 2.6, rise(s)], 0.3);
    add([s, -2.6, rise(s) - 2.6], [s, 2.6, rise(s) - 2.6], 0.24);
  }

  // River, waterfall and boulders
  const width = 34;
  addWater(site, centre, (FALLS.lateral + 190) / 2, width, 190 - FALLS.lateral - 6, -GORGE + 1.1);
  addWater(site, centre, FALLS.lateral - 45, 16, 80, FALLS.height - GORGE + 1);
  const boulder = paint(new THREE.IcosahedronGeometry(1, 0), 0x8d877d);
  for (let i = 0; i < 120; i++) {
    const s = centre + site.between(-30, 30);
    const scale = site.between(0.6, 2.8);
    layout.add(boulder, kit.props, s, layout.place(s, site.between(FALLS.lateral + 4, 150), -GORGE + 0.6, random() * 6, size(scale, scale * 0.7, scale)));
  }
  const falling = canvasTexture(256, 512, (ctx) => {
    for (let i = 0; i < 260; i++) {
      const x = random() * 256;
      const y = random() * 512;
      const length = 80 + random() * 240;
      ctx.fillStyle = `rgba(${225 + random() * 30},${238 + random() * 17},255,${0.2 + random() * 0.45})`;
      for (const wrap of [0, -512]) ctx.fillRect(x, y + wrap, 2 + random() * 7, length);
    }
  });
  const sheet = new THREE.MeshBasicMaterial({ map: falling, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  kit.changes.push((c) => sheet.color.setScalar(0.95 - c.night * 0.72));
  for (const [half, out, repeat] of [[8, 0, 1], [6, 1, 0.8]]) {
    const g = new THREE.PlaneGeometry(1, 1, 1, 12);
    const { position, uv } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const t = uv.getY(i);
      const p = layout.point([centre + position.getX(i) * half * 2, FALLS.lateral - 5 + (1 - t) ** 0.6 * 7 + out, -GORGE + 1 + t * (FALLS.height + 0.2)]);
      position.setXYZ(i, p.x, p.y, p.z);
      uv.setXY(i, uv.getX(i) * repeat, t * 2);
    }
    layout.root.add(new THREE.Mesh(g, sheet));
  }
  site.updates.push((_, time) => { falling.offset.y = time * 0.55; });
  addSteam(site, [{ s: centre, lateral: FALLS.lateral + 6, y: -GORGE + 1, spread: 8, rise: 11, count: 26 }], 13, 0.3);
}

interface Vent {
  s: number;
  lateral: number;
  y: number;
  spread: number;
  rise: number;
  count: number;
}

/** Soft puffs that drift upwards and fade, for hot springs and spray. */
export function addSteam(site: Site, vents: Vent[], puff: number, strength: number) {
  const { layout, kit, random } = site;
  const puffs = vents.flatMap((v) => Array.from({ length: v.count }, () => {
    const start = layout.point([v.s + (random() - 0.5) * v.spread * 2, v.lateral + (random() - 0.5) * v.spread, v.y]);
    return { start, rise: v.rise * (0.7 + random() * 0.6), phase: random(), speed: 0.09 + random() * 0.07, sway: random() * 6 };
  }));
  const positions = new Float32Array(puffs.length * 3);
  const colors = new Float32Array(puffs.length * 4).fill(1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 4));
  const material = new THREE.PointsMaterial({ map: kit.glow, size: puff, vertexColors: true, transparent: true, depthWrite: false });
  kit.changes.push((c) => material.color.setScalar(0.95 - c.night * 0.7));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  layout.root.add(points);
  const middle = vents.reduce((sum, v) => sum + v.s, 0) / vents.length;
  site.updates.push((_, time, position) => {
    points.visible = Math.abs(position - middle) < 900;
    if (!points.visible) return;
    puffs.forEach((p, i) => {
      const t = (time * p.speed + p.phase) % 1;
      positions.set([p.start.x + Math.sin(p.sway + t * 3) * t * 2.4, p.start.y + t * p.rise, p.start.z + Math.cos(p.sway + t * 2) * t * 2.4], i * 3);
      colors[i * 4 + 3] = strength * Math.sin(Math.PI * t) ** 1.3;
    });
    geometry.attributes.position.needsUpdate = geometry.attributes.color.needsUpdate = true;
  });
}

/** Wooden inns with warm paper windows, lining a steaming stream. */
function buildHotSprings(site: Site) {
  const { layout, kit, random } = site;
  const [from, to] = [TOWN.from + 40, TOWN.to - 50];
  const bay = (lit: boolean) => canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = lit ? "#000" : "#5a3d2a";
    ctx.fillRect(0, 0, 256, 256);
    // Two bays, one of them with its shutters closed
    for (const [x, open] of [[14, true], [142, random() < 0.5]] as const) {
      const g = ctx.createLinearGradient(0, 60, 0, 200);
      g.addColorStop(0, lit ? "#ffdf9e" : "#f1e2c0");
      g.addColorStop(1, lit ? "#e09a4a" : "#d9c39a");
      ctx.fillStyle = open ? g : lit ? "#4a2c12" : "#a58a66";
      ctx.fillRect(x, 58, 100, 140);
      ctx.fillStyle = lit ? "rgba(0,0,0,0.75)" : "#3a2619";
      for (let i = 0; i <= 4; i++) ctx.fillRect(x + i * 24, 58, 4, 140);
      for (const y of [58, 104, 150, 194]) ctx.fillRect(x, y, 100, 4);
      if (lit) continue;
      ctx.fillRect(x - 4, 198, 108, 10);
      for (let i = 0; i < 9; i++) ctx.fillRect(x + i * 12, 208, 3, 34);
    }
    if (lit) return;
    ctx.fillStyle = "#3a2619";
    for (const x of [0, 124, 250]) ctx.fillRect(x, 0, 8, 256);
    ctx.fillRect(0, 0, 256, 14);
    ctx.fillStyle = "#e8dcc4";
    for (const x of [10, 134]) ctx.fillRect(x, 16, 112, 34);
  });
  const paper = cityMaterial({ map: bay(false), emissiveMap: bay(true), emissive: 0xffffff }, 0.6, 0.6);
  kit.glowing(paper, 0.12, 1.15);

  const inn = (floors: number, bays: number, depth: number) => {
    const [storey, length] = [3.1, bays * 3];
    const walls = new THREE.BoxGeometry(depth, floors * storey, length).translate(0, (floors * storey) / 2, 0);
    const { uv } = walls.attributes;
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor(i / 4);
      uv.setXY(i, (uv.getX(i) * (face < 2 ? bays : Math.round(depth / 3))) / 2, uv.getY(i) * floors);
    }
    const [tile, wood] = [0x39424c, 0x4a3122];
    const roof = new THREE.Shape([[-depth / 2 - 1.3, 0], [depth / 2 + 1.3, 0], [depth / 2 + 0.9, 0.4], [0, depth * 0.36], [-depth / 2 - 0.9, 0.4]].map(([x, y]) => new THREE.Vector2(x, y)));
    const trim = [
      paint(new THREE.ExtrudeGeometry(roof, { depth: length + 1.8, bevelEnabled: false }).translate(0, floors * storey, -length / 2 - 0.9), tile),
      block(0.4, 0.35, length + 2, 0, floors * storey + depth * 0.36, 0, 0x252b32),
    ];
    for (let f = 1; f < floors; f++) {
      trim.push(block(depth + 2, 0.16, length + 1.2, 0, f * storey, 0, tile));
      for (const x of [-1, 1]) {
        trim.push(block(0.07, 0.08, length + 0.8, x * (depth / 2 + 0.85), f * storey + 0.95, 0, wood));
        for (let z = -length / 2; z <= length / 2; z += 1) trim.push(block(0.05, 0.8, 0.05, x * (depth / 2 + 0.85), f * storey + 0.5, z, wood));
      }
    }
    // Curtains over the door
    for (const x of [-1, 1]) for (const z of [-0.8, 0, 0.8]) trim.push(block(0.04, 1, 0.72, x * (depth / 2 + 0.5), 2.1, z, 0x2c3f6b));
    return { walls, trim: merge(trim), length, floors, depth };
  };
  const [front, back] = [[inn(3, 4, 8), inn(2, 4, 8), inn(3, 5, 8), inn(4, 4, 8)], [inn(4, 5, 10), inn(5, 6, 11)]];
  const lantern = paint(new THREE.SphereGeometry(0.24, 10, 8).scale(1, 1.3, 1), 0xffffff);
  Object.assign(lantern.userData, { far: paint(new THREE.SphereGeometry(0.24, 7, 4).scale(1, 1.3, 1), 0xffffff), simpler: 60 });
  const paperLight = kit.bright(new THREE.MeshBasicMaterial({ color: 0xffb866 }), 0.8, 1.9);
  kit.changes.push((c) => paperLight.color.setRGB(1, 0.62, 0.3).multiplyScalar(0.8 + c.night * 1.3));

  for (const [row, kinds] of [[60, front], [79, back]] as const) {
    for (let s = from + site.between(2, 8); s < to - 18;) {
      const kind = site.pick(kinds);
      const middle = s + kind.length / 2;
      const place = layout.place(middle, row, FLAT - site.sink(middle, kind.length), random() < 0.5 ? 0 : Math.PI);
      layout.add(kind.walls, paper, middle, place);
      layout.add(kind.trim, kit.props, middle, place);
      const face = row - kind.depth / 2;
      for (const z of [-1.6, 1.6]) {
        layout.add(lantern, paperLight, middle, layout.place(middle + z, face - 0.7, 2.1));
        site.glow(middle + z, face - 0.9, 2, 0xffa850, 0.8);
      }
      layout.add(kit.flat, kit.pool, middle, layout.place(middle, face - 2.4, FLAT + 0.12, 0, size(8, 1, kind.length)), new THREE.Color(1.5, 0.95, 0.45));
      s += kind.length + site.between(2.4, 6);
    }
  }

  // Stone banks, lamps and red bridges along the stream
  layout.strip(from - 10, to + 10, () => 37, () => 49, () => -2.9, kit.water);
  for (const x of [36.6, 49.4]) layout.ribbon([[x - 0.3, -4.4], [x - 0.3, -0.2], [x + 0.3, -0.2], [x + 0.3, -4.4]], from - 10, to + 10, kit.concrete, 3);
  layout.ribbon([[50, FLAT + 0.1], [55.5, FLAT + 0.1]], from - 10, to + 10, kit.paving, 3);
  layout.ribbon([[32, FLAT + 0.1], [36, FLAT + 0.1]], from - 10, to + 10, kit.paving, 3);
  const vermilion = 0xc23c26;
  const bridge = merge(Array.from({ length: 10 }, (_, i) => {
    const y = (x: number) => 1.5 * Math.cos((x / 8) * (Math.PI / 2));
    const [a, b] = [-8 + i * 1.6, -8 + (i + 1) * 1.6];
    const tilt = Math.atan2(y(b) - y(a), b - a);
    const plank = (h: number, d: number, up: number, z: number, color: number) =>
      paint(new THREE.BoxGeometry(1.7, h, d).rotateZ(tilt).translate((a + b) / 2, (y(a) + y(b)) / 2 + up, z), color);
    return [
      plank(0.18, 2.6, 0, 0, 0x7a4a30), ...[-1.25, 1.25].flatMap((z) => [plank(0.12, 0.12, 1, z, vermilion), plank(0.08, 0.08, 0.55, z, vermilion), block(0.14, 1.15, 0.14, a, y(a) + 0.55, z, vermilion)]),
    ];
  }).flat());
  for (const s of [from + 45, from + 165, from + 285]) layout.add(bridge, kit.props, s, layout.place(s, 43, -0.4));
  const post = merge([tube(0.07, 2.6, 0, 1.3, 0, 0x3a2a20, 6), block(0.5, 0.08, 0.5, 0, 2.95, 0, 0x3a2a20), block(0.42, 0.06, 0.42, 0, 2.5, 0, 0x3a2a20)]);
  const lamp = new THREE.BoxGeometry(0.34, 0.4, 0.34);
  for (let s = from; s < to; s += 11) {
    for (const x of [35.4, 50.6]) {
      layout.add(post, kit.props, s, layout.place(s, x, FLAT));
      layout.add(lamp, paperLight, s, layout.place(s, x, FLAT + 2.72));
      layout.add(kit.flat, kit.pool, s, layout.place(s, x, FLAT + 0.14, 0, size(9, 1, 9)), new THREE.Color(1.4, 0.9, 0.45));
      site.glow(s, x, FLAT + 2.72, 0xffa850, 1.1);
    }
  }

  // An open-air bath between the platform and the stream
  const bath = from + 118;
  const milky = cityMaterial({ color: 0x9fd0cf, emissive: 0x4f8f90, roughness: 0.25 }, 0.8, 0);
  kit.glowing(milky, 0.1, 0.5);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), milky);
  pool.applyMatrix4(layout.place(bath, 23, FLAT + 0.32, 0, size(5, 1, 8)));
  layout.addMesh(pool, bath);
  const stone = paint(new THREE.IcosahedronGeometry(1, 1), 0x7f7a72);
  for (let i = 0; i < 34; i++) {
    const angle = (i / 34) * Math.PI * 2;
    const scale = site.between(0.5, 1);
    layout.add(stone, kit.props, bath, layout.place(bath + Math.sin(angle) * 8.3, 23 + Math.cos(angle) * 5.3, FLAT + 0.2, random() * 6, size(scale, scale * 0.75, scale)));
  }
  const shelter = merge([
    ...[-2.2, 2.2].flatMap((x) => [-3, 3].map((z) => tube(0.13, 3.2, x, 1.6, z, 0x4a3122, 7))),
    paint(new THREE.CylinderGeometry(0.4, 4.9, 1.7, 4).rotateY(Math.PI / 4).scale(0.85, 1, 1.15).translate(0, 4, 0), 0x4b4038),
  ]);
  layout.add(shelter, kit.props, bath, layout.place(bath + 5, 23, FLAT));

  // Pines, snowmen and stone lanterns in the garden
  const pine = woodlandGeometry(random);
  const ball = (r: number, y: number) => paint(new THREE.SphereGeometry(r, 14, 10).translate(0, y, 0), 0xf4f7fa);
  const winter = cityMaterial({ vertexColors: true });
  kit.seasons.only(winter, ["winter"]);
  const snowman = merge([
    ball(0.5, 0.42), ball(0.34, 1.08), ...[-0.1, 0.1].map((x) => paint(new THREE.SphereGeometry(0.035, 6, 5).translate(x, 1.16, -0.32), 0x15171a)),
    paint(new THREE.CylinderGeometry(0.2, 0.26, 0.26, 12).translate(0, 1.46, 0), 0xb8322c), paint(new THREE.TorusGeometry(0.29, 0.07, 6, 16).rotateX(Math.PI / 2).translate(0, 0.84, 0), 0x2f6fae),
  ]);
  const toro = merge([block(0.7, 0.2, 0.7, 0, 0.1, 0, 0x8a867e), tube(0.14, 0.9, 0, 0.6, 0, 0x8a867e, 8), block(0.55, 0.42, 0.55, 0, 1.25, 0, 0x8a867e), paint(new THREE.ConeGeometry(0.62, 0.4, 4).rotateY(Math.PI / 4).translate(0, 1.66, 0), 0x7b776f)]);
  for (let s = from + 6; s < to; s += site.between(9, 15)) {
    const x = site.between(16, 30);
    if (Math.abs(s - bath) < 15) continue;
    const kind = random();
    if (kind < 0.55) {
      const scale = site.between(1, 1.7);
      layout.add(kit.trunk, kit.props, s, layout.place(s, x, FLAT, random() * 6, size(scale, scale, scale)));
      layout.add(pine, kit.foliage[2], s, layout.place(s, x, FLAT + 2.6 * scale, random() * 6, size(scale * 1.3, scale * 0.6, scale * 1.3)));
      layout.add(pine, kit.foliage[2], s, layout.place(s + 0.5, x + 0.4, FLAT + 3.8 * scale, random() * 6, size(scale * 0.8, scale * 0.45, scale * 0.8)));
    } else if (kind < 0.8) {
      layout.add(toro, kit.props, s, layout.place(s, x + 3, FLAT));
      layout.add(lantern, paperLight, s, layout.place(s, x + 3, FLAT + 1.26));
      site.glow(s, x + 3, FLAT + 1.4, 0xffa850, 0.8);
    } else layout.add(snowman, winter, s, layout.place(s, x, FLAT, -Math.PI / 2 + site.between(-0.5, 0.5)));
  }

  addSteam(site, [
    { s: bath, lateral: 23, y: 0.2, spread: 7, rise: 7, count: 26 },
    ...Array.from({ length: 9 }, (_, i) => ({ s: from + 18 + i * 38, lateral: 43, y: -2.4, spread: 9, rise: 8, count: 10 })),
    ...Array.from({ length: 5 }, (_, i) => ({ s: from + 40 + i * 66, lateral: 68, y: 9, spread: 2, rise: 12, count: 7 })),
  ], 8.5, 0.24);

  // Guests out for a stroll, in cotton robes unless it is cold
  const guests = new Crowd(site, 22, { s: bath, coats: YUKATA, role: "robe" });
  const people = Array.from({ length: 22 }, (_, i) => ({
    s: site.between(from + 10, to - 10), lateral: i % 3 ? site.between(51.4, 54) : site.between(32.8, 34.8), direction: random() < 0.5 ? 1 : -1,
    speed: random() < 0.3 ? 0 : site.between(0.4, 0.9), height: site.between(0.88, 1.04), walked: random() * 9,
  }));
  site.updates.push((dt, _, position) => {
    if (!site.near(position, { from, to }, 700, 200)) return;
    people.forEach((p, i) => {
      p.walked += p.speed * dt;
      p.s += p.speed * p.direction * dt;
      if (p.s > to || p.s < from) p.direction *= -1;
      guests.place(i, p.s, p.lateral, FLAT + 0.12, p.speed ? (p.direction > 0 ? 0 : Math.PI) : 1.4, p.height, p.speed && p.walked);
    });
    guests.commit();
  });
}

/** Tall bamboo crowding in on both sides of the track. */
function buildBamboo(site: Site, land: Ground) {
  const { layout, kit, data, random } = site;
  const { from, to } = data.grove!;
  const cane = (color: number) => paint(new THREE.CylinderGeometry(0.045, 0.075, 11, 5, 1, true).translate(0, 5.5, 0), color);
  // Only the joints near eye level are close enough to see
  const joints = merge(Array.from({ length: 5 }, (_, i) => paint(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 5, 1, true).translate(0, 0.8 + i * 1.15, 0), 0xc9d3a0)));
  joints.userData.reach = 120;
  const canes = [cane(0x6f9a48), cane(0x88a855), cane(0x5a8a45)];
  const leaves = [woodlandGeometry(random), woodlandGeometry(random)];
  const fresh = [0xd9f2a8, 0xc6e693, 0xe8f7bd].map((c) => new THREE.Color(c));
  for (let i = 0; i < 3800; i++) {
    const s = site.between(from, to);
    const side = random() < 0.5 ? -1 : 1;
    const away = (side < 0 ? 5.6 : 6.4) + random() ** 1.5 * 38;
    if (site.inStation(s, 5) && side < 0 && away < 10) continue;
    if (data.signals.some((at) => side < 0 && Math.abs(at - s) < 26 && away < 7)) continue;
    const lateral = side * away;
    const y = land(s, lateral) - 0.3;
    const scale = site.between(0.8, 1.2);
    const stem = layout.place(s, lateral, y, random() * 6, size(1, scale, 1));
    layout.add(site.pick(canes), kit.props, s, stem);
    layout.add(joints, kit.lowProps, s, stem);
    if (i % 4) continue;
    const width = site.between(1.4, 2.2);
    layout.add(site.pick(leaves), kit.bambooLeaves, s, layout.place(s, lateral, y + site.between(8.4, 11.4) * scale, random() * 6, size(width, width * 1.1, width)), site.pick(fresh));
  }
}
