import * as THREE from "three";
import type { Rider } from "./cabin.ts";
import type { Sim } from "./sim.ts";
import type { Route, Span } from "./track.ts";

/** Every view, in the order the camera button steps through them. */
export const VIEW_NAMES = {
  cab: "Driver's seat", cockpit: "Cockpit", seat: "Passenger seat", window: "Passenger window", chase: "Behind the train", trackside: "Trackside",
  platform: "Platform", aerial: "From above", orbit: "Free camera",
};
export type View = keyof typeof VIEW_NAMES;
export const VIEWS = Object.keys(VIEW_NAMES) as View[];
/** The start screen also looks at the front of the train. */
export type Shot = View | "front";

const MAX_ZOOM = 2.8;
const UP = new THREE.Vector3(0, 1, 0);

const eye = new THREE.Vector3();
const target = new THREE.Vector3();

const smooth = (t: number) => t * t * (3 - 2 * t);

/** From 0 in the open to 1 inside a tunnel or bridge. */
function closeness(s: number, spans: Span[]) {
  let near = 0;
  for (const z of spans) {
    const gap = Math.max(z.from - s, s - z.to, 0);
    near = Math.max(near, 1 - Math.min(gap / 60, 1));
  }
  return smooth(near);
}

const standAhead = ({ position, velocity }: Sim) => position + 45 + Math.max(velocity, 4) * 5;

const blocked = (route: Route, s: number) =>
  route.inTunnel(s, 25) || route.onBridge(s, 6) || route.swingAt(s) > 0 || route.data.stations.some((st) => s > st.stop - 140 && s < st.stop + 24)
  || route.data.crossings.some((c) => Math.abs(c - s) < 9);

