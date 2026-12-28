import * as THREE from "three";
import { size } from "./layout.ts";
import { LINE_CODES, LINE_COLORS } from "./map.ts";
import { buildStations, buildTrack } from "./railway.ts";
import { PLATFORM_BACK, PLATFORM_FRONT, Site } from "./site.ts";
import { concourseFront, transferSign } from "./textures.ts";
import { ROUTES, Route, type Transfer } from "./track.ts";
import { Train } from "./train.ts";

/** Where the platform sits along the short piece of the other line. */
const STOP = 620;
const LENGTH = 1240;
const BEND = 230;
const TRAIN_LENGTH = 60;

/**
 * Builds the platforms of another line beside this one, with its tracks curving away at both ends
 * and its own trains calling.
 */
export function buildInterchange(site: Site, transfer: Transfer) {
  const { layout, data } = site;
  const line = ROUTES[transfer.line].data;
  const main = data.stations[transfer.station];
  const side = Math.sign(transfer.lateral);
  const route = new Route({
    ...line, length: LENGTH, stations: [{ ...main, stop: STOP }], transfers: [], limits: [{ from: 0, kmh: 60 }],
    signals: [], crossings: [], tunnels: [], bridges: [], loop: undefined, festival: undefined, coast: undefined,
    scenery: [{ from: 0, to: LENGTH, kind: "city" }],
    curves: [
      { from: STOP - 78 - BEND, to: STOP - 78, angle: (side * Math.PI) / 2 },
      { from: STOP + 20, to: STOP + 20 + BEND, angle: (side * Math.PI) / 2 },
    ],
  });
  const beside = new Site(route, 31);
  const { root } = beside.layout;
  const [here, there] = [site.route.offsetAt(main.stop, transfer.lateral), route.trackAt(STOP)];
  root.rotation.y = there.heading - here.heading;
  root.position.set(here.x, 0, here.z).sub(new THREE.Vector3(there.x, 0, there.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), root.rotation.y));
  root.updateMatrixWorld(true);
  layout.root.add(root);

  const points: THREE.Vector3[] = [];
  for (let s = 0; s <= LENGTH; s += 6) {
    const platform = s > STOP - PLATFORM_BACK - 6 && s < STOP + PLATFORM_FRONT + 6;
    for (const x of platform ? [-5, 0, line.otherTrack, line.otherTrack + 5] : [0, line.otherTrack]) {
      points.push(beside.layout.point([s, x, 0]).applyMatrix4(root.matrixWorld));
    }
  }
  site.obstacles.push(...points);

  buildTrack(beside);
  buildStations(beside, line.stations[line.stations.length - 1].kanji);
  beside.finish();
  beside.layout.show(STOP, LENGTH);
  joinPlatforms(site, transfer);
  buildConcourse(site, transfer);

  const directions = line.otherTrack ? [1, -1] : [1];
  const trains = directions.map((direction, i) => {
    const train = new Train(i ? "express" : "local");
    root.add(train.root);
    const start = direction > 0 ? TRAIN_LENGTH : LENGTH - TRAIN_LENGTH;
    return { train, direction, start, s: start, speed: 0, wait: i * 24, called: false, open: false };
  });
  let near = false;
  site.updates.push((dt, _, position) => {
    const gap = Math.abs(position - main.stop);
    root.visible = gap < 1300;
    // The other trains set off as this one approaches, so they meet at the platforms
    if (near !== gap < 720) {
      near = !near;
      if (near) trains.forEach((t, i) => Object.assign(t, { s: t.start, speed: 0, wait: i * 24, called: false }));
    }
    if (!root.visible) return;
    for (const t of trains) {
      if (near) {
        const left = ((t.direction > 0 ? STOP : STOP - TRAIN_LENGTH) - t.s) * t.direction;
        if (t.wait > 0) t.wait -= dt;
        else {
          const safe = t.called ? Infinity : Math.max(Math.sqrt(1.3 * Math.max(left, 0)), 0.3);
          t.speed = Math.min(t.speed + 0.7 * dt, 13, safe);
          t.s += t.speed * t.direction * dt;
          if (!t.called && left < 0.2) Object.assign(t, { called: true, speed: 0, wait: 22 });
          if (t.s < TRAIN_LENGTH || t.s > LENGTH - TRAIN_LENGTH) Object.assign(t, { s: t.start, speed: 0, wait: 15, called: false });
        }
      }
      const open = t.called && t.wait > 2;
      if (open !== t.open) t.train.setDoors((t.open = open));
      t.train.root.visible = near && t.s !== t.start;
      t.train.update(route, t.s, t.direction > 0 ? 0 : line.otherTrack, t.direction);
    }
  });
}

