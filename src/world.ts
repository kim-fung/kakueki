import * as THREE from "three";
import {
  CROSSINGS, LIMITS, SIGNALS, STATIONS, TRACK_LENGTH, distanceToTrack, offsetAt,
} from "./track.ts";
import type { Aspect } from "./sim.ts";
import {
  SHOP_ROWS, billboard, departureBoard, facadeTextures, glowTexture, grainTexture, leafTexture, seeded,
  shopTextures, speedSign, stationSign, stopMarker, streakTexture, vendingMachine, verticalSign,
  type FacadeStyle,
} from "./textures.ts";
import {
  BAY, FLOOR, block, buildingGeometry, carGeometry, cityMaterial, crownGeometry, lightFog, merge, paint,
  personGeometry, setStreetLight, tube,
} from "./models.ts";

export const OTHER_TRACK = 3.8;
const CHUNK = 160;
const PLATFORM_BACK = 72;
const PLATFORM_FRONT = 14;
const PEOPLE = 26;
const STREET_Y = -0.5;

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

/** Transform for an object beside the track. Local -z is forward, +x is right. */
function place(s: number, lateral: number, y: number, turn = 0, scale = ONE) {
  const p = offsetAt(s, lateral);
  const rotation = new THREE.Quaternion().setFromAxisAngle(UP, turn - p.heading);
  return new THREE.Matrix4().compose(new THREE.Vector3(p.x, y, p.z), rotation, scale);
}

const size = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Collects repeated objects and draws them as one instanced mesh per stretch of track. */
class Instancer {
  private batches = new Map<string, {
    geometry: THREE.BufferGeometry; material: THREE.Material;
    matrices: THREE.Matrix4[]; colors: THREE.Color[];
  }>();
  private ids = new Map<object, number>();

  private id(item: object) {
    if (!this.ids.has(item)) this.ids.set(item, this.ids.size);
    return this.ids.get(item);
  }

  add(geometry: THREE.BufferGeometry, material: THREE.Material, s: number, matrix: THREE.Matrix4, color = new THREE.Color(1, 1, 1)) {
    const key = `${this.id(geometry)}:${this.id(material)}:${Math.floor(s / CHUNK)}`;
    let batch = this.batches.get(key);
    if (!batch) this.batches.set(key, (batch = { geometry, material, matrices: [], colors: [] }));
    batch.matrices.push(matrix);
    batch.colors.push(color);
  }

  build(parent: THREE.Object3D) {
    for (const b of this.batches.values()) {
      const mesh = new THREE.InstancedMesh(b.geometry, b.material, b.matrices.length);
      b.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      b.colors.forEach((c, i) => mesh.setColorAt(i, c));
      mesh.computeBoundingSphere();
      const solid = b.material instanceof THREE.MeshStandardMaterial;
      mesh.receiveShadow = solid;
      mesh.castShadow = solid && b.material.userData.castShadow !== false;
      parent.add(mesh);
    }
  }
}

/** Extrudes a cross-section of [lateral, height] points along the track. */
function ribbon(profile: [number, number][], from: number, to: number, material: THREE.Material, metres = 4) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const steps = Math.max(1, Math.ceil((to - from) / 5));
  let across = 0;
  for (let edge = 0; edge < profile.length - 1; edge++) {
    const base = positions.length / 3;
    const [a, b] = [profile[edge], profile[edge + 1]];
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let i = 0; i <= steps; i++) {
      const s = from + ((to - from) * i) / steps;
      [a, b].forEach(([lateral, y], side) => {
        const p = offsetAt(s, lateral);
        positions.push(p.x, y, p.z);
        uvs.push((across + side * width) / metres, s / metres);
      });
      if (i < steps) {
        const n = base + i * 2;
        indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
      }
    }
    across += width;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = material instanceof THREE.MeshStandardMaterial;
  return mesh;
}

export interface World {
  root: THREE.Group;
  /** Moves waiting passengers towards the doors; progress runs from 0 to 1. */
  setBoarding(station: number, progress: number): void;
  setCrossingLights(time: number, trainPosition: number): void;
  setSignals(aspect: (signal: number) => Aspect): void;
  setRainyNight(on: boolean): void;
  updateTraffic(dt: number): void;
}

