import * as THREE from "three";
import { USUAL, isAbout } from "./hours.ts";
import { size } from "./layout.ts";
import { block, lightFog, merge, paint, tube, weld } from "./models.ts";
import { Crowd, YUKATA, cyclistGeometry } from "./people.ts";
import { STREET_Y, type Site } from "./site.ts";
import { smooth } from "./terrain.ts";
import { canvasTexture } from "./textures.ts";
import { builtSides, streetSpans } from "./town.ts";
import type { Span } from "./track.ts";

/** People on the pavements at the busiest times. */
const WALKERS = 111;
const CYCLISTS = 7;
const BEHIND = 70;
const WINDOW = 400;

/** People and bicycles on the pavements, kept to the stretch around the train. */
export function buildPavements(site: Site) {
  const sides = builtSides(site);
  const streets = new Map(sides.map((side) => [side, streetSpans(site, side)]));
  const crowd = new Crowd(site, WALKERS, { umbrellas: true });
  const walkers = Array.from({ length: WALKERS }, () => ({
    s: site.random() * WINDOW, side: site.pick(sides), direction: site.random() < 0.5 ? 1 : -1,
    lateral: site.between(13.35, 14.2), speed: site.between(0.95, 1.55), height: site.between(0.9, 1.06), walked: site.random() * 9,
  }));
  const bikes = new THREE.InstancedMesh(weld(cyclistGeometry()), site.kit.props, CYCLISTS);
  bikes.frustumCulled = false;
  bikes.castShadow = true;
  site.layout.root.add(bikes);
  const riders = Array.from({ length: CYCLISTS }, (_, i) => ({
    s: (i / CYCLISTS) * WINDOW, side: site.pick(sides), direction: i % 2 ? 1 : -1, speed: site.between(3.2, 4.6),
  }));
  site.kit.changes.push((c) => { bikes.visible = c.snow === 0; });

  return (dt: number, position: number) => {
    const start = position - (site.way > 0 ? BEHIND : WINDOW - BEHIND);
    /** Keeps someone within the moving stretch, which carries on past the end they leave by. */
    const wrap = (s: number) => start + ((((s - start) % WINDOW) + WINDOW) % WINDOW);
    const open = (side: number, s: number, margin: number) => streets.get(side)!.some((z) => s > z.from + margin && s < z.to - margin);
    walkers.forEach((w, i) => {
      const step = w.speed * dt;
      w.walked += step;
      w.s = wrap(w.s + step * w.direction);
      const quiet = site.route.sceneryAt(w.s) !== "city";
      if (i >= WALKERS * (site.bustle ?? USUAL) || !open(w.side, w.s, 3) || (quiet && i % 3) || site.nearCrossing(w.s, 5)) crowd.hide(i);
      else crowd.place(i, w.s, site.out(w.side, w.lateral), -0.34, w.direction > 0 ? 0 : Math.PI, w.height, w.walked);
    });
    crowd.commit(position);
    riders.forEach((r, i) => {
      r.s = wrap(r.s + r.speed * r.direction * dt);
      const matrix = isAbout(i, site.traffic) && open(r.side, r.s, 4)
        ? site.layout.place(r.s, site.out(r.side, r.direction * r.side > 0 ? 12.1 : 8.4), STREET_Y, r.direction > 0 ? 0 : Math.PI)
        : new THREE.Matrix4().makeScale(0, 0, 0);
      bikes.setMatrixAt(i, matrix);
    });
    bikes.instanceMatrix.needsUpdate = true;
  };
}

export const lanternTexture = (text: string, paper: string, ink: string) => canvasTexture(128, 128, (ctx) => {
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, "#2a1a12");
  g.addColorStop(0.08, paper);
  g.addColorStop(0.92, paper);
  g.addColorStop(1, "#2a1a12");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = "rgba(0,0,0,0.14)";
  for (let y = 14; y < 120; y += 9) ctx.fillRect(0, y, 128, 1.5);
  ctx.fillStyle = ink;
  ctx.font = 'bold 50px "Yu Mincho", "Hiragino Mincho ProN", serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const x of [32, 96]) ctx.fillText(text, x, 66);
});

/** A round paper lantern, with a simpler shape for the distance. */
export function lanternShape() {
  const shape = new THREE.SphereGeometry(0.23, 12, 8).scale(1, 1.25, 1);
  Object.assign(shape.userData, { far: new THREE.SphereGeometry(0.23, 7, 4).scale(1, 1.25, 1), simpler: 60 });
  return shape;
}

