import type { CameraRig, View } from "./camera.ts";
import type { Sim } from "./sim.ts";

const MOVING: View[] = ["window", "trackside", "chase", "aerial", "window", "trackside", "side", "front", "cab"];
const STOPPED: View[] = ["front", "side", "chase", "aerial"];

/** Picks the camera angles while the train drives itself. */
export class Director {
  view: View = "aerial";
  private left = 12;

  /** Starts each journey with a wide view of the line. */
  start() {
    this.cut("aerial");
  }

  /** Holds a view, whether it was picked here or by the person watching. */
  cut(view: View) {
    this.view = view;
    this.left = view === "trackside" ? 15 : 11 + Math.random() * 8;
  }

  update(dt: number, sim: Sim, rig: CameraRig) {
    this.left -= dt;
    const { route, position } = sim;
    // Ride in the cab through tunnels, where there is nothing to see from outside
    const tunnel = route.inTunnel(position + 25, 25);
    if (tunnel) {
      if (this.view !== "cab") this.cut("cab");
      return;
    }
    if (this.left > 0) return;
    const options = (sim.velocity < 4 ? STOPPED : MOVING).filter((view) =>
      view !== this.view && (view !== "trackside" || rig.canStand(sim)));
    this.cut(options[Math.floor(Math.random() * options.length)]);
    rig.reset();
  }
}
