import * as THREE from "three";
import type { Aspect } from "./sim.ts";
import { PLATFORM_BACK, PLATFORM_FRONT, type Site } from "./site.ts";
import { size } from "./layout.ts";
import { canvasTexture, departureBoard, gradeSign, grainTexture, speedSign, stationSign, stopMarker, vendingMachine, warningSign } from "./textures.ts";
import type { Place, Span } from "./track.ts";
import { block, carGeometry, cityMaterial, lightFog, merge, paint, tube } from "./models.ts";
import { Crowd, catGeometry, stride } from "./people.ts";

const PEOPLE = 26;
const LEAVING = 16;

/** Track bed, rails, overhead line and trackside walls. */
export function buildTrack(site: Site) {
  const { layout, kit, data, route, other } = site;
  const end = data.length;
  const { loop } = data;
  const shift = (s: number) => route.secondTrackAt(s);

  for (const { from, to } of site.except(site.deck ? [] : data.bridges)) {
    layout.ribbon([[-3.2, -0.62], [-2.1, -0.24], [other + 2.1, -0.24], [other + 3.2, -0.62]], from, to, kit.ballast, 2.2);
  }
  const rails = (from: number, to: number, offset?: (s: number) => number) => {
    for (const x of [-0.55, 0.55]) {
      layout.ribbon([[x - 0.07, -0.18], [x - 0.02, -0.14], [x - 0.036, -0.02], [x - 0.036, 0]], from, to, kit.railSide, 4, offset);
      layout.ribbon([[x + 0.036, 0], [x + 0.036, -0.02], [x + 0.02, -0.14], [x + 0.07, -0.18]], from, to, kit.railSide, 4, offset);
      layout.ribbon([[x - 0.036, 0.001], [x + 0.036, 0.001]], from, to, kit.railTop, 4, offset);
    }
  };
  rails(0, end);
  if (other) rails(0, end, () => other);
  if (loop) {
    layout.ribbon([[-1, -0.23], [2.1, -0.24], [3.2, -0.62]], loop.from, loop.to, kit.ballast, 2.2, shift);
    rails(loop.from, loop.to, shift);
  }
  const sleeper = block(2, 0.14, 0.24, 0, 0, 0, 0x8f887e);
  for (let s = 0.5; s < end; s += 0.75) {
    layout.add(sleeper, kit.lowProps, s, layout.place(s, 0, -0.24));
    const second = route.secondTrackAt(s);
    if (second > 1.2) layout.add(sleeper, kit.lowProps, s, layout.place(s, second, -0.24));
  }

  // Overhead line equipment
  const mast = merge([
    tube(0.17, 8.4, 0, 3.6, 0, 0xa9a69f, 12),
    block(0.5, 0.3, 0.5, 0, -0.45, 0, 0x8d8a84),
  ]);
  const beam = merge([
    ...[-0.25, 0.25].map((y) => block(1, 0.09, 0.09, 0, y, 0, 0x7c838a)),
    ...Array.from({ length: 12 }, (_, i) => block(0.006, 0.5, 0.05, -0.46 + i * 0.084, 0, 0, 0x7c838a)),
  ]);
  const insulator = merge([0, 0.12, 0.24].map((y) => tube(0.08, 0.05, 0, y, 0, 0x7a4a34, 8)));
  const leftMast = (s: number) => (site.inStation(s, 4) ? -7.55 : other ? -4.6 : -3.3);
  const hidden = (s: number) => route.inTunnel(s, 3);
  for (let s = 20; s < end; s += 40) {
    const left = leftMast(s);
    const second = route.secondTrackAt(s);
    const right = other || second > 0 ? (site.inStation(s, 4) ? Math.max(other, second) + 7.55 : Math.max(other, second) + 4.6) : 1.2;
    const covered = hidden(s);
    if (!covered && !route.onBridge(s, 1)) {
      layout.add(mast, kit.props, s, layout.place(s, left, 0));
      if (other || second > 0) layout.add(mast, kit.props, s, layout.place(s, right, 0));
      layout.add(beam, kit.props, s, layout.place(s, (left + right) / 2, 6.9, 0, size(right - left, 1, 1)));
    }
    const tracks = second > 0.5 ? [0, second] : [0];
    for (const x of tracks) {
      const next = x ? Math.max(route.secondTrackAt(s + 40), other) || 0 : 0;
      if (!covered) layout.add(insulator, kit.props, s, layout.place(s, x, 6.3));
      if (!covered && !hidden(s + 40)) site.cable(s, x, 6.3, s + 40, next, 6.3, 0.55, 8);
      site.cable(s, x - 0.1, 5.2, s + 20, (x + next) / 2 + 0.1, 5.2, 0, 2);
      site.cable(s + 20, (x + next) / 2 + 0.1, 5.2, s + 40, next - 0.1, 5.2, 0, 2);
      if (covered || hidden(s + 40)) continue;
      for (let d = 5; d < 40; d += 6) {
        const t = d / 40;
        site.cable(s + d, x + (next - x) * t, 6.3 - 0.55 * 4 * t * (1 - t), s + d, x + (next - x) * t, 5.2, 0, 1);
      }
    }
    if (!covered && !hidden(s + 40)) site.cable(s, left, 7.6, s + 40, leftMast(s + 40), 7.6, 0.5);
  }

  // Trackside walls, broken up at stations, crossings, bridges and cuttings
  const fencePost = merge([
    block(0.06, 1.1, 0.06, 0, 0.55, 0, 0xc9ccc6),
    ...[0.35, 0.7, 1.05].map((y) => block(0.035, 0.035, 2, 0, y, -1, 0xc9ccc6)),
  ]);
  const walls = other ? [-5.7, other + 5.5] : [-4.4];
  const gaps = [
    ...data.stations.map((st) => ({ from: st.stop - PLATFORM_BACK - 3, to: st.stop + PLATFORM_FRONT + 3 })),
    ...data.crossings.map((c) => ({ from: c - 6, to: c + 6 })),
    ...(site.deck ? [] : data.bridges.map((z) => ({ from: z.from - 1, to: z.to + 1 }))),
    ...data.tunnels.map((z) => ({ from: z.from - site.cutting, to: z.to + site.cutting })),
  ];
  // Taller along the edge of a viaduct
  const top = site.deck ? 0.55 : 0.15;
  // Where a single line runs through the city, there are streets on its right as well
  const open = site.except([...gaps, ...data.scenery.filter((z) => z.kind !== "city")]);
  for (const { from, to, x } of [
    ...site.except(gaps).flatMap((z) => walls.map((x) => ({ ...z, x }))), ...(other ? [] : open.map((z) => ({ ...z, x: 4.2 }))),
  ]) {
    if (site.blocked((from + to) / 2, x, 5)) continue;
    layout.ribbon([[x, -0.62], [x, top], [x + 0.2, top], [x + 0.2, -0.62]], from, to, kit.concrete);
    for (let s = from; s < to - 2; s += 2) layout.add(fencePost, kit.lowProps, s, layout.place(s, x + 0.1, 0.15));
  }

  buildGradePosts(site);

  // Speed limit signs
  for (const zone of data.limits.slice(1)) {
    const mesh = new THREE.Mesh(kit.plate, kit.bright(new THREE.MeshBasicMaterial({ map: speedSign(zone.kmh) }), 0.85, 0.6));
    mesh.applyMatrix4(layout.place(zone.from, -2.9, 2.2));
    layout.addMesh(mesh, zone.from);
    layout.add(kit.post, kit.props, zone.from, layout.place(zone.from + 0.06, -2.9, -0.4, 0, size(1, 2.4, 1)));
  }
}

