import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import type { Conditions } from "./kit.ts";
import type { Seen } from "./layout.ts";
import { setSimple, setSkyLight } from "./models.ts";
import type { Time, Weather } from "./service.ts";
import { Relight } from "./relight.ts";
import { FinishPass, Glow, Reflections, SoftShading } from "./shading.ts";
import { keepShadows } from "./shadows.ts";
import { sunAt, sunDuring, type Rise, type Sun } from "./sun.ts";
import type { Route } from "./track.ts";

export const QUALITIES = ["low", "medium", "high"] as const;
export type Quality = (typeof QUALITIES)[number];

const SETTINGS: Record<Quality, { pixelRatio: number; shadows: number; bloom: boolean; drops: number; distance: number }> = {
  low: { pixelRatio: 1, shadows: 0, bloom: false, drops: 800, distance: 400 },
  medium: { pixelRatio: 1.25, shadows: 1024, bloom: false, drops: 4000, distance: 1000 },
  high: { pixelRatio: 1.5, shadows: 3072, bloom: true, drops: 7000, distance: 1200 },
};

/** Milliseconds to wait at most for surfaces to be ready, after which the rest are finished along the way. */
const PATIENCE = 6000;
/** Each step down in sharpness that is tried before turning off any effects. */
const SOFTER = 0.125;
/** The fewest pixels to draw for each one on the page. The lowest setting has nothing else left to turn off, so it goes further. */
const SOFTEST = { low: 0.6, medium: 1.2, high: 1.2 };
/** Shares of the viewing distance to fall back on once the picture can't get any softer. */
const NEARER = [1, 0.75, 0.55];

/** Colours are linear RGB and can go above 1. */
interface Look {
  zenith: number[];
  horizon: number[];
  fog: number[];
  /** Light scattered around the sun. */
  glow: number[];
  sun: number[];
  sunPower: number;
  sky: number;
  ambient: number;
  exposure: number;
  /** How much lamps, windows and signs are lit. */
  lamps: number;
  stars: number;
}

