import * as THREE from "three";
import { figureGeometry } from "./figures.ts";
import { size } from "./layout.ts";
import { buildFireworks, lanternShape, lanternTexture } from "./life.ts";
import type { EventId } from "./events.ts";
import { block, merge, paint, tube } from "./models.ts";
import { Crowd, YUKATA } from "./people.ts";
import { pampas } from "./citysights.ts";
import { ball, bar, cone, drift, moving, slab, tint } from "./sights.ts";
import type { Site } from "./site.ts";
import { isBusy } from "./stations.ts";
import { canvasTexture } from "./textures.ts";
import { PLATFORM_BACK, PLATFORM_FRONT } from "./track.ts";

const PLATFORM = 1.1;
/** Height of the ground beside the line, below the rails. */
const GROUND = -0.62;

/** One platform to decorate. */
interface Platform {
  stop: number;
  /** Lateral position at a distance from the track, towards the back of the platform. */
  at: (x: number) => number;
  /** Turns something so that it faces the track. */
  facing: number;
  /** Where the posts under the roof stand. */
  posts: { from: number; to: number; x: number };
  /** Free places along the back wall, or along the middle of an island. */
  spots: number[];
  island: boolean;
}

function platformsOf(site: Site): Platform[] {
  return site.data.stations.flatMap(({ stop, island = false }): Platform[] => {
    const second = site.route.secondTrackAt(stop);
    const [from, to] = isBusy(site, stop) ? [stop - PLATFORM_BACK + 8, stop + PLATFORM_FRONT - 4] : [stop - 66, stop + 10];
    if (island) return [{ stop, at: () => second / 2, facing: -Math.PI / 2, posts: { from, to, x: second / 2 }, spots: [stop - 21, stop - 51], island }];
    return (second ? [-1, 1] : [-1]).map((side) => {
      const at = (x: number) => (side < 0 ? -x : second + x);
      return { stop, at, facing: (-side * Math.PI) / 2, posts: { from, to, x: at(4.9) }, spots: [stop - 8, stop - 53], island };
    });
  });
}

/** Where departure boards and name boards hang below the roof, for trains either way. */
const BOARDS = [-104, -80, -50, -26, -12, -36, -66, -90];
const clear = (stop: number, s: number) => BOARDS.every((at) => Math.abs(stop + at - s) > 1.5);

/** Paper lanterns in rows between the posts of every platform. */
function lanternRows(site: Site, platforms: Platform[], [text, paper, ink]: [text: string, paper: string, ink: string], light: number, shine: number) {
  const { layout, kit } = site;
  const material = kit.bright(new THREE.MeshBasicMaterial({ map: lanternTexture(text, paper, ink) }), 0.78, shine);
  const shape = lanternShape();
  for (const { stop, posts: { from, to, x } } of platforms) for (let s = from; s + 10 <= to; s += 10) {
    site.cable(s, x, PLATFORM + 3.1, s + 10, x, PLATFORM + 3.1, 0.25, 5);
    for (let i = 1; i < 5; i++) {
      const at = s + i * 2;
      if (!clear(stop, at)) continue;
      const y = PLATFORM + 2.78 - 0.25 * 4 * (i / 5) * (1 - i / 5);
      layout.add(shape, material, at, layout.place(at, x, y, site.random() * 6));
      if (i % 2) site.glow(at, x, y, light, 0.45);
    }
  }
  return { material, shape };
}

/** A string of lanterns on poles beside the line, with heights measured from the ground. */
function lanternString(site: Site, from: number, to: number, lateral: number, { material, shape }: ReturnType<typeof lanternRows>, light: number) {
  const { layout, kit } = site;
  const pole = tube(0.045, 3.9, 0, 1.95, 0, 0x6d5a45, 6);
  for (let s = from; s < to; s += 9) {
    layout.add(pole, kit.props, s, layout.place(s, lateral, GROUND));
    if (s + 9 > to) break;
    site.cable(s, lateral, GROUND + 3.8, s + 9, lateral, GROUND + 3.8, 0.7, 6);
    for (let i = 1; i < 6; i++) {
      const [at, t] = [s + i * 1.5, i / 6];
      const y = GROUND + 3.45 - 0.7 * 4 * t * (1 - t);
      layout.add(shape, material, at, layout.place(at, lateral, y, i));
      if (i % 2) site.glow(at, lateral, y, light, 0.5);
    }
  }
}