export function createWorld(): World {
  const root = new THREE.Group();
  const random = seeded(20);
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
  const instances = new Instancer();
  const inStation = (s: number, margin = 0) =>
    STATIONS.some((st) => s > st.stop - PLATFORM_BACK - margin && s < st.stop + PLATFORM_FRONT + margin);
  const nearCrossing = (s: number, margin: number) => CROSSINGS.some((c) => Math.abs(c - s) < margin);

  // Everything that changes between the clear evening and the rainy night
  const nightChanges: ((night: boolean) => void)[] = [];
  const glowing = (material: THREE.MeshStandardMaterial, evening: number, night: number) =>
    nightChanges.push((on) => { material.emissiveIntensity = on ? night : evening; });
  const bright = (material: THREE.MeshBasicMaterial, evening: number, night: number) =>
    nightChanges.push((on) => material.color.setScalar(on ? night : evening));
  const wettable = (material: THREE.MeshStandardMaterial, dry: number, wet: number, darken = 0.62) => {
    const color = material.color.clone();
    nightChanges.push((on) => {
      material.roughness = on ? wet : dry;
      material.color.copy(color).multiplyScalar(on ? darken : 1);
    });
  };

  const props = cityMaterial({ vertexColors: true });
  /** For small, very numerous parts whose shadows would not be noticed. */
  const lowProps = cityMaterial({ vertexColors: true }, 0.5);
  lowProps.userData.castShadow = false;
  const box = paint(new THREE.BoxGeometry(1, 1, 1), 0xffffff);

  // Points of light, drawn as soft glows
  const glows: { position: THREE.Vector3; color: THREE.Color }[] = [];
  const addGlow = (s: number, x: number, y: number, color: number, strength = 1) => {
    const p = offsetAt(s, x);
    glows.push({ position: new THREE.Vector3(p.x, y, p.z), color: new THREE.Color(color).multiplyScalar(strength) });
  };
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const pool = lightFog(new THREE.MeshBasicMaterial({ map: glowTexture() }));
  const streak = lightFog(new THREE.MeshBasicMaterial({ map: streakTexture() }));
  nightChanges.push((on) => {
    pool.opacity = on ? 0.2 : 0.04;
    streak.opacity = on ? 0.24 : 0;
    streak.visible = on;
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
  const asphalt = cityMaterial({ map: asphaltMap, roughness: 0.9, side: THREE.DoubleSide }, 0.6);
  wettable(asphalt, 0.92, 0.16, 0.5);
  const groundMap = asphaltMap.clone();
  groundMap.repeat.set(900, 900);
  const groundMaterial = cityMaterial({ map: groundMap, color: 0xaaa9a6 }, 0.4);
  wettable(groundMaterial, 0.95, 0.35);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.62, -1300);
  ground.receiveShadow = true;
  root.add(ground);

  const paving = cityMaterial({
    map: grainTexture("#a9a49b", ["#9b968d", "#b5b0a7", "#a09b92"], 5000, 2, (ctx) => {
      ctx.fillStyle = "rgba(60,55,50,0.35)";
      for (let i = 0; i < 512; i += 64) {
        ctx.fillRect(i, 0, 2, 512);
        ctx.fillRect(0, i, 512, 2);
      }
    }), side: THREE.DoubleSide,
  }, 0.8);
  wettable(paving, 0.9, 0.3);
  const lineMaterial = cityMaterial({ color: 0xe6e4dc, side: THREE.DoubleSide }, 0.7);
  const grass = cityMaterial({ map: grainTexture("#5d6440", ["#4d5735", "#6f7549", "#7a7350", "#46502f"], 9000, 3), side: THREE.DoubleSide }, 0.5);
  for (const side of [-1, 1]) {
    const x = (d: number) => (side < 0 ? -d : OTHER_TRACK + d);
    const strip = (a: number, b: number, y: number, material: THREE.Material, from = 0, to = TRACK_LENGTH) => {
      const [l, r] = side < 0 ? [x(b), x(a)] : [x(a), x(b)];
      root.add(ribbon([[l, y], [r, y]], from, to, material));
    };
    strip(5.8, 7.6, -0.45, grass);
    strip(7.6, 12.7, STREET_Y, asphalt);
    strip(7.9, 8.02, STREET_Y + 0.015, lineMaterial);
    strip(12.3, 12.42, STREET_Y + 0.015, lineMaterial);
    const kerb: [number, number][] = side < 0
      ? [[x(14.4), -0.34], [x(12.7), -0.34], [x(12.7), -0.5]]
      : [[x(12.7), -0.5], [x(12.7), -0.34], [x(14.4), -0.34]];
    root.add(ribbon(kerb, 0, TRACK_LENGTH, paving));
  }

  // Track bed and rails
  const ballast = cityMaterial({
    map: grainTexture("#6b625b", ["#7d736b", "#5a524c", "#8a8078", "#4c4540", "#94887e"], 7000, 7), side: THREE.DoubleSide,
  }, 0.35);
  wettable(ballast, 0.95, 0.5);
  root.add(ribbon([[-3.2, -0.62], [-2.1, -0.24], [5.9, -0.24], [7, -0.62]], 0, TRACK_LENGTH, ballast, 2.2));
  const railSide = cityMaterial({ color: 0x5d4032, roughness: 0.8, side: THREE.DoubleSide }, 0.3);
  const railTop = cityMaterial({ color: 0xd9dcdf, roughness: 0.22, metalness: 1, side: THREE.DoubleSide }, 0.2);
  for (const centre of [0, OTHER_TRACK]) {
    for (const x of [centre - 0.55, centre + 0.55]) {
      root.add(ribbon([[x - 0.07, -0.18], [x - 0.02, -0.14], [x - 0.036, -0.02], [x - 0.036, 0]], 0, TRACK_LENGTH, railSide));
      root.add(ribbon([[x + 0.036, 0], [x + 0.036, -0.02], [x + 0.02, -0.14], [x + 0.07, -0.18]], 0, TRACK_LENGTH, railSide));
      root.add(ribbon([[x - 0.036, 0.001], [x + 0.036, 0.001]], 0, TRACK_LENGTH, railTop));
    }
  }
  const sleeper = block(2, 0.14, 0.24, 0, 0, 0, 0x8f887e);
  for (let s = 0.5; s < TRACK_LENGTH; s += 0.75) {
    for (const centre of [0, OTHER_TRACK]) instances.add(sleeper, lowProps, s, place(s, centre, -0.24));
  }

  // Overhead line equipment
  const wires: number[] = [];
  const cable = (s0: number, x0: number, y0: number, s1: number, x1: number, y1: number, sag: number, pieces = 6) => {
    for (let i = 0; i < pieces; i++) {
      for (const t of [i / pieces, (i + 1) / pieces]) {
        const p = offsetAt(s0 + (s1 - s0) * t, x0 + (x1 - x0) * t);
        wires.push(p.x, y0 + (y1 - y0) * t - sag * 4 * t * (1 - t), p.z);
      }
    }
  };
  const mast = merge([
    tube(0.17, 8.4, 0, 3.6, 0, 0xa9a69f, 12),
    block(0.5, 0.3, 0.5, 0, -0.45, 0, 0x8d8a84),
  ]);
  const beam = merge([
    ...[-0.25, 0.25].map((y) => block(1, 0.09, 0.09, 0, y, 0, 0x7c838a)),
    ...Array.from({ length: 12 }, (_, i) => block(0.006, 0.5, 0.05, -0.46 + i * 0.084, 0, 0, 0x7c838a)),
  ]);
  const insulator = merge([0, 0.12, 0.24].map((y) => tube(0.08, 0.05, 0, y, 0, 0x7a4a34, 8)));
  for (let s = 20; s < TRACK_LENGTH; s += 40) {
    const wide = inStation(s, 4);
    const left = wide ? -7.55 : -4.6;
    const right = OTHER_TRACK - left;
    for (const x of [left, right]) instances.add(mast, props, s, place(s, x, 0));
    instances.add(beam, props, s, place(s, (left + right) / 2, 6.9, 0, size(right - left, 1, 1)));
    for (const x of [0, OTHER_TRACK]) {
      instances.add(insulator, props, s, place(s, x, 6.3));
      cable(s, x, 6.3, s + 40, x, 6.3, 0.55, 8);
      cable(s, x - 0.1, 5.2, s + 20, x + 0.1, 5.2, 0, 2);
      cable(s + 20, x + 0.1, 5.2, s + 40, x - 0.1, 5.2, 0, 2);
      for (let d = 5; d < 40; d += 6) {
        const t = d / 40;
        cable(s + d, x, 6.3 - 0.55 * 4 * t * (1 - t), s + d, x, 5.2, 0, 1);
      }
    }
    cable(s, left, 7.6, s + 40, inStation(s + 40, 4) ? -7.55 : -4.6, 7.6, 0.5);
  }

  // Trackside walls, broken up at stations and crossings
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
  const gaps = [
    ...STATIONS.map((st) => [st.stop - PLATFORM_BACK - 3, st.stop + PLATFORM_FRONT + 3]),
    ...CROSSINGS.map((c) => [c - 6, c + 6]),
  ].sort((a, b) => a[0] - b[0]);
  const fencePost = merge([block(0.06, 1.1, 0.06, 0, 0.55, 0, 0xc9ccc6), ...[0.35, 0.7, 1.05].map((y) => block(0.035, 0.035, 2, 0, y, -1, 0xc9ccc6))]);
  let cursor = 0;
  for (const [from, to] of [...gaps, [TRACK_LENGTH, TRACK_LENGTH]]) {
    for (const x of [-5.7, OTHER_TRACK + 5.5]) {
      root.add(ribbon([[x, -0.62], [x, 0.15], [x + 0.2, 0.15], [x + 0.2, -0.62]], cursor, from, concrete));
      for (let s = cursor; s < from - 2; s += 2) instances.add(fencePost, lowProps, s, place(s, x + 0.1, 0.15));
    }
    cursor = to;
  }

  // Buildings
  const facades = {} as Record<FacadeStyle, THREE.MeshStandardMaterial>;
  (["apartment", "office", "glass", "tile", "old"] as FacadeStyle[]).forEach((style, i) => {
    const t = facadeTextures(style, 40 + i);
    facades[style] = cityMaterial({
      map: t.map, emissiveMap: t.glow, emissive: 0xffffff, roughnessMap: t.rough, metalnessMap: t.rough,
      roughness: 1, metalness: 1, vertexColors: true,
    });
    glowing(facades[style], 0.5, style === "glass" || style === "office" ? 0.6 : 0.85);
  });
  const variant = (style: FacadeStyle, depth: number, floors: number, bays: number) => {
    const shape = { depth, floors, bays, balconies: style === "apartment" };
    return { ...shape, style, geometry: buildingGeometry(shape, random) };
  };
  const frontRow = [
    variant("apartment", 10, 5, 4), variant("tile", 10, 4, 3), variant("old", 10, 3, 4),
    variant("office", 10, 6, 3), variant("tile", 10, 6, 3), variant("apartment", 10, 8, 4), variant("old", 10, 4, 3),
  ];
  const backRows = [
    variant("apartment", 11, 9, 5), variant("office", 12, 10, 5), variant("glass", 13, 14, 5),
    variant("tile", 11, 8, 4), variant("apartment", 11, 13, 4), variant("office", 12, 7, 4), variant("glass", 14, 18, 5),
  ];
  const palettes: Record<FacadeStyle, THREE.Color[]> = {
    apartment: [0xd9cdbb, 0xb98f76, 0xe5e0d6, 0xa67c67, 0xc9c3b8].map((c) => new THREE.Color(c)),
    office: [0xc8cbcc, 0xa9adb1, 0xd9d6cf, 0x8f959b].map((c) => new THREE.Color(c)),
    glass: [0xbfd0d8, 0xcfd4d6, 0xa9bcc6].map((c) => new THREE.Color(c)),
    tile: [0x9a6450, 0xc7ae93, 0x8a7468, 0xd8d0c4, 0x74685f].map((c) => new THREE.Color(c)),
    old: [0xb7b0a4, 0xc4bba9, 0x9f9c95, 0xcdbfa6].map((c) => new THREE.Color(c)),
  };

  const shops = shopTextures();
  const shopMaterial = cityMaterial({ map: shops.map, emissiveMap: shops.glow, emissive: 0xffffff, roughness: 0.4, vertexColors: true }, 0.5);
  glowing(shopMaterial, 0.3, 0.72);
  const shopGeometry = Array.from({ length: SHOP_ROWS }, (_, row) => {
    const g = paint(new THREE.BoxGeometry(0.4, 3.3, 1), 0xffffff, true);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor(i / 6);
      if (face < 2) uv.setXY(i, uv.getX(i), (SHOP_ROWS - 1 - row + 0.01 + uv.getY(i) * 0.98) / SHOP_ROWS);
      else uv.setXY(i, 0.004, 0.02);
    }
    return g;
  });
  const shopLight = [0xe8f4ff, 0xff9a4a, 0xe4fff0, 0x3a2a1a].map((c) => new THREE.Color(c));

  const signs = ([
    ["ラーメン", "#c5281c", "#fff4d6", 0xff4a32], ["カラオケ", "#3a1d7d", "#ff9ee0", 0xc05aff],
    ["居酒屋", "#1c1513", "#ffb84a", 0xffa040], ["喫茶店", "#1d5a4a", "#eafff2", 0x4affc0],
    ["本と文具", "#1b4f9c", "#ffffff", 0x4a90ff], ["くすり", "#f4f7f2", "#1f8d4d", 0xd8ffe6],
    ["歯科", "#f7fbff", "#2873b8", 0xcfe6ff], ["焼肉", "#7d1414", "#ffd9a0", 0xff5030],
  ] as const).map(([text, background, color, light]) => {
    const material = new THREE.MeshBasicMaterial({ map: verticalSign(text, background, color) });
    // Pale signs would wash out at the brightness coloured ones need
    bright(material, 0.85, background.startsWith("#f") ? 0.75 : 1.35);
    return { material, light: new THREE.Color(light) };
  });
  const signGeometry = new THREE.BoxGeometry(1.1, 4.4, 0.22);
  const boards = [
    billboard("星見ビール", "きょうも、おつかれさま", "#d98b1d", "#8c3d12"),
    billboard("月見温泉", "都心から40分", "#1f6f8b", "#123a5c"),
    billboard("ほしみ銀行", "あしたを、かなえる", "#2a7d56", "#103d3a"),
  ].map((map) => {
    const material = new THREE.MeshBasicMaterial({ map });
    bright(material, 0.8, 1.2);
    return material;
  });
  const boardGeometry = new THREE.PlaneGeometry(9, 4.5);
  const boardFrame = merge([block(9.3, 4.8, 0.2, 0, 0, -0.16, 0x4d5257), ...[-3.5, 0, 3.5].map((x) => block(0.18, 3, 0.18, x, -3, -0.6, 0x4d5257))]);

  for (const side of [-1, 1]) {
    const shift = side > 0 ? OTHER_TRACK : 0;
    [19.4, 36, 54, 75].forEach((row, rowIndex) => {
      let start = 4 + random() * 6;
      while (start < TRACK_LENGTH - 10) {
        const v = pick(rowIndex === 0 ? frontRow : backRows);
        const length = v.bays * BAY;
        const s = start + length / 2;
        const crossing = CROSSINGS.find((c) => Math.abs(c - s) < length / 2 + 7);
        if (crossing) {
          start = crossing + 7.5;
          continue;
        }
        start += length + 0.7 + random() * 1.6;
        const lateral = side * row + shift;
        instances.add(v.geometry, facades[v.style], s, place(s, lateral, STREET_Y, random() < 0.5 ? 0 : Math.PI), pick(palettes[v.style]));
        const face = lateral - side * (v.depth / 2);
        if (rowIndex === 0) {
          const shop = Math.floor(random() * SHOP_ROWS);
          instances.add(shopGeometry[shop], shopMaterial, s, place(s, face - side * 0.2, STREET_Y + 1.65, 0, size(1, 1, length - 0.4)));
          if (shop < 3) {
            instances.add(flat, pool, s, place(s, face - side * 3, STREET_Y + 0.17, 0, size(7, 1, length * 1.25)), shopLight[shop]);
            instances.add(flat, streak, s, place(s, face - side * 3.6, STREET_Y + 0.03, 0, size(3.4, 1, 20)), shopLight[shop]);
          }
          const count = v.floors > 3 ? 1 + Math.floor(random() * 2) : random() < 0.6 ? 1 : 0;
          for (let i = 0; i < count; i++) {
            const sign = pick(signs);
            const z = s + (i ? -1 : 1) * (length / 2 - 0.7);
            const reach = v.balconies ? 1.8 : 0.7;
            instances.add(signGeometry, sign.material, z, place(z, face - side * reach, 6.1));
            instances.add(flat, streak, z, place(z, face - side * 3.2, STREET_Y + 0.035, 0, size(1.8, 1, 22)), sign.light);
            addGlow(z, face - side * reach, 6, sign.light.getHex(), 0.35);
          }
        } else if (rowIndex === 1 && random() < 0.14) {
          const y = v.floors * FLOOR + 3.9;
          const turn = side * -0.7;
          instances.add(boardGeometry, pick(boards), s, place(s, face, y, turn));
          instances.add(boardFrame, props, s, place(s, face, y, turn));
        }
        if (v.floors > 12) addGlow(s, lateral, v.floors * FLOOR + 3.5, 0xff2010, 1.2);
      }
    });
  }

  const towers = [0, 1, 2].map((i) => variant(i === 1 ? "office" : "glass", 24, 26 + i * 8, 8));
  for (let i = 0; i < 90; i++) {
    const s = random() * TRACK_LENGTH;
    const x = (random() < 0.5 ? -1 : 1) * (125 + random() * 260);
    const p = offsetAt(s, x);
    if (distanceToTrack(p.x, p.z) < 110) continue;
    const tower = pick(towers);
    const stretch = 0.7 + random() * 0.6;
    instances.add(tower.geometry, facades[tower.style], s, place(s, x, STREET_Y, random() * 3, size(1, stretch, 1)), pick(palettes[tower.style]));
    for (const d of [-9, 9]) addGlow(s + d, x + d, tower.floors * FLOOR * stretch + 1, 0xff2010, 1.6);
  }
  const landmark = createLandmark();
  root.add(landmark.tower);
  nightChanges.push(landmark.setNight);

  // Trees along the verge
  const crowns = [crownGeometry(random), crownGeometry(random)];
  const foliage = [
    leafTexture(["#4f6b35", "#5f7d3f", "#3d5529", "#75904d"]),
    leafTexture(["#eeb6c4", "#f6ced7", "#e39bb0", "#fbe3e8"]),
  ].map((map) => cityMaterial({ map, alphaTest: 0.5, roughness: 0.9 }, 0.9));
  const trunk = merge([tube(0.11, 2.4, 0, 1.2, 0, 0x4a382d, 7), paint(new THREE.CylinderGeometry(0.03, 0.06, 1.2, 5).rotateZ(0.6).translate(-0.35, 2.4, 0), 0x4a382d)]);
  for (let s = 12; s < TRACK_LENGTH; s += 7 + random() * 12) {
    if (inStation(s, 6) || nearCrossing(s, 12)) continue;
    const x = random() < 0.5 ? -6.8 : OTHER_TRACK + 6.8;
    const scale = 0.75 + random() * 0.45;
    const spin = random() * 6;
    const kind = random() < 0.45 ? 1 : 0;
    instances.add(trunk, props, s, place(s, x, -0.45, spin, size(scale, scale, scale)));
    instances.add(pick(crowns), foliage[kind], s, place(s, x, 2.75 * scale - 0.1, spin, size(scale, scale, scale)));
  }

  // Street lamps and utility poles
  const lampPost = merge([
    tube(0.06, 6.4, 0, 3.2, 0, 0x5b636a, 8),
    block(2, 0.07, 0.07, -0.95, 6.35, 0, 0x5b636a),
    block(0.7, 0.1, 0.24, -1.9, 6.32, 0, 0x6a7278),
  ]);
  const lampHead = new THREE.BoxGeometry(0.6, 0.03, 0.18);
  const lampLight = new THREE.MeshBasicMaterial({ color: 0xffffff });
  bright(lampLight, 1, 3);
  const utilityPole = merge([
    tube(0.16, 10, 0, 5, 0, 0x9b9891, 10),
    ...[8.4, 9.3].map((y) => block(1.7, 0.09, 0.09, 0, y, 0, 0x7e7f7d)),
    tube(0.3, 0.95, 0.5, 7.4, 0, 0x8b9193, 12),
    block(0.35, 0.5, 0.25, -0.25, 5.4, 0, 0xb9bbb8),
  ]);
  for (const side of [-1, 1]) {
    const x = (d: number) => (side < 0 ? -d : OTHER_TRACK + d);
    for (let s = side < 0 ? 14 : 28; s < TRACK_LENGTH; s += 28) {
      if (nearCrossing(s, 7)) continue;
      const turn = side < 0 ? 0 : Math.PI;
      instances.add(lampPost, props, s, place(s, x(7.75), STREET_Y, turn));
      instances.add(lampHead, lampLight, s, place(s, x(9.65), STREET_Y + 6.24, turn));
      instances.add(flat, pool, s, place(s, x(9.8), STREET_Y + 0.05, 0, size(12, 1, 16)), new THREE.Color(1, 0.78, 0.5));
      instances.add(flat, streak, s, place(s, x(9.8), STREET_Y + 0.025, 0, size(1.5, 1, 24)), new THREE.Color(1.4, 1.1, 0.7));
      addGlow(s, x(9.65), STREET_Y + 6.15, 0xffd29a);
    }
    for (let s = 6; s < TRACK_LENGTH - 34; s += 34) {
      instances.add(utilityPole, props, s, place(s, x(13), STREET_Y));
      for (const [dx, y] of [[-0.7, 8.9], [0, 8.9], [0.7, 8.9], [-0.7, 8], [0.7, 8], [0.1, 6.4], [0.15, 6], [0.1, 5.7]]) {
        cable(s, x(13) + dx, y, s + 34, x(13) + dx, y, 0.35 + random() * 0.4);
      }
      if (random() < 0.8) cable(s, x(13), 6.2, s + 5, x(14.3), 5.2, 0.3, 3);
    }
  }

  // Speed limit signs and signals
  const plateGeometry = new THREE.PlaneGeometry(0.8, 0.8);
  const post = tube(0.045, 1, 0, 0.5, 0, 0x5b6066, 7);
  for (const zone of LIMITS.slice(1)) {
    const material = new THREE.MeshBasicMaterial({ map: speedSign(zone.kmh) });
    bright(material, 0.85, 0.6);
    const mesh = new THREE.Mesh(plateGeometry, material);
    mesh.applyMatrix4(place(zone.from, -2.9, 2.2));
    root.add(mesh);
    instances.add(post, props, zone.from, place(zone.from + 0.06, -2.9, -0.4, 0, size(1, 2.4, 1)));
  }

  const signalBody = merge([
    tube(0.08, 4.6, 0, 1.7, 0.02, 0x7b8086, 9),
    block(0.52, 1.5, 0.14, 0, 4.1, 0, 0x101214),
    ...[0.46, 0, -0.46].map((y) => paint(new THREE.CylinderGeometry(0.17, 0.17, 0.26, 12, 1, true, Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 4.1 + y, 0.2), 0x0b0c0d)),
  ]);
  const lens = new THREE.CircleGeometry(0.13, 16);
  const halo = new THREE.PlaneGeometry(1.8, 1.8);
  const aspects: Aspect[] = ["green", "yellow", "red"];
  const signalColors: Record<Aspect, number> = { green: 0x2dff9a, yellow: 0xffb21e, red: 0xff2414 };
  const signalLamps = SIGNALS.map((s) => {
    instances.add(signalBody, props, s, place(s, -2.95, 0));
    return aspects.map((aspect, i) => {
      const y = 4.56 - i * 0.46;
      const lampMesh = new THREE.Mesh(lens, new THREE.MeshBasicMaterial({ color: 0x101010, fog: false }));
      lampMesh.applyMatrix4(place(s - 0.09, -2.95, y));
      const haloMesh = new THREE.Mesh(halo, lightFog(new THREE.MeshBasicMaterial({ map: pool.map, color: signalColors[aspect] })));
      haloMesh.applyMatrix4(place(s - 0.4, -2.95, y));
      root.add(lampMesh, haloMesh);
      return { lampMesh, haloMesh, aspect };
    });
  });

  // Traffic
  const vehicle = carGeometry();
  const carPaint = cityMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35 });
  const carLamps = new THREE.MeshBasicMaterial({ vertexColors: true });
  bright(carLamps, 0.8, 3);
  const carColors = [0xe9eaec, 0x1d2024, 0x8c9298, 0x27477a, 0xa32b26, 0xd8d2c4].map((c) => new THREE.Color(c));

  // Level crossings
  const lampMaterials = [0, 1].map(() => new THREE.MeshBasicMaterial({ color: 0x3a0d0a }));
  const lampSphere = new THREE.SphereGeometry(0.17, 12, 10);
  const barrier = merge(Array.from({ length: 9 }, (_, i) => block(0.09, 0.11, 0.8, 0, 0, 3.2 - i * 0.8, i % 2 ? 0x15171a : 0xf2bf22)));
  const crossingPost = merge([
    ...Array.from({ length: 7 }, (_, i) => tube(0.075, 0.5, 0, 0.25 + i * 0.5, 0, i % 2 ? 0x15171a : 0xf2bf22, 9)),
    paint(new THREE.BoxGeometry(1.3, 0.17, 0.05).rotateZ(0.6).translate(0, 3.25, 0), 0xf2bf22),
    paint(new THREE.BoxGeometry(1.3, 0.17, 0.05).rotateZ(-0.6).translate(0, 3.25, 0.02), 0xf2bf22),
    block(0.95, 0.12, 0.12, 0, 2.5, 0, 0x15171a),
    block(0.5, 0.75, 0.5, 0, 0.35, 0.7, 0xb9bbb8),
  ]);
  for (const c of CROSSINGS) {
    const road = new THREE.Mesh(new THREE.BoxGeometry(180, 0.56, 8), asphalt);
    road.applyMatrix4(place(c, 2, -0.3));
    road.receiveShadow = true;
    root.add(road);
    for (const [x, outward] of [[-6.6, -1], [OTHER_TRACK + 6.6, 1]]) {
      instances.add(barrier, props, c, place(c, x, 0.85));
      for (const d of [-4.5, 4.5]) {
        instances.add(crossingPost, props, c, place(c + d, x, -0.1));
        lampMaterials.forEach((material, i) => {
          const mesh = new THREE.Mesh(lampSphere, material);
          mesh.applyMatrix4(place(c + d - 0.12, x + (i ? 0.38 : -0.38), 2.4));
          root.add(mesh);
        });
      }
      const waiting = place(c + outward * 1.9, x + outward * 10.5, -0.02, outward * Math.PI / 2);
      instances.add(vehicle.body, carPaint, c, waiting, pick(carColors));
      instances.add(vehicle.trim, carPaint, c, waiting);
      instances.add(vehicle.lamps, carLamps, c, waiting);
    }
  }

  const traffic = Array.from({ length: 32 }, (_, i) => ({
    direction: i % 2 ? 1 : -1, s: (i / 32) * TRACK_LENGTH, speed: 7.5 + (i % 2) * 1.2,
  }));
  const moving = [
    new THREE.InstancedMesh(vehicle.body, carPaint, traffic.length),
    new THREE.InstancedMesh(vehicle.trim, carPaint, traffic.length),
    new THREE.InstancedMesh(vehicle.lamps, carLamps, traffic.length),
  ];
  traffic.forEach((_, i) => moving[0].setColorAt(i, pick(carColors)));
  moving.forEach((mesh) => { mesh.frustumCulled = false; });
  moving[0].castShadow = true;
  root.add(...moving);
  function updateTraffic(dt: number) {
    traffic.forEach((car, i) => {
      car.s = (car.s + car.direction * car.speed * dt + TRACK_LENGTH) % TRACK_LENGTH;
      const forward = car.direction > 0;
      const matrix = place(car.s, forward ? -10 : OTHER_TRACK + 10, STREET_Y, forward ? 0 : Math.PI);
      for (const mesh of moving) mesh.setMatrixAt(i, matrix);
    });
    for (const mesh of moving) mesh.instanceMatrix.needsUpdate = true;
  }
  updateTraffic(0);

  // Stations
  const platformTop = cityMaterial({
    map: grainTexture("#aaa59c", ["#9d988f", "#b7b2a9", "#a5a097"], 7000, 1.6, (ctx) => {
      ctx.fillStyle = "rgba(70,65,58,0.35)";
      for (let i = 0; i < 512; i += 128) {
        ctx.fillRect(i, 0, 2, 512);
        ctx.fillRect(0, i, 512, 2);
      }
    }), emissive: 0xffe3b8, side: THREE.DoubleSide,
  });
  platformTop.emissiveMap = platformTop.map;
  glowing(platformTop, 0.05, 0.2);
  wettable(platformTop, 0.75, 0.42, 0.85);
  const stationWall = cityMaterial({ map: concreteMap, emissive: 0xffe3b8, emissiveMap: concreteMap, color: 0xe9e4d8, side: THREE.DoubleSide });
  glowing(stationWall, 0.04, 0.13);
  const tactile = cityMaterial({
    map: grainTexture("#e2b62c", ["#f5cf4e"], 1, 1, (ctx) => {
      ctx.fillStyle = "#f8d765";
      for (let y = 20; y < 512; y += 42) for (let x = 20; x < 512; x += 42) {
        ctx.beginPath();
        ctx.arc(x, y, 13, 0, 7);
        ctx.fill();
      }
    }), emissive: 0x6b5010, side: THREE.DoubleSide,
  });
  glowing(tactile, 0.1, 0.7);
  const canopy = cityMaterial({ color: 0xe4e1d8, emissive: 0xffe3b8, metalness: 0.1, roughness: 0.6, side: THREE.DoubleSide });
  glowing(canopy, 0.03, 0.07);
  const tubeLight = new THREE.MeshBasicMaterial({ color: 0xffffff });
  bright(tubeLight, 1.3, 2);
  const stopMaterial = new THREE.MeshBasicMaterial({ map: stopMarker() });
  bright(stopMaterial, 0.95, 1);
  const vending = new THREE.MeshBasicMaterial({ map: vendingMachine() });
  bright(vending, 0.8, 0.95);
  const vendingGeometry = new THREE.PlaneGeometry(1.05, 1.85);
  const bench = merge([
    ...[0, 0.55, 1.1].flatMap((z) => [block(0.45, 0.06, 0.46, 0, 0.44, z, 0x2f6f9f), block(0.06, 0.42, 0.46, -0.22, 0.68, z, 0x2f6f9f)]),
    block(0.08, 0.42, 1.5, 0, 0.21, 0.55, 0x4a4f54),
  ]);
  const column = merge([
    block(0.2, 3.4, 0.2, 0, 1.7, 0, 0xdedbd2),
    block(4.6, 0.16, 0.14, 0, 3.32, 0, 0xc4c1b8),
    block(0.24, 1, 0.24, 0, 0.5, 0, 0xb8432f),
  ]);
  const person = personGeometry();
  const coats = [0x2e3a52, 0x7d3636, 0x4f6b5c, 0xcdbfa8, 0x34363c, 0xb07a45, 0x8f98a3].map((c) => new THREE.Color(c));

  const crowds = STATIONS.map((station, index) => {
    const from = station.stop - PLATFORM_BACK;
    const to = station.stop + PLATFORM_FRONT;
    const signMaterial = new THREE.MeshBasicMaterial({ map: stationSign(station.kanji, station.name) });
    bright(signMaterial, 0.9, 0.85);
    const boardMaterial = new THREE.MeshBasicMaterial({ map: departureBoard(STATIONS[STATIONS.length - 1].kanji) });
    bright(boardMaterial, 1.1, 1.8);
    for (const side of [-1, 1]) {
      const at = (x: number) => (side < 0 ? -x : OTHER_TRACK + x);
      const span = (points: [number, number][]) => {
        const mapped = points.map(([x, y]) => [at(x), y] as [number, number]);
        return side < 0 ? mapped.reverse() : mapped;
      };
      root.add(ribbon(span([[1.65, -0.6], [1.65, 0.95]]), from, to, stationWall));
      root.add(ribbon(span([[1.6, 0.95], [1.6, 1.1], [7.2, 1.1]]), from, to, platformTop));
      root.add(ribbon(span([[1.62, 1.112], [1.74, 1.112]]), from, to, lineMaterial));
      root.add(ribbon(span([[2.35, 1.114], [2.65, 1.114]]), from, to, tactile, 1));
      root.add(ribbon(span([[7.1, 1.1], [7.1, 2.5]]), from, to, stationWall));
      const roof = ribbon(span([[2.2, 4.5], [2.2, 4.62], [7.5, 4.95], [7.5, 4.83], [2.2, 4.5]]), from + 4, to - 4, canopy);
      roof.castShadow = true;
      root.add(roof);
      for (let s = from + 8; s < to - 4; s += 10) {
        instances.add(column, props, s, place(s, at(4.9), 1.1));
        for (const x of [3.2, 6]) instances.add(box, tubeLight, s, place(s + 5, at(x), 4.38, 0, size(0.09, 0.05, 2.6)));
        addGlow(s + 5, at(3.2), 4.3, 0xfff0d0, 0.3);
      }
      for (const s of [from + 14, from + 44, from + 74]) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.05), signMaterial);
        sign.applyMatrix4(place(s, at(7), 2.15, side < 0 ? Math.PI / 2 : -Math.PI / 2));
        root.add(sign);
      }
      for (const s of [from + 24, from + 58]) instances.add(bench, props, s, place(s, at(6.6), 1.1, side < 0 ? 0 : Math.PI));
      for (const d of [0, 1.15]) {
        const s = from + 36 + d;
        instances.add(box, props, s, place(s, at(6.6), 2.03, 0, size(0.75, 1.86, 1.08)));
        instances.add(vendingGeometry, vending, s, place(s, at(6.21), 2.03, side < 0 ? Math.PI / 2 : -Math.PI / 2));
        addGlow(s, at(6), 2.3, 0xdcecff, 0.3);
      }
    }
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.75), boardMaterial);
    board.applyMatrix4(place(from + 22, -4.1, 3.95));
    const hanging = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.83), signMaterial);
    hanging.applyMatrix4(place(from + 46, -4.1, 3.95));
    root.add(board, hanging);

    const marker = new THREE.Mesh(plateGeometry, stopMaterial);
    marker.applyMatrix4(place(station.stop + 5, -2, 2.7));
    root.add(marker);
    instances.add(post, props, station.stop, place(station.stop + 5.06, -2, 1.1, 0, size(1, 1.7, 1)));
    instances.add(box, props, station.stop, place(station.stop, 0, -0.12, 0, size(1, 0.06, 0.3)), new THREE.Color(0xff8a1f));

    const meshes = [person.coat, person.rest].map((g) => new THREE.InstancedMesh(g, props, PEOPLE));
    const people = Array.from({ length: PEOPLE }, (_, i) => {
      meshes[0].setColorAt(i, pick(coats));
      const car = Math.floor(random() * 3);
      const door = Math.floor(random() * 4);
      return {
        s: station.stop - 7 - random() * 52,
        x: -3.1 - random() * 2.8,
        doorS: station.stop - car * 20 - 2.6 - door * 4.9,
        delay: random() * 0.4,
        height: 0.94 + random() * 0.12,
        turn: -Math.PI / 2 + (random() - 0.5) * 1.6,
      };
    });
    meshes.forEach((mesh) => { mesh.castShadow = mesh.receiveShadow = true; });
    root.add(...meshes);
    return { meshes, people, index };
  });

  function setBoarding(station: number, progress: number) {
    const { meshes, people } = crowds[station];
    people.forEach((person, i) => {
      const t = Math.min(Math.max((progress - person.delay) / 0.55, 0), 1);
      const along = Math.min(t / 0.6, 1);
      const inward = Math.max((t - 0.5) / 0.5, 0);
      const s = person.s + (person.doorS - person.s) * along;
      const x = person.x + (-1.2 - person.x) * inward;
      const scale = t >= 1 ? 0 : person.height;
      const bob = t > 0 && t < 1 ? Math.abs(Math.sin(t * 28)) * 0.03 : 0;
      const matrix = place(s, x, 1.1 + bob, person.turn, size(scale, scale, scale));
      for (const mesh of meshes) mesh.setMatrixAt(i, matrix);
    });
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
  }
  STATIONS.forEach((_, i) => {
    setBoarding(i, 0);
    crowds[i].meshes.forEach((mesh) => mesh.computeBoundingSphere());
  });

  instances.build(root);

  const wireGeometry = new THREE.BufferGeometry();
  wireGeometry.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
  root.add(new THREE.LineSegments(wireGeometry, new THREE.LineBasicMaterial({ color: 0x15171b })));

  const glowGeometry = new THREE.BufferGeometry();
  glowGeometry.setAttribute("position", new THREE.Float32BufferAttribute(glows.flatMap((g) => g.position.toArray()), 3));
  glowGeometry.setAttribute("color", new THREE.Float32BufferAttribute(glows.flatMap((g) => g.color.toArray()), 3));
  const glowMaterial = lightFog(new THREE.PointsMaterial({ map: pool.map, size: 4.5, vertexColors: true }));
  root.add(new THREE.Points(glowGeometry, glowMaterial));
  nightChanges.push((on) => { glowMaterial.opacity = on ? 0.75 : 0.28; });

  return {
    root,
    setBoarding,
    updateTraffic,
    setCrossingLights(time, trainPosition) {
      const active = CROSSINGS.some((c) => trainPosition > c - 320 && trainPosition < c + 70);
      const phase = Math.floor(time * 2) % 2;
      lampMaterials.forEach((m, i) => (active && phase === i ? m.color.setRGB(4, 0.25, 0.12) : m.color.setHex(0x3a0d0a)));
    },
    setSignals(aspect) {
      signalLamps.forEach((lamps, i) => {
        const current = aspect(i);
        for (const lamp of lamps) {
          const on = lamp.aspect === current;
          lamp.haloMesh.visible = on;
          lamp.lampMesh.material.color.setHex(on ? signalColors[lamp.aspect] : 0x101010);
          if (on) lamp.lampMesh.material.color.multiplyScalar(2.5);
        }
      });
    },
    setRainyNight(on) {
      setStreetLight(on ? new THREE.Color(0.2, 0.135, 0.08) : new THREE.Color(0.03, 0.02, 0.01));
      for (const change of nightChanges) change(on);
    },
  };
}

