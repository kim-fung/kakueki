import { LIMITS, SIGNALS, STATIONS, TRACK_LENGTH, TRAIN_LENGTH, limitAt } from "./track.ts";

export const MIN_NOTCH = -6;
export const MAX_NOTCH = 4;
export const BRAKE_STEP = 0.22;
export const BOARDING_TIME = 8;
export const CAUTION_KMH = 45;

const START_CLOCK = 17 * 3600 + 30 * 60;
/** Above this force, wet rails let the wheels slip and most of the grip is lost. */
const WET_GRIP = 0.8;
const SLIPPING_GRIP = 0.55;

export type Aspect = "green" | "yellow" | "red";

export interface SimOptions {
  expert: boolean;
  wet: boolean;
}

export interface StationResult {
  station: string;
  missed: boolean;
  /** Metres past the marker; negative means short of it. */
  error: number;
  lateBy: number;
  accuracy: number;
  punctuality: number;
  smoothness: number;
  total: number;
  /** Plain-language reasons for lost points. */
  notes: string[];
}

export type SimEvent =
  | { type: "doors-open"; station: number; result: StationResult }
  | { type: "doors-closed" }
  | { type: "boarded" }
  | { type: "missed"; station: number }
  | { type: "refused"; reason: string }
  | { type: "red-passed" }
  | { type: "finished" };