/** Pine and bamboo, straw ropes, greetings and kites. */
function newYear(site: Site) {
  const { layout, kit } = site;
  const [bamboo, rim, pine] = [0x6f9a4a, 0xe4e6b8, 0x2f5a35];
  const kadomatsu = merge([
    tube(0.3, 0.42, 0, 0.21, 0, 0xc9a565, 14), ...[0.1, 0.32].map((y) => tube(0.315, 0.04, 0, y, 0, 0x8a6a38, 14)),
    ...([[0, -0.06, 1.35], [-0.12, 0.06, 1.12], [0.12, 0.07, 0.95]] as const).flatMap(([x, z, height]) => [
      tube(0.085, height, x, height / 2, z, bamboo, 10), paint(new THREE.CylinderGeometry(0.086, 0.086, 0.02, 10).rotateX(0.6).translate(x, height, z), rim), tube(0.09, 0.025, x, height * 0.6, z, 0x587f3a, 10),
    ]),
    ...Array.from({ length: 9 }, (_, i) => {
      const angle = (i / 9) * Math.PI * 2;
      return cone(0.11, 0.5, Math.cos(angle) * 0.22, 0.6 + (i % 3) * 0.07, Math.sin(angle) * 0.22, pine, 7);
    }),
    ...[-0.13, 0, 0.13].map((x, i) => ball(0.055, x, 0.5 + i * 0.03, 0.27, [0xc92f2a, 0xf6f1e6, 0xc92f2a][i], [1, 1, 1], 8)),
    ...[-1, 1].map((x) => paint(new THREE.BoxGeometry(0.2, 0.06, 0.02).rotateZ(x * 0.5).translate(x * 0.1, 0.4, 0.31), 0xc92f2a)),
  ]);
  const greeting = kit.bright(new THREE.MeshBasicMaterial({ map: canvasTexture(768, 192, (ctx) => {
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 2 ? "#fbf6ea" : "#c3272b";
      ctx.fillRect(i * 64, 0, 64, 192);
    }
    ctx.fillStyle = "#fffaf0";
    ctx.fillRect(84, 26, 600, 140);
    ctx.strokeStyle = "#cfa348";
    ctx.lineWidth = 6;
    ctx.strokeRect(92, 34, 584, 124);
    ctx.fillStyle = "#b3202a";
    ctx.font = 'bold 104px "Yu Mincho", "Hiragino Mincho ProN", serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("謹賀新年", 384, 100, 540);
  }) }), 0.9, 0.95);
  const banner = new THREE.PlaneGeometry(3.2, 0.8);
  banner.userData.reach = 420;
  const paper = slab([[-0.09, 0], [0.09, 0], [0.09, -0.16], [0.16, -0.16], [0.16, -0.34], [0.08, -0.34], [0.08, -0.52], [-0.08, -0.52], [-0.08, -0.32], [0, -0.32], [0, -0.16], [-0.09, -0.16]], 0.012, 0xfdfcf8).rotateY(Math.PI / 2);
  for (const { stop, at, facing, posts: { from, to, x }, spots, island } of platformsOf(site)) {
    for (const s of spots) {
      if (!island) layout.add(banner, greeting, s, layout.place(s, at(7), PLATFORM + 1, facing));
      for (const d of [-1.95, 1.95]) layout.add(kadomatsu, kit.props, s, layout.place(s + d, at(6.6), PLATFORM, facing, size(1.25, 1.25, 1.25)));
    }
    // Straw ropes with folded paper, between the posts
    for (let s = from; s + 10 <= to; s += 10) {
      const y = (t: number) => PLATFORM + 3.02 - 0.3 * 4 * t * (1 - t);
      for (let i = 0; i < 6; i++) layout.add(kit.box, kit.props, s, layout.strut([s + (i / 6) * 10, x, y(i / 6)], [s + ((i + 1) / 6) * 10, x, y((i + 1) / 6)], 0.06 + (i > 0 && i < 5 ? 0.03 : 0)), tint(0xd6b878));
      for (const i of [1, 2, 3, 4]) if (clear(stop, s + i * 2)) layout.add(paper, kit.props, s, layout.place(s + i * 2, x, y(i / 5) - 0.04));
    }
  }

  // Kites over the open ground around some stations, by day
  const kite = (text: string, back: string, ink: string) => kit.bright(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map: canvasTexture(192, 256, (ctx) => {
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, 192, 256);
    ctx.lineWidth = 14;
    ctx.strokeStyle = ink;
    ctx.strokeRect(7, 7, 178, 242);
    ctx.fillStyle = ink;
    ctx.font = 'bold 150px "Yu Mincho", "Hiragino Mincho ProN", serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 96, 134);
  }) }), 1, 0.3);
  const papers = [kite("龍", "#f7f1e2", "#1d3f86"), kite("寿", "#c8282c", "#fff4dc"), kite("鶴", "#f4c33a", "#a3201f")];
  const sheet = new THREE.PlaneGeometry(4.2, 5.6).rotateX(-0.35);
  const tails = merge([-1.4, 1.4].map((x) => paint(new THREE.PlaneGeometry(0.24, 6.6).translate(x, -5.7, 1.1), 0xffffff)));
  const ribbon = kit.bright(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.95, 0.3);
  let day = true;
  kit.changes.push((c) => { day = c.night < 0.6 && c.wet === 0 && c.snow === 0; });
  const open = site.data.places.filter(({ kind }) => ["canal", "blossom", "estate", "park", "hillside", "resort", "harbour", "flowers", "thatch", "spa", "castle", "temple", "foxes"].includes(kind));
  for (const { from, to } of open) {
    const middle = (from + to) / 2;
    const kites = [...papers, ...papers].map((material, i) => {
      const group = new THREE.Group().add(new THREE.Mesh(sheet, material), new THREE.Mesh(tails, ribbon));
      return { group, s: middle + (i - 2.5) * 62 + site.between(-18, 18), x: (i % 2 ? 1 : -1) * site.between(15, 36), y: site.between(20, 34), phase: site.random() * 9 };
    });
    moving(site, new THREE.Group().add(...kites.map((k) => k.group)), middle, 760, (_, time) => {
      for (const { group, s, x, y, phase } of kites) {
        group.visible = day;
        if (!day) continue;
        const sway = Math.sin(time * 0.5 + phase);
        layout.place(s + sway * 4, x + Math.cos(time * 0.37 + phase) * 3, y + Math.sin(time * 0.8 + phase) * 1.6, sway * 0.4 + (site.way > 0 ? 0 : Math.PI)).decompose(group.position, group.quaternion, group.scale);
        group.rotateZ(Math.sin(time * 1.1 + phase) * 0.18);
      }
    });
  }
}

