import * as THREE from "three";
import { size } from "./layout.ts";
import { block, cityMaterial, lightFog, merge, paint, tube, woodlandGeometry } from "./models.ts";
import type { Site } from "./site.ts";
import { WATER_Y, addWater, buildTunnels, girderBridge, smooth } from "./terrain.ts";
import { canvasTexture, grainTexture } from "./textures.ts";
import { RUNOUT, type Span } from "./track.ts";

const FLAT = -0.62;
const SEABED = -9;
export const SEA_Y = WATER_Y + 1.1;
const HARBOUR: Span = { from: 3295, to: 3465 };
/** Where the headland between the city and the sea drops into the water. */
const HEADLAND = 1850;

/** The sea, the shore and the hills behind it, for a line that leaves the city and runs along the coast. */
export function buildCoast(site: Site) {
  const { layout, kit, data, route, random } = site;
  const end = data.length;
  const coast = data.coast!;
  const sand = kit.wettable(cityMaterial({ map: grainTexture("#d9c39a", ["#cdb589", "#e5d3ad", "#c2a97c"], 8000, 1.8), side: THREE.DoubleSide }, 0.4), 0.95, 0.5, 0.7);
  const rock = kit.wettable(cityMaterial({ map: grainTexture("#7d766c", ["#6b655c", "#8f887d", "#5a554e", "#9a9488"], 7000, 6), side: THREE.DoubleSide }, 0.3, 0.7), 0.95, 0.45);

  /** How built-up the shore is, easing in and out between villages. */
  const village = (s: number) => {
    let sum = 0;
    for (const d of [-50, -25, 0, 25, 50]) sum += route.sceneryAt(s + d) === "village" ? 0.2 : 0;
    return smooth(sum);
  };
  /** 1 in the city, falling to 0 as the hills close in. */
  const city = (s: number) => {
    let sum = 0;
    for (const d of [-50, -25, 0, 25, 50]) sum += route.sceneryAt(s + d) === "city" || s + d < 0 ? 0.2 : 0;
    return smooth(sum);
  };
  const inlet = (s: number, margin: number) => {
    let near = 0;
    for (const z of data.bridges) near = Math.max(near, 1 - Math.max(z.from - s, s - z.to, 0) / margin);
    return smooth(near);
  };
  /** How deep the river mouth is, with a bank that wanders from side to side. */
  const river = (s: number, away: number) => {
    let deep = 0;
    for (const z of data.bridges) {
      const bend = 7 * Math.sin(away * 0.061) * smooth((away - 60) / 30);
      deep = Math.max(deep, smooth(Math.min(s - z.from + bend, z.to - s + bend) / 16));
    }
    return deep;
  };
  /** Lateral position of the sea wall, which steps back around the passing loop. */
  const shore = (s: number) => 5.2 + (data.loop ? 8.2 * smooth((s - data.loop.from + 70) / 60) * smooth((data.loop.to + 70 - s) / 60) : 0);

  // Everything beyond the land is one sheet of water
  addWater(site, end / 2, 0, end + 5200, 7200, SEA_Y);

  const hill = (s: number, lateral: number) => {
    const away = -lateral;
    const start = 13 + 51 * village(s) + 400 * city(s);
    const from = start + (175 - start) * inlet(s, 45);
    const climb = smooth((away - from) / 240);
    const bumps = 6 * Math.sin(s * 0.017 + away * 0.012) * Math.cos(away * 0.023 - s * 0.006) + 9 * Math.sin(s * 0.0062 + 1);
    const low = -1.7 - river(s, away) * 7 * (1 - smooth((away - 70 - 22 * Math.sin(s * 0.043)) / 130));
    return low + 78 * climb + bumps * smooth((away - from) / 70);
  };
  const hillside = [-820, -640, -500, -400, -320, -260, -210, -170, -138, -110, -88, -70, -54, -40, -29, -20, -12];
  layout.surface(-RUNOUT, end, hillside, hill, kit.forestFloor, 7, 9);

  // City ground, and on the right the headland that hides the sea from it
  layout.surface(-RUNOUT, 1530, [-460, -300, -180, -100, -64], () => FLAT, kit.ground, 6.7, 20);
  const headland = (s: number, lateral: number) => {
    const ridge = smooth((s - 1490) / 150) * (1 - smooth((s - 1690) / 150));
    const rise = ridge * smooth((lateral - 90) / 190) * (62 + 14 * Math.sin(lateral * 0.017) + 7 * Math.sin(lateral * 0.05 + s * 0.02));
    return FLAT - 0.03 + rise - 9 * smooth((s - HEADLAND + 60) / 60);
  };
  const across = [4.8, 12, 30, 60, 90, 120, 150, 190, 230, 280, 340, 420, 520, 650, 800, 1000, 1300];
  layout.surface(-RUNOUT, 1480, across, headland, kit.ground, 6.7, 20);
  layout.surface(1480, HEADLAND, across, headland, kit.forestFloor, 7, 10);

  for (const { from, to } of site.except(data.bridges, 0, -RUNOUT)) {
    layout.surface(from, to, [-66, -40, -12], () => FLAT, kit.forestFloor, 7, 20);
    layout.surface(from, to, [-12, -3], () => FLAT, kit.grass, 6, 20);
    layout.ribbon([[-3.2, FLAT], [0.5, FLAT]], from, to, kit.grass);
    // The strip between the rails and the sea wall widens at the loop
    layout.strip(from, to, () => 0, (s) => shore(s), () => FLAT, kit.grass);
  }
  for (const { from, to } of site.except([...data.bridges, ...data.tunnels], 0, coast)) {
    layout.ribbon([[0, -4.2], [0, -0.3], [0.45, -0.3], [0.45, -4.2]], from, to, kit.concrete, 4, shore);
  }

  // Beaches by the villages, and broken rock everywhere else
  const beach = (s: number, d: number) => {
    const calm = village(s);
    const dredged = smooth((s - HARBOUR.from + 12) / 12) * smooth((HARBOUR.to + 12 - s) / 12);
    const slope = FLAT - 1.5 - 5.5 * smooth(d / (14 + calm * 34)) - 5 * dredged;
    const rough = (1 - calm) * (Math.sin(s * 0.41 + d) * Math.cos(d * 0.8 - s * 0.13) * 0.8 + Math.sin(s * 0.09) * 0.7);
    return Math.max(slope + rough * smooth(d / 4), SEABED) - inlet(s, 12) * 8;
  };
  const offshore = [0, 3, 7, 12, 18, 26, 36, 50];
  for (const zone of data.scenery) {
    if (zone.to <= HEADLAND) continue;
    layout.surface(Math.max(zone.from, HEADLAND), zone.to, offshore, (s, d) => beach(s, d), zone.kind === "village" ? sand : rock, 5, 6, shore);
  }
  for (const { from, to } of data.bridges) {
    for (const [a, b, turn] of [[from - 1, from + 16, 1], [to - 16, to + 1, -1]]) {
      // Rounded at both ends so the bank meets the shore and the hillside
      layout.surface(a, b, [-84, -74, -66, -40, -20, 0, 5, 9, 14, 20], (s, lateral) => {
        const along = smooth(((turn > 0 ? s - from : to - s) + 1) / 16);
        const aside = Math.max(smooth((lateral - 4.5) / 13), smooth((-lateral - 64) / 20) * 0.25);
        return FLAT - 9 * Math.max(along, aside);
      }, rock, 5, 3);
    }
  }
  for (const span of data.bridges) girderBridge(site, span);

  // Surf rolling in along the shore
  const foam = lightFog(new THREE.MeshBasicMaterial({ map: foamTexture(), side: THREE.DoubleSide, opacity: 0.5 }));
  kit.changes.push((c) => foam.color.setScalar(1 - c.night * 0.82));
  const surf = foam.map!.offset;
  for (const { from, to } of site.except(data.bridges, 4, coast)) {
    layout.ribbon([[5.5, SEA_Y + 0.07], [30, SEA_Y + 0.05]], from, to, foam, 24, shore);
  }
  site.updates.push((_, time) => {
    surf.x = -0.06 * Math.sin(time * 0.5) - 0.03 * Math.sin(time * 0.83 + 1);
    foam.opacity = 0.42 + 0.16 * Math.sin(time * 0.5 + 0.8);
  });

  // Boulders and concrete blocks that break the waves
  const boulder = paint(new THREE.IcosahedronGeometry(1, 0), 0x8a8379);
  const tetrapod = merge([[0, 1, 0], [0.94, -0.33, 0], [-0.47, -0.33, 0.82], [-0.47, -0.33, -0.82]].map(([x, y, z]) => {
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, y, z));
    return paint(new THREE.CylinderGeometry(0.24, 0.42, 1.25, 7).translate(0, 0.62, 0).applyQuaternion(turn), 0xaaa69c);
  }));
  for (let s = coast; s < end; s += 2.3) {
    if (route.inTunnel(s, 4) || route.onBridge(s, 6)) continue;
    const calm = village(s);
    if (calm > 0.5 || random() < calm) continue;
    const d = site.between(1.6, 13);
    const y = beach(s, d);
    if (d < 6) {
      const scale = site.between(0.9, 1.25);
      layout.add(tetrapod, kit.props, s, layout.place(s, shore(s) + d, y + 0.35, random() * 6, size(scale, scale, scale)));
    } else {
      const scale = site.between(0.6, 2.1);
      layout.add(boulder, kit.props, s, layout.place(s, shore(s) + d, y + 0.2, random() * 6, size(scale, scale * 0.7, scale)));
    }
  }

  // Woodland on the hills, thickest near the line
  const woods = [woodlandGeometry(random), woodlandGeometry(random)];
  const shades = [0xffffff, 0xd6dcc0, 0xc2cfae, 0xdfe0b0].map((c) => new THREE.Color(c));
  for (let i = 0; i < 13500; i++) {
    const s = random() * end;
    const away = 15 + random() ** 1.5 * 340;
    const y = hill(s, -away);
    if (y < 0.3 || (away < 26 && route.inTunnel(s, 70))) continue;
    const scale = site.between(2, 4);
    layout.add(site.pick(woods), kit.foliage[random() < 0.06 ? 1 : 2], s, layout.place(s, -away, y + scale * 0.5, random() * 6, size(scale, scale * site.between(0.9, 1.35), scale)), site.pick(shades));
  }

  for (let i = 0; i < 1500; i++) {
    const s = site.between(1500, HEADLAND - 40);
    const lateral = 100 + random() ** 1.4 * 800;
    const y = headland(s, lateral);
    if (y < 4) continue;
    const scale = site.between(2.4, 4.4);
    layout.add(site.pick(woods), kit.foliage[2], s, layout.place(s, lateral, y + scale * 0.5, random() * 6, size(scale, scale * site.between(0.9, 1.3), scale)), site.pick(shades));
  }

  buildTunnels(site, { crest: 24, names: ["風見トンネル", "夕凪トンネル", "岬トンネル"], cliff: rock, inland: 0 });
  buildFlowers(site);
  buildHarbour(site, HARBOUR);
  buildSeaSights(site);
  buildLighthouse(site, end - 210, rock);
  buildTurbines(site, hill);
}