export function notchLabel(notch: number): string {
  if (notch === MIN_NOTCH) return "EB";
  if (notch === 0) return "N";
  return notch > 0 ? `P${notch}` : `B${-notch}`;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** The train running ahead of the player, which is what turns signals red. */
class Leader {
  position = 640;
  velocity = 12;
  private target = 1;
  private dwell = 0;
  private dwellTimes = [0, 16, 14];

  get gone(): boolean {
    return this.position - TRAIN_LENGTH > TRACK_LENGTH;
  }

  step(dt: number) {
    if (this.gone) return;
    if (this.dwell > 0) {
      this.dwell -= dt;
      return;
    }
    const stop = STATIONS[this.target]?.stop ?? Infinity;
    const gap = stop - this.position;
    const safe = Math.sqrt(2 * 0.7 * Math.max(gap, 0));
    this.velocity = Math.min(this.velocity + 0.7 * dt, 12, Math.max(safe, 0.3));
    this.position += this.velocity * dt;
    if (gap < 0.2) {
      this.velocity = 0;
      this.dwell = this.dwellTimes[this.target];
      this.target++;
    }
  }
}

export class Sim {
  readonly expert: boolean;
  readonly wet: boolean;
  readonly leader = new Leader();
  position = STATIONS[0].stop;
  velocity = 0;
  acceleration = 0;
  notch = -3;
  clock = START_CLOCK;
  doorsOpen = true;
  boarded = false;
  boardingTime = 0;
  /** Station whose platform the train is serving while the doors are open. */
  current = 0;
  /** Next station to stop at. */
  target = 1;
  dueAt: number;
  finished = false;
  slipping = false;
  /** True while the safety system is stopping the train after a red signal. */
  tripped = false;
  results: StationResult[] = [];

  private cautioned = false;
  private heldAt = -1;
  private overspeedTime = 0;
  private slipTime = 0;
  private usedEmergency = false;
  private passedRed = false;
  private stopJolt = 0;
  private listener: (event: SimEvent) => void;

  constructor(listener: (event: SimEvent) => void = () => {}, options: Partial<SimOptions> = {}) {
    this.listener = listener;
    this.expert = options.expert ?? false;
    this.wet = options.wet ?? false;
    this.dueAt = START_CLOCK + BOARDING_TIME + this.legTime(1);
  }

  get maxOvershoot(): number {
    return this.expert ? 5 : 10;
  }

  get maxUndershoot(): number {
    return this.expert ? 3 : 5;
  }

  get kmh(): number {
    return this.velocity * 3.6;
  }

  get distanceToStop(): number {
    return this.target < STATIONS.length ? STATIONS[this.target].stop - this.position : 0;
  }

  get score(): number {
    return this.results.reduce((sum, r) => sum + r.total, 0);
  }

  /** Current limit, including the lower speed required after a yellow signal. */
  get limit(): number {
    const line = limitAt(this.position);
    return this.cautioned ? Math.min(line, CAUTION_KMH) : line;
  }

  get canOpenDoors(): boolean {
    const d = this.distanceToStop;
    return (
      !this.finished && !this.doorsOpen && this.velocity === 0 &&
      this.target < STATIONS.length && d <= this.maxUndershoot && d >= -this.maxOvershoot
    );
  }

  aspect(signal: number): Aspect {
    if (this.occupied(signal)) return "red";
    return signal + 1 < SIGNALS.length && this.occupied(signal + 1) ? "yellow" : "green";
  }

  get nextSignal(): { index: number; distance: number; aspect: Aspect } | undefined {
    const index = SIGNALS.findIndex((s) => s > this.position);
    if (index < 0) return undefined;
    return { index, distance: SIGNALS[index] - this.position, aspect: this.aspect(index) };
  }

  setNotch(notch: number): void {
    if (this.finished) return;
    const next = clamp(Math.round(notch), MIN_NOTCH, MAX_NOTCH);
    if (this.tripped && next > MIN_NOTCH) {
      this.listener({ type: "refused", reason: "Automatic brake is stopping the train" });
      return;
    }
    if (next > 0 && this.doorsOpen) {
      this.listener({ type: "refused", reason: "Close the doors before applying power" });
      return;
    }
    if (next > 0 && this.heldAt >= 0 && this.occupied(this.heldAt)) {
      this.listener({ type: "refused", reason: "Wait for the train ahead to clear" });
      return;
    }
    if (next === MIN_NOTCH && this.velocity > 0) this.usedEmergency = true;
    this.notch = next;
  }

  toggleDoors(): void {
    if (this.finished) return;
    if (this.doorsOpen) {
      if (!this.boarded) {
        this.listener({ type: "refused", reason: "Passengers are still boarding" });
        return;
      }
      this.doorsOpen = false;
      this.listener({ type: "doors-closed" });
      return;
    }
    if (!this.canOpenDoors) {
      const reason = this.velocity > 0 ? "Stop the train first" : "Not at the platform marker yet";
      this.listener({ type: "refused", reason });
      return;
    }
    this.openDoors();
  }

  /** Deceleration in m/s² needed for the next stop, signal or lower limit. */
  brakeNeeded(): number {
    const v = this.velocity;
    if (v < 0.3) return 0;
    const slowTo = (kmh: number, gap: number) => {
      const target = kmh / 3.6;
      return v > target ? (v ** 2 - target ** 2) / (2 * Math.max(gap, 0.5)) : 0;
    };
    let needed = this.target < STATIONS.length ? slowTo(0, this.distanceToStop) : 0;
    for (const zone of LIMITS) {
      if (zone.from > this.position) needed = Math.max(needed, slowTo(zone.kmh, zone.from - this.position));
    }
    const signal = this.nextSignal;
    if (signal?.aspect === "red") needed = Math.max(needed, slowTo(0, signal.distance - 10));
    if (signal?.aspect === "yellow") needed = Math.max(needed, slowTo(CAUTION_KMH, signal.distance));
    return needed;
  }

  /** Brake notch to show as a hint, or 0 if none is needed yet. */
  suggestedBrake(): number {
    const needed = this.brakeNeeded();
    if (needed < (this.wet ? 0.36 : 0.42)) return 0;
    return clamp(Math.round(needed / BRAKE_STEP), 1, this.wet ? 3 : 5);
  }

  step(dt: number): void {
    if (this.finished) return;
    this.clock += dt;
    this.leader.step(dt);
    if (this.doorsOpen) this.board(dt);
    if (this.finished) return;

    const before = this.position;
    this.move(dt);
    this.checkSignals(before);

    if (this.kmh > this.limit + 3) this.overspeedTime += dt;
    if (this.slipping) this.slipTime += dt;
    if (this.target < STATIONS.length && this.distanceToStop < -this.maxOvershoot) this.missStation();
  }

  private legTime(station: number): number {
    return STATIONS[station].legTime * (this.expert ? 0.94 : 1) + (this.wet ? 6 : 0);
  }

  private occupied(signal: number): boolean {
    if (this.leader.gone) return false;
    const from = SIGNALS[signal];
    const to = SIGNALS[signal + 1] ?? Infinity;
    return this.leader.position > from && this.leader.position - TRAIN_LENGTH < to;
  }

  private checkSignals(before: number): void {
    const passed = SIGNALS.findIndex((s) => before < s && this.position >= s);
    if (passed < 0) return;
    const aspect = this.aspect(passed);
    this.cautioned = aspect !== "green";
    if (aspect !== "red") return;
    this.tripped = true;
    this.passedRed = true;
    this.heldAt = passed;
    this.notch = MIN_NOTCH;
    this.listener({ type: "red-passed" });
  }

  private board(dt: number): void {
    this.boardingTime += dt;
    if (this.target >= STATIONS.length) {
      if (this.boardingTime > 5) this.finish();
      return;
    }
    if (!this.boarded && this.boardingTime >= BOARDING_TIME) {
      this.boarded = true;
      this.dueAt = this.clock + this.legTime(this.target);
      this.listener({ type: "boarded" });
    }
  }

  private command(): number {
    if (this.tripped) return -1.8;
    if (this.notch === MIN_NOTCH) return this.wet ? -1.05 : -1.5;
    if (this.notch <= 0) return this.notch * BRAKE_STEP;
    return (this.notch / MAX_NOTCH) * 0.9 * Math.min(1, 11 / Math.max(this.velocity, 0.1));
  }

  private move(dt: number): void {
    const v = this.velocity;
    let command = this.command();
    // The emergency brake has anti-slide control, so only normal notches slip.
    this.slipping = this.wet && !this.tripped && this.notch !== MIN_NOTCH &&
      Math.abs(command) > WET_GRIP && (v > 0.5 || command > 0);
    if (this.slipping) command = Math.sign(command) * SLIPPING_GRIP;

    // Brakes and motors build up gradually, which is what makes stopping a skill.
    const rate = this.notch === MIN_NOTCH ? 3 : 0.9;
    this.acceleration += clamp(command - this.acceleration, -rate * dt, rate * dt);

    const drag = v > 0 ? 0.012 + 0.00015 * v * v : 0;
    const next = v + (this.acceleration - drag) * dt;
    if (next <= 0) {
      if (v > 0) this.stopJolt = -this.acceleration;
      this.velocity = 0;
      this.acceleration = Math.max(this.acceleration, 0);
      this.tripped = false;
      return;
    }
    this.velocity = next;
    this.position += ((v + next) / 2) * dt;

    const tail = this.leader.position - TRAIN_LENGTH - 3;
    if (!this.leader.gone && this.position > tail) {
      this.position = tail;
      this.velocity = 0;
      this.tripped = false;
    }
  }

  private openDoors(): void {
    const error = -this.distanceToStop;
    const lateBy = this.clock - this.dueAt;
    const spread = this.expert ? 3 : 5;
    const accuracy = Math.round(50 * (1 - clamp((Math.abs(error) - 0.5) / spread, 0, 1)));
    const punctuality = Math.round(clamp(30 - Math.max(0, lateBy - 10) / 2, 0, 30));

    const notes: string[] = [];
    if (accuracy < 50) notes.push(`Stopped ${Math.abs(error).toFixed(1)} m ${error > 0 ? "past" : "short of"} the marker`);
    if (punctuality < 30) notes.push(`${Math.round(lateBy)} seconds late`);
    let smoothness = 20;
    if (this.overspeedTime > 0.25) {
      smoothness -= this.overspeedTime * 2;
      notes.push(`Over the limit for ${Math.ceil(this.overspeedTime)} s`);
    }
    if (this.slipTime > 0.5) {
      smoothness -= this.slipTime;
      notes.push(`Wheels slipped for ${Math.ceil(this.slipTime)} s`);
    }
    if (this.usedEmergency) {
      smoothness -= 10;
      notes.push("Used the emergency brake");
    }
    if (this.stopJolt > 0.7) {
      smoothness -= 6;
      notes.push("Jolted to a stop: ease the brake at the end");
    }
    if (this.passedRed) {
      smoothness = 0;
      notes.push("Passed a red signal");
    }
    smoothness = Math.round(clamp(smoothness, 0, 20));

    const result: StationResult = {
      station: STATIONS[this.target].name, missed: false, error, lateBy, notes,
      accuracy, punctuality, smoothness, total: accuracy + punctuality + smoothness,
    };
    this.results.push(result);
    this.current = this.target;
    this.target++;
    this.notch = Math.min(this.notch, -3);
    this.doorsOpen = true;
    this.boarded = false;
    this.boardingTime = 0;
    this.resetLeg();
    this.listener({ type: "doors-open", station: this.current, result });
  }

  private missStation(): void {
    const station = this.target;
    this.results.push({
      station: STATIONS[station].name, missed: true, error: -this.distanceToStop,
      lateBy: this.clock - this.dueAt, accuracy: 0, punctuality: 0, smoothness: 0, total: 0,
      notes: ["Passed without stopping"],
    });
    this.target++;
    this.resetLeg();
    this.listener({ type: "missed", station });
    if (this.target >= STATIONS.length) this.finish();
    else this.dueAt = this.clock + this.legTime(this.target);
  }

  private resetLeg(): void {
    this.overspeedTime = 0;
    this.slipTime = 0;
    this.usedEmergency = false;
    this.passedRed = false;
    this.stopJolt = 0;
  }

  private finish(): void {
    this.finished = true;
    this.listener({ type: "finished" });
  }
}