const stallTexture = (text: string, a: string, b: string) => canvasTexture(512, 128, (ctx) => {
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? a : b;
    ctx.fillRect(i * 64, 0, 64, 128);
  }
  ctx.fillStyle = "#fffaf0";
  ctx.fillRect(56, 22, 400, 84);
  ctx.fillStyle = a;
  ctx.font = 'bold 66px "Yu Gothic", "Hiragino Sans", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 67);
});

/** Lanterns, food stalls, a small shrine and a crowd in summer kimono, or in coats once it is cold. */
export function buildFestival(site: Site, span: Span) {
  const { layout, kit, random } = site;
  const lantern = lanternShape();
  const lanterns = [
    kit.bright(new THREE.MeshBasicMaterial({ map: lanternTexture("祭", "#e8402a", "#fff2d8") }), 0.75, 1.9),
    kit.bright(new THREE.MeshBasicMaterial({ map: lanternTexture("蛍", "#fff0cf", "#c22a1c") }), 0.75, 1.5),
  ];
  const pole = tube(0.045, 1, 0, 0.5, 0, 0x6d5a45, 6);
  for (const side of [-1, 1]) {
    for (const [distance, low, high] of [[7.1, 3, 4.1], [12.95, 2.9, 3.9]]) {
      const x = site.out(side, distance);
      for (let s = span.from; s < span.to; s += 11) {
        layout.add(pole, kit.props, s, layout.place(s, x, STREET_Y, 0, size(1, high + 0.6, 1)));
        if (s + 11 > span.to) break;
        const sag = high - low;
        site.cable(s, x, high, s + 11, x, high, sag, 8);
        for (let i = 1; i < 9; i++) {
          const t = i / 9;
          const y = high - sag * 4 * t * (1 - t) - 0.34;
          const kind = (i + Math.floor(s / 11)) % 2;
          layout.add(lantern, lanterns[kind], s, layout.place(s + 11 * t, x, y, random() * 6));
          if (i % 3 === 1) site.glow(s + 11 * t, x, y, kind ? 0xffc27a : 0xff5a34, 0.55);
        }
      }
    }
  }

  // Food stalls along the pavement
  const frame = merge([
    ...[-1.35, 1.35].flatMap((z) => [-0.75, 0.75].map((x) => tube(0.035, 2.3, x, 1.15, z, 0xb9bcc0, 6))),
    block(1.5, 0.85, 2.7, 0, 0.42, 0, 0xf0e6d0), block(1.6, 0.06, 2.9, 0, 0.88, 0, 0xc9a06a),
    ...Array.from({ length: 5 }, (_, i) => block(0.3, 0.16, 0.3, -0.3 + (i % 2) * 0.5, 0.99, -1 + i * 0.5, [0xd8762f, 0xe9c46a, 0xc94f3d, 0xf4f1e6, 0x8f5a34][i])),
  ]);
  const roof = paint(new THREE.BoxGeometry(2, 0.07, 3.1).rotateZ(0.18).translate(0, 2.42, 0), 0xffffff);
  const banner = new THREE.PlaneGeometry(2.9, 0.62);
  const stalls = ([["たこ焼き", "#c92f22", "#fff"], ["かき氷", "#2a78b8", "#fff"], ["りんご飴", "#b3223a", "#ffe9ec"], ["焼きそば", "#d9731f", "#fff5dc"], ["金魚すくい", "#1f8f80", "#fff"]] as const)
    .map(([text, a, b]) => ({ material: kit.bright(new THREE.MeshBasicMaterial({ map: stallTexture(text, a, b) }), 0.8, 1.15), color: new THREE.Color(a) }));
  for (const side of [-1, 1]) {
    for (let s = span.from + 9; s < span.to - 6; s += site.between(6.2, 10)) {
      const stall = site.pick(stalls);
      const x = site.out(side, 15.1);
      const turn = side < 0 ? Math.PI : 0;
      layout.add(frame, kit.props, s, layout.place(s, x, -0.36, turn));
      layout.add(roof, kit.props, s, layout.place(s, x, -0.36, turn), stall.color);
      layout.add(banner, stall.material, s, layout.place(s, x - side * 0.98, 1.72, side < 0 ? Math.PI / 2 : -Math.PI / 2));
      layout.add(kit.flat, kit.pool, s, layout.place(s, x - side * 2, -0.3, 0, size(8, 1, 7)), new THREE.Color(1.5, 1, 0.5));
      site.glow(s, x - side * 0.6, 1.7, 0xffc88a, 0.8);
    }
  }

  // Shrine gate and hall in the gap left between the houses
  const s = shrineAt(span);
  const vermilion = 0xd2452a;
  const gate = merge([
    ...[-2.1, 2.1].map((x) => tube(0.24, 5.4, x, 2.7, 0, vermilion, 12)),
    block(5.4, 0.34, 0.36, 0, 4.35, 0, vermilion), block(6.7, 0.42, 0.5, 0, 5.5, 0, vermilion), block(7.1, 0.2, 0.66, 0, 5.8, 0, 0x23262b),
    block(0.6, 0.9, 0.12, 0, 4.9, 0.05, 0x23262b),
    ...[-2.1, 2.1].map((x) => tube(0.32, 0.5, x, 0.25, 0, 0x23262b, 12)),
  ]);
  layout.add(gate, kit.props, s, layout.place(s, -16.6, -0.4, Math.PI / 2));
  layout.add(kit.box, kit.props, s, layout.place(s, -26, -0.42, 0, size(20, 0.16, 3.2)), new THREE.Color(0xb9b4a8));
  const slope = (w: number, d: number, rise: number, y: number) => {
    const shape = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2 - 0.3, 0.3], [0, rise], [-w / 2 + 0.3, 0.3]].map(([a, b]) => new THREE.Vector2(a, b)));
    return paint(new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }).translate(0, y, -d / 2), 0x3b4a44);
  };
  const hall = merge([
    block(8, 0.9, 7, 0, 0.45, 0, 0x9d978b), block(6, 3.2, 5, 0, 2.5, 0, 0xe9dfc8),
    ...[-2.9, -1, 1, 2.9].map((x) => tube(0.17, 3.3, x, 2.5, 3, vermilion, 8)), block(6.4, 0.28, 0.3, 0, 4, 3, vermilion),
    block(1.9, 2.3, 0.1, 0, 2.05, 2.53, 0x5a3a26), ...[-2, 2].map((x) => block(1.1, 1.2, 0.08, x, 2.4, 2.53, 0xf6e7c0)),
    slope(10, 9, 3.1, 4.1), block(0.3, 0.3, 9.4, 0, 7.25, 0, 0x2a3632), block(2.2, 0.5, 1, 0, 1.15, 3.6, 0x7b4a2c),
  ]);
  layout.add(hall, kit.props, s, layout.place(s, -38, -0.5, Math.PI / 2));
  for (const z of [-3, 3]) {
    for (const x of [-19, -24, -29]) {
      layout.add(pole, kit.props, s, layout.place(s + z, x, STREET_Y, 0, size(1.4, 2.4, 1.4)));
      layout.add(lantern, lanterns[1], s, layout.place(s + z, x, 2, random() * 6, size(1.5, 1.5, 1.5)));
      site.glow(s + z, x, 2, 0xffc27a, 0.9);
    }
  }
  site.glow(s, -33, 3.6, 0xffb060, 2);

  // Festival-goers strolling between the stalls
  const count = 90;
  const middle = (span.from + span.to) / 2;
  const crowds = [0, 1].map((half) => new Crowd(site, count / 2, { s: middle + (half ? 60 : -60), coats: YUKATA, umbrellas: true, role: "robe" }));
  const people = Array.from({ length: count }, (_, i) => ({
    s: site.between(...(i % 2 ? [middle, span.to - 4] : [span.from + 4, middle]) as [number, number]),
    side: random() < 0.6 ? -1 : 1, lateral: site.between(12.9, 14), direction: random() < 0.5 ? 1 : -1,
    speed: random() < 0.45 ? 0 : site.between(0.35, 0.8), height: site.between(0.78, 1.04), walked: random() * 9,
  }));
  const move = (dt: number) => {
    people.forEach((p, i) => {
      if (!isAbout(i, site.traffic)) {
        crowds[i % 2].hide((i - (i % 2)) / 2);
        return;
      }
      p.walked += p.speed * dt;
      p.s += p.speed * p.direction * dt;
      if (p.s > span.to - 3 || p.s < span.from + 3) p.direction *= -1;
      const turn = p.speed ? (p.direction > 0 ? 0 : Math.PI) : p.side * (p.walked % 2 > 1 ? -1.2 : -1.9);
      crowds[i % 2].place((i - (i % 2)) / 2, p.s, site.out(p.side, p.lateral), -0.34, turn, p.height, p.speed && p.walked);
    });
    for (const crowd of crowds) crowd.commit();
  };
  move(0);
  for (const crowd of crowds) crowd.settle();
  return (dt: number, position: number) => {
    if (site.near(position, span, 500, 150)) move(dt);
  };
}

