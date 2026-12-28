import type { Sim } from "./sim.ts";

/** Sets the notch the way a careful driver would. */
export function drive(sim: Sim) {
  const lookahead = 40 + sim.velocity * 4;
  const cruise = Math.min(sim.limit, sim.limitAhead(lookahead)) - 2;
  const signal = sim.nextSignal;
  const waiting = signal?.aspect === "red" && signal.distance < 25;
  const braking = sim.notch < 0;
  const start = sim.slippery ? 2 : 2.35;
  const holding = sim.holdingBrake;
  const stopping = sim.brakeFor(braking ? 1.5 : start);

  if (sim.target === undefined || waiting || sim.distanceToStop < 1.2) sim.setNotch(-2);
  else if (stopping) sim.setNotch(-stopping);
  else if (sim.kmh > cruise) sim.setNotch(-Math.min(holding + (sim.kmh > cruise + 2 ? 2 : 0), sim.strongestBrake));
  else if (!sim.brakeFor(start * 0.7)) {
    const power = sim.slippery && sim.train.accel > 0.8 ? 3 : 4;
    sim.setNotch(sim.kmh < cruise - 3 ? power : Math.min(sim.holdingPower, power));
  }
}

/** Runs a whole service by itself, including the doors. */
export class Autopilot {
  private pause = 0;

  step(sim: Sim, dt: number) {
    if (sim.finished) return;
    if (sim.doorsOpen) {
      if (!sim.boarded || sim.heldAtRed) return;
      this.pause += dt;
      if (this.pause < 1.5) return;
      this.pause = 0;
      sim.toggleDoors();
      return;
    }
    if (sim.canOpenDoors && Math.abs(sim.distanceToStop) < 3) {
      this.pause += dt;
      if (this.pause < 0.8) return;
      this.pause = 0;
      sim.toggleDoors();
      return;
    }
    drive(sim);
  }
}
