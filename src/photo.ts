import * as THREE from "three";
import { SEASONS, WEATHERS, skiesIn, type Season, type Weather } from "./service.ts";
import { SEASON_NAMES, WEATHER_NAMES, ja } from "./setup.ts";
import { STILL } from "./shadows.ts";
import type { Route } from "./track.ts";

const { clamp, degToRad, radToDeg } = THREE.MathUtils;

/** Metres a second, and how much faster it goes with Shift held. */
const SPEED = 9;
const HURRY = 4;
/** How far the camera can go from the track beside the train, and how high above it. */
export const LIMITS = { away: 90, high: 60 };
/** The least height above the ground. */
const CLEARANCE = 0.35;
/** The view at a zoom of 1, in degrees from top to bottom. */
const NORMAL = 60;
export const ZOOM = { least: 0.6, most: 6 };
export const TILT = 45;

const zoomOf = (fov: number) => Math.tan(degToRad(NORMAL / 2)) / Math.tan(degToRad(fov / 2));
const fovOf = (zoom: number) => 2 * radToDeg(Math.atan(Math.tan(degToRad(NORMAL / 2)) / zoom));

/** Keeps a point within reach of the train, where there is scenery to see. Returns how far out it was. */
export function keepNear(point: THREE.Vector3, route: Route, front: number, length: number, { away: room, high } = LIMITS): typeof LIMITS {
  let distance = Infinity;
  let near = { x: 0, z: 0, s: 0 };
  for (let s = front - length - 40; s <= front + 120; s += 4) {
    const { x, z } = route.trackAt(s);
    const away = Math.hypot(point.x - x, point.z - z);
    if (away < distance) [distance, near] = [away, { x, z, s }];
  }
  const height = point.y - route.heightAt(near.s);
  if (distance > room) {
    point.x = near.x + ((point.x - near.x) * room) / distance;
    point.z = near.z + ((point.z - near.z) * room) / distance;
  }
  point.y -= Math.max(height - high, 0);
  return { away: distance, high: height };
}

/** Finds the ground, so the camera never ends up below it. */
export class Ground {
  private meshes: THREE.Object3D[] = [];
  private ray = new THREE.Raycaster();
  private down = new THREE.Vector3(0, -1, 0);
  private from = new THREE.Vector3();

  constructor(root: THREE.Object3D) {
    this.ray.layers.enable(STILL);
    root.traverse((object) => { if (object.userData.ground) this.meshes.push(object); });
  }

  /** Lifts a point clear of the ground just below it, or back up from underneath. */
  lift(point: THREE.Vector3) {
    const { ray, down, from, meshes } = this;
    ray.set(from.copy(point).setY(point.y + 0.6), down);
    let [floor] = ray.intersectObjects(meshes, false);
    // With nothing below, the point is underground. The lowest level is the one to stand on, as bridges can cross above it
    if (!floor) {
      ray.set(from.setY(point.y + 400), down);
      floor = ray.intersectObjects(meshes, false).pop()!;
    }
    if (floor) point.y = Math.max(point.y, floor.point.y + CLEARANCE);
  }
}

/** A camera that can go anywhere near the train. */
export class FlyingCamera {
  readonly position = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  /** Degrees, clockwise. */
  tilt = 0;
  private closeness = 1;
  private velocity = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private turned = new THREE.Euler(0, 0, 0, "YXZ");

  get zoom() {
    return this.closeness;
  }

  set zoom(value: number) {
    this.closeness = clamp(value, ZOOM.least, ZOOM.most);
  }

  /** Whether it is still gliding to a stop. */
  get moving() {
    return this.velocity.lengthSq() > 0.0004;
  }

  /** Takes over from wherever another camera is. */
  copy(camera: THREE.PerspectiveCamera) {
    this.position.copy(camera.position);
    this.turned.setFromQuaternion(camera.quaternion);
    this.yaw = this.turned.y;
    this.pitch = this.turned.x;
    this.tilt = 0;
    this.zoom = zoomOf(camera.fov);
    this.velocity.setScalar(0);
  }

  /** Turns in radians, and more slowly when zoomed in. Positive yaw is left. */
  turn(yaw: number, pitch: number) {
    const slower = Math.max(this.zoom, 1);
    this.yaw += yaw / slower;
    this.pitch = clamp(this.pitch + pitch / slower, -1.5, 1.5);
  }

