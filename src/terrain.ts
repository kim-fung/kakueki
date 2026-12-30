import * as THREE from "three";
import { size } from "./layout.ts";
import { block, cityMaterial, merge, paint, woodlandGeometry } from "./models.ts";
import { CUTTING, type Site } from "./site.ts";
import { tunnelSign } from "./textures.ts";
import type { Span } from "./track.ts";

export const smooth = (t: number) => {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
};

const RIVER_REACH = 900;
export const WATER_Y = -5;

/** Level ground with a gap cut out for every river. */
export function buildGround(site: Site) {
  const { data, layout, kit } = site;
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let s = 0; s <= data.length; s += 50) {
    const p = site.route.trackAt(s);
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  }
  const margin = 1500;
  const outline = [[x0 - margin, z0 - margin], [x1 + margin, z0 - margin], [x1 + margin, z1 + margin], [x0 - margin, z1 + margin]];
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const { from, to } of data.bridges) {
    const corners = [[from, -1], [to, -1], [to, 1], [from, 1]].map(([s, side]) => site.route.offsetAt(s, side * RIVER_REACH));
    shape.holes.push(new THREE.Path(corners.map((p) => new THREE.Vector2(p.x, -p.z))));
  }
  if (site.canal) {
    const { from, to, lo, hi } = site.canal;
    const corners = [[from, lo], [to, lo], [to, hi], [from, hi]].map(([s, lateral]) => site.route.offsetAt(s, lateral));
    shape.holes.push(new THREE.Path(corners.map((p) => new THREE.Vector2(p.x, -p.z))));
  }
  const geometry = new THREE.ShapeGeometry(shape);
  const { uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 6.7, uv.getY(i) / 6.7);
  const mesh = new THREE.Mesh(geometry.rotateX(-Math.PI / 2), kit.ground);
  mesh.position.y = layout.base - 0.62;
  mesh.userData.ground = true;
  mesh.receiveShadow = true;
  layout.root.add(mesh);
}

export function buildRivers(site: Site) {
  const { data, layout, kit } = site;
  const reach = Array.from({ length: 31 }, (_, i) => (i - 15) * 60);
  const boat = houseboat();
  for (const span of data.bridges) {
    const length = span.to - span.from;
    const centre = (span.from + span.to) / 2;
    const wide = length > 200;
    const shore = wide ? 46 : 18;
    const height = (s: number) => {
      const d = Math.min(s - span.from, span.to - s);
      return -0.62 - 3.4 * smooth((d - 2) / 10) - 3 * smooth((d - shore) / 6);
    };
    layout.surface(span.from, span.from + shore + 10, reach, height, kit.grass, 6, 2);
    layout.surface(span.to - shore - 10, span.to, reach, height, kit.grass, 6, 2);
    addWater(site, centre, 0, length - 4, RIVER_REACH * 2, WATER_Y);

    if (site.deck) archBridge(site, span, 150);
    else if (wide) trussBridge(site, span);
    else girderBridge(site, span);
    archBridge(site, span, -230);
    for (let i = 0; i < (wide ? 4 : 1); i++) {
      const s = centre + (i - 1) * 24 + site.between(-6, 6);
      const x = site.between(26, 110) * (i % 2 ? 1 : -1);
      layout.add(boat, kit.props, s, layout.place(s, x, WATER_Y, Math.PI / 2 + site.between(-0.1, 0.1)));
      for (let d = -6; d <= 6; d += 1.5) {
        for (const side of [-1.75, 1.75]) site.glow(s + side, x + d, WATER_Y + 2.5, 0xff5a2a, 0.3);
      }
    }
  }
}

/** A flat sheet of water centred beside the track. */
export function addWater(site: Site, s: number, lateral: number, along: number, across: number, y: number) {
  const geometry = new THREE.PlaneGeometry(across, along).rotateX(-Math.PI / 2);
  const { uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * across) / 16, (uv.getY(i) * along) / 16);
  const mesh = new THREE.Mesh(geometry, site.kit.water);
  mesh.applyMatrix4(site.layout.place(s, lateral, y));
  mesh.userData.ground = true;
  mesh.receiveShadow = true;
  site.layout.root.add(mesh);
  return mesh;
}