/** White posts whose arms point up or down where the slope changes, with its steepness on them. */
function buildGradePosts({ layout, kit, data }: Site) {
  const post = block(0.12, 1.5, 0.12, 0, 0.75, 0, 0xf2efe6);
  const arm = new THREE.PlaneGeometry(0.95, 0.3);
  for (const { from, to, permille } of data.grades ?? []) {
    for (const [s, value] of [[from + 12, permille], [to - 12, 0]]) {
      const mesh = new THREE.Mesh(arm, kit.bright(new THREE.MeshBasicMaterial({ map: gradeSign(value) }), 0.85, 0.6));
      mesh.applyMatrix4(layout.place(s, -3.4, 0.75).multiply(new THREE.Matrix4().makeRotationZ(-Math.sign(value) * 0.3)));
      layout.addMesh(mesh, s);
      layout.add(post, kit.props, s, layout.place(s + 0.08, -2.95, -0.5));
    }
  }
}

export function buildSignals(site: Site) {
  const { layout, kit, data } = site;
  const body = merge([
    tube(0.08, 4.6, 0, 1.7, 0.02, 0x7b8086, 9),
    block(0.52, 1.5, 0.14, 0, 4.1, 0, 0x101214),
    ...[0.46, 0, -0.46].map((y) => paint(new THREE.CylinderGeometry(0.17, 0.17, 0.26, 12, 1, true, Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 4.1 + y, 0.2), 0x0b0c0d)),
  ]);
  const lens = new THREE.CircleGeometry(0.13, 16);
  const halo = new THREE.PlaneGeometry(1.8, 1.8);
  const aspects: Aspect[] = ["green", "yellow", "red"];
  const colors: Record<Aspect, number> = { green: 0x2dff9a, yellow: 0xffb21e, red: 0xff2414 };
  const lamps = data.signals.map((s) => {
    layout.add(body, kit.props, s, layout.place(s, -2.95, 0));
    return aspects.map((aspect, i) => {
      const y = 4.56 - i * 0.46;
      const lamp = new THREE.Mesh(lens, new THREE.MeshBasicMaterial({ color: 0x101010, fog: false }));
      lamp.applyMatrix4(layout.place(s - 0.09, -2.95, y));
      const glow = new THREE.Mesh(halo, lightFog(new THREE.MeshBasicMaterial({ map: kit.glow, color: colors[aspect] })));
      glow.applyMatrix4(layout.place(s - 0.4, -2.95, y));
      layout.addMesh(lamp, s);
      layout.addMesh(glow, s);
      return { lamp, glow, aspect };
    });
  });
  return (aspectOf: (signal: number) => Aspect) => {
    lamps.forEach((set, i) => {
      const current = aspectOf(i);
      for (const { lamp, glow, aspect } of set) {
        const on = aspect === current;
        glow.visible = on;
        lamp.material.color.setHex(on ? colors[aspect] : 0x101010);
        if (on) lamp.material.color.multiplyScalar(2.5);
      }
    });
  };
}

