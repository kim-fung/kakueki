import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { detail } from "./detail.ts";

const MAX_TUNNELS = 3;

/** Values shared by every material in the scene. */
const shared = {
  /** Warm light that street lamps spill onto anything near the ground. */
  streetLight: { value: new THREE.Color(0, 0, 0) },
  snow: { value: 0 },
  /** Snow that lies all winter, whatever is falling. */
  frost: { value: 0 },
  wet: { value: 0 },
  /** Start and end of each tunnel as x, z, x, z. */
  tunnels: { value: Array.from({ length: MAX_TUNNELS }, () => new THREE.Vector4()), needsUpdate: true },
  /** How many of the tunnels are near enough to matter. */
  tunnelCount: { value: 0 },
  /** Height of the rails at the start and end of each tunnel. */
  tunnelLevels: { value: Array.from({ length: MAX_TUNNELS }, () => new THREE.Vector2()), needsUpdate: true },
  /** Ground around the train as a sloping plane: rise per metre in x and z, then the height at the origin. */
  groundPlane: { value: new THREE.Vector3() },
  /** Heights between which lying snow begins and is complete. */
  snowLine: { value: new THREE.Vector2(1e4, 2e4) },
  /** Light from the sky overhead, from the sides and from below, for the simple kind of lighting. */
  skyTop: { value: new THREE.Color() },
  skySide: { value: new THREE.Color() },
  skyBelow: { value: new THREE.Color() },
};

const cityMaterials = new Set<THREE.MeshStandardMaterial>();
const describe = (material: THREE.MeshStandardMaterial) => {
  if (detail.simple) material.defines!.SIMPLE = "";
  else delete material.defines!.SIMPLE;
};

/** Switches every surface between full and simple lighting. */
export function setSimple(simple: boolean) {
  if (detail.simple === simple) return;
  detail.simple = simple;
  for (const material of cityMaterials) {
    describe(material);
    material.needsUpdate = true;
  }
}

export function setSkyLight(top: number[], side: number[], below: number[]) {
  shared.skyTop.value.setRGB(top[0], top[1], top[2], THREE.LinearSRGBColorSpace);
  shared.skySide.value.setRGB(side[0], side[1], side[2], THREE.LinearSRGBColorSpace);
  shared.skyBelow.value.setRGB(below[0], below[1], below[2], THREE.LinearSRGBColorSpace);
}

/** Tells materials how high the ground is at a point, and which way it slopes. */
export function setGroundPlane(x: number, z: number, height: number, slopeX: number, slopeZ: number) {
  shared.groundPlane.value.set(slopeX, slopeZ, height - x * slopeX - z * slopeZ);
}

/** Leaves snow lying on everything above a height, whatever the weather. */
export function setSnowLine(line?: [from: number, to: number]) {
  shared.snowLine.value.set(...(line ?? [1e4, 2e4]));
}

export function setStreetLight(color: THREE.Color) {
  shared.streetLight.value.copy(color);
}

export function setSnow(amount: number) {
  shared.snow.value = amount;
}

export function setFrost(amount: number) {
  shared.frost.value = amount;
}

export function setWet(amount: number) {
  shared.wet.value = amount;
}

/** Tells materials which tunnels are in view, so that nothing is worked out for the others. */
export function setTunnels(tunnels: { ends: THREE.Vector4; levels: THREE.Vector2 }[]) {
  tunnels.forEach(({ ends, levels }, i) => {
    shared.tunnels.value[i].copy(ends);
    shared.tunnelLevels.value[i].copy(levels);
  });
  shared.tunnelCount.value = tunnels.length;
  // Nothing reads these while there are none, so they needn't be sent for every object
  shared.tunnels.needsUpdate = shared.tunnelLevels.needsUpdate = tunnels.length > 0;
}

/** Finds how deep a point is inside a tunnel, and how far along it is. */
const tunnelCode = `
  uniform vec4 tunnels[${MAX_TUNNELS}];
  uniform vec2 tunnelLevels[${MAX_TUNNELS}];
  uniform int tunnelCount;
  vec2 tunnelAt(vec3 p) {
    vec2 found = vec2(0.0);
    for (int i = 0; i < ${MAX_TUNNELS}; i++) {
      if (i >= tunnelCount) break;
      vec2 axis = tunnels[i].zw - tunnels[i].xy;
      float len = length(axis);
      axis /= len;
      vec2 q = p.xz - tunnels[i].xy;
      float along = dot(q, axis);
      float over = p.y - mix(tunnelLevels[i].x, tunnelLevels[i].y, along / len);
      if (abs(q.x * axis.y - q.y * axis.x) < 6.8 && over < 7.6 && along > 0.0 && along < len) found = vec2(min(along, len - along), along);
    }
    return found;
  }`;

