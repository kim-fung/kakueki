import * as THREE from "three";
import type { Aspect } from "./sim.ts";
import type { Site } from "./site.ts";
import { size } from "./layout.ts";
import { gradeSign, speedSign, warningSign } from "./textures.ts";
import { PLATFORM_BACK, PLATFORM_FRONT, type Span } from "./track.ts";
import { block, carGeometry, cityMaterial, lightFog, merge, paint, tube } from "./models.ts";
import { Crowd } from "./people.ts";

/** Track bed, rails, overhead line and trackside walls. */
export function buildTrack(site: Site) {
  const { layout, kit, data, route, other } = site;
  const end = data.length;
  const { loop } = data;
  const shift = (s: number) => route.secondTrackAt(s);

  for (const { from, to } of site.except(site.deck ? data.open ?? [] : data.bridges)) {
    layout.ribbon((s) => {
      const second = other && shift(s);
      return [[site.edge(s, -1, 3.2, 2.75), -0.62], [-2.1, -0.24], [second + 2.1, -0.24], [other ? site.edge(s, 1, 3.2, site.deck ? 2.75 : 2.3) : 3.2, -0.62]];
    }, from, to, kit.ballast, 2.2);
  }
  const rails = (from: number, to: number, offset?: (s: number) => number) => {
    for (const x of [-0.55, 0.55]) {
      layout.ribbon([[x - 0.07, -0.18], [x - 0.02, -0.14], [x - 0.036, -0.02], [x - 0.036, 0]], from, to, kit.railSide, 4, offset);
      layout.ribbon([[x + 0.036, 0], [x + 0.036, -0.02], [x + 0.02, -0.14], [x + 0.07, -0.18]], from, to, kit.railSide, 4, offset);
      layout.ribbon([[x - 0.036, 0.001], [x + 0.036, 0.001]], from, to, kit.railTop, 4, offset);
    }
  };
  rails(0, end);
  if (other) rails(0, end, shift);
  if (loop) {
    layout.ribbon([[-3.2, -0.63], [-2.1, -0.25], [-1, -0.25], [2.1, -0.25], [3.2, -0.63]], loop.from, loop.to, kit.ballast, 2.2, shift);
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
  const leftMast = (s: number) => (site.hasSidePlatforms(s, 4) ? -7.55 : other ? site.edge(s, -1, 4.6, 3.1) : -3.3);
  const rightMast = (s: number) => (site.hasSidePlatforms(s, 4) ? other + 7.55 : other ? site.edge(s, 1, 4.6, site.deck ? 3.1 : 2.45) : route.secondTrackAt(s) + 3);
  const hidden = (s: number) => route.inTunnel(s, 3);
  for (let s = 20; s < end; s += 40) {
    const left = leftMast(s);
    const second = route.secondTrackAt(s);
    const right = other || second > 0 ? rightMast(s) : 1.2;
    const covered = hidden(s);
    if (!covered && (site.deck || !route.onBridge(s, 1))) {
      layout.add(mast, kit.props, s, layout.place(s, left, 0));
      if (other || second > 0) layout.add(mast, kit.props, s, layout.place(s, right, 0));
      layout.add(beam, kit.props, s, layout.place(s, (left + right) / 2, 6.9, 0, size(right - left, 1, 1)));
      if (route.isOpen(s)) layout.add(kit.box, kit.props, s, layout.place(s, (left + right) / 2, -0.72, 0, size(right - left + 0.5, 0.3, 0.3)), new THREE.Color(0x7c838a));
    }
    const tracks = second > 0.5 ? [0, second] : [0];
    for (const x of tracks) {
      const next = x ? route.secondTrackAt(s + 40) : 0;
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
  const rail = new THREE.Color(0xc9ccc6);
  const fencePost = merge([
    block(0.06, 1.1, 0.06, 0, 0.55, 0, 0xc9ccc6),
    ...[0.35, 0.7, 1.05].map((y) => block(0.035, 0.035, 2, 0, y, -1, 0xc9ccc6)),
  ]);
  /** Where the inside of each wall stands. */
  const walls = other ? [(s: number) => site.edge(s, -1, 5.5, 2.75), (s: number) => site.edge(s, 1, 5.5, site.deck ? 2.75 : 1.95)] : [() => -4.2];
  const platforms = data.stations.map((st) => ({ island: st.island, from: st.stop - PLATFORM_BACK - 3, to: st.stop + PLATFORM_FRONT + 3 }));
  const gaps = [
    ...platforms,
    ...data.crossings.map((c) => ({ from: c - 6, to: c + 6 })),
    ...(data.open ?? []),
    ...(site.deck ? [] : data.bridges.map((z) => ({ from: z.from - 1, to: z.to + 1 }))),
    ...data.tunnels.map((z) => ({ from: z.from - site.cutting, to: z.to + site.cutting })),
  ];
  // Taller along the edge of a viaduct
  const top = (s: number) => (site.deck ? 0.55 - 0.5 * route.slimAt(s) : 0.15);
  const strut = (a: [number, number, number], b: [number, number, number]) => layout.add(kit.box, kit.lowProps, a[0], layout.strut(a, b, 0.035), rail);
  // Where a single line runs through the city, there are streets on its right as well
  const open = site.except([...gaps, ...data.scenery.filter((z) => z.kind !== "city")]);
  // They carry on past an island platform
  const beside = platforms.filter((z) => z.island).map(({ from, to }) => ({ from: from + 0.1, to: to - 0.1 }));
  for (const { from, to, wall } of [
    ...[...site.except(gaps), ...beside].flatMap((z) => walls.map((wall) => ({ ...z, wall }))), ...(other ? [] : open.map((z) => ({ ...z, wall: () => 4.2 }))),
  ]) {
    if (site.blocked((from + to) / 2, wall((from + to) / 2), 5)) continue;
    const out = (s: number) => wall(s) + Math.sign(wall(s)) * 0.2;
    layout.ribbon((s) => {
      const [left, right] = [wall(s), out(s)].sort((a, b) => a - b);
      return [[left, -0.62], [left, top(s)], [right, top(s)], [right, -0.62]];
    }, from, to, kit.concrete);
    for (let s = from; s < to - 2; s += 2) {
      const [x, next] = [(wall(s) + out(s)) / 2, (wall(s + 2) + out(s + 2)) / 2];
      const [y, tall] = [site.deck ? top(s) - 0.4 : 0.15, route.slimAt(s) ? 0.92 : 1];
      if (Math.abs(next - x) < 0.02 && !route.slimAt(s)) {
        layout.add(fencePost, kit.lowProps, s, layout.place(s, x, y));
        continue;
      }
      // Rails that follow a wall as it bends, and fewer of them where there is something to see
      layout.add(kit.box, kit.lowProps, s, layout.place(s, x, y + tall * 0.55, 0, size(0.05, tall * 1.1, 0.05)), rail);
      for (const high of route.slimAt(s) > 0.5 ? [0.72, 1.05] : [0.35, 0.7, 1.05]) strut([s, x, y + high * tall], [s + 2, next, y + high * tall]);
    }
  }

}

/** Signs beside the track for speed limits and slopes. */
export function buildSigns(site: Site) {
  const { layout, kit, data } = site;
  buildGradePosts(site);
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
    if (site.route.isOpen(s)) layout.add(kit.box, kit.props, s, layout.place(s, -1.9, -0.62, 0, size(2.4, 0.2, 0.2)), new THREE.Color(0x7b8086));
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
    const active = data.crossings.some((c) => site.near(trainPosition, { from: c, to: c }, 320, 70));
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
  const crew = new Crowd(site, 5, { coats: [new THREE.Color(0xff7a1a), new THREE.Color(0xc8e02a)], role: "uniform" });
  site.updates.push((_, time) => {
    if (group.visible) beacon.color.setRGB(1, 0.5, 0.1).multiplyScalar(time % 1 < 0.5 ? 3.2 : 0.3);
  });

  return (zone?: Span) => {
    group.visible = zone !== undefined;
    for (let i = 0; i < 5; i++) crew.hide(i);
    if (zone) {
      const beside = (s: number) => (route.onBridge(s, 2) || route.inTunnel(s, 2) || route.slimAt(s) ? -2.25 : -3.9);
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