/** Where the shrine sits within the festival stretch. */
export const shrineAt = (span: Span) => span.from + 118;

const BURSTS = 7;
const SPARKS = 170;
const PALETTES = [[1, 0.35, 0.2], [0.4, 0.75, 1], [1, 0.82, 0.35], [0.55, 1, 0.6], [0.95, 0.5, 1], [1, 0.95, 0.85]];

/** Fireworks that burst over the festival on clear, dark evenings. `s` can depend on where the train is. */
export function buildFireworks(site: Site, at: { s: number | ((position: number) => number); lateral: number; festival: Span; scale?: number }) {
  const { scale = 1 } = at;
  const total = BURSTS * SPARKS;
  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const velocities = new Float32Array(total * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const material = lightFog(new THREE.PointsMaterial({ map: site.kit.glow, size: 9 * Math.sqrt(scale), vertexColors: true, fog: false }));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.visible = false;
  site.layout.root.add(points);
  let dark = false;
  site.kit.changes.push((c) => { dark = c.night > 0.55 && c.wet === 0 && c.snow === 0 && !c.late; });

  const bursts = Array.from({ length: BURSTS }, (_, i) => ({ age: -i * 1.3 - 1, height: 0, x: 0, z: 0, color: PALETTES[0], second: PALETTES[1], ring: false, burst: false }));
  const launch = (index: number, position: number) => {
    const b = bursts[index];
    const p = site.route.offsetAt((typeof at.s === "number" ? at.s : at.s(position + site.way * 330)) + (Math.random() - 0.5) * 150, at.lateral + (Math.random() - 0.5) * 120);
    Object.assign(b, {
      age: 0, x: p.x, z: p.z, height: 140 + Math.random() * 80, burst: false, ring: Math.random() < 0.3,
      color: PALETTES[Math.floor(Math.random() * PALETTES.length)], second: PALETTES[Math.floor(Math.random() * PALETTES.length)],
    });
    const speed = (40 + Math.random() * 24) * scale;
    for (let i = 0; i < SPARKS; i++) {
      const u = Math.random() * 2 - 1;
      const angle = Math.random() * Math.PI * 2;
      const r = b.ring ? 1 : Math.sqrt(1 - u * u);
      const v = speed * (b.ring ? 1 : i % 3 ? 1 : 0.55) * (0.93 + Math.random() * 0.12);
      velocities.set([Math.cos(angle) * r * v, b.ring ? Math.sin(angle) * v : u * v, b.ring ? Math.sin(angle) * v * 0.25 : Math.sin(angle) * r * v], (index * SPARKS + i) * 3);
    }
  };

  /** Returns how many shells burst this frame, so they can be heard. */
  return (dt: number, position: number) => {
    const near = site.near(position, at.festival, 620, 330);
    points.visible = dark && near;
    if (!points.visible) return 0;
    let bangs = 0;
    bursts.forEach((b, index) => {
      b.age += dt;
      const rise = 1.7;
      if (b.age > rise + 3.2) b.age = -Math.random() * 3.5;
      if (b.age >= 0 && b.age - dt < 0) launch(index, position);
      const t = b.age - rise;
      if (t >= 0 && !b.burst) {
        b.burst = true;
        bangs++;
      }
      for (let i = 0; i < SPARKS; i++) {
        const n = (index * SPARKS + i) * 3;
        if (b.age < 0) {
          colors.fill(0, n, n + 3);
          continue;
        }
        if (t < 0) {
          // The shell climbs with a short trail before it bursts
          const lag = i < 14 ? i * 0.022 : 9;
          const climb = Math.max(b.age - lag, 0) / rise;
          positions.set([b.x, b.height * (1 - (1 - climb) ** 2), b.z], n);
          const glow = lag < 9 ? 0.9 * (1 - i / 14) : 0;
          colors.set([glow, glow * 0.75, glow * 0.4], n);
          continue;
        }
        const slowed = (1 - Math.exp(-1.5 * t)) / 1.5;
        positions.set([
          b.x + velocities[n] * slowed, b.height + velocities[n + 1] * slowed - 3.2 * t * t, b.z + velocities[n + 2] * slowed,
        ], n);
        const fade = (1 - smooth((t - 1.1) / 2)) * (t > 1.4 && Math.random() < 0.4 ? 0.3 : 1) * 2.2;
        const color = i % 3 ? b.color : b.second;
        colors.set([color[0] * fade, color[1] * fade, color[2] * fade], n);
      }
    });
    geometry.attributes.position.needsUpdate = geometry.attributes.color.needsUpdate = true;
    return bangs;
  };
}