/** Lanterns, more petals than ever, and people having lunch under the trees. */
function blossomViewing(site: Site) {
  const { layout, kit, random } = site;
  const pink = 0xffb0b8;
  const lanterns = lanternRows(site, platformsOf(site), ["桜", "#ffd9de", "#b8325a"], pink, 1.25);
  const guests = Array.from({ length: 6 }, () => figureGeometry(random, true));
  const cloth = paint(new THREE.BoxGeometry(2.6, 0.03, 3.2), 0x2f6fc4);
  const lunch = merge([
    block(0.5, 0.12, 0.5, 0, 0.08, 0, 0x2a1512), block(0.44, 0.04, 0.44, 0, 0.15, 0, 0xe8c07a), tube(0.06, 0.26, 0.45, 0.15, 0.2, 0x3f8f5a, 8), tube(0.06, 0.26, -0.4, 0.15, 0.3, 0xe9e4da, 8),
    ...[0, 1, 2].map((i) => ball(0.05, -0.12 + i * 0.12, 0.2, 0, [0xe98aa5, 0xfaf6ec, 0x8fb573][i], [1, 1, 1], 6)),
  ]);
  /** A blue sheet with three or four people around it. Their legs are tucked below the ground. */
  const picnic = (s: number, x: number, y: number) => {
    const turn = random() * 6;
    const matrix = layout.place(s, x, y + 0.03, turn);
    layout.add(cloth, kit.props, s, matrix);
    layout.add(lunch, kit.props, s, matrix);
    const count = 3 + Math.floor(random() * 2);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + 0.5;
      const offset = new THREE.Matrix4().makeRotationY(angle).setPosition(Math.sin(angle) * 0.85, -0.42, Math.cos(angle) * 1.1);
      layout.add(site.pick(guests), kit.props, s, matrix.clone().multiply(offset));
    }
  };
  site.street(() => {
    for (const { kind, from, to } of site.data.places) {
      if (kind === "blossom") {
        lanternString(site, from + 62, to - 40, -9.2, lanterns, pink);
        for (let s = from + 70; s < to - 46; s += site.between(9, 17)) picnic(s, -site.between(24.5, 31), GROUND + 0.06);
      }
      if (kind === "castle") {
        lanternString(site, from + 26, to - 58, -15.4, lanterns, pink);
        for (let s = from + 30; s < to - 60; s += site.between(11, 20)) picnic(s, -19, GROUND + 0.1);
      }
    }
  });
  drift(site, { from: 0, to: site.data.length }, [0xf6ced7, 0xeeb6c4, 0xfbe3e8, 0xffffff], ["mixed", "spring"], 260);
}