/** Places the camera for each way of watching the train. */
export class CameraRig {
  /** Window surround shown when riding as a passenger. */
  readonly frame = new THREE.Group();
  private camera: THREE.PerspectiveCamera;
  private spot = { s: NaN, lateral: 0, y: 0 };
  /** Where the player has turned to, on top of the view itself. Positive yaw is left. */
  private look = { yaw: 0, pitch: 0, zoom: 1 };
  private aim = { yaw: 0, pitch: 0, zoom: 1 };
  /** Field of view before any zooming in. */
  fov = 60;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    const trim = new THREE.MeshBasicMaterial({ color: 0x1b1d21, fog: false });
    const seal = new THREE.MeshBasicMaterial({ color: 0x08090a, fog: false });
    const bar = (x: number, y: number, w: number, h: number, z: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), material);
      mesh.position.set(x, y, z);
      this.frame.add(mesh);
    };
    for (const [z, grow, material] of [[-0.62, 0, trim], [-0.63, 0.018, seal]] as const) {
      bar(0, 2.42 - grow, 12, 4, z, material);
      bar(0, -2.36 + grow, 12, 4, z, material);
      for (const x of [-2.83, 2.83]) bar(x - Math.sign(x) * grow, 0, 4, 2, z, material);
    }
    bar(0, -0.335, 4, 0.03, -0.6, new THREE.MeshBasicMaterial({ color: 0x5a4a38, fog: false }));
    this.frame.visible = false;
  }

  /** Makes the trackside camera pick a new place to stand. */
  reset() {
    this.spot.s = NaN;
  }

  /** Turns the view, in radians. */
  turn(yaw: number, pitch: number) {
    this.aim.yaw += yaw / this.aim.zoom;
    this.aim.pitch += pitch / this.aim.zoom;
  }

  /** Leans in or out, where 1 leaves things as they are. */
  zoom(factor: number) {
    this.aim.zoom = THREE.MathUtils.clamp(this.aim.zoom * factor, 1, MAX_ZOOM);
  }

  /** Faces the usual way again, smoothly or at once. */
  recentre(now = false) {
    // Unwind the short way round
    this.look.yaw = THREE.MathUtils.euclideanModulo(this.look.yaw + Math.PI, Math.PI * 2) - Math.PI;
    this.aim = { yaw: 0, pitch: 0, zoom: 1 };
    if (now) this.look = { ...this.aim };
  }

  private applyLook(view: Shot, dt: number) {
    const { aim, look, camera, frame } = this;
    const { clamp } = THREE.MathUtils;
    if (view === "window") aim.yaw = clamp(aim.yaw, -0.6, 0.6);
    aim.pitch = clamp(aim.pitch, view === "orbit" ? -0.38 : view === "window" ? -0.3 : -1, view === "window" ? 0.3 : 0.9);
    const ease = 1 - Math.exp(-dt * 16);
    for (const key of ["yaw", "pitch", "zoom"] as const) look[key] += (aim[key] - look[key]) * ease;
    const fov = view === "orbit" ? this.fov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.fov / 2)) / look.zoom));
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    if (frame.visible) {
      frame.position.copy(camera.position);
      frame.quaternion.copy(camera.quaternion);
      // Fit the opening to the shape of the screen
      const half = Math.tan(THREE.MathUtils.degToRad(this.fov / 2)) * 0.62;
      frame.scale.set((half * camera.aspect) / 0.95, half / 0.42, 1);
    }
    if (view === "orbit") return;
    if (view === "cab") {
      // The driver's head moves as well as turns
      camera.translateX(-Math.sin(clamp(look.yaw, -1.5, 1.5)) * 0.2);
      camera.translateZ(clamp(look.pitch, -0.7, 0) * 0.22);
    }
    camera.rotateOnWorldAxis(UP, look.yaw);
    camera.rotateX(look.pitch);
  }

  /** `ride` is the car and place in it that a passenger watches from. */
  update(view: Shot, sim: Sim, sway: number, dt: number, ride: { car: THREE.Object3D; seat: Rider }) {
    const { route, position: front } = sim;
    const { length } = sim.train;
    const { camera, frame } = this;
    const set = (point: THREE.Vector3, s: number, lateral: number, y: number) => {
      const p = route.offsetAt(s, lateral);
      point.set(p.x, y + route.heightAt(s), p.z);
    };
    frame.visible = view === "window";
    /** The side with the view: across the other track, or away from the platforms of a single line. */
    const open = route.data.otherTrack ? 1 : route.way;
    const underground = closeness(front - length / 2, route.data.tunnels) > 0.4;
    if (view === "platform" && !this.platformStop(sim)) view = "trackside";
    if (view === "orbit" && underground) view = "front";
    // Bring outside cameras in close wherever a tunnel or truss is in the way
    const { tunnels, bridges, grove } = route.data;
    const near = (s: number) => closeness(s, [...tunnels, ...bridges, ...(grove ? [grove] : [])]);

    if (view === "cab") {
      const { back, lateral, height } = sim.train.seat ?? { back: 0, lateral: 0, height: 0 };
      set(eye, front - 1 - back, -0.35 + lateral + Math.sin(front * 0.21) * sway, 2.6 + height + Math.sin(front * 0.5) * sway);
      set(target, front + 29 - back, -0.35 + lateral, 0.75 + height);
    } else if (view === "cockpit") {
      const { back } = sim.train.seat ?? { back: 0 };
      set(eye, front - 1.82 - back, 0.5 + Math.sin(front * 0.21) * sway, 2.95 + Math.sin(front * 0.5) * sway);
      set(target, front + 4 - back, -0.55, 1.75);
    } else if (view === "seat") {
      const { car, seat } = ride;
      car.updateWorldMatrix(true, false);
      car.localToWorld(eye.copy(seat.eye));
      car.localToWorld(target.copy(seat.target));
      eye.y += Math.sin(front * 0.5) * sway * 0.7;
    } else if (view === "chase") {
      const back = front - length - 22;
      const low = near(back);
      set(eye, back, (9.5 - low * 4.2) * open, 12 - low * 8.4);
      set(target, front + 5, 0, 1 + low);
    } else if (view === "front") {
      const s = front + 13;
      const low = near(s);
      set(eye, s, (4.7 - low * 1.2) * open, 3.1 - low * 0.3);
      set(target, front - 9, 0.6 * open, 2.2);
    } else if (view === "window") {
      const s = front - length * 0.6;
      set(eye, s, 1.42 * open, 2.62 + Math.sin(front * 0.5) * sway);
      set(target, s + 9, 14 * open, 2.3);
    } else if (view === "platform") {
      const stop = this.platformStop(sim)!;
      const side = route.doorSideAt(stop);
      // On the way back, the stairs of an island are just past the front of the train
      const [past, aside] = route.way < 0 && route.data.stations.some((st) => st.island && st.stop === stop) ? [9, 2.3] : [4.5, 3.5];
      set(eye, stop + past, side * aside, 2.85);
      set(target, Math.min(Math.max(front - 4, stop - 90), stop + 60), side * (front > stop + 4 ? -1 : 0.4), 2.2);
    } else if (view === "orbit") {
      const { heading } = route.trackAt(front - length * 0.45);
      set(target, front - length * 0.45, 0, 2);
      const angle = heading + 0.75 - this.look.yaw;
      const lift = 0.42 - this.look.pitch;
      const reach = 48 / this.look.zoom;
      const flat = Math.cos(lift) * reach;
      let aside = Math.sin(angle - heading) * flat;
      // Keep between the buildings in town
      if (route.data.otherTrack ? route.sceneryAt(front) !== "wild" : route.sceneryAt(front) === "city") aside = THREE.MathUtils.clamp(aside, -12, route.data.otherTrack + 11);
      set(eye, front - length * 0.45 + Math.cos(angle - heading) * flat, aside, Math.max(2 + Math.sin(lift) * reach, 1.2));
    } else if (view === "aerial") {
      const s = front - 20;
      // Climb to clear the top of a hill
      const hill = closeness(s, route.data.tunnels);
      // In the city, stay over the tracks where no building can block the view
      set(eye, s - 40, route.data.otherTrack || route.sceneryAt(front + 60) === "city" ? 7 : 40, 52 + hill * 34);
      set(target, front + 25, 0, 0);
    } else {
      this.stand(sim);
      const { spot } = this;
      set(eye, spot.s, spot.lateral, spot.y);
      // Follow the front of the train in, then let the rest of it run past
      set(target, Math.min(front - 3, spot.s + 25 + (front - spot.s) * 0.5), 0, 2.1);
    }
    camera.position.copy(eye);
    camera.lookAt(target);
    this.applyLook(view, dt);
  }

  /** Stopping point of the platform worth watching, if the train is near one. */
  platformStop({ route, current, target: next, position: front, train }: Sim): number | undefined {
    const { stations } = route.data;
    const leaving = stations[current].stop;
    if (front - leaving < train.length + 25) return leaving;
    if (next === undefined) return undefined;
    return stations[next].stop - front < 420 ? stations[next].stop : undefined;
  }

  /** Whether there is room to stand beside the track just ahead of the train. */
  canStand(sim: Sim) {
    const s = standAhead(sim);
    return !blocked(sim.route, s) && !blocked(sim.route, s - 40);
  }

  private stand(sim: Sim) {
    const { route, position: front, train } = sim;
    const { spot } = this;
    if (front - spot.s < train.length + 30 && spot.s - front < 260) return;
    const { data } = route;
    let s = standAhead(sim);
    while (blocked(route, s) && s < front + 700) s += 10;
    const styles: [number, number][] = data.deck
      ? [[-5.2, 2.2], [data.otherTrack + 14.2, 2.4 - data.deck], [-6.4, 5.6], [-14.2, 2.4 - data.deck], [data.otherTrack + 6.6, 7.2]]
      : data.otherTrack
      ? [[-5.2, 2.2], [data.otherTrack + 5.1, 1.7], [-6.4, 5.6], [data.otherTrack + 6.6, 7.2]]
      : [[5.4, 2.1], [-4.1, 2], [7.5, 4.6], [6.2, 1.5]];
    const [lateral, y] = styles[Math.floor(s / 37) % styles.length];
    Object.assign(spot, { s, lateral: data.otherTrack ? lateral : lateral * route.way, y });
  }
}