/** Pleasure boat with a tiled cabin and rows of lanterns. */
function houseboat() {
  const hull = new THREE.Shape([[-8.6, 1.2], [-7, 0], [7, 0], [8.6, 1.2]].map(([x, y]) => new THREE.Vector2(x, y)));
  return merge([
    paint(new THREE.ExtrudeGeometry(hull, { depth: 3.4, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-1.7, -0.3, 0), 0x3a2a22),
    block(3, 1.5, 12.4, 0, 1.6, 0, 0xe8d3a4),
    block(3.6, 0.2, 13.4, 0, 2.7, 0, 0x33393f),
    block(2.2, 0.35, 12.8, 0, 2.95, 0, 0x3d444b),
    ...Array.from({ length: 9 }, (_, i) => [-1.75, 1.75].map((x) => block(0.3, 0.42, 0.3, x, 2.35, (i - 4) * 1.5, 0xe0402a))).flat(),
    ...Array.from({ length: 7 }, (_, i) => [-1.52, 1.52].map((x) => block(0.05, 0.9, 0.12, x, 1.6, (i - 3) * 2, 0x5a4030))).flat(),
  ]);
}

function deck(site: Site, { from, to }: Span, half: number) {
  const { layout, kit, other } = site;
  const centre = other / 2;
  const dark = kit.props;
  layout.ribbon([[centre - half, -0.72], [centre - half, -0.42], [centre + half, -0.42], [centre + half, -0.72]], from, to, kit.steel);
  for (const side of [-1, 1]) {
    const x = centre + side * (half - 0.35);
    for (let s = from; s < to; s += 3) {
      layout.add(kit.box, kit.lowProps, s, layout.place(s, x, 0.1, 0, size(0.06, 1.1, 0.06)), new THREE.Color(0x9fb4ba));
      for (const y of [0.2, 0.62]) layout.add(kit.box, kit.lowProps, s, layout.place(s + 1.5, x, y, 0, size(0.04, 0.04, 3)), new THREE.Color(0x9fb4ba));
    }
  }
  const length = to - from;
  const spacing = length > 200 ? length / 5 : length / 3;
  for (let s = from + spacing; s < to - 5; s += spacing) {
    layout.add(kit.box, dark, s, layout.place(s, centre, -4.6, 0, size(half * 1.7, 6.6, 2.6)), new THREE.Color(0xb3aea4));
    layout.add(kit.box, dark, s, layout.place(s, centre, -1.4, 0, size(half * 2, 0.9, 3.4)), new THREE.Color(0xa19c92));
  }
  for (const s of [from, to]) layout.add(kit.box, dark, s, layout.place(s, centre, -2.4, 0, size(half * 2.4, 3.6, 5)), new THREE.Color(0xa9a49a));
}

function trussBridge(site: Site, span: Span) {
  const { layout, kit, other } = site;
  const [left, right] = [-3.7, other + 3.7];
  deck(site, span, (right - left) / 2 + 0.5);
  const panels = Math.round((span.to - span.from) / 9);
  const step = (span.to - span.from) / panels;
  const add = (a: [number, number, number], b: [number, number, number], thickness: number) =>
    layout.add(kit.box, kit.steel, a[0], layout.strut(a, b, thickness));
  const [low, high] = [-0.2, 7.1];
  for (const x of [left, right]) {
    for (let i = 0; i < panels; i++) {
      const s = span.from + i * step;
      add([s, x, low], [s + step, x, low], 0.5);
      if (i > 0 && i < panels - 1) add([s, x, high], [s + step, x, high], 0.45);
      const rising = i % 2 === 0;
      add([s, x, rising ? low : high], [s + step, x, rising ? high : low], 0.38);
      if (i > 0) add([s, x, low], [s, x, high], 0.24);
    }
  }
  for (let i = 1; i < panels; i++) {
    const s = span.from + i * step;
    add([s, left, high], [s, right, high], 0.3);
    if (i < panels - 1) {
      add([s, left, high], [s + step, right, high], 0.14);
      add([s, right, high], [s + step, left, high], 0.14);
    }
    add([s, left, high - 1.4], [s, left + 1.4, high], 0.16);
    add([s, right, high - 1.4], [s, right - 1.4, high], 0.16);
  }
}

export function girderBridge(site: Site, span: Span) {
  const { layout, kit, other } = site;
  const [left, right] = [-3.3, other + 3.3];
  deck(site, span, (right - left) / 2 + 0.9);
  for (const x of [left, right]) {
    layout.ribbon([[x - 0.14, -1.4], [x - 0.14, 0.75], [x + 0.14, 0.75], [x + 0.14, -1.4]], span.from, span.to, kit.steel);
    for (let s = span.from; s < span.to; s += 2.4) layout.add(kit.box, kit.steel, s, layout.place(s, x, -0.3, 0, size(0.5, 2, 0.08)));
  }
}

/** A road bridge further along the river, strung with lights. */
function archBridge(site: Site, span: Span, lateral: number) {
  const { layout, kit } = site;
  const spans = span.to - span.from > 200 ? 3 : 1;
  const step = (span.to - span.from) / spans;
  const white = new THREE.Color(1.25, 1.2, 1.15);
  layout.add(kit.box, kit.steel, span.from, layout.strut([span.from, lateral, -0.4], [span.to, lateral, -0.4], 0.9, 11), white);
  for (let i = 0; i < spans; i++) {
    const from = span.from + i * step;
    if (i) layout.add(kit.box, kit.props, from, layout.place(from, lateral, -4, 0, size(12, 7, 3)), new THREE.Color(0xb3aea4));
    for (const x of [lateral - 5, lateral + 5]) {
      const top = (t: number) => 0.2 + Math.sin(Math.PI * t) * step * 0.17;
      for (let k = 0; k < 12; k++) {
        const [a, b] = [k / 12, (k + 1) / 12];
        layout.add(kit.box, kit.steel, from, layout.strut([from + a * step, x, top(a)], [from + b * step, x, top(b)], 0.7), white);
        if (k) layout.add(kit.box, kit.steel, from, layout.strut([from + a * step, x, 0], [from + a * step, x, top(a)], 0.16), white);
        site.glow(from + a * step, x, top(a) + 0.6, k % 2 ? 0xbfe0ff : 0xffe2b0, 0.9);
      }
    }
  }
}

const PORTAL_HALF = 7.6;
const PORTAL_TOP = 10;
const LATERALS = [280, 225, 180, 140, 108, 82, 62, 46, 33, 23, 15, PORTAL_HALF];

export interface HillShape {
  /** Extra height over the middle of the tunnel. */
  crest: number;
  names: string[];
  /** Material for a cliff that drops into the sea on the right of the line. */
  cliff?: THREE.Material;
  /** Index of a tunnel that starts inland, with a hill on both sides, and comes out beside the sea. */
  inland?: number;
}

/** How far before the end of an inland tunnel the sea cliff begins. */
const CLIFF_START = 110;

/** Height of the hill around a tunnel at a distance from the track centre. */
function hillHeight(tunnel: Span, shape: HillShape, inland: boolean) {
  return (s: number, side: number, distance: number): number => {
    const outside = Math.max(tunnel.from - s, s - tunnel.to, 0);
    // The seaward side opens out quickly to show the view
    const near = 1 - smooth(outside / (shape.cliff && side > 0 && !(inland && s < tunnel.from) ? 24 : CUTTING));
    const middle = outside ? 0 : Math.sin((Math.PI * (s - tunnel.from)) / (tunnel.to - tunnel.from)) ** 0.8;
    const bumps = Math.sin(s * 0.031 + distance * 0.02 * side) * Math.cos(distance * 0.043 + side) * 3 * near;
    const rise = near * (PORTAL_TOP + 18 * smooth((distance - PORTAL_HALF) / 60)) + shape.crest * middle;
    const edge = 1 - smooth((distance - 60) / 215);
    const land = (rise + bumps * smooth((distance - PORTAL_HALF) / 20)) * edge - 0.75 * (1 - near * edge);
    if (shape.cliff && side > 0) {
      // Away from the portal the land narrows to the strip beside the sea wall
      const narrow = 1 - smooth((distance - 6 - 30 * near) / (9 + 15 * near));
      const top = rise * (0.75 + 0.25 * near) + bumps * smooth((distance - PORTAL_HALF) / 20) - 0.75 * (1 - near);
      const sea = (top + 9) * narrow - 9;
      return inland ? THREE.MathUtils.lerp(land, sea, smooth((s - tunnel.to + CLIFF_START) / (CLIFF_START - 20))) : sea;
    }
    return land;
  };
}

export function buildTunnels(site: Site, shape: HillShape) {
  const { layout, kit, data, other, random } = site;
  const centre = other / 2;
  const half = other ? 5.2 : 3.3;
  const arch: [number, number][] = [[-half, -0.62], [-half, 3.2]];
  for (let i = 1; i < 12; i++) {
    const angle = Math.PI - (Math.PI * i) / 12;
    arch.push([Math.cos(angle) * half, 3.2 + Math.sin(angle) * 3.5]);
  }
  arch.push([half, 3.2], [half, -0.62]);

  const face = new THREE.Shape([[-PORTAL_HALF - 0.6, -0.7], [PORTAL_HALF + 0.6, -0.7], [PORTAL_HALF + 0.6, PORTAL_TOP + 1], [-PORTAL_HALF - 0.6, PORTAL_TOP + 1]].map(([x, y]) => new THREE.Vector2(x, y)));
  face.holes.push(new THREE.Path(arch.map(([x, y]) => new THREE.Vector2(x, y))));
  const portal = new THREE.ExtrudeGeometry(face, { depth: 1.3, bevelEnabled: false });
  const { uv } = portal.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  const lamp = new THREE.BoxGeometry(0.12, 0.2, 1.1);
  const lampLight = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.3, 1.2), fog: false });
  const woods = [woodlandGeometry(random), woodlandGeometry(random)];
  const coping = paint(new THREE.BoxGeometry(PORTAL_HALF * 2 + 2, 0.5, 1.9), 0xb9b3a7);

  data.tunnels.forEach((tunnel, index) => {
    const inland = shape.inland === index;
    const height = hillHeight(tunnel, shape, inland);
    const at = (s: number, lateral: number) => height(s, Math.sign(lateral - centre), Math.abs(lateral - centre));
    const left = LATERALS.map((d) => centre - d);
    const right = LATERALS.map((d) => centre + d).reverse();
    // A sea cliff changes from woodland to bare rock as it steepens
    const ledge = shape.cliff ? right.findIndex((x) => x - centre > 22) : right.length - 1;
    const [land, rock] = [right.slice(0, ledge + 1), right.slice(ledge)];
    layout.surface(tunnel.from, tunnel.to, [...left, centre - 3, centre + 3, ...land], at, kit.forestFloor);
    const turn = inland ? tunnel.to - CLIFF_START : tunnel.from;
    if (inland) layout.surface(tunnel.from, turn, rock, at, kit.forestFloor);
    if (shape.cliff) layout.surface(turn, tunnel.to, rock, at, shape.cliff);
    for (const [from, to] of [[tunnel.from - CUTTING, tunnel.from], [tunnel.to, tunnel.to + CUTTING]]) {
      layout.surface(from, to, left, at, kit.forestFloor);
      const bare = inland && from < tunnel.from ? undefined : shape.cliff;
      layout.surface(from, to, right, at, bare ?? kit.forestFloor, 6, bare ? 4 : 8);
      for (const x of [centre - PORTAL_HALF, centre + PORTAL_HALF]) {
        layout.wall(from, to, x, -0.7, (s) => Math.max(at(s, x), -0.6) + 0.35, kit.concrete);
      }
      layout.ribbon([[centre - PORTAL_HALF, -0.6], [-3.1, -0.6]], from, to, kit.grass);
      layout.ribbon([[other + 3.1, -0.6], [centre + PORTAL_HALF, -0.6]], from, to, kit.grass);
    }

    layout.ribbon(arch.map(([x, y]) => [x + centre, y]), tunnel.from, tunnel.to, kit.lining);
    layout.ribbon([[centre - half, -0.6], [centre + half, -0.6]], tunnel.from, tunnel.to, kit.lining);
    for (const y of [1.5, 1.75, 2]) {
      layout.ribbon([[centre - half + 0.06, y], [centre - half + 0.06, y + 0.1]], tunnel.from, tunnel.to, kit.railSide);
    }
    for (let s = tunnel.from + 20; s < tunnel.to - 5; s += 20) {
      for (const side of [-1, 1]) layout.add(lamp, lampLight, s, layout.place(s, centre + side * (half - 0.08), 3.4));
    }
    for (const s of [tunnel.from, tunnel.to + 1.3]) {
      const mesh = new THREE.Mesh(portal, kit.concrete);
      mesh.applyMatrix4(layout.place(s, centre, 0));
      mesh.castShadow = mesh.receiveShadow = true;
      layout.addMesh(mesh, s);
      layout.add(coping, kit.props, s, layout.place(s - 0.65, centre, PORTAL_TOP + 1.2));
    }
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), cityMaterial({ map: tunnelSign(shape.names[index]) }));
    plate.applyMatrix4(layout.place(tunnel.from - 0.03, centre, 8.5));
    // The portal is 1.3 m deep and faces the driver
    plate.position.add(layout.point([tunnel.from - 1.33, centre, 0]).sub(layout.point([tunnel.from - 0.03, centre, 0])));
    layout.addMesh(plate, tunnel.from);

    const shades = [0xffffff, 0xd6dcc0, 0xc2cfae, 0xe6d9b4].map((c) => new THREE.Color(c));
    for (let i = 0; i < (tunnel.to - tunnel.from + CUTTING * 2) * 2.4; i++) {
      const s = site.between(tunnel.from - CUTTING + 4, tunnel.to + CUTTING - 4);
      const outside = s < tunnel.from || s > tunnel.to;
      const side = random() < 0.5 ? -1 : 1;
      const distance = (outside ? PORTAL_HALF + 3 : 0) + random() ** 1.7 * (shape.cliff && side > 0 && !(inland && s < tunnel.to - 40) ? 34 : 215);
      const y = height(s, side, distance);
      if (y < 0.4) continue;
      const scale = site.between(1.9, 3.7);
      layout.add(site.pick(woods), kit.foliage[random() < 0.05 ? 1 : 2], s, layout.place(s, centre + side * distance, y + scale * 0.55, random() * 6, size(scale, scale * site.between(0.9, 1.3), scale)), site.pick(shades));
    }
  });
}
