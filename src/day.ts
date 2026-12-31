import { FLEET, type TrainId } from "./fleet.ts";
import { SEASONS, createPlan, seeded, servedStations, stopsOf, weatherIn, type Plan, type Season, type Service, type Time, type Weather } from "./service.ts";
import { PERFECT } from "./collection.ts";
import { tripTime, type Sim } from "./sim.ts";
import { ROUTES, type RouteId } from "./track.ts";

/** One of the journeys that make up a full day. */
export interface Shift {
  id: "first" | "rush" | "midday" | "afternoon" | "evening" | "last";
  name: string;
  japanese: string;
  /** What to expect. */
  note: string;
  /** When the first train on the board leaves, in seconds since midnight. */
  at: number;
  time: Time;
  /** The hours the sky moves through on the way. It runs faster than the clock, so that there is a sunrise and a sunset to see. */
  sky: [from: number, to: number];
  trains: TrainId[];
}

const clock = (hours: number, minutes: number) => (hours * 60 + minutes) * 60;

export const SHIFTS: Shift[] = [
  { id: "first", name: "First train", japanese: "始発", note: "The city is still asleep, and the line ahead is clear.", at: clock(5, 12), time: "sunrise", sky: [5.1, 6.5], trains: ["local", "commuter", "metro", "railcar"] },
  { id: "rush", name: "Morning rush", japanese: "朝ラッシュ", note: "Crowded platforms, and a train close ahead of you in the city.", at: clock(7, 48), time: "sunrise", sky: [7.6, 8.4], trains: ["commuter", "metro", "local", "express"] },
  { id: "midday", name: "Midday", japanese: "昼", note: "A quiet spell in the middle of the day.", at: clock(11, 46), time: "day", sky: [11.7, 12.6], trains: ["steam", "railcar", "local", "bullet"] },
  { id: "afternoon", name: "Afternoon", japanese: "午後", note: "Sightseers are out, and schools are finishing.", at: clock(15, 8), time: "day", sky: [15.1, 16.3], trains: ["express", "bullet", "steam", "railcar", "commuter"] },
  { id: "evening", name: "Evening rush", japanese: "夕ラッシュ", note: "Everyone is heading home, and the trains are close together again in the city.", at: clock(17, 36), time: "sunset", sky: [17.3, 19.1], trains: ["commuter", "metro", "local", "express"] },
  { id: "last", name: "Last train", japanese: "終電", note: "The windows are going dark. Nobody wants to miss this one.", at: clock(23, 34), time: "night", sky: [23.4, 24], trains: ["local", "metro", "commuter", "sleeper"] },
];

/** A train on the departure board. */
export interface Departure {
  service: Service;
  shift: Shift;
  /** Seconds since midnight. */
  leaves: number;
  minutes: number;
}

/** How one journey of the day went. */
export interface Drive {
  route: RouteId;
  /** Went from the last station of the line towards the first. */
  back?: boolean;
  train: TrainId;
  from: number;
  to: number;
  leaves: number;
  score: number;
  most: number;
  stops: number;
  onTime: number;
  perfect: number;
  metres: number;
}

export interface Day {
  /** Decides the trains and the weather. */
  seed: number;
  /** The real day it was started, like "2027-01-05". */
  date: string;
  season: Season;
  expert: boolean;
  done: Drive[];
  /** Stations whose stamps were collected on the way. */
  stamps: string[];
}

export const startDay = (seed: number, date: string, season: Season, expert: boolean): Day => ({ seed, date, season, expert, done: [], stamps: [] });
export const isOver = (day: Day) => day.done.length >= SHIFTS.length;

/** Reads a day saved earlier, or nothing if it can't be used. */
export function readDay(text: string | null): Day | undefined {
  try {
    const day = JSON.parse(text ?? "") as Day;
    const count = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
    const good = Number.isInteger(day.seed) && /^\d{4}-\d\d-\d\d$/.test(day.date) && SEASONS.includes(day.season) && Array.isArray(day.done) && day.done.length <= SHIFTS.length
      && day.done.every((d) => Object.hasOwn(ROUTES, d.route) && Object.hasOwn(FLEET, d.train) && [d.from, d.to].every((s) => ROUTES[d.route].data.stations[s]) && [undefined, true, false].includes(d.back)
        && [d.leaves, d.score, d.most, d.stops, d.onTime, d.perfect, d.metres].every(count));
    const known = new Set(Object.values(ROUTES).flatMap(({ data }) => data.stations.map(({ name }) => name)));
    return good ? { ...day, expert: day.expert === true, stamps: Array.isArray(day.stamps) ? day.stamps.filter((name) => known.has(name)) : [] } : undefined;
  } catch {
    return undefined;
  }
}

