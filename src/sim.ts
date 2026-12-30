import { FLEET, LONGEST_TRAIN, type TrainSpec } from "./fleet.ts";
import { DEFAULT_SERVICE, createPlan, isSlippery, servedStations, type Incident, type Plan, type Service, type Weather } from "./service.ts";
import { ROUTES, type Route } from "./track.ts";

export const MIN_NOTCH = -6;
export const MAX_NOTCH = 4;
export const BOARDING_TIME = 8;
export const CAUTION_KMH = 45;
const GRAVITY = 9.81;
/** Hardest slowing down a driver should plan for, as a share of what the brakes can do. */
const BRAKE_SHARE = 0.8;
/** How far the train may roll back before the safety system stops it. */
const MAX_ROLLBACK = 6;
/** Points lost, on top of smoothness, for passing a red signal. */
const RED_PENALTY = 50;

/** Above this force, slippery rails let the wheels slide and most of the grip is lost. */
const SLIPPERY_GRIP = 0.8;
const SLIDING_GRIP = 0.5;
/** How far the train runs after the weather changes before the rails are wet, or dry again. */
const SOAKING = 120;

const START_CLOCK: Record<Service["time"], number> = {
  sunrise: 5 * 3600 + 40 * 60,
  day: 11 * 3600 + 10 * 60,
  sunset: 17 * 3600 + 30 * 60,
  night: 21 * 3600 + 15 * 60,
};

export type Aspect = "green" | "yellow" | "red";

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
  passedRed: boolean;
  /** Seconds spent over the limit, and with the wheels slipping. */
  overspeed: number;
  slipped: number;
  /** Whether the train jerked to a stop, or needed the emergency brake. */
  jolted: boolean;
  emergency: boolean;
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
  | { type: "rolled-back" }
  | { type: "incident"; incident: Incident }
  | { type: "weather"; weather: Weather }
  | { type: "finished" };