/** Where fireworks go up on each line: over the river, the castle, or the sea all along the coast. */
const DISPLAYS: Record<string, { s: number | ((position: number) => number); lateral: number; festival: { from: number; to: number } }[]> = {
  hoshimi: [{ s: 1470, lateral: -190, festival: { from: 1000, to: 1700 } }, { s: 5110, lateral: 190, festival: { from: 4700, to: 5400 } }],
  tenku: [{ s: 2420, lateral: -210, festival: { from: 1900, to: 2900 } }, { s: 2620, lateral: -150, festival: { from: 1900, to: 2900 } }],
  shiokaze: [150, 250].map((lateral, i) => ({ s: (position) => Math.min(Math.max(position, 2250), 6900 + i * 100), lateral, festival: { from: 2300, to: 7100 } })),
  yukimi: [{ s: 330, lateral: 200, festival: { from: 0, to: 560 } }],
};

/** Red lanterns, people in summer robes, and fireworks over the water. */
function fireworkNight(site: Site) {
  const platforms = platformsOf(site);
  lanternRows(site, platforms, ["祭", "#e8402a", "#fff2d8"], 0xff6a40, 1.6);
  for (const { stop, at, facing, island } of platforms) {
    if (island) continue;
    const places = [-24, -23.2, -22, -18.4, -17.6, 5.2, 6, 7.4, 8.3, 9];
    const crowd = new Crowd(site, places.length, { s: stop, coats: YUKATA, role: "robe" });
    places.forEach((along, i) => crowd.place(i, stop + along, at(5.6 + (i % 3) * 0.35), PLATFORM, facing + Math.PI + site.between(-0.5, 0.5), site.between(0.86, 1.04)));
    crowd.settle();
  }
  return DISPLAYS[site.data.id].map((display) => buildFireworks(site, { ...display, scale: 1.55 }));
}

