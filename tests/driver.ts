import { BRAKE_STEP, type Sim } from "../src/sim.ts";
import { limitAt } from "../src/track.ts";

export const DT = 1 / 60;

/** Sets the notch the way a careful player would. */
export function drive(sim: Sim) {
  const maxBrake = sim.wet ? 3 : 5;
  const needed = sim.brakeNeeded();
  const cruise = Math.min(sim.limit, limitAt(sim.position + 80)) - 2;
  const signal = sim.nextSignal;
  const waiting = signal?.aspect === "red" && signal.distance < 25;
  if (sim.distanceToStop < 2 || waiting) sim.setNotch(-2);
  else if (needed > (sim.wet ? 0.44 : 0.52)) {
    sim.setNotch(-Math.min(maxBrake, Math.max(1, Math.round(needed / BRAKE_STEP))));
  } else if (sim.kmh > cruise) sim.setNotch(sim.kmh > cruise + 2 ? -2 : 0);
  else if (needed < 0.35) sim.setNotch(sim.kmh < cruise - 3 ? (sim.wet ? 3 : 4) : 0);
}

export function driveUntil(sim: Sim, position = Infinity) {
  for (let i = 0; i < 300 / DT; i++) {
    if (sim.finished || sim.position >= position) return;
    if (sim.velocity === 0 && Math.abs(sim.distanceToStop) < 3) return;
    drive(sim);
    sim.step(DT);
  }
  throw new Error(`train got stuck at ${sim.position}`);
}