const carColors = [0xe9eaec, 0x1d2024, 0x8c9298, 0x27477a, 0xa32b26, 0xd8d2c4].map((c) => new THREE.Color(c));
let vehicle: (ReturnType<typeof carGeometry> & { paint: THREE.Material; lights: THREE.Material }) | undefined;

/** Road vehicle shapes and materials, shared by traffic and crossings. */
export function getVehicle(site: Site) {
  return (vehicle ??= {
    ...carGeometry(),
    paint: cityMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35 }),
    lights: site.kit.bright(new THREE.MeshBasicMaterial({ vertexColors: true }), 0.7, 3),
  });
}

export const vehicleColor = (site: Site) => site.pick(carColors);

export function buildCrossings(site: Site) {
  const { layout, kit, data, other } = site;
  const car = getVehicle(site);
  const lampMaterials = [0, 1].map(() => new THREE.MeshBasicMaterial({ color: 0x3a0d0a }));
  const lampSphere = new THREE.SphereGeometry(0.17, 12, 10);
  const barrier = merge(Array.from({ length: 9 }, (_, i) => block(0.09, 0.11, 0.8, 0, 0, 3.2 - i * 0.8, i % 2 ? 0x15171a : 0xf2bf22)));
  const post = merge([
    ...Array.from({ length: 7 }, (_, i) => tube(0.075, 0.5, 0, 0.25 + i * 0.5, 0, i % 2 ? 0x15171a : 0xf2bf22, 9)),
    paint(new THREE.BoxGeometry(1.3, 0.17, 0.05).rotateZ(0.6).translate(0, 3.25, 0), 0xf2bf22),
    paint(new THREE.BoxGeometry(1.3, 0.17, 0.05).rotateZ(-0.6).translate(0, 3.25, 0.02), 0xf2bf22),
    block(0.95, 0.12, 0.12, 0, 2.5, 0, 0x15171a),
    block(0.5, 0.75, 0.5, 0, 0.35, 0.7, 0xb9bbb8),
  ]);
  for (const c of data.crossings) {
    // On the coast the road ends at the sea wall
    const through = other > 0 || site.route.sceneryAt(c) === "city";
    const width = through ? 180 : 96;
    const road = new THREE.Mesh(new THREE.BoxGeometry(width, 0.56, 8), kit.asphalt);
    road.applyMatrix4(layout.place(c, through ? other / 2 : 5 - width / 2, -0.3));
    road.receiveShadow = true;
    layout.addMesh(road, c);
    const edge = other ? 6.6 : 5;
    for (const [x, outward] of [[-edge, -1], [through ? other + edge : 4.3, 1]]) {
      layout.add(barrier, kit.props, c, layout.place(c, x, 0.85));
      for (const d of [-4.5, 4.5]) {
        layout.add(post, kit.props, c, layout.place(c + d, x, -0.1));
        lampMaterials.forEach((material, i) => {
          const mesh = new THREE.Mesh(lampSphere, material);
          mesh.applyMatrix4(layout.place(c + d - 0.12, x + (i ? 0.38 : -0.38), 2.4));
          layout.addMesh(mesh, c);
        });
      }
      if (!through && outward > 0) continue;
      const waiting = layout.place(c + outward * 1.9, x + outward * (other ? 10.5 : 5), -0.02, outward * Math.PI / 2);
      layout.add(car.body, car.paint, c, waiting, vehicleColor(site));
      layout.add(car.trim, car.paint, c, waiting);
      layout.add(car.lamps, car.lights, c, waiting);
    }
  }
  return (time: number, trainPosition: number) => {
    const active = data.crossings.some((c) => trainPosition > c - 320 && trainPosition < c + 70);
    const phase = Math.floor(time * 2) % 2;
    lampMaterials.forEach((m, i) => (active && phase === i ? m.color.setRGB(4, 0.25, 0.12) : m.color.setHex(0x3a0d0a)));
  };
}