  /** Moves for a moment. Each direction is from -1 to 1. `glide` starts and stops smoothly. */
  move(right: number, up: number, ahead: number, hurry: boolean, dt: number, glide = true) {
    const { aim, velocity, yaw } = this;
    aim.set(right * Math.cos(yaw) - ahead * Math.sin(yaw), up, -right * Math.sin(yaw) - ahead * Math.cos(yaw));
    if (aim.lengthSq() > 1) aim.normalize();
    aim.multiplyScalar((SPEED * (hurry ? HURRY : 1)) / Math.max(this.zoom, 1));
    velocity.lerp(aim, glide ? 1 - Math.exp(-dt * 9) : 1);
    this.position.addScaledVector(velocity, dt);
  }

  apply(camera: THREE.PerspectiveCamera) {
    camera.position.copy(this.position);
    camera.quaternion.setFromEuler(this.turned.set(this.pitch, this.yaw, degToRad(-this.tilt)));
    camera.fov = fovOf(this.zoom);
    camera.updateProjectionMatrix();
  }
}

/** What the player can change about the scene. */
export interface Scene {
  /** Hour of the day, once it has been changed. */
  hour?: number;
  season: Season;
  weather: Weather;
}

/** Weather that can't be had in a season. */
export const missingIn = (season: Season) => WEATHERS.filter((weather) => !skiesIn(season).includes(weather));

/** Applies a season to a scene. Snow turns to rain where it is too warm for it. */
export const inSeason = (scene: Scene, season: Season): Scene => ({ ...scene, season, weather: missingIn(season).includes(scene.weather) ? "rain" : scene.weather });

export const clockText = (hour: number) => `${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.round((hour % 1) * 60)).padStart(2, "0")}`;
export const tiltText = (tilt: number) => (tilt ? `${Math.abs(tilt)}° ${tilt > 0 ? "right" : "left"}` : "Level");
export const zoomText = (zoom: number) => `${zoom.toFixed(1)}×`;

/** Names a saved picture after the place and the time it was taken. */
export function fileName(station: string, now: Date) {
  const two = (n: number) => String(n).padStart(2, "0");
  return `kakueki-${station.toLowerCase()}-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.jpg`;
}

const chips = (name: string, legend: string, options: [value: string, label: string][], selected: string) =>
  `<fieldset><legend>${legend}</legend><div>${options.map(([value, label]) =>
    `<label><input type="radio" name="${name}" value="${value}"${value === selected ? " checked" : ""} /><span>${label}</span></label>`).join("")}</div></fieldset>`;
const slider = (id: string, label: string, min: number, max: number, step: number) =>
  `<label class="slider"><span>${label} <output id="${id}-value"></output></span><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" /></label>`;

/** The controls along the bottom of the screen. The zoom slider holds a logarithm, so that each step looks the same size. */
export const photoControls = ({ season, weather }: Scene, inside: boolean) => `<h2>Photo mode ${ja("撮影モード")}</h2>
  <p class="keys"><span${inside ? " hidden" : ""} id="photo-moves"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move, <kbd>E</kbd> up, <kbd>Q</kbd> down, <kbd>Shift</kbd> faster. </span>Drag to look, scroll to zoom.</p>
  <div class="scene">
    ${slider("photo-time", "Time", 0, 23.75, 0.25)}
    ${chips("photo-season", "Season", SEASONS.map((s) => [s, SEASON_NAMES[s][0]]), season)}
    ${chips("photo-weather", "Weather", WEATHERS.map((w) => [w, WEATHER_NAMES[w][0]]), weather)}
  </div>
  <div class="lens">
    ${slider("photo-zoom", "Zoom", Math.log2(ZOOM.least), Math.log2(ZOOM.most), 0.01)}
    ${slider("photo-tilt", "Tilt", -TILT, TILT, 1)}
    <div class="buttons">
      <button id="photo-outside" type="button"${inside ? "" : " hidden"}>Go outside</button>
      <button id="photo-reset" type="button">Reset camera</button>
      <button id="photo-hide" type="button">Hide controls <kbd>H</kbd></button>
      <button id="photo-close" type="button">Close <kbd>Esc</kbd></button>
      <button class="primary" id="photo-save" type="button">Save picture <kbd>Enter</kbd></button>
    </div>
  </div>`;