const placeVertex = `#include <project_vertex>
  vec4 placed = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    placed = instanceMatrix * placed;
  #endif
  vPlace = (modelMatrix * placed).xyz;`;

/** Uneven patches, from 0 to 1. */
const patchCode = `
  float dots(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float patches(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(dots(i), dots(i + vec2(1, 0)), f.x), mix(dots(i + vec2(0, 1)), dots(i + vec2(1, 1)), f.x), f.y);
  }`;

/** Sun, sky and headlight without the finer points of how surfaces reflect, for devices that can't keep up. */
const simpleLight = `
  vec3 view = normalize(vViewPosition);
  vec3 upward = viewMatrix[1].xyz;
  vec3 matte = diffuseColor.rgb * (1.0 - metalnessFactor);
  vec3 shine = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor);
  float gloss = 1.0 - roughnessFactor;
  float high = dot(normal, upward);
  vec3 around = high > 0.0 ? mix(skySide, skyTop, high) : mix(skySide, skyBelow, -high);
  reflectedLight.indirectDiffuse += matte * (around + getHemisphereLightIrradiance(hemisphereLights[0], normal) * RECIPROCAL_PI);
  float facing = max(dot(normal, directionalLights[0].direction), 0.0);
  reflectedLight.directDiffuse += matte * directionalLights[0].color * facing * RECIPROCAL_PI;
  vec3 bounce = reflect(-view, normal);
  float rise = dot(bounce, upward);
  vec3 seen = rise > 0.0 ? mix(skySide, skyTop, smoothstep(0.0, 0.6, rise)) : mix(skySide, skyBelow, min(-rise * 2.0, 1.0));
  float edge = 1.0 - max(dot(normal, view), 0.0);
  reflectedLight.indirectSpecular += seen * (shine + max(vec3(gloss) - shine, 0.0) * edge * edge * edge * edge * edge);
  if (gloss > 0.4 && facing > 0.0) {
    float spread = max(roughnessFactor * roughnessFactor, 0.06);
    reflectedLight.directSpecular += shine * directionalLights[0].color * facing * pow(max(dot(bounce, directionalLights[0].direction), 0.0), 0.5 / (spread * spread)) / (12.6 * spread * spread);
  }
  if (spotLights[0].color.r > 0.0) {
    IncidentLight beam;
    getSpotLightInfo(spotLights[0], -vViewPosition, beam);
    reflectedLight.directDiffuse += matte * beam.color * max(dot(normal, beam.direction), 0.0) * RECIPROCAL_PI;
  }`;

/**
 * Standard material that also knows about street glow, tunnels, snow and rain.
 * Its transparency channel goes above 1 on surfaces wet enough to mirror what is around them.
 */