/** Offerings to the moon, with rabbits, lanterns and pampas grass. */
function moonViewing(site: Site) {
  const { layout, kit, random } = site;
  const platforms = platformsOf(site);
  lanternRows(site, platforms, ["月", "#ffe3ac", "#6a3510"], 0xffd08a, 1.05);
  const wood = 0xd9b98a;
  const offering = merge([
    block(1.3, 0.07, 0.7, 0, 0.72, 0, 0xa8743f), ...[-0.58, 0.58].flatMap((x) => [-0.28, 0.28].map((z) => block(0.06, 0.7, 0.06, x, 0.35, z, 0x8a5c30))),
    block(0.42, 0.24, 0.42, -0.2, 0.88, 0, wood), block(0.6, 0.04, 0.6, -0.2, 1.02, 0, 0xe6cba0),
    // Fifteen dumplings, one for each night until the moon is full
    ...[[3, 0], [2, 0.125], [1, 0.25]].flatMap(([n, y]) => Array.from({ length: n * n }, (_, i) => ball(0.075, -0.2 + ((i % n) - (n - 1) / 2) * 0.15, 1.11 + y, (Math.floor(i / n) - (n - 1) / 2) * 0.15, 0xfbf8ef, [1, 1, 1], 8))),
    tube(0.1, 0.34, 0.4, 0.93, 0, 0x3f5f7a, 12),
    ...Array.from({ length: 7 }, (_, i) => {
      const [x, z, lean] = [0.4 + Math.cos(i * 0.9) * 0.05, Math.sin(i * 0.9) * 0.05, 0.12 + (i % 3) * 0.09];
      const end: [number, number, number] = [x + Math.cos(i * 0.9) * lean * 2.4, 1.75 + (i % 4) * 0.12, z + Math.sin(i * 0.9) * lean * 2];
      return [bar([x, 1.05, z], end, 0.008, 0x9aa060, 4), bar(end, [end[0] + Math.cos(i * 0.9) * 0.16, end[1] + 0.13, end[2] + Math.sin(i * 0.9) * 0.12], 0.03, 0xf0e4c8, 5)];
    }).flat(),
  ]);
  const rabbit = merge([
    ball(0.17, 0, 0.17, 0, 0xf8f5f0, [0.85, 0.95, 1.2], 10), ball(0.11, 0, 0.36, 0.13, 0xf8f5f0, [1, 1, 1], 10), ball(0.05, 0, 0.2, -0.21, 0xffffff, [1, 1, 1], 6),
    ...[-0.045, 0.045].flatMap((x) => [ball(0.032, x, 0.53, 0.1, 0xf3dfdc, [0.8, 3.4, 0.6], 6), ball(0.014, x * 1.3, 0.38, 0.225, 0xa8302c, [1, 1, 1], 5)]),
  ]);
  for (const { at, facing, spots } of platforms) for (const s of spots) {
    layout.add(offering, kit.props, s, layout.place(s, at(6.5), PLATFORM, facing));
    for (const [d, turn] of [[-1.3, 0.5], [1.25, -0.4], [1.75, 0.2]]) layout.add(rabbit, kit.props, s, layout.place(s + d, at(6.3), PLATFORM, facing + turn, size(1.15, 1.15, 1.15)));
    site.glow(s, at(6.2), PLATFORM + 1.5, 0xffe2a8, 0.5);
  }

  // Pampas grass along the line, out of the city
  const { tuft, grass } = pampas(site);
  if (site.deck) return;
  for (let s = 20; s < site.data.length - 20; s += 1.3) {
    if (site.route.sceneryAt(s) === "city" || site.inStation(s, 12) || site.nearCrossing(s, 9) || site.route.inTunnel(s, 75) || site.route.onBridge(s, 8)) continue;
    for (const side of [-1, 1]) {
      const x = side < 0 ? -site.between(4.3, 5.6) : site.route.secondTrackAt(s) + site.between(4.3, 5.6);
      if (random() < 0.35) continue;
      const scale = site.between(1.1, 1.7);
      layout.add(tuft, grass, s, layout.place(s, x, GROUND, random() * 6, size(scale * 0.8, scale, scale * 0.8)));
    }
  }
}

/** Decorates a line for an event. Returns the decorations on their own, so that they can be put away again. */
export function decorate(line: Site, event: EventId) {
  const site = line.apart(91);
  const shows = { newyear: newYear, hanami: blossomViewing, hanabi: fireworkNight, tsukimi: moonViewing }[event](site) ?? [];
  site.finish();
  const { layout, updates } = site;
  return {
    layout,
    /** Returns how many fireworks have just burst. */
    update(dt: number, time: number, position: number, reach: number): number {
      layout.show(position, reach, line.way);
      for (const update of updates) update(dt, time, position);
      return shows.reduce((bangs, show) => bangs + show(dt, position), 0);
    },
  };
}