function foamTexture() {
  return canvasTexture(256, 512, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 256, 512);
    for (let wave = 0; wave < 4; wave++) {
      const x = 40 + wave * 52;
      for (let y = 0; y < 512; y += 2) {
        const bend = Math.sin((y / 512) * Math.PI * 4 + wave * 2) * 9 + Math.sin((y / 512) * Math.PI * 14 + wave) * 3;
        const width = (15 - wave * 3) * (0.6 + 0.4 * Math.sin((y / 512) * Math.PI * 10 + wave * 1.7));
        const g = ctx.createLinearGradient(x + bend, 0, x + bend + width + 10, 0);
        const strength = 0.85 - wave * 0.2;
        g.addColorStop(0, `rgba(255,255,255,${strength})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x + bend, y, width + 10, 2);
      }
    }
  });
}

/** Yellow rapeseed flowers beside the track, a sign of spring on country lines. */
function buildFlowers(site: Site) {
  const { layout, data, route, random } = site;
  const map = canvasTexture(128, 128, (ctx) => {
    for (let i = 0; i < 26; i++) {
      const x = 14 + random() * 100;
      const top = 14 + random() * 46;
      ctx.strokeStyle = "#6f8a35";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + (random() - 0.5) * 16, 128);
      ctx.lineTo(x, top);
      ctx.stroke();
      ctx.fillStyle = ["#f2d32e", "#f7e25c", "#e5bd1f"][i % 3];
      for (let k = 0; k < 7; k++) {
        ctx.beginPath();
        ctx.arc(x + (random() - 0.5) * 13, top + random() * 16, 3.6, 0, 7);
        ctx.fill();
      }
    }
  });
  const material = cityMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide }, 0.6, 0.5);
  material.userData.castShadow = false;
  site.kit.seasons.only(material, ["spring"]);
  const clump = merge([0, 1.05, 2.1].map((turn) => new THREE.PlaneGeometry(1.25, 0.85).translate(0, 0.42, 0).rotateY(turn)));
  for (const zone of data.scenery.filter((z) => z.kind === "wild")) {
    for (let s = zone.from; s < zone.to; s += 0.75) {
      if (route.inTunnel(s, 72) || route.onBridge(s, 3)) continue;
      // They grow in drifts rather than an even row
      if (Math.sin(s * 0.06) + Math.sin(s * 0.023 + 2) < -0.1) continue;
      const scale = site.between(0.7, 1.25);
      layout.add(clump, material, s, layout.place(s, -site.between(5.2, 11.5), FLAT, random() * 6, size(scale, scale, scale)));
    }
  }
}

function boatGeometry(hull: number, stripe: number) {
  const shape = new THREE.Shape([[-4.6, 1.5], [-3.6, 0], [3.6, 0], [4.4, 1.1]].map(([x, y]) => new THREE.Vector2(x, y)));
  return merge([
    paint(new THREE.ExtrudeGeometry(shape, { depth: 2.4, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(1.2, -0.45, 0), hull),
    block(2.5, 0.16, 7.6, 0, 0.92, 0, stripe), block(1.6, 1.5, 2, 0, 1.7, 1, 0xf3f1ea), block(1.64, 0.5, 1.7, 0, 2, 0.95, 0x1b242c),
    block(1.9, 0.12, 2.3, 0, 2.5, 1, stripe), tube(0.05, 3.4, 0, 3.6, 0.6, 0x8d9296, 6), tube(0.035, 2.4, 0, 2.2, -2.4, 0x8d9296, 6),
  ]);
}

/** A small fishing harbour with moored boats, a breakwater and circling gulls. */
function buildHarbour(site: Site, { from, to }: Span) {
  const { layout, kit, random } = site;
  const centre = (from + to) / 2;
  layout.ribbon([[5.3, -0.75], [15, -0.75], [15, -8]], from, to, kit.concrete, 4);
  const boats = [boatGeometry(0xf2f1ec, 0x2a6fa8), boatGeometry(0xeceff0, 0xb8392c), boatGeometry(0x2f6f8c, 0xf0ede2)];
  for (let s = from + 8; s < to - 6; s += site.between(6, 11)) {
    layout.add(site.pick(boats), kit.props, s, layout.place(s, 20.5, SEA_Y, Math.PI / 2 + site.between(-0.12, 0.12)));
    layout.add(kit.box, kit.props, s, layout.place(s, 14.6, -0.55, 0, size(0.3, 0.5, 0.3)), new THREE.Color(0x3a3d40));
    if (random() < 0.5) {
      const count = 1 + Math.floor(random() * 3);
      const color = site.pick([0x2f7fb8, 0xe0a52e, 0x3f8f6a, 0xd8d3c6].map((c) => new THREE.Color(c)));
      for (let i = 0; i < count; i++) layout.add(kit.box, kit.props, s, layout.place(s + 2, 11.5, -0.5 + i * 0.42, i * 0.12, size(0.95, 0.4, 0.65)), color);
    }
  }
  for (let s = from + 14; s < to; s += 34) {
    layout.add(kit.lampPost, kit.props, s, layout.place(s, 13.8, -0.75, 0));
    layout.add(kit.lampHead, kit.lampLight, s, layout.place(s, 11.9, 5.49, 0));
    layout.add(kit.flat, kit.pool, s, layout.place(s, 11.6, -0.7, 0, size(12, 1, 14)), new THREE.Color(1, 0.78, 0.5));
    site.glow(s, 11.9, 5.4, 0xffd29a);
  }
  // Breakwater with a beacon at its tip
  const white = new THREE.Color(0xc9c5bb);
  layout.add(kit.box, kit.props, to, layout.strut([to + 6, 14, -3], [to - 30, 92, -3], 3.4, 5), white);
  layout.add(kit.box, kit.props, to, layout.strut([to - 30, 92, -3], [from + 34, 98, -3], 3.4, 5), white);
  const beacon = merge([tube(1, 5.5, 0, 2.7, 0, 0xc93a2a, 12), tube(1.25, 0.3, 0, 5.5, 0, 0xf1ede2, 12), tube(0.6, 1.2, 0, 6.2, 0, 0xc93a2a, 10)]);
  layout.add(beacon, kit.props, centre, layout.place(from + 34, 98, -1.6));
  site.glow(from + 34, 98, 4.9, 0xff4a30, 2.4);

  const wing = (side: number) => paint(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([
    0, 0, -0.16, 0, 0, 0.16, side * 0.55, 0.16, 0, side * 0.55, 0.16, 0, 0, 0, 0.16, side * 0.95, 0.02, 0.16,
  ], 3)), 0xf2f4f6);
  const gullMaterial = cityMaterial({ vertexColors: true, side: THREE.DoubleSide }, 0.2, 0);
  const body = paint(new THREE.SphereGeometry(0.12, 8, 6).scale(0.8, 0.8, 2.6), 0xf6f6f3);
  const parts = [body, wing(-1), wing(1)].map((g) => {
    g.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(g, gullMaterial, 16);
    mesh.frustumCulled = false;
    layout.root.add(mesh);
    return mesh;
  });
  const gulls = Array.from({ length: 16 }, () => ({
    radius: site.between(8, 34), height: site.between(6, 19), speed: site.between(0.16, 0.34) * (random() < 0.5 ? 1 : -1),
    phase: random() * 7, s: centre + site.between(-70, 60), x: site.between(18, 60),
  }));
  const flap = new THREE.Matrix4();
  let visible = true;
  kit.changes.push((c) => { visible = c.night < 0.8 && c.snow === 0; });
  site.updates.push((_, time) => {
    for (const mesh of parts) mesh.visible = visible;
    if (!visible) return;
    gulls.forEach((g, i) => {
      const angle = time * g.speed + g.phase;
      const matrix = layout.place(
        g.s + Math.cos(angle) * g.radius, g.x + Math.sin(angle) * g.radius, g.height + Math.sin(angle * 2.3) * 1.4,
        // Face along the circle
        -angle + (g.speed > 0 ? Math.PI / 2 : -Math.PI / 2),
      );
      const beat = Math.sin(time * 6 + g.phase) * 0.45 * (Math.sin(time * 0.7 + g.phase) > -0.2 ? 1 : 0.1);
      parts[0].setMatrixAt(i, matrix);
      parts[1].setMatrixAt(i, matrix.clone().multiply(flap.makeRotationZ(-beat)));
      parts[2].setMatrixAt(i, matrix.clone().multiply(flap.makeRotationZ(beat)));
    });
    for (const mesh of parts) mesh.instanceMatrix.needsUpdate = true;
  });
}

/** A shrine gate standing in the water, islands and boats out at sea. */
function buildSeaSights(site: Site) {
  const { layout, kit, data, random } = site;
  const red = 0xd2452a;
  const gate = merge([
    ...[-5, 5].flatMap((x) => [tube(0.55, 13, x, 5, 0, red, 14), ...[-2.6, 2.6].map((z) => tube(0.32, 7.5, x, 2.4, z, red, 10)), block(0.3, 0.45, 6, x, 4.4, 0, red)]),
    block(12.6, 0.8, 0.9, 0, 9, 0, red), block(15.4, 0.9, 1.3, 0, 11.6, 0, red), block(16.4, 0.42, 1.8, 0, 12.25, 0, 0x2b3134), block(1.3, 1.8, 0.3, 0, 10.2, 0, 0x2b3134),
  ]);
  const s = 4370;
  layout.add(gate, kit.props, s, layout.place(s, 74, SEA_Y - 1, 0.35));
  for (const x of [66, 82]) site.glow(s - 2, x, SEA_Y + 1.5, 0xffb060, 2.6);

  const island = (seed: number) => {
    const g = new THREE.IcosahedronGeometry(1, 4);
    const { position } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      const lump = 1 + 0.16 * Math.sin(x * 4 + seed) * Math.cos(z * 5 + seed * 2) + 0.07 * Math.sin(y * 13 + x * 9);
      position.setXYZ(i, x * lump, Math.max(y, -0.2) * lump, z * lump);
    }
    g.computeVertexNormals();
    return g;
  };
  const shapes = [island(1), island(4), island(8)];
  const woods = woodlandGeometry(random);
  for (const [along, lateral, width, height] of [[2900, 520, 70, 24], [3950, 640, 130, 46], [4620, 330, 34, 15], [5250, 720, 160, 60], [6150, 430, 52, 20], [6900, 760, 140, 40]]) {
    layout.add(shapes[along % 3], kit.forestFloor, along, layout.place(along, lateral, SEA_Y - 0.5, along, size(width, height, width * 0.7)));
    for (let i = 0; i < 46; i++) {
      const angle = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * 0.72;
      const scale = site.between(3, 5.5);
      layout.add(woods, kit.foliage[2], along, layout.place(along + Math.sin(angle) * r * width * 0.7, lateral + Math.cos(angle) * r * width, SEA_Y + height * Math.sqrt(1 - r * r) * 0.92, angle, size(scale, scale, scale)));
    }
  }
  const boats = [boatGeometry(0xf2f1ec, 0x2a6fa8), boatGeometry(0xf0ede2, 0xb8392c)];
  const sail = merge([
    paint(new THREE.CapsuleGeometry(0.8, 5, 3, 8).rotateX(Math.PI / 2).scale(1, 0.6, 1), 0xf3f1ea), tube(0.06, 9, 0, 4.6, 0, 0xb9bcc0, 6),
    paint(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0, 1, 0.1, 0, 1, 3.4, 0, 9, 0.1, 0, 1, 3.4, 0, 1, 0.1, 0, 9, 0.1, 0, 0.9, -0.2, 0, 8, -0.2, 0, 0.9, -2.8, 0, 8, -0.2, 0, 0.9, -0.2, 0, 0.9, -2.8], 3)), 0xfbf9f2),
  ].map((g) => {
    g.computeVertexNormals();
    return g;
  }));
  for (let i = 0; i < 26; i++) {
    const along = data.coast! + 60 + (i + random()) * ((data.length - data.coast! - 60) / 26);
    const lateral = site.between(95, 330);
    layout.add(i % 3 ? site.pick(boats) : sail, kit.props, along, layout.place(along, lateral, SEA_Y, random() * 6));
    // Squid boats carry bright lamps at night
    if (i % 3) site.glow(along, lateral, SEA_Y + 3.4, 0xe6fff4, 1.6);
  }
}

export function buildLighthouse(site: Site, s: number, rock: THREE.Material, lateral = 58) {
  const { layout, kit } = site;
  const cape = new THREE.IcosahedronGeometry(1, 4);
  const { position } = cape.attributes;
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const lump = 1 + 0.12 * Math.sin(x * 7 + z * 3) + 0.08 * Math.cos(z * 11 + y * 5);
    // Flatten the top so the lighthouse has somewhere to stand
    position.setXYZ(i, x * lump, Math.min(y * lump, 0.62 + 0.03 * lump), z * lump);
  }
  cape.computeVertexNormals();
  layout.add(cape, rock, s, layout.place(s, lateral - 14, SEA_Y, 0.4, size(46, 14, 38)));
  const ground = SEA_Y + 9;
  const tower = merge([
    paint(new THREE.CylinderGeometry(2.1, 3.1, 19, 24).translate(0, 9.5, 0), 0xf5f3ec), tube(3, 0.5, 0, 19.2, 0, 0xe8e5dc, 24),
    ...Array.from({ length: 14 }, (_, i) => tube(0.05, 1.1, Math.cos((i / 14) * 6.283) * 2.8, 20, Math.sin((i / 14) * 6.283) * 2.8, 0xe8e5dc, 5)),
    paint(new THREE.TorusGeometry(2.8, 0.05, 5, 28).rotateX(Math.PI / 2).translate(0, 20.55, 0), 0xe8e5dc),
    paint(new THREE.CylinderGeometry(1.5, 1.5, 2.6, 12, 1, true).translate(0, 20.8, 0), 0x35434a),
    paint(new THREE.SphereGeometry(1.75, 16, 8, 0, 7, 0, Math.PI / 2).translate(0, 22, 0), 0xb8392c), tube(0.05, 1.6, 0, 24.3, 0, 0x6b7073, 5),
    block(1.3, 2.3, 0.3, 0, 1.2, 3, 0x4a5d66), ...[6, 11, 15].map((y) => block(0.7, 1, 0.3, 0, y, 2.6 - y * 0.02, 0x2d383e)),
    block(9, 3.6, 6, -9, 1.8, 2, 0xf1eee5), block(9.8, 0.4, 6.8, -9, 3.8, 2, 0xb8392c),
  ]);
  layout.add(tower, kit.props, s, layout.place(s, lateral - 14, ground, Math.PI / 2));

  // Two beams that sweep round once it starts getting dark
  const map = canvasTexture(256, 32, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.3, "rgba(255,255,255,0.3)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 32);
  });
  const material = lightFog(new THREE.MeshBasicMaterial({ map, color: 0xfff0c8, side: THREE.DoubleSide, fog: false }));
  const beam = new THREE.Group();
  for (const turn of [0, Math.PI]) {
    for (const roll of [0, Math.PI / 2]) {
      const shape = new THREE.BufferGeometry();
      shape.setAttribute("position", new THREE.Float32BufferAttribute([0, 0.5, 0, 0, -0.5, 0, 190, -11, 0, 0, 0.5, 0, 190, -11, 0, 190, 11, 0], 3));
      shape.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1], 2));
      beam.add(new THREE.Mesh(shape.rotateX(roll).rotateY(turn), material));
    }
  }
  beam.position.copy(layout.point([s, lateral - 14, ground + 20.8]));
  layout.root.add(beam);
  kit.changes.push((c) => {
    material.opacity = Math.max(c.night - 0.4, 0) * 0.85;
    beam.visible = material.opacity > 0.01;
  });
  site.updates.push((_, time) => { beam.rotation.y = -time * 0.55; });
  site.glow(s, lateral - 14, ground + 20.8, 0xfff0c8, 6);
}

/** Wind turbines turning on the ridge. */
function buildTurbines(site: Site, hill: (s: number, lateral: number) => number) {
  const { layout, kit } = site;
  const mast = merge([
    paint(new THREE.CylinderGeometry(0.75, 1.5, 48, 14).translate(0, 24, 0), 0xeef0f0), block(2, 2, 5, 0, 48.6, 0.8, 0xe8eaea),
  ]);
  const blades = merge([0, 1, 2].map((i) =>
    paint(new THREE.BoxGeometry(1.1, 22, 0.24).translate(0, 11.5, 0).rotateZ((i * Math.PI * 2) / 3), 0xf4f5f5)));
  const rotors = [[2760, -230], [2890, -270], [5030, -240], [5160, -215], [6760, -210]].map(([s, lateral]) => {
    const y = hill(s, lateral) - 1;
    layout.add(mast, kit.props, s, layout.place(s, lateral, y, 0.5));
    const rotor = new THREE.Mesh(blades, kit.props);
    rotor.applyMatrix4(layout.place(s, lateral, y + 48.6, 0.5));
    rotor.translateZ(-2.2);
    layout.root.add(rotor);
    site.glow(s, lateral, y + 50.5, 0xff2010, 1.8);
    return rotor;
  });
  site.updates.push((dt) => { for (const rotor of rotors) rotor.rotateZ(-dt * 0.9); });
}