/** Signs, cones and a work crew that can be set up anywhere along the line. */
export function buildWorks(site: Site) {
  const { layout, kit, route } = site;
  const group = new THREE.Group();
  group.visible = false;
  layout.root.add(group);
  const plates = [
    new THREE.Mesh(kit.plate, new THREE.MeshBasicMaterial({ map: warningSign("工事", "徐行 35") })),
    new THREE.Mesh(kit.plate, new THREE.MeshBasicMaterial({ map: warningSign("解除", "終わり") })),
  ];
  const beacon = new THREE.MeshBasicMaterial({ color: 0xff9a20 });
  const beacons = Array.from({ length: 5 }, () => new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), beacon));
  const cones = new THREE.InstancedMesh(merge([
    paint(new THREE.ConeGeometry(0.17, 0.7, 12).translate(0, 0.4, 0), 0xf2551c),
    paint(new THREE.CylinderGeometry(0.09, 0.12, 0.14, 12).translate(0, 0.42, 0), 0xf5f5f0), block(0.42, 0.05, 0.42, 0, 0.03, 0, 0x2a2c30),
  ]), kit.props, 22);
  cones.frustumCulled = false;
  group.add(...plates, ...beacons, cones);
  const crew = new Crowd(site, 5, { coats: [new THREE.Color(0xff7a1a), new THREE.Color(0xc8e02a)] });
  site.updates.push((_, time) => {
    if (group.visible) beacon.color.setRGB(1, 0.5, 0.1).multiplyScalar(time % 1 < 0.5 ? 3.2 : 0.3);
  });

  return (zone?: Span) => {
    group.visible = zone !== undefined;
    for (let i = 0; i < 5; i++) crew.hide(i);
    if (zone) {
      const beside = (s: number) => (route.onBridge(s, 2) || route.inTunnel(s, 2) ? -2.45 : -3.9);
      const stand = (mesh: THREE.Object3D, s: number, x: number, y: number, scale = 1) => {
        layout.place(s, x, y, 0, size(scale, scale, scale)).decompose(mesh.position, mesh.quaternion, mesh.scale);
      };
      stand(plates[0], zone.from, -2.5, 2.4, 1.35);
      stand(plates[1], zone.to, -2.5, 2.4, 1.35);
      const length = zone.to - zone.from;
      beacons.forEach((b, i) => stand(b, zone.from + 8 + (i / 4) * (length - 16), beside(zone.from + (i / 4) * length), 0.62));
      for (let i = 0; i < cones.count; i++) {
        const s = zone.from + 4 + (i / (cones.count - 1)) * (length - 8);
        cones.setMatrixAt(i, layout.place(s, beside(s) + 0.45, -0.42));
      }
      cones.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < 5; i++) {
        const s = zone.from + length * 0.4 + i * 4.3;
        crew.place(i, s, beside(s) - 0.4, -0.5, [-1.2, -2, 0.4, -1.5, 2.6][i], 1);
      }
    }
    crew.commit();
  };
}

interface StationLook {
  shape: "flat" | "gable" | "arch" | "butterfly";
  roof: number;
  /** Second colour of the pattern on the roof. */
  trim?: number;
  pattern?: "tiles" | "stripes" | "thatch" | "glass";
  /** Post, then its foot. */
  posts: [number, number];
  wall?: number;
}