function createLandmark() {
  const tower = new THREE.Group();
  const red = cityMaterial({ color: 0xd8482a, emissive: 0xff5a24, roughness: 0.6 });
  const white = cityMaterial({ color: 0xf0ebe2, emissive: 0xffc080, roughness: 0.6 });
  const legs: { mesh: THREE.InstancedMesh; matrices: THREE.Matrix4[] }[] = [];
  const beams = [new Array<THREE.Matrix4>(), new Array<THREE.Matrix4>()];
  const halfWidth = (y: number) => 1 + 23 * Math.exp(-y / 42);
  const strut = (a: THREE.Vector3, b: THREE.Vector3, thickness: number, kind: number) => {
    const middle = a.clone().add(b).multiplyScalar(0.5);
    const direction = b.clone().sub(a);
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, direction.clone().normalize());
    beams[kind].push(new THREE.Matrix4().compose(middle, turn, new THREE.Vector3(thickness, direction.length(), thickness)));
  };
  const corner = (i: number, y: number) => {
    const w = halfWidth(y);
    return new THREE.Vector3([w, w, -w, -w][i % 4], y, [w, -w, -w, w][i % 4]);
  };
  for (let level = 0; level < 20; level++) {
    const y = level * 7.5;
    const kind = Math.floor(level / 3) % 2;
    for (let i = 0; i < 4; i++) {
      strut(corner(i, y), corner(i, y + 7.5), 1.3 - level * 0.045, kind);
      strut(corner(i, y), corner(i + 1, y + 7.5), 0.45, kind);
      strut(corner(i + 1, y), corner(i, y + 7.5), 0.45, kind);
      strut(corner(i, y), corner(i + 1, y), 0.5, kind);
    }
  }
  const unit = new THREE.BoxGeometry(1, 1, 1);
  beams.forEach((matrices, kind) => {
    const mesh = new THREE.InstancedMesh(unit, kind ? white : red, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    legs.push({ mesh, matrices });
    tower.add(mesh);
  });
  for (const [y, w, h] of [[62, 15, 7], [118, 6, 4]]) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), white);
    deck.position.y = y;
    tower.add(deck);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 1, 38, 8), red);
  mast.position.y = 168;
  tower.add(mast);
  const p = offsetAt(1900, -260);
  tower.position.set(p.x, -0.6, p.z);
  return {
    tower,
    setNight(on: boolean) {
      red.emissiveIntensity = on ? 0.9 : 0.06;
      white.emissiveIntensity = on ? 0.8 : 0.06;
    },
  };
}
