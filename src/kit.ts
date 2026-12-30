import * as THREE from "three";
import {
  billboard, facadeTextures, glowTexture, grainTexture, leafTexture, rippleTexture, shopTextures, showing, sideBySide,
  streakTexture, verticalSign, type FacadeStyle,
} from "./textures.ts";
import { block, cityMaterial, lightFog, merge, paint, setFrost, tube } from "./models.ts";
import { Seasons } from "./seasons.ts";

/** How the surroundings look, from 0 to 1 for each. */
export interface Conditions {
  /** How much street lamps, windows and signs are lit. */
  night: number;
  wet: number;
  snow: number;
  /** 1 when wet ground mirrors the street, so that fewer painted streaks of light are needed. */
  mirrored: number;
  /** 1 when most people are in bed, so few windows are lit. */
  late: number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function createKit() {
  const changes: ((c: Conditions) => void)[] = [];
  const glowing = (material: THREE.MeshStandardMaterial, day: number, night: number) =>
    changes.push((c) => { material.emissiveIntensity = mix(day, night, c.night); });
  const bright = (material: THREE.MeshBasicMaterial, day: number, night: number) => {
    changes.push((c) => material.color.setScalar(mix(day, night, c.night)));
    return material;
  };
  const wettable = (material: THREE.MeshStandardMaterial, dry: number, wet: number, darken = 0.62) => {
    const color = material.color.clone();
    changes.push((c) => {
      material.roughness = mix(dry, wet, c.wet);
      material.color.copy(color).multiplyScalar(mix(1, darken, c.wet));
    });
    return material;
  };

  const props = cityMaterial({ vertexColors: true });
  /** For small, very numerous parts whose shadows would not be noticed. */
  const lowProps = cityMaterial({ vertexColors: true }, 0.5, 0.7);
  lowProps.userData.castShadow = false;
  const box = paint(new THREE.BoxGeometry(1, 1, 1), 0xffffff);
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const glow = glowTexture();
  const pool = lightFog(new THREE.MeshBasicMaterial({ map: glow }));
  const streak = lightFog(new THREE.MeshBasicMaterial({ map: streakTexture() }));
  const points = lightFog(new THREE.PointsMaterial({ map: glow, size: 4.5, vertexColors: true }));
  changes.push((c) => {
    pool.opacity = 0.2 * c.night;
    pool.visible = c.night > 0.05;
    streak.opacity = mix(0.24, 0.1, c.mirrored) * c.night * c.wet;
    streak.visible = streak.opacity > 0.02;
    points.opacity = mix(0.12, 0.75, c.night);
  });

  // Ground and streets
  const asphaltMap = grainTexture("#58595c", ["#4a4b4e", "#66676a", "#525356", "#707174"], 9000, 1.6, (ctx) => {
    ctx.strokeStyle = "rgba(30,30,32,0.5)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(60, 0);
    ctx.lineTo(90, 200);
    ctx.lineTo(70, 512);
    ctx.stroke();
    ctx.fillStyle = "rgba(45,45,48,0.35)";
    ctx.fillRect(300, 180, 120, 210);
  });
  const asphalt = wettable(cityMaterial({ map: asphaltMap, side: THREE.DoubleSide }, 0.6, 0.55, 1), 0.92, 0.24, 0.45);
  const ground = wettable(cityMaterial({ map: asphaltMap, color: 0xaaa9a6, side: THREE.DoubleSide }, 0.4, 0.9, 0.7), 0.95, 0.35);
  const paving = wettable(cityMaterial({
    map: grainTexture("#a9a49b", ["#9b968d", "#b5b0a7", "#a09b92"], 5000, 2, (ctx) => {
      ctx.fillStyle = "rgba(60,55,50,0.35)";
      for (let i = 0; i < 512; i += 64) {
        ctx.fillRect(i, 0, 2, 512);
        ctx.fillRect(0, i, 512, 2);
      }
    }), side: THREE.DoubleSide,
  }, 0.8, 1, 0.8), 0.9, 0.3);
  const line = cityMaterial({ color: 0xe6e4dc, side: THREE.DoubleSide }, 0.7, 0.4);
  const grass = cityMaterial({ map: grainTexture("#5d6440", ["#4d5735", "#6f7549", "#7a7350", "#46502f"], 9000, 3), side: THREE.DoubleSide }, 0.5);
  const forestFloor = cityMaterial({ map: grainTexture("#4a5733", ["#3b4728", "#5b6a3c", "#6b6a40", "#34401f"], 9000, 5), side: THREE.DoubleSide }, 0.25);
  const ballast = wettable(cityMaterial({
    map: grainTexture("#6b625b", ["#7d736b", "#5a524c", "#8a8078", "#4c4540", "#94887e"], 7000, 7), side: THREE.DoubleSide,
  }, 0.35, 0.75), 0.95, 0.5);
  const railSide = cityMaterial({ color: 0x5d4032, roughness: 0.8, side: THREE.DoubleSide }, 0.3, 0.3);
  const railTop = cityMaterial({ color: 0xd9dcdf, roughness: 0.22, metalness: 1, side: THREE.DoubleSide }, 0.2, 0);
  const concreteMap = grainTexture("#a8a49c", ["#9c9890", "#b3afa7", "#948f87"], 6000, 2.2, (ctx) => {
    ctx.fillStyle = "rgba(50,46,40,0.4)";
    ctx.fillRect(0, 0, 512, 3);
    for (let i = 0; i < 26; i++) {
      const g = ctx.createLinearGradient(0, 0, 0, 260);
      g.addColorStop(0, "rgba(50,45,38,0.16)");
      g.addColorStop(1, "rgba(50,45,38,0)");
      ctx.fillStyle = g;
      ctx.fillRect((i * 97) % 512, 0, 8 + ((i * 13) % 22), 260);
    }
  });
  const concrete = cityMaterial({ map: concreteMap, side: THREE.DoubleSide });
  const lining = cityMaterial({ map: concreteMap, color: 0x9a948a, side: THREE.DoubleSide }, 0, 0);
  const steel = cityMaterial({ color: 0x7fa3ad, roughness: 0.5, metalness: 0.35 }, 0.4, 0.6);

  // Water reflects the sky, and moving ripples break the reflection up
  const ripples = rippleTexture();
  const water = cityMaterial({
    color: 0x1c3a44, roughness: 0.24, metalness: 0.1, normalMap: ripples, normalScale: new THREE.Vector2(0.55, 0.55),
  }, 0.1, 0);

  // Buildings
  const facades = {} as Record<FacadeStyle, THREE.MeshStandardMaterial>;
  (["apartment", "office", "glass", "tile", "old"] as FacadeStyle[]).forEach((style, i) => {
    const t = facadeTextures(style, 40 + i);
    facades[style] = cityMaterial({
      map: t.map, emissiveMap: t.glow, emissive: 0xffffff, roughnessMap: t.rough, metalnessMap: t.rough,
      roughness: 1, metalness: 1, vertexColors: true,
    });
    glowing(facades[style], 0.03, style === "glass" || style === "office" ? 0.6 : 0.85);
    let late: THREE.Texture | undefined;
    changes.push((c) => { facades[style].emissiveMap = c.late ? (late ??= t.late()) : t.glow; });
  });
  const colors = (list: number[]) => list.map((c) => new THREE.Color(c));
  const palettes: Record<FacadeStyle | "house", THREE.Color[]> = {
    apartment: colors([0xd9cdbb, 0xb98f76, 0xe5e0d6, 0xa67c67, 0xc9c3b8]),
    office: colors([0xc8cbcc, 0xa9adb1, 0xd9d6cf, 0x8f959b]),
    glass: colors([0xbfd0d8, 0xcfd4d6, 0xa9bcc6]),
    tile: colors([0x9a6450, 0xc7ae93, 0x8a7468, 0xd8d0c4, 0x74685f]),
    old: colors([0xb7b0a4, 0xc4bba9, 0x9f9c95, 0xcdbfa6]),
    house: colors([0xf0e9dc, 0xe2d3bb, 0xd8dcda, 0xcbb79c, 0xf4f1ea, 0xc3ccc8]),
  };

  const shopMaps = shopTextures();
  const shop = cityMaterial({ map: shopMaps.map, emissiveMap: shopMaps.glow, emissive: 0xffffff, roughness: 0.4, vertexColors: true }, 0.5, 0.5);
  changes.push((c) => { shop.emissiveIntensity = mix(0.12, c.late ? 0.2 : 0.72, c.night); });
  const signDesigns = [
    ["ラーメン", "#c5281c", "#fff4d6", 0xff4a32], ["カラオケ", "#3a1d7d", "#ff9ee0", 0xc05aff],
    ["居酒屋", "#1c1513", "#ffb84a", 0xffa040], ["喫茶店", "#1d5a4a", "#eafff2", 0x4affc0],
    ["本と文具", "#1b4f9c", "#ffffff", 0x4a90ff], ["くすり", "#f4f7f2", "#1f8d4d", 0xd8ffe6],
    ["歯科", "#f7fbff", "#2873b8", 0xcfe6ff], ["焼肉", "#7d1414", "#ffd9a0", 0xff5030],
    ["銭湯", "#1a4c86", "#ffffff", 0x5aa8ff], ["パン", "#f6ead2", "#8a4a1d", 0xffe0a0],
    ["将棋", "#2c2620", "#f0dcb0", 0xffc878], ["花屋", "#e87da0", "#ffffff", 0xff8ab4],
  ] as const;
  const signMap = sideBySide(signDesigns.map(([text, background, color]) => verticalSign(text, background, color)));
  const signShapes = showing(new THREE.BoxGeometry(1.1, 4.4, 0.22), signDesigns.length);
  // Pale signs would wash out at the brightness coloured ones need
  const [paleSign, colouredSign] = [0.75, 1.35].map((night) => bright(new THREE.MeshBasicMaterial({ map: signMap }), 0.75, night));
  const signs = signDesigns.map(([, background, , light], i) => ({
    geometry: signShapes[i], material: background.startsWith("#f") ? paleSign : colouredSign, light: new THREE.Color(light),
  }));
  const boardMaps = [
    billboard("星見ビール", "きょうも、おつかれさま", "#d98b1d", "#8c3d12"),
    billboard("月見温泉", "都心から40分", "#1f6f8b", "#123a5c"),
    billboard("ほしみ銀行", "あしたを、かなえる", "#2a7d56", "#103d3a"),
    billboard("昴カメラ", "一瞬を、星のように", "#4a3b8f", "#1d1846"),
  ];
  const board = bright(new THREE.MeshBasicMaterial({ map: sideBySide(boardMaps) }), 0.8, 1.2);
  const boards = showing(new THREE.PlaneGeometry(9, 4.5), boardMaps.length);

  const leaves = (map: THREE.Texture) => cityMaterial({ map, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.9, vertexColors: true }, 0.9, 0.75);
  const foliage = [
    leafTexture(["#4f6b35", "#5f7d3f", "#3d5529", "#75904d"]),
    leafTexture(["#eeb6c4", "#f6ced7", "#e39bb0", "#fbe3e8"], { blossom: true }),
    leafTexture(["#3f5a2e", "#4c6b36", "#2f4522", "#5d7a40", "#6f8246"]),
  ].map(leaves);
  const bambooLeaves = leaves(leafTexture(["#7d9a45", "#92ad55", "#64823a", "#a9bf68"], { narrow: true, twig: "#8a9a55" }));

  const maple = leaves(leafTexture(["#c4361f", "#d9542a", "#a82a1c", "#e2803a", "#e8a13c"]));
  const ginkgo = leaves(leafTexture(["#e0b832", "#ecca4e", "#c99f28", "#f2d96a"]));

  // Street trees flower in spring and turn amber in autumn, and only evergreens keep their leaves through the winter
  const seasons = new Seasons();
  seasons.dress(foliage[0], { spring: "pale", summer: "lush", autumn: "amber", winter: "bare" });
  seasons.dress(foliage[1], { summer: "lush", autumn: "russet", winter: "bare" });
  seasons.dress(foliage[2], { spring: "freshWoods", autumn: "autumnWoods", winter: "winterWoods" });
  seasons.dress(maple, { spring: "fresh", summer: "lush", winter: "bare" });
  seasons.dress(ginkgo, { spring: "fresh", summer: "lush", winter: "bare" });
  seasons.tint(grass, { spring: [1.02, 1.2, 0.8], summer: [0.78, 1.08, 0.62], autumn: [1.22, 1.08, 0.74], winter: [1.7, 1.4, 1.15] });
  seasons.tint(forestFloor, { spring: [1.15, 1.25, 0.85], autumn: [1.6, 1.1, 0.65], winter: [1.5, 1.2, 1.05] });
  seasons.follow((season) => setFrost(season === "winter" ? 0.72 : 0));

  /** Lit panels and strips, tinted one by one. */
  const lit = bright(new THREE.MeshBasicMaterial(), 0.8, 2);

  const wire = new THREE.LineBasicMaterial({ color: 0x15171b });
  const post = tube(0.045, 1, 0, 0.5, 0, 0x5b6066, 7);
  const plate = new THREE.PlaneGeometry(0.8, 0.8);
  const bough = (length: number, lean: number, turn: number, y: number) => paint(
    new THREE.CylinderGeometry(0.025, 0.06, length, 5, 1, true).translate(0, length / 2, 0).rotateZ(lean).rotateY(turn).translate(0, y, 0), 0x4a382d);
  const trunk = merge([
    paint(new THREE.CylinderGeometry(0.06, 0.15, 3, 7, 1, true).translate(0, 1.5, 0), 0x4a382d),
    bough(1.4, 0.75, 0.4, 1.7), bough(1.3, 0.65, 2.3, 1.9), bough(1.4, 0.8, 4.1, 2.05), bough(1.1, 0.5, 5.4, 2.3),
  ]);
  const lampPost = merge([
    tube(0.06, 6.4, 0, 3.2, 0, 0x5b636a, 8),
    block(2, 0.07, 0.07, -0.95, 6.35, 0, 0x5b636a),
    block(0.7, 0.1, 0.24, -1.9, 6.32, 0, 0x6a7278),
  ]);
  const lampHead = new THREE.BoxGeometry(0.6, 0.03, 0.18);
  const lampLight = bright(new THREE.MeshBasicMaterial(), 0.6, 3);

  return {
    seasons, changes, glowing, bright, wettable, props, lowProps, box, flat, glow, pool, streak, points,
    asphalt, ground, paving, line, grass, forestFloor, ballast, railSide, railTop, concrete, concreteMap, lining, steel, water,
    facades, palettes, shop, signs, board, boards, foliage, bambooLeaves, maple, ginkgo, lit, wire, post, plate, trunk, lampPost, lampHead, lampLight,
    /** Drifts the ripples so water keeps moving. */
    updateWater(time: number) {
      ripples.offset.set(time * 0.008, time * 0.013);
    },
  };
}

export type Kit = ReturnType<typeof createKit>;
let kit: Kit | undefined;

/** Materials and shapes shared by every route, made the first time they are needed. */
export const getKit = () => (kit ??= createKit());
