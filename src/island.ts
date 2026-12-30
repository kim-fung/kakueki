import * as THREE from "three";
import { size } from "./layout.ts";
import { block, merge } from "./models.ts";
import { seeded } from "./service.ts";
import type { Site } from "./site.ts";
import type { StationKit, StationStyle } from "./stations.ts";
import { platformWayOut } from "./textures.ts";
import { PLATFORM_BACK, PLATFORM_FRONT, type Station } from "./track.ts";

/** Metres behind the stopping point where the stairs begin. */
export const STAIRS = 116;
const GLASS = 0x9fb8c0;

interface Setting {
  station: Station;
  /** Lateral position of the second track. */
  second: number;
  /** Where the roof begins and ends. */
  roof: [from: number, to: number];
  busy: boolean;
  parts: StationKit;
  look: StationStyle;
  sign: THREE.Material;
}

let stairs: { shelter: THREE.BufferGeometry; wayOut: THREE.Material; plate: THREE.BufferGeometry } | undefined;

/** One wide platform between the tracks, with everything on it back to back along the middle. */
export function buildIsland(site: Site, { station: { stop }, second, roof: [roofFrom, roofTo], busy, parts, look, sign }: Setting) {
  const { layout, kit } = site;
  const [from, to] = [stop - PLATFORM_BACK, stop + PLATFORM_FRONT];
  const middle = second / 2;
  const chance = seeded(stop + 7);
  const tint = (color: number) => new THREE.Color(color);
  const flat = (a: number, b: number, y: number): [number, number][] => [[a, y], [b, y]];

  layout.ribbon([[1.6, 0.95], [1.6, 1.1], [second - 1.6, 1.1], [second - 1.6, 0.95]], from, to, parts.platform);
  for (const s of [from, to]) layout.add(kit.box, kit.props, s, layout.place(s, middle, 0.2, 0, size(second - 3.3, 1.7, 0.16)), tint(0xb5b1a8));
  for (const at of [(x: number) => x, (x: number) => second - x]) {
    const span = (points: [number, number][]) => points.map(([x, y]) => [at(x), y] as [number, number]).sort(([a], [b]) => a - b);
    layout.ribbon([[at(1.65), -0.6], [at(1.65), 0.95]], from, to, parts.wall);
    layout.ribbon(span(flat(1.62, 1.74, 1.112)), from, to, kit.line);
    layout.ribbon(span(flat(2.35, 2.65, 1.114)), from, to, parts.tactile, 1);
  }

  // The same roof as at other stations, made to fit the narrower platform
  const narrow = (second - 3.9) / 5.8;
  layout.ribbon(look.profile.map(([x, y]) => [1.95 + (x - 1.95) * narrow, y]), roofFrom, roofTo, look.canopy, 2.4);
  for (let s = roofFrom + 4; s < roofTo; s += 10) {
    if (s > stop - STAIRS + 1) layout.add(look.column, kit.props, s, layout.place(s, middle, 1.1, 0, size(narrow, 1, 1)));
    for (const x of [middle - 1.5, middle + 1.5]) {
      layout.add(kit.box, parts.tubeLight, s, layout.place(s + 5, x, 4.38, 0, size(0.09, 0.05, 2.6)));
      site.glow(s + 5, x, 4.3, 0xfff0d0, 0.3);
    }
  }
  for (let s = stop - STAIRS + 8, i = 0; s < roofFrom - 4; s += 16, i++) {
    const turn = i % 2 ? Math.PI : 0;
    layout.add(kit.lampPost, kit.props, s, layout.place(s, middle, 1.1, turn, size(0.8, 0.62, 0.8)));
    layout.add(kit.lampHead, kit.lampLight, s, layout.place(s, middle + (i % 2 ? -1.52 : 1.52), 1.1 + 6.27 * 0.62, turn));
    site.glow(s, middle, 4.9, 0xffe6bd, 0.6);
  }
  for (const s of [from + 0.1, to - 0.1]) {
    for (const y of [0.55, 1.05]) layout.add(kit.box, kit.props, s, layout.place(s, middle, 1.1 + y, 0, size(second - 4.6, 0.05, 0.05)), tint(0xb9bfc4));
    for (const x of [2.4, middle, second - 2.4]) layout.add(kit.box, kit.props, s, layout.place(s, x, 1.63, 0, size(0.06, 1.06, 0.06)), tint(0xb9bfc4));
  }

  /** Runs something for each side of the middle line, with the way it faces. */
  const both = (run: (side: number, facing: number, turned: number) => void) => {
    for (const side of [-1, 1]) run(side, (side * Math.PI) / 2, side < 0 ? Math.PI : 0);
  };
  for (const s of [stop - 83, stop - 61, stop - 31, stop - 1]) {
    layout.add(kit.box, kit.props, s, layout.place(s, middle, 2.15, 0, size(0.09, 1.13, 2.9)), tint(0x4a5056));
    for (const d of [-1.2, 1.2]) layout.add(kit.box, kit.props, s, layout.place(s + d, middle, 1.5, 0, size(0.07, 0.8, 0.07)), tint(0x4a5056));
    both((side, facing) => layout.add(parts.sign, sign, s, layout.place(s, middle + side * 0.06, 2.15, facing)));
  }
  for (const s of [stop - 92, stop - 42, stop - 12]) both((side, _, turned) => {
    layout.add(parts.bench, kit.props, s, layout.place(side < 0 ? s - 1.1 : s, middle + side * 0.3, 1.1, turned));
    for (const d of [0, 0.55, 1.1]) if (chance() < (busy ? 0.5 : 0.3)) {
      layout.add(parts.sitters[Math.floor(chance() * parts.sitters.length)], kit.props, s, layout.place(s - d, middle + side * 0.32, 1.13, (-side * Math.PI) / 2));
    }
  });
  for (const near of busy ? [stop - 90.6, stop - 40.6] : [stop - 40.6]) both((side, facing) => {
    const s = near + (side < 0 ? 0 : 1.15);
    layout.add(kit.box, kit.props, s, layout.place(s, middle, 2.03, 0, size(0.75, 1.86, 1.08)));
    layout.add(parts.vendingGeometry, parts.vending, s, layout.place(s, middle + side * 0.39, 2.03, facing));
    site.glow(s, middle + side * 0.6, 2.3, 0xdcecff, 0.3);
  });
  layout.add(parts.bins, kit.props, stop - 33, layout.place(stop - 33.4, middle, 1.1, Math.PI));
  if (busy) {
    const s = stop - 72;
    layout.add(parts.kiosk, kit.props, s, layout.place(s, middle + 0.6, 1.1, Math.PI));
    layout.add(kit.box, kit.lit, s, layout.place(s, middle + 0.08, 3.18, 0, size(0.06, 0.34, 3.5)), tint(0xffe2a8));
    site.glow(s, middle - 0.8, 2.9, 0xfff0d0, 0.6);
  }

  // Stairs down to the street, under a glass shelter
  stairs ??= {
    shelter: merge([
      block(2.1, 0.012, 5.6, 0, 0.02, 0, 0x14171a), ...[0, 1, 2, 3].map((i) => block(2.1, 0.014, 0.34, 0, 0.024, 2.7 - i * 0.6, [0x8d8f8e, 0x6b6e6f, 0x484b4d, 0x2c2f31][i])),
      ...[-1.15, 1.15].flatMap((x) => [
        block(0.12, 1, 6, x, 0.5, 0, 0xd5d8d6), block(0.04, 1.2, 5.8, x, 1.62, 0, GLASS), block(0.08, 0.06, 6, x, 1.03, 0, 0x5b666e), ...[-2.9, 0, 2.9].map((z) => block(0.1, 2.5, 0.1, x, 1.25, z, 0x5b666e)),
      ]),
      block(2.42, 1, 0.12, 0, 0.5, -2.95, 0xd5d8d6), block(2.3, 1.4, 0.05, 0, 1.75, -2.95, GLASS), block(2.7, 0.12, 6.5, 0, 2.56, 0, 0x5b666e),
    ]),
    wayOut: kit.bright(new THREE.MeshBasicMaterial({ map: platformWayOut() }), 0.95, 1.2),
    plate: new THREE.PlaneGeometry(2.2, 0.42),
  };
  // Its opening faces those walking back along the platform
  const at = stop - STAIRS - 3;
  layout.add(stairs.shelter, kit.props, at, layout.place(at, middle, 1.1, Math.PI));
  layout.add(stairs.plate, stairs.wayOut, at, layout.place(at + 3.3, middle, 3.38, Math.PI));
  layout.add(kit.box, kit.props, at, layout.place(at + 3.24, middle, 3.38, 0, size(2.3, 0.5, 0.06)), tint(0x2c3338));
  site.glow(at, middle, 3.3, 0xffe9a8, 0.5);

  // Name boards across the near track, for those looking out from the platform
  if (!site.deck) for (const s of [stop - 100, stop - 50]) {
    layout.add(kit.box, kit.props, s, layout.place(s, -3.66, 1.75, 0, size(0.08, 1.13, 2.9)), tint(0x4a5056));
    for (const d of [-1.2, 1.2]) layout.add(kit.box, kit.props, s, layout.place(s + d, -3.66, 0.5, 0, size(0.09, 2.2, 0.09)), tint(0x4a5056));
    layout.add(parts.sign, sign, s, layout.place(s, -3.6, 1.75, Math.PI / 2));
  }
}