/** Each district has a station to match. */
const STATION_LOOKS: Record<Place, StationLook> = {
  neon: { shape: "butterfly", roof: 0x3b4152, posts: [0x2c3140, 0xff3d9a] },
  canal: { shape: "gable", roof: 0x4a5159, trim: 0x343a41, pattern: "tiles", posts: [0x6b4630, 0x4a3022] },
  tower: { shape: "arch", roof: 0x9fc4d6, trim: 0xe4edf0, pattern: "glass", posts: [0xe8ecee, 0x3f7fa6] },
  blossom: { shape: "gable", roof: 0x7a5148, trim: 0x63403a, pattern: "tiles", posts: [0xf3e9e2, 0xd98aa2] },
  estate: { shape: "butterfly", roof: 0xc9cbc4, posts: [0xd8d9d3, 0x4a8f6a] },
  brick: { shape: "gable", roof: 0x5f9486, trim: 0x4f8175, pattern: "tiles", posts: [0x2f4a44, 0x8f3f2c], wall: 0xb0654c },
  park: { shape: "arch", roof: 0xf4efe4, trim: 0xe2574a, pattern: "stripes", posts: [0xf4efe4, 0x3f9fc4] },
  skyline: { shape: "arch", roof: 0xc4d3dc, trim: 0x8ea3b0, pattern: "glass", posts: [0xc9d0d5, 0x5b666e] },
  hillside: { shape: "gable", roof: 0x4f7a5c, trim: 0x416a4d, pattern: "tiles", posts: [0xf2ead6, 0x3f6a4e] },
  resort: { shape: "flat", roof: 0xf6f8f5, trim: 0x35b0b8, pattern: "stripes", posts: [0xf6f8f5, 0x35b0b8] },
  harbour: { shape: "gable", roof: 0x3f7ab0, trim: 0x35699a, pattern: "tiles", posts: [0xd9dcd8, 0x2f5f8c] },
  pines: { shape: "gable", roof: 0x7c6f5e, trim: 0x675b4c, pattern: "tiles", posts: [0x7a5c42, 0xc2412c] },
  flowers: { shape: "gable", roof: 0xc2473a, trim: 0xa83a30, pattern: "tiles", posts: [0xfaf8f2, 0x3f78b8] },
  thatch: { shape: "gable", roof: 0x9a8255, trim: 0x7d683f, pattern: "thatch", posts: [0x5a4230, 0x46331f] },
  maples: { shape: "gable", roof: 0x5a3d2e, trim: 0x452d21, pattern: "tiles", posts: [0x7a4a34, 0xb23a24] },
  spa: { shape: "gable", roof: 0x3e4650, trim: 0x2f363e, pattern: "tiles", posts: [0x5a3a28, 0xb8432f] },
  scramble: { shape: "flat", roof: 0xf2f4f5, trim: 0xe0a53a, pattern: "glass", posts: [0xf2f4f5, 0xe0a53a] },
  castle: { shape: "gable", roof: 0x4d5a63, trim: 0x3d4850, pattern: "tiles", posts: [0xf6f3ea, 0x2f3a44], wall: 0xf3efe4 },
  temple: { shape: "gable", roof: 0x3f4a4c, trim: 0x303a3c, pattern: "tiles", posts: [0xc23f28, 0x7a2418] },
  robot: { shape: "butterfly", roof: 0x2f6fc0, posts: [0xe9edf2, 0xf0c02e] },
  bamboo: { shape: "gable", roof: 0x5f7046, trim: 0x4e5e39, pattern: "thatch", posts: [0x8a9a55, 0x6b7a42] },
};

/** Outlines of the platform roofs, from the edge by the track to the back. */
const ROOF_SHAPES: Record<StationLook["shape"], [number, number][]> = {
  flat: [[2.2, 4.62], [7.5, 4.95]],
  gable: [[1.95, 4.5], [4.85, 5.85], [7.75, 4.5]],
  arch: Array.from({ length: 11 }, (_, i) => [1.95 + i * 0.58, 4.5 + 1.45 * Math.sin((Math.PI * i) / 10)]),
  butterfly: [[1.95, 5.3], [4.85, 4.66], [7.7, 5.5]],
};

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

