import * as THREE from "three";
import type { Season } from "./service.ts";
import { leafTexture } from "./textures.ts";

/** Leaves that trees wear at different times of the year, painted the first time they are needed. */
const LEAVES = {
  fresh: () => leafTexture(["#86a84a", "#9cbc5c", "#6f9340", "#b2cb78"]),
  lush: () => leafTexture(["#476b2f", "#578039", "#365424", "#6a9147", "#7a9f50"]),
  pale: () => leafTexture(["#f8e2e8", "#fbeef1", "#f0cdd8", "#fff7f8"], { blossom: true }),
  amber: () => leafTexture(["#c8742a", "#d98f38", "#a5551f", "#e2ab4a", "#8f6f30", "#b9632a"]),
  russet: () => leafTexture(["#b3472b", "#c96236", "#8d3420", "#d98a4a", "#a85a2c"]),
  freshWoods: () => leafTexture(["#6f9040", "#87a552", "#587a34", "#9db868", "#b9c98a"]),
  autumnWoods: () => leafTexture(["#a8602a", "#c78b38", "#5f6630", "#93401f", "#d3a344", "#4c5a2c", "#b8702e"]),
  winterWoods: () => leafTexture(["#4b4a34", "#5e5340", "#3a452b", "#6d614c", "#2f3d28"], { sparse: true }),
  bare: () => leafTexture([], { bare: true, twig: "#7a685a" }),
};
export type LeafKind = keyof typeof LEAVES;
const painted = new Map<LeafKind, THREE.Texture>();

function leaves(kind: LeafKind) {
  if (!painted.has(kind)) {
    const map = LEAVES[kind]();
    map.premultiplyAlpha = true;
    painted.set(kind, map);
  }
  return painted.get(kind)!;
}

/** Red, green and blue to multiply a colour by. */
type Tint = [number, number, number];

/** Changes plants and the ground with the time of year. In "mixed", every place keeps the season it is known for. */
export class Seasons {
  now: Season = "mixed";
  private followers: ((season: Season) => void)[] = [];

  /** Calls something now, and again whenever the season changes. */
  follow(change: (season: Season) => void) {
    this.followers.push(change);
    change(this.now);
  }

  set(season: Season) {
    if (season === this.now) return;
    this.now = season;
    for (const change of this.followers) change(season);
  }

  /** Whether something that belongs to certain seasons is out. */
  has(seasons: readonly Season[]) {
    return this.now === "mixed" || seasons.includes(this.now);
  }

  only(material: THREE.Material, seasons: readonly Season[]) {
    this.follow(() => { material.visible = this.has(seasons); });
  }

  tint(material: THREE.MeshStandardMaterial, tints: Partial<Record<Season, Tint>>) {
    const own = material.color.clone();
    this.follow((season) => {
      const [r, g, b] = tints[season] ?? [1, 1, 1];
      material.color.setRGB(own.r * r, own.g * g, own.b * b, THREE.LinearSRGBColorSpace);
    });
  }

  dress(material: THREE.MeshStandardMaterial, kinds: Partial<Record<Season, LeafKind>>) {
    const own = material.map!;
    this.follow((season) => {
      const kind = kinds[season];
      material.map = kind ? leaves(kind) : own;
    });
  }
}