export function cityMaterial(options: THREE.MeshStandardMaterialParameters, glow = 1, snow = 1, puddles = 0) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.85, ...options });
  // Lets the shader work out the true colour of a leaf's edge from how much of the leaf is in view
  if (options.alphaTest && options.map) options.map.premultiplyAlpha = true;
  const packed = options.metalnessMap !== undefined && options.metalnessMap === options.roughnessMap;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { streetAmount: { value: glow }, snowAmount: { value: snow }, puddleAmount: { value: puddles } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;\nvarying float vUp;")
      .replace("#include <project_vertex>", `${placeVertex}
        vec3 up = objectNormal;
        #ifdef USE_INSTANCING
          up = mat3(instanceMatrix) * up;
        #endif
        vUp = normalize(mat3(modelMatrix) * up).y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vPlace;
        varying float vUp;
        uniform vec3 streetLight;
        uniform float streetAmount;
        uniform float snow;
        uniform float snowAmount;
        uniform float frost;
        uniform float wet;
        uniform float puddleAmount;
        uniform vec3 groundPlane;
        uniform vec2 snowLine;
        uniform vec3 skyTop, skySide, skyBelow;
        ${patchCode}
        ${tunnelCode}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        #if defined(USE_MAP) && defined(USE_ALPHATEST)
          // Blurring for the distance darkens the edges of leaves and wears them away, so this puts both back
          diffuseColor.rgb /= max(sampledDiffuseColor.a, 0.05);
          vec2 texel = vMapUv * vec2(textureSize(map, 0));
          float blur = 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel))));
          diffuseColor.a *= 1.0 + max(blur, 0.0) * 0.25;
        #endif`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 tunnel = tunnelAt(vPlace);
        float inside = smoothstep(0.0, 28.0, tunnel.x);
        float lying = max(max(snow, frost), smoothstep(snowLine.x, snowLine.y, vPlace.y));
        if (lying * snowAmount > 0.0) {
          float level = vUp * (gl_FrontFacing ? 1.0 : -1.0);
          float away = distance(cameraPosition, vPlace);
          // Walls stay bare and flat ground is covered, however the snow has drifted
          float drift = level > 0.09 && level < 0.96 && away < 220.0 ? (patches(vPlace.xz * 0.5) * 0.6 + patches(vPlace.xz * 0.17) * 0.4 - 0.5) * 0.4 * (1.0 - smoothstep(60.0, 220.0, away)) : 0.0;
          float cover = smoothstep(0.3, 0.75, level + drift);
          // Settled snow in sunshine would dazzle at the brightness falling snow needs under cloud
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9) * mix(0.62, 1.0, snow), cover * lying * snowAmount * (1.0 - smoothstep(0.0, 6.0, tunnel.x)));
        }
        float soaked = wet * puddleAmount * (1.0 - lying) * (1.0 - inside) * smoothstep(0.85, 0.97, vUp * (gl_FrontFacing ? 1.0 : -1.0));
        float puddle = 0.0;
        if (soaked > 0.0) {
          puddle = smoothstep(0.48, 0.64, patches(vPlace.xz * 0.24) * 0.65 + patches(vPlace.xz * 0.9) * 0.35);
          diffuseColor.rgb *= 1.0 - 0.35 * puddle * soaked;
        }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.07, puddle * soaked);`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * streetLight * streetAmount * exp(-max(vPlace.y - dot(vec3(vPlace.xz, 1.0), groundPlane), 0.0) / 6.0) * (1.0 - inside);
        if (inside > 0.0) {
          float lamp = pow(0.5 + 0.5 * cos(tunnel.y * 0.314159), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.68, 0.36) * (0.05 + 0.42 * lamp) * inside;
        }`)
      // Buildings keep both of these in one picture, which only has to be looked up once
      .replace("#include <metalnessmap_fragment>", packed ? "float metalnessFactor = metalness * texelRoughness.b;" : "#include <metalnessmap_fragment>")
      .replace("#include <lights_physical_fragment>", `#ifdef SIMPLE
        ${simpleLight}
        #else
        #include <lights_physical_fragment>`)
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n#endif")
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>
        float daylight = mix(1.0, 0.03, inside);
        reflectedLight.directDiffuse *= daylight;
        reflectedLight.indirectDiffuse *= daylight;
        reflectedLight.directSpecular *= daylight;
        reflectedLight.indirectSpecular *= daylight;`)
      .replace("#include <fog_fragment>", `#ifdef USE_FOG
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * mix(1.0, 0.04, inside), smoothstep(fogNear, fogFar, vFogDepth));
      #endif
      gl_FragColor.a += soaked * mix(0.4, 1.0, puddle);`);
  };
  material.customProgramCacheKey = () => (packed ? "city-packed" : "city");
  describe(material);
  cityMaterials.add(material);
  return material;
}

/** Light-only material: adds to what is behind it and fades out in fog. */
export function lightFog<T extends THREE.Material>(material: T): T {
  material.transparent = true;
  material.depthWrite = false;
  // Leaves the transparency channel alone, as that says how wet the surface behind is
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = THREE.OneFactor;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  // Light adds up the same in any order, so the back needn't be drawn before the front
  material.forceSinglePass = true;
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

/** A flat upright panel facing one way. */
const panel = (w: number, h: number, turn: number, x: number, y: number, z: number, color: number) =>
  paint(new THREE.PlaneGeometry(w, h).rotateY(turn).translate(x, y, z), color);

export function tube(radius: number, height: number, x: number, y: number, z: number, color: number, segments = 10) {
  return paint(new THREE.CylinderGeometry(radius, radius, height, segments).translate(x, y, z), color);
}

/** Shares corners that are exactly alike, so that a detailed shape has far fewer of them to work out. */
export function weld(geometry: THREE.BufferGeometry) {
  if (geometry.index) return geometry;
  const list = Object.entries(geometry.attributes);
  const { count } = geometry.attributes.position;
  const width = list.reduce((sum, [, { itemSize }]) => sum + itemSize, 0);
  // One record for each corner, compared bit by bit
  const records = new Float32Array(count * width);
  let start = 0;
  for (const [, { array, itemSize }] of list) {
    for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) records[i * width + start + k] = array[i * itemSize + k];
    start += itemSize;
  }
  const bits = new Int32Array(records.buffer);
  const slots = 2 ** Math.ceil(Math.log2(count * 2));
  const table = new Int32Array(slots).fill(-1);
  const index = new Uint32Array(count);
  let kept = 0;
  const same = (a: number, b: number) => {
    for (let k = 0; k < width; k++) if (bits[a + k] !== bits[b + k]) return false;
    return true;
  };
  for (let i = 0; i < count; i++) {
    const from = i * width;
    let hash = 17;
    for (let k = 0; k < width; k++) hash = Math.imul(hash ^ bits[from + k], 0x01000193) ^ (hash >>> 15);
    let at = (hash >>> 0) & (slots - 1);
    while (table[at] >= 0 && !same(table[at] * width, from)) at = (at + 1) & (slots - 1);
    if (table[at] < 0) {
      // Those kept move to the front, over records that have already been read
      bits.copyWithin(kept * width, from, from + width);
      table[at] = kept++;
    }
    index[i] = table[at];
  }
  const g = new THREE.BufferGeometry();
  start = 0;
  for (const [name, { itemSize }] of list) {
    const packed = new Float32Array(kept * itemSize);
    for (let i = 0; i < kept; i++) for (let k = 0; k < itemSize; k++) packed[i * itemSize + k] = records[i * width + start + k];
    g.setAttribute(name, new THREE.BufferAttribute(packed, itemSize));
    start += itemSize;
  }
  g.setIndex(new THREE.BufferAttribute(kept < 65536 ? new Uint16Array(index) : index, 1));
  return g;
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
  /** What can still be made out from a long way off. */
  const far = [base];
  const edge = 0xd9d9d9;
  const edges = [-1, 1].flatMap((side) => [
    block(0.25, 0.9, length, side * (depth / 2 - 0.12), height + 0.45, 0, edge),
    block(depth, 0.9, 0.25, 0, height + 0.45, side * (length / 2 - 0.12), edge),
  ]);
  parts.push(...edges);

  if (balconies) {
    for (let floor = 1; floor < floors; floor++) {
      for (const side of [-1, 1]) {
        const x = side * (depth / 2 + 0.55);
        const y = floor * FLOOR;
        const shade = floor % 2 ? 0xf4f4f4 : 0xe6e6e6;
        far.push(
          panel(length - 0.3, 1.02, side * Math.PI / 2, side * (depth / 2 + 1.1), y + 0.55, 0, shade),
          ...[-1, 1].map((z) => panel(1.1, 1.02, z > 0 ? 0 : Math.PI, x, y + 0.55, z * (length / 2 - 0.15), 0xdddddd)),
          paint(new THREE.PlaneGeometry(1.1, length - 0.3).rotateX(Math.PI / 2).translate(x, y - 0.08, 0), 0xc8c8c8),
        );
        parts.push(block(1.1, 0.16, length - 0.3, x, y, 0, 0xc8c8c8));
        parts.push(block(0.09, 1.02, length - 0.3, side * (depth / 2 + 1.06), y + 0.55, 0, shade));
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
  const tower = block(3.2, 2.7, 3.4, -depth * 0.18, roof + 1.35, length * 0.22, 0xc9c9c9);
  parts.push(tower);
  far.push(...edges, tower, tube(0.95, 1.7, -depth * 0.18, roof + 3.7, length * 0.22, 0xe3e6e6, 6));
  parts.push(tube(0.95, 1.7, -depth * 0.18, roof + 3.7, length * 0.22, 0xe3e6e6, 12));
  for (let i = 0; i < 3; i++) {
    parts.push(block(1, 1.1, 0.9, depth * 0.24, roof + 0.7, -length * 0.3 + i * 1.5, 0x9ea2a4));
  }
  parts.push(tube(0.035, 4, depth * 0.1, roof + 2, length * 0.05, 0x4c4f52, 5));
  parts.push(block(0.03, 0.03, 1.3, depth * 0.1, roof + 3.7, length * 0.05, 0x4c4f52));
  const geometry = merge(parts);
  if (balconies) geometry.userData.far = merge(far);
  return geometry;
}

/** Tree shapes give way to their simpler versions beyond this many metres. */
const TREE_DETAIL = 130;

/** Two-sided picture of leaves, shaded as part of a rounded treetop and darker towards the inside and underneath. */
export function leafCard(card: THREE.BufferGeometry, outward: (p: THREE.Vector3) => THREE.Vector3, light: (p: THREE.Vector3) => number) {
  const back = card.clone();
  const index = back.index!.array;
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  return [card, back].map((g) => {
    const { position, normal } = g.attributes;
    const colors = new Float32Array(position.count * 3);
    const p = new THREE.Vector3();
    for (let v = 0; v < position.count; v++) {
      p.fromBufferAttribute(position, v);
      const n = outward(p);
      normal.setXYZ(v, n.x, n.y, n.z);
      colors.fill(light(p), v * 3, v * 3 + 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return g;
  });
}

/**
 * Random numbers for drawing one tree. It always uses up the same amount of the route's own random numbers,
 * so that redesigning a tree doesn't move everything that is placed after it.
 */
function treeRandom(random: () => number, used: number) {
  let seed = 1 + Math.floor(random() * 1e9);
  for (let i = 1; i < used; i++) random();
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

interface Treetop {
  lobes: number;
  cards: number;
  size: number;
  /** How far the middles of the lobes lie from the centre, in each direction. */
  spread: [number, number, number];
  lobe: number;
}

/** Leaves gathered into several rounded lobes, with fewer, larger cards standing in for them further away. */
function treetop(random: () => number, near: Treetop, far: Pick<Treetop, "cards" | "size">) {
  const point = () => new THREE.Vector3(random() - 0.5, random() - 0.45, random() - 0.5).normalize();
  const spread = new THREE.Vector3(...near.spread);
  // The first lobe fills the middle, and the rest are spaced evenly round it at different heights
  const middles = Array.from({ length: near.lobes }, (_, i) => {
    if (!i) return new THREE.Vector3(0, near.spread[1] * 0.45, 0);
    const angle = (i / (near.lobes - 1)) * Math.PI * 2 + random() * 0.7;
    return new THREE.Vector3(Math.cos(angle), (i % 3) * 0.55 - 0.5 + random() * 0.3, Math.sin(angle)).multiply(spread);
  });
  const edge = Math.max(...near.spread) + near.lobe;
  const light = (p: THREE.Vector3) => 0.42 + 0.5 * Math.min(p.length() / edge, 1) ** 1.6 + 0.2 * Math.min(Math.max(p.y / edge, -1), 1);
  const turned = (size: number) => new THREE.PlaneGeometry(size, size).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(random() * 6, random() * 6, random() * 6)));
  const lift = new THREE.Vector3(0, 0.35, 0);
  const grow = ({ cards, size }: Pick<Treetop, "cards" | "size">, place: (i: number) => { middle: THREE.Vector3; at: THREE.Vector3 }) =>
    merge(Array.from({ length: cards }, (_, i) => {
      const { middle, at } = place(i);
      const outward = (p: THREE.Vector3) => p.clone().sub(middle).normalize().multiplyScalar(0.6).add(p.clone().normalize()).add(lift).normalize();
      return leafCard(turned(size * (0.8 + random() * 0.4)).translate(at.x, at.y, at.z), outward, light);
    }).flat());
  const geometry = grow(near, (i) => {
    const middle = middles[i % near.lobes];
    return { middle, at: point().multiplyScalar(near.lobe * (0.55 + random() * 0.5)).add(middle) };
  });
  const middle = new THREE.Vector3();
  geometry.userData.far = grow(far, () => ({ middle, at: point().multiply(spread).multiplyScalar(0.75 + random() * 0.45) }));
  geometry.userData.simpler = TREE_DETAIL;
  return geometry;
}

/** The leafy top of a street or garden tree, about two metres across each way. */
export const crownGeometry = (random: () => number) =>
  treetop(treeRandom(random, 322), { lobes: 8, cards: 84, size: 1.05, spread: [1.12, 0.85, 1.12], lobe: 0.72 }, { cards: 26, size: 1.65 });

/** A tall palm with a slightly leaning trunk and drooping fronds. */
export function palmGeometry() {
  const lean = (y: number) => 0.012 * y * y;
  const trunk = merge(Array.from({ length: 7 }, (_, i) => {
    const y = i * 1.05;
    return paint(new THREE.CylinderGeometry(0.15 - i * 0.008, 0.18 - i * 0.008, 1.1, 7, 1, true).rotateZ(-0.024 * y).translate(lean(y + 0.5), y + 0.5, 0), i % 2 ? 0x8a7358 : 0x7a654c);
  }));
  const top = new THREE.Vector3(lean(7.3), 7.3, 0);
  const frond = (turn: number, droop: number, color: number) => {
    const g = new THREE.PlaneGeometry(0.95, 3.4, 2, 6).translate(0, 1.7, 0);
    const { position } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const along = position.getY(i) / 3.4;
      const across = position.getX(i) * Math.sin(Math.PI * (0.12 + along * 0.86)) ** 0.7;
      position.setXYZ(i, across, 0.9 * Math.sin(along * 1.9) - droop * along * along - Math.abs(across) * 0.55, -along * 3.1);
    }
    g.computeVertexNormals();
    const back = g.clone();
    const index = back.index!.array;
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
    back.computeVertexNormals();
    return [g, back].map((side) => paint(side.rotateY(turn).translate(top.x, top.y, top.z), color));
  };
  const leaves = merge(Array.from({ length: 13 }, (_, i) => frond(i * 2.4, 1 + (i % 3) * 0.75, [0x4f7a3a, 0x5f8d42, 0x3f6a32][i % 3])).flat());
  return { trunk, leaves };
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

/** Two-storey house with a tiled roof. The ridge runs along the track. */
export function houseGeometry(random: () => number, bays: number, depth: number, rustic = false) {
  const length = bays * BAY;
  const floors = rustic ? 1 : 2;
  const height = floors * 2.9;
  const body = paint(new THREE.BoxGeometry(depth, height, length).translate(0, height / 2, 0), 0xffffff, true);
  const { uv } = body.attributes;
  const u0 = Math.floor(random() * 8) / 8;
  const v0 = Math.floor(random() * 8) / 8;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 6);
    const across = face < 2 ? bays : Math.max(1, Math.round(depth / BAY));
    if (face === 2 || face === 3) uv.setXY(i, 0.004, 0.004);
    else uv.setXY(i, u0 + (uv.getX(i) * across) / 8, v0 + (uv.getY(i) * floors) / 8);
  }
  const tiles = [0x39424f, 0x4a3b34, 0x2f3a3f, 0x5a4038][Math.floor(random() * 4)];
  const gable = (w: number, d: number, rise: number, y: number, x = 0, color = tiles) => {
    const shape = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, 0.16], [0, rise], [-w / 2, 0.16]].map(([a, b]) => new THREE.Vector2(a, b)));
    return paint(new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }).translate(x, y, -d / 2), color);
  };
  const parts = [
    body,
    gable(depth - 0.1, length - 0.1, 2.05, height, 0, 0xe2ded4),
    gable(depth + 1.3, length + 1, 2.4, height - 0.02),
    block(0.34, 0.24, length + 1.1, 0, height + 2.42, 0, 0x272d35),
  ];
  // The painted end wall would show through the roof, so keep it just inside
  parts[1].scale(0.98, 0.94, 1.11);
  for (const side of [-1, 1]) {
    if (!rustic) parts.push(block(1.1, 0.14, length * 0.92, side * (depth / 2 + 0.5), 2.85, 0, tiles));
    parts.push(block(1, 0.95, length * 0.4, side * (depth / 2 + 0.45), rustic ? -2 : 3.55, length * 0.18, 0xd9d5cb));
    for (let i = 0; i < 4; i++) parts.push(block(0.12, 0.24, 0.07, side * (depth / 2 + 0.62), height - 0.1, (i - 1.5) * length * 0.27, 0x4b3a2e));
  }
  parts.push(block(0.5, 1.4, 0.5, depth * 0.2, height + 1.9, -length * 0.3, 0x8d8a84));
  const geometry = merge(parts);
  geometry.userData.far = merge(parts.slice(0, 3));
  return geometry;
}

/** A broad tree for hillsides, about two units across. */
export const woodlandGeometry = (random: () => number) =>
  treetop(treeRandom(random, 105), { lobes: 7, cards: 32, size: 1.45, spread: [0.95, 0.72, 0.95], lobe: 0.62 }, { cards: 15, size: 2.2 });