/** Roof, posts and back wall for the station in one district. */
function createStationLook(site: Site, { shape, roof, trim, pattern, posts: [post, foot], wall }: StationLook) {
  const map = trim === undefined ? undefined : canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = hex(roof);
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = hex(trim);
    if (pattern === "stripes") ctx.fillRect(0, 0, 256, 128);
    if (pattern === "tiles") {
      for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 0, 6, 256);
      for (let y = 0; y < 256; y += 16) ctx.fillRect(0, y, 256, 3);
    }
    if (pattern === "thatch") {
      for (let i = 0; i < 900; i++) {
        ctx.globalAlpha = 0.25 + (i % 5) * 0.12;
        ctx.fillRect((i * 97) % 256, (i * 53) % 256, 26 + (i % 7) * 5, 1.6);
      }
      ctx.globalAlpha = 1;
    }
    if (pattern === "glass") {
      for (let x = 0; x < 256; x += 64) ctx.fillRect(x, 0, 7, 256);
      for (let y = 0; y < 256; y += 64) ctx.fillRect(0, y, 256, 7);
    }
  });
  const canopy = cityMaterial({
    color: map ? 0xffffff : roof, emissive: 0xffe3b8, ...(map && { map, emissiveMap: map }), metalness: pattern === "glass" ? 0.3 : 0.1, roughness: pattern === "glass" ? 0.25 : 0.7, side: THREE.DoubleSide,
  });
  canopy.userData.castShadow = true;
  site.kit.glowing(canopy, 0.01, 0.07);
  const top = ROOF_SHAPES[shape];
  const { concreteMap } = site.kit;
  const back = wall === undefined ? undefined : cityMaterial({ map: concreteMap, emissive: 0xffe3b8, emissiveMap: concreteMap, color: wall, side: THREE.DoubleSide });
  if (back) site.kit.glowing(back, 0.02, 0.1);
  return {
    canopy, wall: back,
    /** Up one side and back down the other, so the roof has some thickness. */
    profile: [...top, ...[...top].reverse().map(([x, y]) => [x, y - 0.12] as [number, number]), top[0]],
    column: merge([
      block(0.2, 3.4, 0.2, 0, 1.7, 0, post), block(4.6, 0.16, 0.14, 0, 3.32, 0, post), block(0.24, 1, 0.24, 0, 0.5, 0, foot),
      ...(shape === "flat" ? [] : [block(0.12, shape === "butterfly" ? 0.3 : 1.3, 0.12, 0, shape === "butterfly" ? 3.5 : 4, 0, post)]),
    ]),
  };
}

const stationLooks = new Map<Place, ReturnType<typeof createStationLook>>();
function lookOf(site: Site, place: Place) {
  if (!stationLooks.has(place)) stationLooks.set(place, createStationLook(site, STATION_LOOKS[place]));
  return stationLooks.get(place)!;
}

function createStationKit(site: Site) {
  const { glowing, bright, wettable, concreteMap } = site.kit;
  const platform = cityMaterial({
    map: grainTexture("#aaa59c", ["#9d988f", "#b7b2a9", "#a5a097"], 7000, 1.6, (ctx) => {
      ctx.fillStyle = "rgba(70,65,58,0.35)";
      for (let i = 0; i < 512; i += 128) {
        ctx.fillRect(i, 0, 2, 512);
        ctx.fillRect(0, i, 512, 2);
      }
    }), emissive: 0xffe3b8, side: THREE.DoubleSide,
  }, 1, 0.12, 0.5);
  platform.emissiveMap = platform.map;
  glowing(platform, 0.02, 0.2);
  wettable(platform, 0.75, 0.42, 0.85);
  const wall = cityMaterial({ map: concreteMap, emissive: 0xffe3b8, emissiveMap: concreteMap, color: 0xe9e4d8, side: THREE.DoubleSide });
  glowing(wall, 0.02, 0.13);
  const tactile = cityMaterial({
    map: grainTexture("#e2b62c", ["#f5cf4e"], 1, 1, (ctx) => {
      ctx.fillStyle = "#f8d765";
      for (let y = 20; y < 512; y += 42) for (let x = 20; x < 512; x += 42) {
        ctx.beginPath();
        ctx.arc(x, y, 13, 0, 7);
        ctx.fill();
      }
    }), emissive: 0x6b5010, side: THREE.DoubleSide,
  }, 1, 0.12, 0.4);
  glowing(tactile, 0.05, 0.7);
  return {
    platform, wall, tactile,
    tubeLight: bright(new THREE.MeshBasicMaterial(), 0.9, 2),
    marker: bright(new THREE.MeshBasicMaterial({ map: stopMarker(3) }), 0.95, 1),
    vending: bright(new THREE.MeshBasicMaterial({ map: vendingMachine() }), 0.7, 0.95),
    vendingGeometry: new THREE.PlaneGeometry(1.05, 1.85),
    bench: merge([
      ...[0, 0.55, 1.1].flatMap((z) => [block(0.45, 0.06, 0.46, 0, 0.44, z, 0x2f6f9f), block(0.06, 0.42, 0.46, -0.22, 0.68, z, 0x2f6f9f)]),
      block(0.08, 0.42, 1.5, 0, 0.21, 0.55, 0x4a4f54),
    ]),
    cats: [0x1c1b1d, 0xc98a4a, 0xe9e4da].map(catGeometry),
  };
}