/** The weather on each journey. It tends to stay as it is, and fog has always lifted by midday. */
export function dayWeather({ seed, season }: Pick<Day, "seed" | "season">): Weather[] {
  const random = seeded(seed ^ 0x3ea7);
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  let now: Weather = pick(["clear", "clear", "clear", "fog", "rain", "snow"]);
  return SHIFTS.map((_, i) => {
    const change = random() < 0.42;
    if (i && (change || (now === "fog" && i > 1))) now = now === "clear" ? pick(["rain", "rain", "snow"]) : "clear";
    return weatherIn(season, now);
  });
}

/** How long a journey on the board can be, in minutes. */
const LENGTH = { least: 3, most: 7.5 };
/** Trains to choose from each time. */
const CHOICES = 3;

/** The trains to choose from next: different lines and different trains, going either way, with lines not driven yet today first. */
export function departures(day: Day): Departure[] {
  const shift = SHIFTS[day.done.length];
  const random = seeded(day.seed ^ Math.imul(day.done.length + 1, 0x9e3779b1));
  const shuffled = <T>(items: readonly T[]) => items.map((item) => ({ item, order: random() })).sort((a, b) => a.order - b.order).map(({ item }) => item);
  const driven = (route: RouteId) => day.done.filter((d) => d.route === route);
  const routes = shuffled(Object.keys(ROUTES) as RouteId[]).sort((a, b) => driven(a).length - driven(b).length);
  const weather = dayWeather(day)[day.done.length];
  const used = new Set<TrainId>();
  const found: Omit<Departure, "leaves">[] = [];
  for (const route of routes) {
    if (found.length === CHOICES) break;
    const last = ROUTES[route].data.stations.length - 1;
    const options = shuffled(shift.trains.filter((train) => !used.has(train)).flatMap((train) => [false, true].flatMap((back) => stopsOf({ route, back, train }).filter((from) => from < last).map((from): Service => ({
      route, back, train, from, season: day.season, time: shift.time, weather, expert: day.expert, auto: false, short: true,
    })))));
    for (const service of options) {
      if (servedStations(service).length < 3 || driven(route).some((d) => (d.back ?? false) === service.back && d.from === service.from)) continue;
      const minutes = tripTime(service) / 60;
      if (minutes < LENGTH.least || minutes > LENGTH.most) continue;
      used.add(service.train);
      found.push({ service, shift, minutes: Math.round(minutes) });
      break;
    }
  }
  let leaves = shift.at;
  return found.map((departure, i) => {
    if (i) leaves += (2 + Math.floor(random() * 4)) * 60;
    return { ...departure, leaves };
  });
}

/** How other trains behave on one journey of the day. */
export function dutyPlan({ service, shift }: Departure, seed: number): Plan {
  const plan = createPlan(service, seed, shift.id !== "first");
  // Nothing has left before the first train
  if (shift.id === "first") plan.leader.start = 1e5;
  if (shift.id === "rush" || shift.id === "evening") {
    plan.leader.start -= 130;
    plan.incidents = [
      ...plan.incidents.filter(({ kind }) => kind !== "crowd"),
      ...servedStations(service).slice(1, -1).map((station) => ({ kind: "crowd" as const, station, seconds: 4 })),
    ];
  }
  return plan;
}

/** Notes how a journey went, once it is over. */
export function recordDrive({ service, results, stops, route, maxScore, score }: Sim, leaves: number): Drive {
  const [from, to] = [stops[0], stops[stops.length - 1]];
  const { stations } = route.data;
  const made = results.filter((r) => !r.missed);
  return {
    route: service.route, back: service.back, train: service.train, from, to, leaves, score, most: maxScore,
    stops: made.length, onTime: made.filter((r) => r.lateBy <= 10).length, perfect: made.filter((r) => Math.abs(r.error) < PERFECT).length,
    metres: stations[to].stop - stations[from].stop,
  };
}

/** The whole day so far, added up. */
export function dayTotals({ done }: Day) {
  const sum = (key: "score" | "most" | "stops" | "onTime" | "perfect" | "metres") => done.reduce((total, drive) => total + drive[key], 0);
  return { score: sum("score"), most: sum("most"), stops: sum("stops"), onTime: sum("onTime"), perfect: sum("perfect"), metres: sum("metres"), lines: new Set(done.map((d) => d.route)).size };
}