export function notchLabel(notch: number): string {
  if (notch === MIN_NOTCH) return "EB";
  if (notch === 0) return "N";
  return notch > 0 ? `P${notch}` : `B${-notch}`;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** The train running ahead of the player on a double-track line. */
class Leader {
  position: number;
  velocity: number;
  doorsOpen = false;
  private route: Route;
  private stops: number[];
  private plan: Plan;
  private dwell = 0;
  private hold?: { at: number; seconds: number };

  constructor(route: Route, stops: number[], plan: Plan) {
    this.route = route;
    this.plan = plan;
    this.position = plan.leader.start;
    this.velocity = plan.leader.speed;
    this.stops = stops.filter((i) => route.data.stations[i].stop > this.position);
    const held = plan.incidents.find((i) => i.kind === "held");
    if (held) this.hold = { ...held };
  }

  get gone(): boolean {
    return this.position - LONGEST_TRAIN > this.route.data.length;
  }

  get held(): boolean {
    return this.hold !== undefined && this.position >= this.hold.at;
  }

  step(dt: number) {
    if (this.gone) return;
    if (this.dwell > 0) {
      this.dwell -= dt;
      this.doorsOpen = this.dwell > 1.5;
      return;
    }
    if (this.hold && this.held) {
      this.velocity = Math.max(this.velocity - 0.9 * dt, 0);
      this.position += this.velocity * dt;
      this.hold.seconds -= dt;
      if (this.hold.seconds <= 0) this.hold = undefined;
      return;
    }
    const target = this.stops[0];
    const stop = target === undefined ? Infinity : this.route.data.stations[target].stop;
    const gap = stop - this.position;
    const safe = Math.sqrt(2 * 0.7 * Math.max(gap, 0));
    this.velocity = Math.min(this.velocity + 0.7 * dt, this.plan.leader.speed, Math.max(safe, 0.3));
    this.position += this.velocity * dt;
    if (gap < 0.2) {
      this.velocity = 0;
      this.dwell = this.plan.leader.dwell[target];
      this.stops.shift();
    }
  }
}

/** Speed of the train coming the other way, in m/s. */
const CRUISE = 14;

/** The train coming the other way on a single line. It waits in the loop until the player arrives. */
class Opposing {
  position: number;
  velocity = 0;
  private loop: { from: number; to: number };
  private waitAt: number;
  private delay: number;
  private dwell = 6;
  private passed = false;

  /**
   * `expected` is when the player should reach the loop, so that neither train waits for long.
   * Leave it out if the player joins the line past the loop, where the two have already met.
   */
  constructor(route: Route, plan: Plan, expected?: number) {
    const loop = route.data.loop!;
    this.loop = loop;
    this.waitAt = route.data.stations[loop.station].stop - LONGEST_TRAIN;
    // If the player is almost at the loop, or starts there, this train is nearly there too
    this.position = Math.min(route.data.length - 1150, this.waitAt + 2540, this.waitAt + 300 + (expected ?? 0) * CRUISE);
    const held = plan.incidents.find((i) => i.kind === "held");
    this.delay = Math.max((expected ?? 0) - 140, 0) + (expected ? plan.opposingDelay : 0) + (held?.seconds ?? 0);
    if (expected === undefined) {
      this.passed = true;
      this.position = -LONGEST_TRAIN - 100;
    }
  }

  get gone(): boolean {
    return this.position < -LONGEST_TRAIN - 60;
  }

  /** True until its last car is safely off the single track ahead of the player. */
  get blocking(): boolean {
    return this.position + LONGEST_TRAIN > this.loop.to;
  }

  get waiting(): boolean {
    return !this.passed && this.position <= this.waitAt + 0.5;
  }

  step(dt: number, playerTail: number) {
    if (this.gone) return;
    if (this.delay > 0) {
      this.delay -= dt;
      return;
    }
    if (this.waiting) {
      this.velocity = 0;
      this.dwell -= dt;
      if (this.dwell <= 0 && playerTail > this.loop.from) this.passed = true;
      return;
    }
    const gap = this.passed ? Infinity : this.position - this.waitAt;
    this.velocity = Math.min(this.velocity + 0.6 * dt, CRUISE, Math.max(Math.sqrt(1.2 * Math.max(gap - 0.3, 0)), 0.3));
    this.position -= this.velocity * dt;
  }
}

/** Highest brake notch that keeps its grip in these conditions. */
export const strongestBrake = (train: TrainSpec, slippery: boolean) => (slippery ? Math.min(5, Math.floor(SLIPPERY_GRIP / train.brakeStep)) : 5);

/** Time a steady driver needs between two stations, used to write the timetable. */
export function runningTime(route: Route, train: TrainSpec, from: number, to: number, slippery: boolean): number {
  const { limits } = route.data;
  const strongest = strongestBrake(train, slippery) * train.brakeStep * BRAKE_SHARE;
  const accel = train.accel * (slippery ? 0.75 : 1);
  const dt = 0.1;
  let s = from;
  let v = 0;
  let time = train.accel / train.response / 2 + 1;
  while (to - s > 0.5) {
    const slope = GRAVITY * route.gradeAt(s - train.length / 2);
    // Going downhill, part of the brakes' strength only holds the speed
    const brake = Math.max(Math.min(train.brakeStep * 2.6, slippery ? 0.5 : 0.58, strongest + Math.min(slope, 0)), 0.12);
    let allowed = Math.min((route.limitAt(s) - 3) / 3.6, Math.sqrt(2 * brake * (to - s)));
    for (const zone of limits) {
      if (zone.from > s) allowed = Math.min(allowed, Math.sqrt(((zone.kmh - 3) / 3.6) ** 2 + 2 * brake * (zone.from - s)));
    }
    v = Math.max(Math.min(v + (accel * Math.min(1, train.baseSpeed / Math.max(v, 1)) - slope) * dt, allowed), 0.4);
    s += v * dt;
    time += dt;
  }
  return time;
}

/** Rough length of a trip in seconds, for the menu. It can end early, at the station `until`. */
export function tripTime(service: Pick<Service, "route" | "train" | "short" | "weather" | "from">, until = Infinity): number {
  const route = ROUTES[service.route];
  const stops = servedStations(service).filter((station) => station <= until);
  return stops.slice(1).reduce((total, station, i) => {
    const from = route.data.stations[stops[i]].stop;
    return total + BOARDING_TIME + 12 + runningTime(route, FLEET[service.train], from, route.data.stations[station].stop, isSlippery(service.weather));
  }, 0);
}

export class Sim {
  readonly service: Service;
  readonly route: Route;
  readonly train: TrainSpec;
  readonly plan: Plan;
  /** What the sky is doing right now. */
  weather: Weather;
  /** Indexes of the stations this train serves. */
  readonly stops: number[];
  readonly leader?: Leader;
  readonly opposing?: Opposing;
  position: number;
  velocity = 0;
  acceleration = 0;
  notch = -3;
  clock: number;
  doorsOpen = true;
  boarded = false;
  boardingTime = 0;
  /** Station whose platform the train is serving while the doors are open. */
  current: number;
  dueAt: number;
  finished = false;
  slipping = false;
  /** True while the safety system is stopping the train after a red signal. */
  tripped = false;
  results: StationResult[] = [];

  private next = 1;
  private cautioned = false;
  private heldAt = -1;
  private overspeedTime = 0;
  private slipTime = 0;
  private usedEmergency = false;
  private passedRed = false;
  private stopJolt = 0;
  private rolledBack = 0;
  private announced = new Set<Incident>();
  private listener: (event: SimEvent) => void;

  constructor(listener: (event: SimEvent) => void = () => {}, service: Partial<Service> = {}, plan?: Plan) {
    this.listener = listener;
    this.service = { ...DEFAULT_SERVICE, ...service };
    this.route = ROUTES[this.service.route];
    this.train = FLEET[this.service.train];
    this.plan = plan ?? createPlan(this.service, 1, false);
    this.stops = servedStations(this.service);
    this.current = this.stops[0];
    this.position = this.route.data.stations[this.current].stop;
    this.weather = this.weatherAt(this.position);
    const { loop } = this.route.data;
    if (loop) this.opposing = new Opposing(this.route, this.plan, this.current <= loop.station ? this.timeToLoop() : undefined);
    else this.leader = new Leader(this.route, this.train.stops[this.service.route], this.plan);
    this.clock = START_CLOCK[this.service.time];
    this.dueAt = this.clock + BOARDING_TIME + this.legTime(0, 1);
  }

  /** Sets the time of day, for a train that takes over from another partway through a trip. */
  startAt(clock: number): void {
    this.dueAt += clock - this.clock;
    this.clock = clock;
  }

  private weatherAt(s: number): Weather {
    const { forecast } = this.plan;
    let i = forecast.length - 1;
    while (i > 0 && forecast[i].from > s) i--;
    return forecast[i].weather;
  }

  get slippery(): boolean {
    return isSlippery(this.weatherAt(this.position - SOAKING));
  }

  /** Whether any of the rails between two places will be slippery, as far as the timetable knows. */
  private slipperyBetween(from: number, to: number): boolean {
    const { forecast } = this.plan;
    return forecast.some((f, i) => isSlippery(f.weather) && f.from < to && (forecast[i + 1]?.from ?? Infinity) + SOAKING > from);
  }

  get expert(): boolean {
    return this.service.expert;
  }

  /** Next station to stop at, or undefined after the last one. */
  get target(): number | undefined {
    return this.stops[this.next];
  }

  /** What has gone wrong since the last station. */
  get leg(): Pick<StationResult, "overspeed" | "slipped" | "emergency" | "passedRed"> {
    return { overspeed: this.overspeedTime, slipped: this.slipTime, emergency: this.usedEmergency, passedRed: this.passedRed };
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
    return this.target === undefined ? 0 : this.route.data.stations[this.target].stop - this.position;
  }

  get score(): number {
    return this.results.reduce((sum, r) => sum + r.total, 0);
  }

  get maxScore(): number {
    return (this.stops.length - 1) * 100;
  }

  /** Highest brake notch that keeps its grip in these conditions. */
  get strongestBrake(): number {
    return strongestBrake(this.train, this.slippery);
  }

  /** Highest power notch that does not spin the wheels in these conditions. */
  get strongestPower(): number {
    return this.slippery ? Math.min(MAX_NOTCH, Math.floor((SLIPPERY_GRIP / this.train.accel) * MAX_NOTCH)) : MAX_NOTCH;
  }

  /** Pull of the slope under the train in m/s². Positive holds it back, negative pushes it on. */
  get slope(): number {
    if (!this.route.data.grades) return 0;
    const { position, train } = this;
    return (GRAVITY * (this.route.heightAt(position) - this.route.heightAt(position - train.length))) / train.length;
  }

  /** The same pull averaged over the stretch where the train will be braking. */
  private get slopeAhead(): number {
    if (!this.route.data.grades) return 0;
    const middle = this.position - this.train.length / 2;
    const reach = clamp(this.distanceToStop, 10, 150);
    return (GRAVITY * (this.route.heightAt(middle + reach) - this.route.heightAt(middle))) / reach;
  }

  /** Slowing down, in m/s², that can still be planned for once the brakes have dealt with the slope. */
  private comfortable(notches: number): number {
    const { brakeStep } = this.train;
    return Math.min(brakeStep * notches, this.strongestBrake * brakeStep * BRAKE_SHARE + Math.min(this.slopeAhead, 0));
  }

  /** Brake notch that slows the train at a rate, allowing for the slope. */
  private notchFor(rate: number): number {
    return Math.round((rate - this.slopeAhead) / this.train.brakeStep);
  }

  /** Brake notch that keeps the speed steady, which is only needed going downhill. */
  get holdingBrake(): number {
    return this.slope < -0.1 ? Math.min(Math.round(-this.slope / this.train.brakeStep), this.strongestBrake) : 0;
  }

  /** Power notch that keeps the speed steady going uphill. */
  get holdingPower(): number {
    const { accel, baseSpeed } = this.train;
    const pull = accel * Math.min(1, baseSpeed / Math.max(this.velocity, 0.1));
    return this.slope > 0.1 ? Math.min(Math.round((this.slope / pull) * MAX_NOTCH), MAX_NOTCH) : 0;
  }

  /** Brake notch for the next stop, signal or limit, or 0 if it is too early to start with `notches` in hand. */
  brakeFor(notches: number): number {
    const needed = this.brakeNeeded();
    return needed < this.comfortable(notches) ? 0 : clamp(this.notchFor(needed), 1, this.strongestBrake);
  }

  get boardingDuration(): number {
    const crowd = this.plan.incidents.find((i) => i.kind === "crowd" && i.station === this.current);
    return BOARDING_TIME + (crowd?.kind === "crowd" ? crowd.seconds : 0);
  }

  get slowZone() {
    return this.plan.incidents.find((i) => i.kind === "slow");
  }

  private limitAtPosition(s: number): number {
    const line = this.route.limitAt(s);
    const slow = this.slowZone;
    return slow && s >= slow.from && s < slow.to ? Math.min(line, slow.kmh) : line;
  }

  /** Current limit, including the lower speed required after a yellow signal. */
  get limit(): number {
    const line = this.limitAtPosition(this.position);
    return this.cautioned ? Math.min(line, CAUTION_KMH) : line;
  }

  limitAhead(distance: number): number {
    return this.limitAtPosition(this.position + distance);
  }

  private get limitChanges(): number[] {
    const slow = this.slowZone;
    const changes = this.route.data.limits.map((z) => z.from);
    if (slow) changes.push(slow.from, slow.to);
    return changes.sort((a, b) => a - b);
  }

  /** The next place where the limit changes. */
  get nextLimit(): { kmh: number; distance: number } | undefined {
    const from = this.limitChanges.find((s) => s > this.position);
    return from === undefined ? undefined : { kmh: this.limitAtPosition(from), distance: from - this.position };
  }

  get canOpenDoors(): boolean {
    const d = this.distanceToStop;
    return (
      !this.finished && !this.doorsOpen && this.velocity === 0 &&
      this.target !== undefined && d <= this.maxUndershoot && d >= -this.maxOvershoot
    );
  }

  aspect(signal: number): Aspect {
    if (this.occupied(signal)) return "red";
    return signal + 1 < this.route.data.signals.length && this.occupied(signal + 1) ? "yellow" : "green";
  }

  get nextSignal(): { index: number; distance: number; aspect: Aspect } | undefined {
    const { signals } = this.route.data;
    const index = signals.findIndex((s) => s > this.position);
    if (index < 0) return undefined;
    return { index, distance: signals[index] - this.position, aspect: this.aspect(index) };
  }

  /** True when a red signal just ahead is what keeps the train from leaving. */
  get heldAtRed(): boolean {
    const signal = this.nextSignal;
    return this.velocity === 0 && signal?.aspect === "red" && signal.distance < 60;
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
      this.listener({ type: "refused", reason: "Wait for the other train to clear" });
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
      if (this.target === undefined) return;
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
      if (v <= target) return 0;
      const energy = (v ** 2 - target ** 2) / 2;
      // Allow for the distance covered while the brakes are still building up
      const missing = Math.max(energy / Math.max(gap, 0.5) + this.acceleration, 0);
      const lag = Math.min((v * missing) / this.train.response / 2, gap * 0.4);
      return energy / Math.max(gap - Math.max(lag, 0), 0.5);
    };
    let needed = this.target === undefined ? 0 : slowTo(0, this.distanceToStop);
    for (const from of this.limitChanges) {
      if (from > this.position) needed = Math.max(needed, slowTo(this.limitAtPosition(from), from - this.position));
    }
    const signal = this.nextSignal;
    if (signal?.aspect === "red") needed = Math.max(needed, slowTo(0, signal.distance - 10));
    if (signal?.aspect === "yellow") needed = Math.max(needed, slowTo(CAUTION_KMH, signal.distance));
    return needed;
  }

  /** Brake notch to show as a hint, or 0 if none is needed yet. */
  suggestedBrake(): number {
    const stopping = this.brakeFor(this.slippery ? 1.65 : 1.9);
    return stopping || (this.kmh > this.limit - 2 ? this.holdingBrake : 0);
  }

  step(dt: number): void {
    if (this.finished) return;
    this.clock += dt;
    this.leader?.step(dt);
    this.opposing?.step(dt, this.position - this.train.length);
    // Waiting for another train is not the driver's fault, so the timetable waits too
    if (this.heldAtRed && (!this.doorsOpen || this.boarded)) this.dueAt += dt;
    else if (this.cautioned && !this.doorsOpen && !this.passedRed) this.dueAt += dt * 0.6;
    if (this.doorsOpen) this.board(dt);
    if (this.finished) return;

    const before = this.position;
    this.move(dt);
    this.checkSignals(before);
    this.checkIncidents();
    this.checkWeather();

    if (this.kmh > this.limit + 3) this.overspeedTime += dt;
    if (this.slipping) this.slipTime += dt;
    if (this.target !== undefined && this.distanceToStop < -this.maxOvershoot) this.missStation();
  }

  /** Seconds a steady driver needs to reach the passing loop, with every stop on the way. */
  private timeToLoop(): number {
    const { stations, loop } = this.route.data;
    const stops = servedStations({ ...this.service, short: false }).filter((i) => i <= loop!.station);
    return stops.slice(1).reduce((total, station, i) => {
      const [from, to] = [stations[stops[i]].stop, stations[station].stop];
      return total + BOARDING_TIME + 3 + runningTime(this.route, this.train, from, to, this.slipperyBetween(from, to));
    }, 0);
  }

  private legTime(from: number, to: number): number {
    const { stations } = this.route.data;
    const start = stations[this.stops[from]].stop;
    const end = stations[this.stops[to]].stop;
    const time = runningTime(this.route, this.train, start, end, this.slipperyBetween(start, end));
    const slow = this.slowZone;
    const works = slow && slow.from > start && slow.from < end ? 14 : 0;
    return time * (this.expert ? 1.04 : 1.09) + (this.expert ? 5 : 10) + works;
  }

  private occupied(signal: number): boolean {
    const { signals, loop } = this.route.data;
    if (loop && this.opposing) return signals[signal] > loop.from && this.opposing.blocking;
    if (!this.leader || this.leader.gone) return false;
    const from = signals[signal];
    const to = signals[signal + 1] ?? Infinity;
    return this.leader.position > from && this.leader.position - LONGEST_TRAIN < to;
  }

  private checkSignals(before: number): void {
    const passed = this.route.data.signals.findIndex((s) => before < s && this.position >= s);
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

  private checkWeather(): void {
    const weather = this.weatherAt(this.position);
    if (weather === this.weather) return;
    this.weather = weather;
    this.listener({ type: "weather", weather });
  }

  private checkIncidents(): void {
    for (const incident of this.plan.incidents) {
      if (this.announced.has(incident)) continue;
      const due =
        incident.kind === "slow" ? incident.from - this.position < 420
          : incident.kind === "crowd" ? this.doorsOpen && this.current === incident.station
            : this.leader?.held === true || (this.opposing !== undefined && this.position > this.route.data.loop!.from - 700);
      if (!due) continue;
      this.announced.add(incident);
      this.listener({ type: "incident", incident });
    }
  }

  private board(dt: number): void {
    this.boardingTime += dt;
    if (this.target === undefined) {
      if (this.boardingTime > 6) this.finish();
      return;
    }
    if (!this.boarded && this.boardingTime >= this.boardingDuration) {
      this.boarded = true;
      this.dueAt = this.clock + this.legTime(this.next - 1, this.next);
      this.listener({ type: "boarded" });
    }
  }

  private command(): number {
    const { accel, baseSpeed, brakeStep, emergency } = this.train;
    if (this.tripped) return -1.8;
    if (this.notch === MIN_NOTCH) return this.slippery ? -emergency * 0.7 : -emergency;
    if (this.notch <= 0) return this.notch * brakeStep;
    return (this.notch / MAX_NOTCH) * accel * Math.min(1, baseSpeed / Math.max(this.velocity, 0.1));
  }

  private move(dt: number): void {
    const v = this.velocity;
    let command = this.command();
    // The emergency brake has anti-slide control, so only normal notches slip.
    this.slipping = this.slippery && !this.tripped && this.notch !== MIN_NOTCH &&
      Math.abs(command) > SLIPPERY_GRIP && (v > 0.5 || command > 0);
    if (this.slipping) command = Math.sign(command) * SLIDING_GRIP;

    // Brakes and motors build up gradually, which is what makes stopping a skill.
    const rate = this.notch === MIN_NOTCH || this.tripped ? 3 : this.train.response;
    this.acceleration += clamp(command - this.acceleration, -rate * dt, rate * dt);

    const { slope } = this;
    if (v <= 0 && slope) {
      this.holdOnSlope(slope, dt);
      if (this.velocity <= 0) return;
    }
    const drag = v > 0 ? 0.012 + 0.00015 * v * v : 0;
    const next = v + (this.acceleration - drag - slope) * dt;
    if (next <= 0 && v >= 0) {
      if (v > 0) this.stopJolt = -this.acceleration;
      this.velocity = 0;
      this.acceleration = Math.max(this.acceleration, 0);
      this.tripped = false;
      return;
    }
    this.velocity = next;
    this.position += ((v + next) / 2) * dt;

    const barrier = this.barrier();
    if (this.position > barrier) {
      this.position = barrier;
      this.velocity = 0;
      this.tripped = false;
    }
  }

  /** Keeps a stopped train still if the brakes or motors are strong enough, or lets it roll back. */
  private holdOnSlope(slope: number, dt: number): void {
    const pull = Math.max(this.acceleration, 0) - slope;
    const hold = Math.max(-this.command(), 0) + 0.02;
    const rolling = this.velocity < 0;
    if (!rolling && Math.abs(pull) <= hold) {
      this.acceleration = Math.max(this.acceleration, 0);
      return;
    }
    if (rolling) {
      this.velocity = Math.min(this.velocity + (pull + hold) * dt, 0);
      // Power can carry it straight on up the hill
      if (this.velocity === 0 && pull > hold) this.velocity = pull * dt;
    } else this.velocity = pull * dt;
    if (this.velocity === 0) this.tripped = false;
    if (this.velocity >= 0) return;
    this.position += this.velocity * dt;
    this.rolledBack -= this.velocity * dt;
    if (this.rolledBack < MAX_ROLLBACK) return;
    this.rolledBack = 0;
    this.tripped = this.usedEmergency = true;
    this.notch = MIN_NOTCH;
    this.listener({ type: "rolled-back" });
  }

  /** The furthest the train can go without meeting another one. */
  private barrier(): number {
    if (this.leader && !this.leader.gone) return this.leader.position - LONGEST_TRAIN - 3;
    if (this.opposing?.blocking) return this.route.data.loop!.to - 2;
    return Infinity;
  }

  private openDoors(): void {
    const target = this.target!;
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
    const jolted = this.stopJolt > 0.7;
    if (jolted) {
      smoothness -= 6;
      notes.push("Jolted to a stop: ease the brake at the end");
    }
    if (this.passedRed) {
      smoothness = 0;
      notes.push(`Passed a red signal: ${RED_PENALTY} points off`);
    }
    smoothness = Math.round(clamp(smoothness, 0, 20));

    const total = Math.max(accuracy + punctuality + smoothness - (this.passedRed ? RED_PENALTY : 0), 0);
    const result: StationResult = {
      station: this.route.data.stations[target].name, missed: false, error, lateBy, notes,
      accuracy, punctuality, smoothness, total, jolted, ...this.leg,
    };
    this.results.push(result);
    this.current = target;
    this.next++;
    this.notch = Math.min(this.notch, -3);
    this.doorsOpen = true;
    this.boarded = false;
    this.boardingTime = 0;
    this.resetLeg();
    this.listener({ type: "doors-open", station: this.current, result });
  }

  private missStation(): void {
    const station = this.target!;
    this.results.push({
      station: this.route.data.stations[station].name, missed: true, error: -this.distanceToStop,
      lateBy: this.clock - this.dueAt, accuracy: 0, punctuality: 0, smoothness: 0, total: 0,
      jolted: false, ...this.leg, notes: ["Passed without stopping"],
    });
    this.next++;
    this.resetLeg();
    this.listener({ type: "missed", station });
    if (this.target === undefined) this.finish();
    else this.dueAt = this.clock + this.legTime(this.next - 1, this.next);
  }

  private resetLeg(): void {
    this.overspeedTime = 0;
    this.slipTime = 0;
    this.usedEmergency = false;
    this.passedRed = false;
    this.stopJolt = 0;
    this.rolledBack = 0;
  }

  private finish(): void {
    this.finished = true;
    this.listener({ type: "finished" });
  }
}
