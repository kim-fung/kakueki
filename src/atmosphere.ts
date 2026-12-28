import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { Route } from "./track.ts";

export const QUALITIES = ["low", "medium", "high"] as const;
export type Quality = (typeof QUALITIES)[number];

const SETTINGS: Record<Quality, { pixelRatio: number; shadows: number; bloom: boolean; rain: number; distance: number }> = {
  low: { pixelRatio: 1, shadows: 0, bloom: false, rain: 1500, distance: 600 },
  medium: { pixelRatio: 1.25, shadows: 1024, bloom: false, rain: 4000, distance: 1000 },
  high: { pixelRatio: 1.5, shadows: 2048, bloom: true, rain: 7000, distance: 1200 },
};

const SUN = new THREE.Vector3(-0.62, 0.36, -0.42).normalize();
const SKY_WIDTH = 1024;
const SKY_HEIGHT = 512;

function noise(x: number, y: number) {
  const hash = (a: number, b: number) => {
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const top = hash(xi, yi) + (hash(xi + 1, yi) - hash(xi, yi)) * u;
  const bottom = hash(xi, yi + 1) + (hash(xi + 1, yi + 1) - hash(xi, yi + 1)) * u;
  return top + (bottom - top) * v;
}

function clouds(x: number, y: number) {
  let sum = 0;
  let amplitude = 0.5;
  for (let i = 0; i < 5; i++) {
    sum += noise(x, y) * amplitude;
    x = x * 2.03 + 17;
    y = y * 2.03 + 9;
    amplitude /= 2;
  }
  return sum;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

const FOG = { evening: new THREE.Color(0.72, 0.43, 0.29), night: new THREE.Color(0.03, 0.028, 0.036) };

/** Paints a high dynamic range sky that also lights the scene. */
function skyTexture(night: boolean) {
  const data = new Uint16Array(SKY_WIDTH * SKY_HEIGHT * 4);
  const fog = night ? FOG.night : FOG.evening;
  const color = [0, 0, 0];
  const mix = (target: number[], t: number) => {
    for (let i = 0; i < 3; i++) color[i] += (target[i] - color[i]) * t;
  };
  for (let py = 0; py < SKY_HEIGHT; py++) {
    const elevation = ((py + 0.5) / SKY_HEIGHT - 0.5) * Math.PI;
    const y = Math.sin(elevation);
    for (let px = 0; px < SKY_WIDTH; px++) {
      const azimuth = ((px + 0.5) / SKY_WIDTH - 0.5) * Math.PI * 2;
      const x = Math.cos(azimuth) * Math.cos(elevation);
      const z = Math.sin(azimuth) * Math.cos(elevation);
      color[0] = fog.r;
      color[1] = fog.g;
      color[2] = fog.b;
      if (y > 0) {
        const cloud = clouds((x / (y + 0.12)) * 1.3 + 40, (z / (y + 0.12)) * 1.3 + 40);
        if (night) {
          mix([0.012, 0.014, 0.022], smooth(0, 0.5, y));
          mix([0.05, 0.042, 0.045], smooth(0.4, 0.75, cloud) * 0.7);
        } else {
          const sun = Math.max(x * SUN.x + y * SUN.y + z * SUN.z, 0);
          mix([0.62, 0.42, 0.42], smooth(0, 0.16, y));
          mix([0.1, 0.19, 0.46], smooth(0.1, 0.55, y));
          mix([1.7, 0.78, 0.3], sun ** 3 * 0.6);
          const cover = smooth(0.54, 0.74, cloud) * smooth(0.02, 0.2, y);
          const shade = smooth(0.5, 0.85, cloud);
          mix([1.25 - shade * 0.7, 0.68 - shade * 0.3, 0.5 - shade * 0.1], cover * 0.75);
          const disc = sun ** 900 * 14 + sun ** 60 * 0.8;
          color[0] += disc;
          color[1] += disc * 0.7;
          color[2] += disc * 0.4;
        }
        const haze = 1 - smooth(0, 0.1, y);
        mix([fog.r, fog.g, fog.b], haze * 0.8);
      }
      const n = (py * SKY_WIDTH + px) * 4;
      for (let i = 0; i < 3; i++) data[n + i] = THREE.DataUtils.toHalfFloat(color[i]);
      data[n + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const texture = new THREE.DataTexture(data, SKY_WIDTH, SKY_HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createRain() {
  const count = SETTINGS.high.rain;
  const seeds = new Float32Array(count * 6);
  const ends = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const seed = [Math.random(), Math.random(), Math.random()];
    seeds.set([...seed, ...seed], i * 6);
    ends.set([0, 1], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute("end", new THREE.BufferAttribute(ends, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 }, motion: { value: new THREE.Vector3() } },
    vertexShader: `
      attribute float end;
      uniform float time;
      uniform vec3 motion;
      varying float vAlpha;
      void main() {
        vec3 size = vec3(36.0, 20.0, 36.0);
        vec3 fall = vec3(-0.8, -9.5, 0.4);
        vec3 p = mod(position * size + fall * time - cameraPosition, size) - size * 0.5;
        float near = length(p);
        p += (motion - fall) * 0.022 * end;
        vAlpha = 0.3 * smoothstep(2.2, 5.0, near) * (1.0 - smoothstep(10.0, 18.0, near)) * (1.0 - end * 0.7);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + cameraPosition, 1.0);
      }`,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vec3(0.62, 0.68, 0.8), vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.visible = false;
  return { lines, material, geometry };
}

/** Owns the sky, lighting, rain and final image, which all change with the weather. */
export class Atmosphere {
  readonly scene = new THREE.Scene();
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private sun = new THREE.DirectionalLight(0xffb27a, 4.2);
  private hemisphere = new THREE.HemisphereLight(0xa9b6dd, 0x6b5648, 0.5);
  private headlight = new THREE.SpotLight(0xfff0d6, 0, 130, 0.42, 0.7, 1.1);
  private fog = new THREE.Fog(0xffffff, 100, 1000);
  private rain = createRain();
  private skies = new Map<boolean, { sky: THREE.Texture; light: THREE.Texture }>();
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private night = false;
  private exposure = 1;
  private adaptation = 1;
  private quality: Quality = "high";

  constructor(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.camera = camera;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const { scene, sun } = this;
    scene.fog = this.fog;
    sun.shadow.normalBias = 0.12;
    sun.shadow.bias = -0.0004;
    const area = sun.shadow.camera;
    area.left = area.bottom = -95;
    area.right = area.top = 95;
    area.near = 1;
    area.far = 420;
    scene.add(sun, sun.target, this.hemisphere, this.headlight, this.headlight.target, this.rain.lines);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.5, 1.1);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  setQuality(quality: Quality) {
    this.quality = quality;
    const { shadows, rain } = SETTINGS[quality];
    this.renderer.shadowMap.enabled = shadows > 0;
    if (shadows > 0 && this.sun.shadow.mapSize.x !== shadows) {
      this.sun.shadow.mapSize.set(shadows, shadows);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.rain.geometry.setDrawRange(0, rain * 2);
    this.applyLight();
    this.resize();
  }

  setRainyNight(on: boolean) {
    this.night = on;
    let entry = this.skies.get(on);
    if (!entry) {
      const sky = skyTexture(on);
      const generator = new THREE.PMREMGenerator(this.renderer);
      entry = { sky, light: generator.fromEquirectangular(sky).texture };
      generator.dispose();
      this.skies.set(on, entry);
    }
    this.scene.background = entry.sky;
    this.scene.environment = entry.light;
    this.applyLight();
  }

  private applyLight() {
    const { night, sun, fog } = this;
    const { shadows, distance } = SETTINGS[this.quality];
    sun.intensity = night ? 0 : 7;
    sun.visible = !night;
    sun.castShadow = !night && shadows > 0;
    this.hemisphere.intensity = night ? 0.12 : 0.35;
    this.scene.environmentIntensity = night ? 1.5 : 0.8;
    this.headlight.intensity = night ? 38 : 0;
    this.headlight.visible = night;
    this.exposure = night ? 1.05 : 0.95;
    fog.color.copy(night ? FOG.night : FOG.evening);
    fog.near = night ? 40 : 110;
    fog.far = night ? distance * 0.65 : distance;
    this.camera.far = distance + 60;
    this.camera.updateProjectionMatrix();
    this.bloom.strength = night ? 0.2 : 0.1;
  }

  resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, SETTINGS[this.quality].pixelRatio));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(innerWidth, innerHeight);
  }

  /** How far ahead anything can be seen. */
  get reach(): number {
    return this.camera.far;
  }

  update(time: number, dt: number, route: Route, trainPosition: number, speed: number) {
    // Eyes take a moment to adjust between daylight and tunnels
    const target = route.inTunnel(trainPosition) ? 1.7 : 1;
    this.adaptation += (target - this.adaptation) * Math.min(dt * 1.4, 1);
    this.renderer.toneMappingExposure = this.exposure * this.adaptation;
    this.rain.lines.visible = this.night && !route.inTunnel(trainPosition, -4);

    const focus = route.trackAt(trainPosition + 35);
    // Moving in whole steps stops shadow edges from shimmering
    const grid = 6;
    const x = Math.round(focus.x / grid) * grid;
    const z = Math.round(focus.z / grid) * grid;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x + SUN.x * 200, SUN.y * 200, z + SUN.z * 200);

    const nose = route.trackAt(trainPosition + 0.5);
    const ahead = route.trackAt(trainPosition + 45);
    this.headlight.position.set(nose.x, 1.7, nose.z);
    this.headlight.target.position.set(ahead.x, -0.4, ahead.z);

    this.rain.material.uniforms.time.value = time;
    this.rain.material.uniforms.motion.value.set(Math.sin(nose.heading) * speed, 0, -Math.cos(nose.heading) * speed);
  }

  render() {
    if (SETTINGS[this.quality].bloom) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