let stationKit: ReturnType<typeof createStationKit> | undefined;

const markers = new Map<number, THREE.Texture>();
/** Makes the stopping points at every platform match the length of the train. */
export function setStopMarkers(cars: number) {
  if (!stationKit) return;
  if (!markers.has(cars)) markers.set(cars, stopMarker(cars));
  stationKit.marker.map = markers.get(cars)!;
}

export interface Passengers {
  /** Moves waiting passengers towards the doors; progress runs from 0 to 1. */
  setBoarding(station: number, progress: number, doors: number[]): void;
  /** Lets passengers off the train that has just arrived. */
  alight(station: number, doors: number[]): void;
}

export function buildStations(site: Site, destination?: string): Passengers {
  const { layout, kit, data, other, random } = site;
  const parts = (stationKit ??= createStationKit(site));
  const terminus = data.stations[data.stations.length - 1];

  const crowds = data.stations.map((station, index) => {
    const from = station.stop - PLATFORM_BACK;
    const to = station.stop + PLATFORM_FRONT;
    const signMaterial = kit.bright(new THREE.MeshBasicMaterial({ map: stationSign(station.kanji, station.name) }), 0.9, 0.85);
    const boardMaterial = kit.bright(new THREE.MeshBasicMaterial({ map: departureBoard(destination ?? terminus.kanji) }), 1.1, 1.8);
    const look = lookOf(site, site.route.placeAt(station.stop)!);
    const second = other || (data.loop?.station === index ? site.route.secondTrackAt(station.stop) : 0);
    for (const side of second ? [-1, 1] : [-1]) {
      const at = (x: number) => (side < 0 ? -x : second + x);
      const span = (points: [number, number][]) => {
        const mapped = points.map(([x, y]) => [at(x), y] as [number, number]);
        return side < 0 ? mapped.reverse() : mapped;
      };
      layout.ribbon(span([[1.65, -0.6], [1.65, 0.95]]), from, to, parts.wall);
      layout.ribbon(span([[1.6, 0.95], [1.6, 1.1], [7.2, 1.1]]), from, to, parts.platform);
      layout.ribbon(span([[1.62, 1.112], [1.74, 1.112]]), from, to, kit.line);
      layout.ribbon(span([[2.35, 1.114], [2.65, 1.114]]), from, to, parts.tactile, 1);
      // Leave a way round the back wall to the other line's platform
      const shared = data.transfers.some((t) => t.station === index && Math.sign(t.lateral) === side) ? 9 : 0;
      layout.ribbon(span([[7.1, 1.1], [7.1, 2.5]]), from + shared, to - shared, look.wall ?? parts.wall);
      layout.ribbon(span(look.profile), from + 4, to - 4, look.canopy, 2.4);
      for (let s = from + 8; s < to - 4; s += 10) {
        layout.add(look.column, kit.props, s, layout.place(s, at(4.9), 1.1));
        for (const x of [3.2, 6]) layout.add(kit.box, parts.tubeLight, s, layout.place(s + 5, at(x), 4.38, 0, size(0.09, 0.05, 2.6)));
        site.glow(s + 5, at(3.2), 4.3, 0xfff0d0, 0.3);
      }
      const facing = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      for (const s of [from + 14, from + 44, from + 74]) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.05), signMaterial);
        sign.applyMatrix4(layout.place(s, at(7), 2.15, facing));
        layout.addMesh(sign, s);
      }
      for (const s of [from + 24, from + 58]) layout.add(parts.bench, kit.props, s, layout.place(s, at(6.6), 1.1, side < 0 ? 0 : Math.PI));
      for (const d of [0, 1.15]) {
        const s = from + 36 + d;
        layout.add(kit.box, kit.props, s, layout.place(s, at(6.6), 2.03, 0, size(0.75, 1.86, 1.08)));
        layout.add(parts.vendingGeometry, parts.vending, s, layout.place(s, at(6.21), 2.03, facing));
        site.glow(s, at(6), 2.3, 0xdcecff, 0.3);
      }
    }
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.75), boardMaterial);
    board.applyMatrix4(layout.place(from + 22, -4.1, 3.95));
    const hanging = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.83), signMaterial);
    hanging.applyMatrix4(layout.place(from + 46, -4.1, 3.95));
    layout.addMesh(board, from);
    layout.addMesh(hanging, from);

    const marker = new THREE.Mesh(kit.plate, parts.marker);
    marker.applyMatrix4(layout.place(station.stop + 5, -2, 2.7));
    layout.addMesh(marker, station.stop);
    layout.add(kit.post, kit.props, station.stop, layout.place(station.stop + 5.06, -2, 1.1, 0, size(1, 1.7, 1)));
    layout.add(kit.box, kit.props, station.stop, layout.place(station.stop, 0, -0.12, 0, size(1, 0.06, 0.3)), new THREE.Color(0xff8a1f));

    // A member of staff watches the train in, and the station cat has a favourite bench
    const staff = new Crowd(site, 1, { s: station.stop, coats: [new THREE.Color(0x1d2947)] });
    staff.place(0, station.stop + 6.5, -3.4, 1.1, -Math.PI / 2 - 0.5, 1.03);
    staff.settle();
    if (index % 2) layout.add(parts.cats[(index >> 1) % 3], kit.props, from + 58, layout.place(from + 58.6, -6.6, 1.57, 1.4));

    const crowd = new Crowd(site, PEOPLE, { s: station.stop });
    const people = Array.from({ length: PEOPLE }, () => ({
      s: station.stop - 7 - random() * 52,
      x: -3.1 - random() * 2.8,
      door: random(),
      delay: 0.14 + random() * 0.3,
      height: 0.94 + random() * 0.12,
      turn: -Math.PI / 2 + (random() - 0.5) * 1.6,
    }));
    return { stop: station.stop, crowd, people };
  });

  // The same few passengers get off at whichever station the train has reached
  const leaving = new Crowd(site, LEAVING);
  const leavers = Array.from({ length: LEAVING }, () => ({
    s: 0, x: 0, delay: 0, exit: 0, lane: 0, walked: 0, active: false, height: site.between(0.92, 1.06), speed: site.between(1.15, 1.6),
  }));
  site.updates.push((dt) => {
    if (!leavers.some((p) => p.active)) return;
    leavers.forEach((p, i) => {
      if (!p.active) return;
      p.delay -= dt;
      if (p.delay > 0) return;
      const step = p.speed * dt;
      p.walked += step;
      const outward = p.x > p.lane;
      if (outward) p.x -= step;
      // They head for the stairs at the back of the platform
      else p.s -= step;
      if (p.s < p.exit) {
        p.active = false;
        leaving.hide(i);
      } else leaving.place(i, p.s, p.x, 1.1 + stride(p.walked), outward ? Math.PI / 2 : Math.PI, p.height);
    });
    leaving.commit();
  });

  const alight: Passengers["alight"] = (station, doors) => {
    const { stop } = data.stations[station];
    leavers.forEach((p, i) => {
      leaving.hide(i);
      Object.assign(p, {
        active: true, s: stop - doors[i % doors.length] + (random() - 0.5) * 0.7, x: -1.1, delay: 0.5 + random() * 1.8,
        lane: -3.1 - random() * 2.6, exit: stop - PLATFORM_BACK + 1, walked: random() * 5,
      });
    });
    leaving.commit();
  };

  const setBoarding: Passengers["setBoarding"] = (station, progress, doors) => {
    const { stop, crowd, people } = crowds[station];
    people.forEach((person, i) => {
      const t = Math.min(Math.max((progress - person.delay) / 0.55, 0), 1);
      const along = Math.min(t / 0.6, 1);
      const inward = Math.max((t - 0.5) / 0.5, 0);
      const door = stop - (doors[Math.floor(person.door * doors.length)] ?? 0);
      const s = person.s + (door - person.s) * along;
      const x = person.x + (-1.2 - person.x) * inward;
      const scale = t >= 1 ? 0 : person.height;
      const bob = t > 0 && t < 1 ? stride(t * 7) : 0;
      crowd.place(i, s, x, 1.1 + bob, person.turn, scale);
    });
    crowd.commit();
  };
  data.stations.forEach((_, i) => {
    setBoarding(i, 0, []);
    crowds[i].crowd.settle();
  });
  return { setBoarding, alight };
}
