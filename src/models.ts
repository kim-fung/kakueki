import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Warm light that street lamps spill onto anything near the ground. */
const streetLight = { value: new THREE.Color(0, 0, 0) };

export function setStreetLight(color: THREE.Color) {
  streetLight.value.copy(color);
}

/** Standard material that also picks up the street glow, without real lights. */
export function cityMaterial(options: THREE.MeshStandardMaterialParameters, glow = 1) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.85, ...options });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.streetLight = streetLight;
    shader.uniforms.streetAmount = { value: glow };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vStreetY;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 streetPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          streetPosition = instanceMatrix * streetPosition;
        #endif
        vStreetY = (modelMatrix * streetPosition).y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vStreetY;\nuniform vec3 streetLight;\nuniform float streetAmount;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * streetLight * streetAmount * exp(-max(vStreetY, 0.0) / 6.0);`);
  };
  material.customProgramCacheKey = () => "city";
  return material;
}

/** Light-only material: adds to what is behind it and fades out in fog. */
export function lightFog<T extends THREE.Material>(material: T): T {
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.AdditiveBlending;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <fog_fragment>",
      "#ifdef USE_FOG\ngl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);\n#endif",
    );
  };
  material.customProgramCacheKey = () => "light-fog";
  return material;
}

/** Gives a geometry one flat colour, and a UV on the plain corner of facade textures. */
export function paint(geometry: THREE.BufferGeometry, color: number, keepUv = false) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const count = g.attributes.position.count;
  const c = new THREE.Color(color);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  if (!keepUv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2).fill(0.004), 2));
  return g;
}

export function block(w: number, h: number, d: number, x: number, y: number, z: number, color: number) {
  return paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

export function tube(radius: number, height: number, x: number, y: number, z: number, color: number, segments = 10) {
  return paint(new THREE.CylinderGeometry(radius, radius, height, segments).translate(x, y, z), color);
}

export function merge(parts: THREE.BufferGeometry[]) {
  return mergeGeometries(parts);
}

export interface BuildingShape {
  depth: number;
  floors: number;
  bays: number;
  balconies: boolean;
}

export const FLOOR = 3.2;
export const BAY = 3;

export function buildingGeometry(shape: BuildingShape, random: () => number) {
  const { depth, floors, bays, balconies } = shape;
  const height = floors * FLOOR;
  const length = bays * BAY;
  const base = paint(new THREE.BoxGeometry(depth, height, length).translate(0, height / 2, 0), 0xffffff, true);
  const { uv, color } = base.attributes;
  const u0 = Math.floor(random() * 8) / 8;
  const v0 = Math.floor(random() * 8) / 8;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 6);
    if (face === 2 || face === 3) {
      uv.setXY(i, 0.004, 0.004);
      color.setXYZ(i, 0.3, 0.3, 0.31);
      continue;
    }
    const across = face < 2 ? bays : Math.max(1, Math.round(depth / BAY));
    uv.setXY(i, u0 + (uv.getX(i) * across) / 8, v0 + (uv.getY(i) * floors) / 8);
  }

  const parts = [base];
  const edge = 0xd9d9d9;
  for (const x of [-1, 1]) parts.push(block(0.25, 0.9, length, x * (depth / 2 - 0.12), height + 0.45, 0, edge));
  for (const z of [-1, 1]) parts.push(block(depth, 0.9, 0.25, 0, height + 0.45, z * (length / 2 - 0.12), edge));

  if (balconies) {
    for (let floor = 1; floor < floors; floor++) {
      for (const side of [-1, 1]) {
        const x = side * (depth / 2 + 0.55);
        const y = floor * FLOOR;
        parts.push(block(1.1, 0.16, length - 0.3, x, y, 0, 0xc8c8c8));
        parts.push(block(0.09, 1.02, length - 0.3, side * (depth / 2 + 1.06), y + 0.55, 0, floor % 2 ? 0xf4f4f4 : 0xe6e6e6));
        for (const z of [-1, 1]) parts.push(block(1.1, 1.02, 0.09, x, y + 0.55, z * (length / 2 - 0.19), 0xdddddd));
      }
    }
  } else {
    for (let floor = 2; floor < floors; floor += 2) {
      parts.push(block(depth + 0.16, 0.14, length + 0.16, 0, floor * FLOOR, 0, 0xd2d2d2));
    }
  }

  // Rooftop stair tower, water tank, air conditioning and antenna
  const roof = height;
  parts.push(block(3.2, 2.7, 3.4, -depth * 0.18, roof + 1.35, length * 0.22, 0xc9c9c9));
  parts.push(tube(0.95, 1.7, -depth * 0.18, roof + 3.7, length * 0.22, 0xe3e6e6, 12));
  for (let i = 0; i < 3; i++) {
    parts.push(block(1, 1.1, 0.9, depth * 0.24, roof + 0.7, -length * 0.3 + i * 1.5, 0x9ea2a4));
  }
  parts.push(tube(0.035, 4, depth * 0.1, roof + 2, length * 0.05, 0x4c4f52, 5));
  parts.push(block(0.03, 0.03, 1.3, depth * 0.1, roof + 3.7, length * 0.05, 0x4c4f52));
  return merge(parts);
}

/** A crown of leaf cards whose normals point outwards, so it shades like one volume. */
export function crownGeometry(random: () => number) {
  const cards: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 46; i++) {
    const direction = new THREE.Vector3(random() - 0.5, random() * 0.9 - 0.4, random() - 0.5).normalize();
    const centre = direction.clone().multiplyScalar(0.55 + random() * 0.8);
    const turn = new THREE.Euler(random() * 6, random() * 6, random() * 6);
    for (const flip of [0, Math.PI]) {
      const card = new THREE.PlaneGeometry(1.35, 1.35).rotateY(flip).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(turn));
      card.translate(centre.x, centre.y * 0.85, centre.z);
      const { position, normal } = card.attributes;
      for (let v = 0; v < position.count; v++) {
        const n = new THREE.Vector3().fromBufferAttribute(position, v).add(new THREE.Vector3(0, 0.4, 0)).normalize();
        normal.setXYZ(v, n.x, n.y, n.z);
      }
      cards.push(card);
    }
  }
  return merge(cards);
}

function carProfile(points: [number, number][], width: number, color: number) {
  const shape = new THREE.Shape(points.map(([a, y]) => new THREE.Vector2(a, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  return paint(g.rotateY(Math.PI / 2).translate(-width / 2, 0, 0), color);
}

/** Compact car facing -z, split into painted body, trim and lamps. */
export function carGeometry() {
  const body = merge([
    carProfile([[-2.05, 0.3], [2, 0.3], [2.08, 0.58], [1.92, 0.84], [1.1, 0.95], [-1.95, 0.98], [-2.1, 0.62]], 1.66, 0xffffff),
    carProfile([[-1.72, 1.5], [-1.5, 1.6], [0.15, 1.6], [0.36, 1.5]], 1.44, 0xffffff),
  ]);
  const wheels = [-1.25, 1.25].flatMap((z) => [-0.74, 0.74].map((x) =>
    paint(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14).rotateZ(Math.PI / 2).translate(x, 0.32, z), 0x15171a)));
  const trim = merge([
    carProfile([[-1.92, 0.95], [-1.68, 1.52], [0.32, 1.52], [1.12, 0.93]], 1.5, 0x11161c),
    block(1.4, 0.16, 0.06, 0, 0.42, -2.06, 0x1b1e22),
    ...wheels,
  ]);
  const lamps = merge([-0.6, 0.6].flatMap((x) => [
    block(0.34, 0.14, 0.05, x, 0.66, -2.07, 0xfff2d0),
    block(0.3, 0.14, 0.05, x, 0.74, 2.08, 0xff2a18),
  ]));
  return { body, trim, lamps };
}

/** Standing passenger, split into coat (tinted per person) and everything else. */
export function personGeometry() {
  const ball = (r: number, y: number, z: number, color: number) =>
    paint(new THREE.SphereGeometry(r, 12, 9).translate(0, y, z), color);
  const limb = (x: number, y: number, length: number, r: number, color: number) =>
    paint(new THREE.CapsuleGeometry(r, length, 3, 8).translate(x, y, 0), color);
  const coat = merge([
    paint(new THREE.CapsuleGeometry(0.17, 0.36, 4, 10).scale(1.15, 1, 0.8).translate(0, 1.13, 0), 0xffffff),
    limb(-0.24, 1.08, 0.42, 0.055, 0xf2f2f2),
    limb(0.24, 1.08, 0.42, 0.055, 0xf2f2f2),
  ]);
  const rest = merge([
    limb(-0.09, 0.45, 0.68, 0.075, 0x23262d),
    limb(0.09, 0.45, 0.68, 0.075, 0x23262d),
    block(0.11, 0.07, 0.25, -0.09, 0.035, -0.04, 0x121314),
    block(0.11, 0.07, 0.25, 0.09, 0.035, -0.04, 0x121314),
    ball(0.108, 1.56, 0, 0xe0b592),
    paint(new THREE.SphereGeometry(0.122, 12, 8, 0, Math.PI * 2, 0, 1.75).rotateX(0.55).translate(0, 1.575, 0.012), 0x1b1716),
    block(0.09, 0.26, 0.3, 0.33, 0.78, 0, 0x3a2c22),
  ]);
  return { coat, rest };
}