/** Fills the gap between the two lines so passengers can walk straight across. */
function joinPlatforms({ layout, kit, data }: Site, { station, lateral }: Transfer) {
  const { stop } = data.stations[station];
  const [from, to] = [stop - PLATFORM_BACK, stop + PLATFORM_FRONT];
  // The gap runs from the back of one platform to the edge of the other line's track
  const [a, b] = lateral < 0 ? [lateral + 1.65, -7.15] : [1.65, lateral - 7.15];
  layout.ribbon([[a, -0.6], [a, 1.1], [b, 1.1]], from, to, kit.paving);
  layout.ribbon([[a + 0.02, 1.112], [a + 0.14, 1.112]], from, to, kit.line);
}

/** A glazed hall over the tracks that links every platform. */
function buildConcourse(site: Site, { station, line, lateral }: Transfer) {
  const { layout, kit, data } = site;
  const { stop, kanji, name } = data.stations[station];
  const other = ROUTES[line].data;
  const left = Math.min(-7.6, lateral - 7.6);
  const right = Math.max(data.otherTrack + 7.6, lateral + other.otherTrack + 7.6);
  // Ahead of the platforms, where it can't hide a stopped train from the outside cameras
  const s = stop + 22;
  const [centre, width] = [(left + right) / 2, right - left];
  const tint = (color: number) => new THREE.Color(color);
  layout.add(kit.box, kit.props, s, layout.place(s, centre, 7.2, 0, size(width, 0.4, 11)), tint(0xb9b6ae));
  layout.add(kit.box, kit.props, s, layout.place(s, centre, 8.9, 0, size(width - 0.3, 3, 10.4)), tint(0xd9d6cc));
  layout.add(kit.box, kit.props, s, layout.place(s, centre, 10.55, 0, size(width + 1, 0.35, 12)), tint(0x59636b));
  const face = kit.bright(new THREE.MeshBasicMaterial({
    map: concourseFront(kanji, name, [data, other].map(({ id, kanji }) => ({ kanji, code: LINE_CODES[id], color: LINE_COLORS[id] }))),
  }), 0.8, 1);
  const panel = new THREE.PlaneGeometry(width - 0.4, 2.9);
  for (const [z, turn] of [[-5.24, 0], [5.24, Math.PI]]) {
    const mesh = new THREE.Mesh(panel, face);
    mesh.applyMatrix4(layout.place(s + z, centre, 8.9, turn));
    layout.addMesh(mesh, s);
  }
  for (const x of [left + 0.4, right - 0.4]) {
    for (const z of [-4.6, 4.6]) layout.add(kit.box, kit.props, s, layout.place(s + z, x, 3.3, 0, size(0.5, 7.8, 0.5)), tint(0x8d9196));
  }
  // Stairs come down onto the front end of each platform
  const backs = [-6.2, ...(lateral < 0 ? [lateral - 6.2, data.otherTrack + 6.2] : [lateral - 6.2, lateral + other.otherTrack + 6.2])];
  for (const x of backs) {
    layout.add(kit.box, kit.props, s, layout.strut([s - 5, x, 7.3], [s - 13, x, 1.2], 0.3, 1.5), tint(0x9b9a94));
    for (const d of [-0.75, 0.75]) layout.add(kit.box, kit.props, s, layout.strut([s - 5, x + d, 8.2], [s - 13, x + d, 2.1], 0.9, 0.08), tint(0xc9cdd0));
  }
  for (let x = left + 3; x < right - 2; x += 5) site.glow(s - 5.6, x, 9.2, 0xffe6bd, 0.35);

  const sign = kit.bright(new THREE.MeshBasicMaterial({ map: transferSign(other.kanji, other.name, LINE_CODES[line], LINE_COLORS[line]) }), 0.9, 0.95);
  for (const at of [stop - 40, stop - 8]) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.75), sign);
    mesh.applyMatrix4(layout.place(at, -4.2, 3.95));
    layout.addMesh(mesh, at);
  }
}
