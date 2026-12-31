import * as THREE from "three";
import { buildViaduct } from "./elevated.ts";
import { FLEET, LONGEST_TRAIN } from "./fleet.ts";
import { size } from "./layout.ts";
import { LINE_CODES, LINE_COLORS } from "./map.ts";
import { buildTrack } from "./railway.ts";
import { Site } from "./site.ts";
import { buildPassengers, buildStations } from "./stations.ts";
import { concourseFront, transferSign } from "./textures.ts";
import { PLATFORM_BACK, PLATFORM_FRONT, ROUTES, Route, otherEnd, plainLine, type Transfer } from "./track.ts";
import { Train } from "./train.ts";

/** How far the short piece of the other line runs past its platform. */
const REACH = 620;
/** The same for a line that crosses straight over or under this one. */
const ACROSS = 420;
const BEND = 230;
/** The bend behind the platform is tighter, to turn away before the last river or road. */
const BEND_BEHIND = 170;
/** How far from this line another one goes under the hills. */
const HILL_EDGE = 78;

/** Builds the platforms of another line beside this one, with its tracks leading away and its own trains calling. */
export function buildInterchange(site: Site, transfer: Transfer) {
  const { layout, data } = site;
  const line = ROUTES[transfer.line].data;
  const main = data.stations[transfer.station];
  const side = Math.sign(transfer.lateral);
  const { setting } = transfer;
  // A line that begins here has only a little track behind the platform
  const across = setting === "across";
  const reach = across ? ACROSS : REACH;
  const stop = setting === "hills" ? line.stations[0].stop : reach;
  const length = stop + reach;
  const angle = (side * Math.PI) / 2;
  const plan = {
    ...plainLine(line, length), stations: [{ ...main, stop }],
    places: [{ from: 0, to: length, kind: site.route.placeAt(main.stop)! }],
    scenery: [{ from: 0, to: length, kind: setting === "city" ? "city" as const : "wild" as const }],
    curves: {
      city: [{ from: stop - PLATFORM_BACK - 6 - BEND_BEHIND, to: stop - PLATFORM_BACK - 6, angle }, { from: stop + 20, to: stop + 20 + BEND, angle }],
      hills: [{ from: stop + 30, to: stop + 30 + BEND, angle }],
      shore: [],
      across: [],
    }[setting],
  };
  const route = new Route(plan);
  if (setting === "hills") {
    const start = route.trackAt(stop);
    let from = stop;
    while (Math.abs(route.trackAt(from).x - start.x) < HILL_EDGE - Math.abs(transfer.lateral)) from++;
    plan.tunnels.push({ from, to: length });
  }
  const beside = new Site(route, 31);
  const { root } = beside.layout;
  // Where the two lines cross, measured along each of them
  const at = across ? main.stop + transfer.at! : main.stop;
  const crossing = across ? stop + otherEnd(data.id, transfer).at! : stop;
  const there = route.trackAt(crossing);
  const here = site.route.offsetAt(at, transfer.lateral);
  root.rotation.y = there.heading - here.heading + (across ? (beside.deck ? 1 : -1) * Math.PI / 2 : 0);
  root.position.set(here.x, site.route.heightAt(main.stop) + beside.deck - site.deck, here.z).sub(new THREE.Vector3(there.x, 0, there.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), root.rotation.y));
  root.updateMatrixWorld(true);
  layout.nest(beside.layout);

  const points: THREE.Vector3[] = [];
  for (let s = 0; s <= length; s += 6) {
    const platform = s > stop - PLATFORM_BACK - 6 && s < stop + PLATFORM_FRONT + 6;
    for (const x of platform ? [-5, 0, line.otherTrack, line.otherTrack + 5] : [0, line.otherTrack]) {
      points.push(beside.layout.point([s, x, 0]).applyMatrix4(root.matrixWorld));
    }
  }
  // Streets carry on below a line overhead, though nothing tall can stand there
  if (beside.deck) for (const side of [-1, 1]) site.reserve(at - 11, at + 11, side < 0 ? -length : site.out(1, 24), side < 0 ? -24 : length);
  else site.obstacles.push(...points);

  buildTrack(beside);
  buildStations(beside);
  buildPassengers(beside, line.stations[line.stations.length - 1].kanji).prepare(FLEET.local.doors, FLEET.local.length);
  for (const { from } of plan.tunnels) buildShed(beside, from);
  if (beside.deck) buildViaduct(beside, [{ from: crossing - site.other - 15.5, to: crossing + 15.5 + site.other }]);
  beside.finish();
  beside.layout.show(stop, length);
  if (!across) joinPlatforms(site, transfer);
  hangSigns(site, transfer);
  if (setting === "city") buildConcourse(site, transfer);

  const directions = line.otherTrack ? [1, -1] : [1];
  const trains = directions.map((direction, i) => {
    const train = new Train(i ? "express" : "local");
    root.add(train.root);
    const start = direction > 0 ? LONGEST_TRAIN : length - LONGEST_TRAIN;
    return { train, direction, start, s: start, speed: 0, wait: i * 24, called: false };
  });
  /** Sets the trains off, or leaves one waiting at the platform where its line begins. */
  const begin = () => trains.forEach((t, i) => Object.assign(t, setting === "hills"
    ? { s: stop, speed: 0, wait: 75, called: true } : { s: t.start, speed: 0, wait: i * 24, called: false }));
  let near = false;
  site.updates.push((dt, time, position) => {
    const gap = Math.abs(position - main.stop);
    root.visible = gap < 1300;
    // The other trains set off as this one approaches, so they meet at the platforms
    if (near !== gap < 720) {
      near = !near;
      if (near) begin();
    }
    if (!root.visible) return;
    for (const update of beside.updates) update(dt, time, stop + gap);
    for (const t of trains) {
      if (near) {
        const left = ((t.direction > 0 ? stop : stop - LONGEST_TRAIN) - t.s) * t.direction;
        if (t.wait > 0) t.wait -= dt;
        else {
          const safe = t.called ? Infinity : Math.max(Math.sqrt(1.3 * Math.max(left, 0)), 0.3);
          t.speed = Math.min(t.speed + 0.7 * dt, 13, safe);
          t.s += t.speed * t.direction * dt;
          if (!t.called && left < 0.2) Object.assign(t, { called: true, speed: 0, wait: 22 });
          if (t.s < LONGEST_TRAIN || t.s > length - LONGEST_TRAIN) Object.assign(t, { s: t.start, speed: 0, wait: 15, called: false });
        }
      }
      const open = t.called && t.wait > 2;
      t.train.setDoors(open, dt);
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

/** Signs under the canopy that point out the other line. */
function hangSigns(site: Site, { station, line }: Transfer) {
  const { kit, data } = site;
  const { stop } = data.stations[station];
  const other = ROUTES[line].data;
  const sign = kit.bright(new THREE.MeshBasicMaterial({ map: transferSign(other.kanji, other.name, LINE_CODES[line], LINE_COLORS[line]) }), 0.9, 0.95);
  const plate = new THREE.PlaneGeometry(3, 0.75);
  // On the way back they hang over the other platform of a double line, and face the other way
  const back = site.turned();
  const there = back.data.stations[back.route.numberOf(station)].stop;
  for (const [{ layout }, spots, x] of [[site, [stop - 40, stop - 8], -4.2], [back, [there - 62, there - 14], site.other ? -4.2 : 4.2]] as const) for (const at of spots) {
    const mesh = new THREE.Mesh(plate, sign);
    mesh.applyMatrix4(layout.place(at, x, 3.95));
    layout.addMesh(mesh, at);
  }
}

/** A concrete shelter that takes the track into the hillside. */
function buildShed({ layout, kit }: Site, from: number) {
  const to = from + 70;
  layout.ribbon([[-3.9, -0.7], [-3.9, 7.4], [3.9, 7.4], [3.9, -0.7]], from, to, kit.concrete);
  layout.ribbon([[-3.2, -0.6], [-3.2, 6.7], [3.2, 6.7], [3.2, -0.6]], from, to, kit.lining);
  const corners = (w: number, h: number) => [[-w, -0.7], [w, -0.7], [w, h], [-w, h]].map(([x, y]) => new THREE.Vector2(x, y));
  const face = new THREE.Shape(corners(4.5, 8.2));
  face.holes.push(new THREE.Path(corners(3.2, 6.7)));
  const front = new THREE.Mesh(new THREE.ExtrudeGeometry(face, { depth: 0.8, bevelEnabled: false }), kit.concrete);
  front.applyMatrix4(layout.place(from, 0, 0));
  layout.addMesh(front, from);
  // Too dark to see any further in
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 7.6), new THREE.MeshBasicMaterial({ color: 0x050607, fog: false }));
  dark.applyMatrix4(layout.place(from + 26, 0, 3.1));
  layout.addMesh(dark, from);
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
}