/** The look of a clear sky at different sun heights, blended in between. */
const LOOKS: [height: number, look: Look][] = [
  [-13, {
    zenith: [0.006, 0.01, 0.024], horizon: [0.03, 0.034, 0.055], fog: [0.026, 0.028, 0.042], glow: [0, 0, 0],
    sun: [0.5, 0.64, 1], sunPower: 0.55, sky: 1.6, ambient: 0.14, exposure: 1.1, lamps: 1, stars: 1,
  }],
  [-6, {
    zenith: [0.022, 0.045, 0.14], horizon: [0.24, 0.15, 0.19], fog: [0.105, 0.085, 0.13], glow: [0.75, 0.26, 0.14],
    sun: [0.5, 0.5, 0.8], sunPower: 0, sky: 1.35, ambient: 0.2, exposure: 1.15, lamps: 0.92, stars: 0.35,
  }],
  [0, {
    zenith: [0.06, 0.12, 0.34], horizon: [0.68, 0.33, 0.25], fog: [0.44, 0.26, 0.22], glow: [1.7, 0.56, 0.2],
    sun: [1, 0.36, 0.13], sunPower: 1.6, sky: 1.05, ambient: 0.3, exposure: 1.05, lamps: 0.66, stars: 0,
  }],
  [9, {
    zenith: [0.1, 0.2, 0.5], horizon: [0.72, 0.5, 0.42], fog: [0.66, 0.45, 0.33], glow: [1.6, 0.86, 0.42],
    sun: [1, 0.64, 0.35], sunPower: 6.6, sky: 0.85, ambient: 0.35, exposure: 0.95, lamps: 0.34, stars: 0,
  }],
  [20, {
    zenith: [0.09, 0.22, 0.58], horizon: [0.58, 0.62, 0.7], fog: [0.6, 0.6, 0.62], glow: [1.4, 1.1, 0.75],
    sun: [1, 0.83, 0.62], sunPower: 6, sky: 0.8, ambient: 0.4, exposure: 0.9, lamps: 0.1, stars: 0,
  }],
  [40, {
    zenith: [0.07, 0.2, 0.58], horizon: [0.46, 0.64, 0.86], fog: [0.5, 0.63, 0.78], glow: [1.1, 1.05, 0.95],
    sun: [1, 0.94, 0.84], sunPower: 4.7, sky: 0.8, ambient: 0.4, exposure: 0.86, lamps: 0.02, stars: 0,
  }],
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixAll = (a: number[], b: number[], t: number) => a.map((v, i) => mix(v, b[i], t));
const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

function lookAt(height: number): Look {
  const last = LOOKS[LOOKS.length - 1];
  if (height >= last[0]) return last[1];
  const i = Math.max(LOOKS.findIndex(([h]) => h > height), 1);
  const [[h0, a], [h1, b]] = [LOOKS[i - 1], LOOKS[i]];
  const t = clamp01((height - h0) / (h1 - h0));
  return Object.fromEntries(Object.entries(a).map(([key, value]) => {
    const other = b[key as keyof Look];
    return [key, Array.isArray(value) ? mixAll(value, other as number[], t) : mix(value, other as number, t)];
  })) as unknown as Look;
}

interface WeatherEffect {
  /** How completely clouds hide the sun. */
  overcast: number;
  cover: number;
  /** Share of the normal viewing distance. */
  view: number;
  near: number;
  wet: number;
  snow: number;
  /** Brightness of the cloud layer, relative to a clear sky. */
  shade: number;
  /** How high up the sky the mist reaches, and how pale it is. */
  haze: number;
  pale: number;
  /** How much rain and snow is falling. */
  rain: number;
  flakes: number;
}

const WEATHER: Record<Weather, WeatherEffect> = {
  clear: { overcast: 0, cover: 0.42, view: 1, near: 110, wet: 0, snow: 0, shade: 1, haze: 0.13, pale: 1, rain: 0, flakes: 0 },
  rain: { overcast: 0.95, cover: 0.95, view: 0.65, near: 40, wet: 1, snow: 0, shade: 0.62, haze: 0.29, pale: 1, rain: 1, flakes: 0 },
  snow: { overcast: 0.85, cover: 0.95, view: 0.42, near: 14, wet: 0.35, snow: 1, shade: 1, haze: 0.5, pale: 1.12, rain: 0, flakes: 1 },
  fog: { overcast: 0.8, cover: 0.8, view: 0.24, near: 3, wet: 0.4, snow: 0, shade: 0.95, haze: 0.95, pale: 1.12, rain: 0, flakes: 0 },
};
/** Seconds for the sky to change, for streets to get wet or snowy, and for them to clear again. */
const TURNING = 16;
const SETTLING = 14;
const CLEARING = 40;
/** The sky relights the scene in this many steps as the weather changes. */
const RELIGHTS = 14;

const SKY_VERTEX = `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position.z = gl_Position.w * 0.99999;
  }`;

const SKY_FRAGMENT = `
  varying vec3 vDirection;
  uniform vec3 zenith, horizon, fog, glow, sunDirection, moonDirection, cloudLight, cloudShade;
  uniform float cover, haze, stars, disc, drift, harvest;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float clouds(vec2 p) {
    float sum = 0.0;
    float size = 0.5;
    for (int i = 0; i < 5; i++) {
      sum += noise(p) * size;
      p = p * 2.03 + 17.0;
      size *= 0.5;
    }
    return sum;
  }

  void main() {
    vec3 d = normalize(vDirection);
    float y = max(d.y, 0.0);
    vec3 color = mix(fog, fog * 0.55, smoothstep(0.0, 0.5, -d.y));
    if (d.y >= 0.0) {
    color = mix(horizon, zenith, smoothstep(0.0, 0.5, y));
    float facing = max(dot(d, normalize(vec3(sunDirection.x, max(sunDirection.y, 0.0), sunDirection.z))), 0.0);
    color += glow * (pow(facing, 3.0) * 0.28 + pow(facing, 12.0) * 0.35) * (1.0 - smoothstep(0.1, 0.75, y));

    if (stars > 0.0) {
      vec2 grid = vec2(atan(d.z, d.x) * 170.0, d.y * 200.0);
      float star = hash(floor(grid));
      float point = 1.0 - smoothstep(0.0, 0.3, length(fract(grid) - 0.5));
      color += vec3(0.8, 0.88, 1.0) * step(0.991, star) * point * (0.35 + 2.0 * fract(star * 713.0)) * stars * smoothstep(0.04, 0.3, y);
      float moon = dot(d, moonDirection);
      // The harvest moon is larger and golden, with its darker plains showing
      vec3 shine = mix(vec3(0.9, 0.94, 1.0), vec3(1.0, 0.82, 0.5), harvest);
      float plains = harvest * 0.4 * smoothstep(0.4, 0.62, noise(d.xy * 46.0) * 0.65 + noise(d.zy * 95.0) * 0.35);
      float face = smoothstep(mix(0.99965, 0.9983, harvest), mix(0.99975, 0.9985, harvest), moon) * mix(2.6, 1.5, harvest) * (1.0 - plains);
      color += shine * (face + pow(max(moon, 0.0), mix(900.0, 260.0, harvest)) * mix(0.12, 0.3, harvest)) * stars * disc;
    }

    vec2 plane = d.xz / (y + 0.12) * 1.3 + 40.0 + drift;
    float cloud = clouds(plane);
    float edge = mix(0.72, 0.18, cover);
    float amount = smoothstep(edge, edge + 0.22, cloud) * smoothstep(0.01, 0.2, y);
    vec3 lit = cloudLight + glow * pow(facing, 4.0) * 0.5;
    color = mix(color, mix(lit, cloudShade, smoothstep(edge + 0.06, edge + 0.42, cloud)), amount * mix(0.8, 0.97, cover));

    float spot = max(dot(d, sunDirection), 0.0);
    color += glow * (pow(spot, 1800.0) * 6.0 + pow(spot, 90.0) * 0.5) * disc * (1.0 - amount * 0.85);
    color = mix(color, fog, (1.0 - smoothstep(0.0, haze, y)) * 0.9);
    }
    gl_FragColor = vec4(max(color, 0.0), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function createSky() {
  const vectors = ["zenith", "horizon", "fog", "glow", "sunDirection", "moonDirection", "cloudLight", "cloudShade"] as const;
  const numbers = ["cover", "haze", "stars", "disc", "drift", "harvest"] as const;
  const uniforms = {
    ...Object.fromEntries(vectors.map((name) => [name, { value: new THREE.Vector3() }])) as Record<(typeof vectors)[number], { value: THREE.Vector3 }>,
    ...Object.fromEntries(numbers.map((name) => [name, { value: 0 }])) as Record<(typeof numbers)[number], { value: number }>,
  };
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false,
  });
  const geometry = new THREE.IcosahedronGeometry(10, 4);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  // Drawn after everything solid, so that only the sky still showing has to be worked out
  mesh.renderOrder = 1000;
  /** A second copy on its own, used to light the scene with the sky. */
  const surroundings = new THREE.Scene();
  const copy = new THREE.Mesh(geometry, material);
  copy.frustumCulled = false;
  surroundings.add(copy);
  return { mesh, surroundings, uniforms };
}

/** Rain streaks or snowflakes in a box that follows the camera. */
function createPrecipitation(snow: boolean) {
  const count = SETTINGS.high.drops;
  const ends = snow ? 1 : 2;
  const seeds = new Float32Array(count * ends * 3);
  const end = new Float32Array(count * ends);
  for (let i = 0; i < count; i++) {
    const seed = [Math.random(), Math.random(), Math.random()];
    for (let k = 0; k < ends; k++) {
      seeds.set(seed, (i * ends + k) * 3);
      end[i * ends + k] = k;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute("end", new THREE.BufferAttribute(end, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      time: { value: 0 }, motion: { value: new THREE.Vector3() },
      light: { value: new THREE.Color() }, pixels: { value: 1 },
      shelter: { value: new THREE.Matrix4() }, room: { value: 0 },
    },
    vertexShader: `
      attribute float end;
      uniform float time, pixels;
      uniform vec3 motion;
      // The room the camera is in, if any, and half its length
      uniform mat4 shelter;
      uniform float room;
      varying float vAlpha;
      void main() {
        vec3 size = vec3(36.0, 20.0, 36.0);
        vec3 fall = ${snow ? "vec3(-0.5, -1.5, 0.3)" : "vec3(-0.8, -9.5, 0.4)"};
        vec3 p = position * size + fall * time;
        ${snow ? "p.xz += sin(time * vec2(0.9, 0.7) + position.yx * 40.0) * 0.45;" : ""}
        p = mod(p - cameraPosition, size) - size * 0.5;
        float near = length(p);
        ${snow ? "" : "p += (motion - fall) * 0.022 * end;"}
        vAlpha = ${snow ? "0.85" : "0.3"} * smoothstep(2.2, 5.0, near) * (1.0 - smoothstep(10.0, 18.0, near)) * (1.0 - end * 0.7);
        vec3 inside = (shelter * vec4(p + cameraPosition, 1.0)).xyz;
        if (room > 0.0 && abs(inside.x) < 1.45 && abs(inside.z) < room && inside.y > 0.9 && inside.y < 3.8) vAlpha = 0.0;
        gl_Position = projectionMatrix * viewMatrix * vec4(p + cameraPosition, 1.0);
        gl_PointSize = pixels * (0.03 + position.x * 0.035) / gl_Position.w;
      }`,
    fragmentShader: `
      varying float vAlpha;
      uniform vec3 light;
      void main() {
        ${snow ? "float round = 1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5));" : "float round = 1.0;"}
        gl_FragColor = vec4(light, vAlpha * round);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const object = snow ? new THREE.Points(geometry, material) : new THREE.LineSegments(geometry, material);
  object.frustumCulled = false;
  object.visible = false;
  return { object, material, geometry, ends };
}

/** Draws solid things nearest first, so that whatever they hide is never coloured in. */
const nearestFirst = (a: THREE.RenderItem, b: THREE.RenderItem) =>
  a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || Math.abs(a.z) - Math.abs(b.z) || a.id - b.id;

const matrix = new THREE.Matrix4();

/** Owns the sky, lighting, rain, snow and final image, which all change with the time and weather. */
export class Atmosphere {
  readonly scene = new THREE.Scene();
  /** How lit, wet and snowy the world should look right now. */
  readonly conditions: Conditions = { night: 0, wet: 0, snow: 0, mirrored: 0, late: 0 };
  /** Called just before drawing, with what is in view. */
  trim: (seen: Seen) => void = () => {};
  private view = new THREE.Frustum();
  private lit = new THREE.Frustum();
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private light = new THREE.DirectionalLight(0xffffff, 1);
  private hemisphere = new THREE.HemisphereLight(0xffffff, 0x6b5648, 0.5);
  private headlight = new THREE.SpotLight(0xfff0d6, 0, 130, 0.42, 0.7, 1.1);
  private fog = new THREE.Fog(0xffffff, 100, 1000);
  private sky = createSky();
  private rain = createPrecipitation(false);
  private snow = createPrecipitation(true);
  private relight: Relight;
  private shadows: ReturnType<typeof keepShadows>;
  private composer: EffectComposer;
  private bloom: Glow;
  private reflections: Reflections;
  private quality: Quality = "high";
  /** How far the picture has been softened on a screen with very fine pixels. */
  private softened = 0;
  /** Which share of the viewing distance is in use. */
  private nearer = 0;
  private time: Time = "sunset";
  private weather: Weather = "clear";
  /** The weather as it looks now, what it is changing from, and how far the change has got from 0 to 1. */
  private effect: WeatherEffect = { ...WEATHER.clear };
  private before: WeatherEffect = this.effect;
  private turning = 1;
  private litTurning = 1;
  private course?: Rise;
  /** Mirrors the sun's path, so it can set over the sea. */
  private flipped = false;
  private height = NaN;
  /** Not a number when the scene has to be relit at once. */
  private litHeight = NaN;
  private bearing = 0;
  private litBearing = 0;
  /** Whether the sky has moved on again before the scene was relit. */
  private behind = false;
  /** Compass bearing of the harvest moon, in radians. */
  private moonrise = 0;
  private lightDirection = new THREE.Vector3(0, 1, 0);
  private exposure = 1;
  private adaptation = 1;

  constructor(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.camera = camera;
    this.relight = new Relight(renderer);
    this.shadows = keepShadows(renderer, this.light, camera);
    // Losing the graphics card, as phones do in the background, takes the kept shadows and the light of the sky with it
    renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.shadows = keepShadows(renderer, this.light, camera);
      this.relight.clear();
      this.scene.environment = null;
      this.height = this.litHeight = NaN;
    });
    renderer.setOpaqueSort(nearestFirst);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const { scene, light } = this;
    scene.fog = this.fog;
    light.shadow.normalBias = 0.12;
    light.shadow.bias = -0.0004;
    const area = light.shadow.camera;
    area.left = area.bottom = -110;
    area.right = area.top = 110;
    area.near = 1;
    area.far = 420;
    area.updateProjectionMatrix();
    scene.add(
      light, light.target, this.hemisphere, this.headlight, this.headlight.target,
      this.sky.mesh, this.rain.object, this.snow.object,
    );

    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    });
    this.composer = new EffectComposer(renderer, target);
    this.bloom = new Glow(0.2, 0.5, 1.1);
    const shading = new SoftShading(camera);
    this.reflections = new Reflections(camera, shading);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(shading);
    this.composer.addPass(this.reflections);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new FinishPass(camera, shading, this.reflections, this.bloom, this.fog));
  }

  setQuality(quality: Quality) {
    this.quality = quality;
    this.softened = this.nearer = 0;
    setSimple(quality === "low");
    const { shadows } = SETTINGS[quality];
    const { light } = this;
    this.renderer.shadowMap.enabled = shadows > 0;
    light.castShadow = shadows > 0;
    if (shadows > 0 && light.shadow.mapSize.x !== shadows) {
      light.shadow.mapSize.set(shadows, shadows);
      light.shadow.map?.dispose();
      light.shadow.map = null;
    }
    this.height = this.litHeight = NaN;
    this.resize();
  }

  /** `course` is for a journey where the sun goes its own way. */
  setService(time: Time, weather: Weather, flipped = false, course?: Rise) {
    this.time = time;
    this.course = course;
    this.flipped = flipped && !course;
    this.setWeather(weather);
  }

  /** Brings out the harvest moon in a certain direction, or the usual one. Call before setting the service. */
  setHarvestMoon(bearing?: number) {
    this.sky.uniforms.harvest.value = bearing === undefined ? 0 : 1;
    this.moonrise = bearing ?? 0;
  }

  /** Draws every shadow afresh, for when the scenery has changed. */
  refreshShadows() {
    this.shadows.refresh();
  }

  /** Changes the weather at once. */
  setWeather(weather: Weather) {
    this.weather = weather;
    this.effect = { ...WEATHER[weather] };
    this.turning = this.litTurning = 1;
    this.height = this.litHeight = NaN;
    this.shadows.refresh();
  }

  /** Returns a way to put the weather back exactly as it is now, even partway through a change. */
  remember() {
    const { weather, turning, litTurning } = this;
    const [effect, before] = [{ ...this.effect }, { ...this.before }];
    return () => {
      Object.assign(this, { weather, turning, litTurning, effect, before });
      this.height = this.litHeight = NaN;
      this.shadows.refresh();
    };
  }

  /** Turns the sky to different weather over the next few seconds. */
  changeWeather(weather: Weather) {
    this.weather = weather;
    this.before = { ...this.effect };
    this.turning = this.litTurning = 0;
  }

  /** How much rain and snow is falling, from 0 to 1. */
  get falling() {
    return { rain: this.effect.rain, snow: this.effect.flakes };
  }

  /** Returns whether the weather looks any different from the last time. */
  private turnWeather(dt: number): boolean {
    const { effect, before } = this;
    const next = WEATHER[this.weather];
    if (this.turning >= 1 && effect.wet === next.wet && effect.snow === next.snow) return false;
    this.turning = Math.min(this.turning + dt / TURNING, 1);
    const t = this.turning;
    const ease = (v: number) => clamp01(v) ** 2 * (3 - 2 * clamp01(v));
    for (const key of ["overcast", "cover", "view", "near", "shade", "haze", "pale"] as const) effect[key] = mix(before[key], next[key], ease(t));
    // Clouds gather before anything falls, and it stops falling before they part
    for (const key of ["rain", "flakes"] as const) effect[key] = mix(before[key], next[key], next[key] > before[key] ? ease((t - 0.35) / 0.65) : ease(t / 0.5));
    for (const key of ["wet", "snow"] as const) {
      if (next[key] > effect[key]) effect[key] = Math.min(effect[key] + (t > 0.45 ? dt / SETTLING : 0), next[key]);
      else effect[key] = Math.max(effect[key] - dt / CLEARING, next[key]);
    }
    return true;
  }

  /** Moves the sun to match how much of the journey is done, from 0 to 1, and carries on any change in the weather. */
  setProgress(progress: number, dt = 0) {
    this.moveSun(sunDuring(this.time, clamp01(progress), this.course), dt);
  }

  /** Moves the sun to where it is at an hour of the day, from 0 to 24, and carries on any change in the weather. */
  setHour(hour: number, dt = 0) {
    this.moveSun(sunAt(hour), dt);
  }

  private moveSun({ height, bearing }: Sun, dt: number) {
    if (!this.turnWeather(dt) && !this.behind && Math.abs(height - this.height) < 0.02 && Math.abs(bearing - this.bearing) < 0.1) return;
    this.height = height;
    this.bearing = bearing;
    this.applyLook(height, THREE.MathUtils.degToRad(bearing * (this.flipped ? -1 : 1)));
    // Relighting the scene from the sky costs more, so it happens in small steps
    const step = Math.floor(this.turning * RELIGHTS) / RELIGHTS;
    const atOnce = Number.isNaN(this.litHeight);
    const due = !(Math.abs(height - this.litHeight) < 0.6 && Math.abs(bearing - this.litBearing) < 4 && step === this.litTurning);
    this.behind = due && !atOnce && this.relight.busy;
    if (!due || this.behind) return;
    this.litHeight = height;
    this.litBearing = bearing;
    this.litTurning = step;
    // Simple lighting only needs a few colours of the sky, which are already known
    if (this.quality === "low") {
      this.scene.environment = null;
      this.relight.clear();
      return;
    }
    this.sky.uniforms.disc.value = 0;
    this.relight.begin(this.sky.surroundings, atOnce);
    this.sky.uniforms.disc.value = 1;
    this.scene.environment = this.relight.texture;
  }

  /** Carries on relighting the scene, a little in each frame, or all of it at once. */
  relightMore(all: boolean) {
    if (!this.relight.busy) return;
    this.relight.advance(all);
    this.scene.environment = this.relight.texture;
  }

  private applyLook(height: number, bearing: number) {
    const clear = lookAt(height);
    const { effect } = this;
    const { overcast } = effect;
    const { uniforms } = this.sky;
    const luminance = ([r, g, b]: number[]) => r * 0.25 + g * 0.6 + b * 0.15;
    const dark = clamp01((-height - 2) / 9);
    // Under cloud everything turns towards one flat grey, warmed at night by the city below
    const level = mix(luminance(clear.horizon) * 0.95, 0.045, dark) * effect.shade;
    const grey = mixAll([0.95, 1, 1.06], [1.06, 0.98, 0.98], dark).map((c) => c * level);
    const fogGrey = grey.map((c) => c * effect.pale);

    const direction = (degrees: number, angle: number) => {
      const up = THREE.MathUtils.degToRad(degrees);
      return new THREE.Vector3(Math.sin(angle) * Math.cos(up), Math.sin(up), -Math.cos(angle) * Math.cos(up));
    };
    const sun = direction(height, bearing);
    const { harvest } = uniforms;
    const moon = harvest.value ? direction(21, this.moonrise) : direction(34, 0.92);
    const moonlit = height < -6;
    this.lightDirection.copy(moonlit ? moon : direction(Math.max(height, 4), bearing));

    const zenith = mixAll(clear.zenith, grey.map((c) => c * 0.8), overcast);
    const horizon = mixAll(clear.horizon, grey, overcast);
    const fog = mixAll(clear.fog, fogGrey, overcast);
    const glow = clear.glow.map((c) => c * (1 - overcast * 0.88));
    uniforms.zenith.value.fromArray(zenith);
    uniforms.horizon.value.fromArray(horizon);
    uniforms.fog.value.fromArray(fog);
    uniforms.glow.value.fromArray(glow);
    uniforms.sunDirection.value.copy(sun);
    uniforms.moonDirection.value.copy(moon);
    const bright = mixAll(clear.horizon.map((c) => c * 1.35 + 0.004), grey.map((c) => c * 1.2), overcast);
    uniforms.cloudLight.value.fromArray(bright);
    uniforms.cloudShade.value.fromArray(mixAll(mixAll(clear.horizon, clear.zenith, 0.55).map((c) => c * 0.9), grey.map((c) => c * 0.68), overcast));
    uniforms.cover.value = effect.cover;
    uniforms.haze.value = effect.haze;
    uniforms.stars.value = clear.stars * (1 - overcast);

    const { light, hemisphere, headlight, scene, camera } = this;
    light.color.setRGB(...clear.sun as [number, number, number]);
    light.intensity = clear.sunPower * (1 - overcast * 0.93);
    hemisphere.color.setRGB(...mixAll([0.66, 0.74, 0.95], [0.85, 0.88, 0.95], overcast) as [number, number, number]);
    hemisphere.intensity = clear.ambient * (1 + overcast * 0.5);
    scene.environmentIntensity = clear.sky * (1 + overcast * 0.25);
    // Roughly what a surface facing up, sideways or down gathers from the sky
    const { sky: strength } = clear;
    const clouds = Math.min(effect.cover * 0.55 + overcast * 0.35, 0.9);
    const above = mixAll(mixAll(horizon, zenith, 0.6), bright, clouds);
    const lit = (color: number[]) => color.map((c) => c * strength * (1 + overcast * 0.25));
    setSkyLight(lit(above), lit(mixAll(mixAll(horizon, above, 0.45), fog, 0.45)), lit(fog.map((c) => c * 0.62)));
    this.exposure = clear.exposure * (1 + overcast * (1 - dark) * 0.12);

    const night = clamp01(clear.lamps + overcast * 0.3 * (1 - clear.lamps));
    this.conditions.night = night;
    this.conditions.wet = effect.wet;
    this.reflections.enabled = effect.wet > 0;
    this.conditions.mirrored = SETTINGS[this.quality].bloom ? 1 : 0;
    this.conditions.snow = effect.snow;
    headlight.intensity = 38 * clamp01((night - 0.2) / 0.6);

    const distance = SETTINGS[this.quality].distance * NEARER[this.nearer] * effect.view;
    this.fog.color.setRGB(...fog as [number, number, number]);
    this.fog.near = Math.min(effect.near * mix(1, 0.6, dark), distance * 0.4);
    this.fog.far = distance * mix(1, 0.8, dark * (1 - overcast));
    if (camera.far !== distance + 60) {
      camera.far = distance + 60;
      camera.updateProjectionMatrix();
    }
    this.bloom.strength = mix(0.1, 0.22, night);
    const drops = mix(0.75, 0.62, dark);
    this.rain.material.uniforms.light.value.setRGB(drops * 0.95, drops, drops * 1.15);
    this.snow.material.uniforms.light.value.setScalar(mix(0.95, 0.42, dark));
  }

  /** Keeps rain and snow out of a room of a train, or lets it fall everywhere again. */
  shelter(room?: THREE.Object3D, length = 0) {
    if (room) room.updateWorldMatrix(true, false);
    for (const { material: { uniforms } } of [this.rain, this.snow]) {
      uniforms.room.value = room ? length / 2 : 0;
      if (room) uniforms.shelter.value.copy(room.matrixWorld).invert();
    }
  }

  private get sharpest() {
    return Math.min(devicePixelRatio, SETTINGS[this.quality].pixelRatio);
  }

  /** Shows a little less of the distance, on the lowest setting only. Returns whether there was room to. */
  shorten(): boolean {
    if (this.quality !== "low" || this.nearer >= NEARER.length - 1) return false;
    this.nearer++;
    this.height = NaN;
    return true;
  }

  /** Draws slightly fewer pixels, which saves a lot of work and is hard to notice. Returns whether there was room to. */
  soften(): boolean {
    if (this.sharpest - this.softened - SOFTER < SOFTEST[this.quality]) return false;
    this.softened += SOFTER;
    this.resize();
    return true;
  }

  resize() {
    this.setSharpness(this.sharpest - this.softened);
  }

  /** Draws the scene as a picture, at least this many pixels along its longest side. */
  async takePicture(longest: number): Promise<Blob | null> {
    this.setSharpness(Math.max(this.sharpest, longest / Math.max(innerWidth, innerHeight)));
    this.render();
    // The canvas is copied straight away, so it can go back to its usual size while the file is made
    const file = new Promise<Blob | null>((resolve) => this.renderer.domElement.toBlob(resolve, "image/jpeg", 0.93));
    this.resize();
    this.render();
    return file;
  }

  private setSharpness(pixels: number) {
    this.renderer.setPixelRatio(pixels);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(innerWidth, innerHeight);
    this.snow.material.uniforms.pixels.value = innerHeight * this.renderer.getPixelRatio();
  }

  /** How far ahead anything can be seen. */
  get reach(): number {
    return this.camera.far;
  }

  update(time: number, dt: number, route: Route, trainPosition: number, speed: number) {
    const inside = route.inTunnel(trainPosition, -4);
    // Eyes take a moment to adjust between daylight and tunnels
    const target = route.inTunnel(trainPosition) ? 1 + (1 - this.conditions.night) * 0.9 : 1;
    this.adaptation += (target - this.adaptation) * Math.min(dt * 1.4, 1);
    this.renderer.toneMappingExposure = this.exposure * this.adaptation;
    for (const [{ object, geometry, ends }, amount] of [[this.rain, this.effect.rain], [this.snow, this.effect.flakes]] as const) {
      object.visible = amount > 0.01 && !inside;
      geometry.setDrawRange(0, Math.floor(SETTINGS[this.quality].drops * amount) * ends);
    }
    this.sky.uniforms.drift.value = time * 0.0035;

    const { light, headlight, lightDirection } = this;
    const focus = route.trackAt(trainPosition + 35);
    // Moving in whole steps stops shadow edges from shimmering
    const grid = 6;
    const x = Math.round(focus.x / grid) * grid;
    const z = Math.round(focus.z / grid) * grid;
    light.target.position.set(x, Math.round(route.heightAt(trainPosition + 35) / grid) * grid, z);
    light.position.copy(lightDirection).multiplyScalar(200).add(light.target.position);

    const nose = route.trackAt(trainPosition + 0.5);
    const ahead = route.trackAt(trainPosition + 45);
    headlight.position.set(nose.x, 1.7 + route.heightAt(trainPosition + 0.5), nose.z);
    headlight.target.position.set(ahead.x, -0.4 + route.heightAt(trainPosition + 45), ahead.z);

    for (const { material } of [this.rain, this.snow]) {
      material.uniforms.time.value = time;
      material.uniforms.motion.value.set(Math.sin(nose.heading) * speed, 0, -Math.cos(nose.heading) * speed);
    }
  }

  /** What the camera sees, and everything whose shadow might fall there. */
  private get seen(): Seen {
    const { camera, light, view, lit } = this;
    const aim = (frustum: THREE.Frustum, from: THREE.Camera) => frustum.setFromProjectionMatrix(matrix.multiplyMatrices(from.projectionMatrix, from.matrixWorldInverse));
    camera.updateMatrixWorld();
    aim(view, camera);
    if (!light.castShadow) return [view];
    const { camera: above } = light.shadow;
    above.position.copy(light.position);
    above.lookAt(light.target.position);
    above.updateMatrixWorld();
    return [view, aim(lit, above)];
  }

  /** Gets every kind of surface in the scene ready to draw, so that none holds up the journey when it first appears. */
  async prepare() {
    const { renderer, scene, camera, composer } = this;
    // They come out differently for the screen than for a picture that has effects added to it
    if (SETTINGS[this.quality].bloom) renderer.setRenderTarget(composer.readBuffer);
    const ready = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await Promise.race([ready, new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
  }

  render() {
    this.trim(this.seen);
    if (SETTINGS[this.quality].bloom) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
