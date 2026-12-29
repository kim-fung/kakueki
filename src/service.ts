import { FLEET, type TrainId } from "./fleet.ts";
import { ROUTES, type RouteId } from "./track.ts";

export const TIMES = ["sunrise", "day", "sunset", "night"] as const;
export const WEATHERS = ["clear", "rain", "snow", "fog"] as const;
export type Time = (typeof TIMES)[number];
export type Weather = (typeof WEATHERS)[number];
/** What the player can ask for: one kind of weather, or a sky that changes along the way. */
export type Sky = "auto" | Weather;
export const SKIES: readonly Sky[] = ["auto", ...WEATHERS];

/** Everything the player chooses before setting off. */
export interface Service {
  route: RouteId;
  train: TrainId;
  time: Time;
  weather: Sky;
  expert: boolean;
  /** The train drives itself, and nothing is scored. */
  auto: boolean;
  /** A short trip ends partway along the line. */
  short: boolean;
  /** Station to start from, after changing from another line. Otherwise it is the first. */
  from?: number;
}

export const DEFAULT_SERVICE: Service = {
  route: "hoshimi", train: "local", time: "sunset", weather: "clear", expert: false, auto: false, short: true,
};

export type Incident =
  | { kind: "held"; at: number; seconds: number }
  | { kind: "slow"; from: number; to: number; kmh: number }
  | { kind: "crowd"; station: number; seconds: number };

/** How other trains and the weather behave on one particular run. */
export interface Plan {
  seed: number;
  leader: { start: number; speed: number; dwell: number[] };
  /** Seconds before the train coming the other way leaves the far end of a single line. */
  opposingDelay: number;
  /** The weather from each distance along the line until the next one. */
  forecast: { from: number; weather: Weather }[];
  incidents: Incident[];
}

export function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function servedStations(service: Pick<Service, "route" | "train" | "short" | "from">): number[] {
  const { from = 0 } = service;
  const stops = [from, ...FLEET[service.train].stops[service.route].filter((station) => station > from)];
  // Even a short trip has a stop along the way
  return service.short ? stops.filter((station, i) => i < 3 || station <= ROUTES[service.route].data.short) : stops;
}

export const isSlippery = (weather: Sky) => weather === "rain" || weather === "snow";

/** What each kind of weather can turn into. Those listed twice are more likely. */
const TURNS: Record<Weather, Weather[]> = {
  clear: ["rain", "rain", "snow", "fog"], rain: ["clear", "clear", "fog"], snow: ["clear", "clear", "fog"], fog: ["clear", "rain", "snow"],
};
const FIRST: Weather[] = ["clear", "clear", "clear", "rain", "snow", "fog"];

/** Decides where along the line the weather changes, always well before the next station. */
function createForecast({ route, weather, from = 0 }: Service, seed: number, now?: Weather): Plan["forecast"] {
  if (weather !== "auto") return [{ from: 0, weather }];
  const random = seeded(seed ^ 0x5eed);
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  const forecast = [{ from: 0, weather: now ?? pick(FIRST) }];
  const stations = ROUTES[route].data.stations.slice(from);
  let steady = 0;
  stations.slice(1).forEach(({ stop }, i) => {
    const before = stations[i].stop;
    // It never stays the same for two stations in a row, so even a short trip sees a change
    if (random() < 0.3 && !steady) {
      steady++;
      return;
    }
    steady = 0;
    forecast.push({ from: Math.round(before + (stop - before) * (0.15 + random() * 0.25)), weather: pick(TURNS[forecast[forecast.length - 1].weather]) });
  });
  return forecast;
}

/** `now` is the weather to carry on from, when a trip continues on another line. */
export function createPlan(service: Service, seed: number, surprises = true, now?: Weather): Plan {
  const random = seeded(seed);
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const { data } = ROUTES[service.route];
  const served = servedStations(service);
  const end = data.stations[served[served.length - 1]].stop;
  /** How far along the line this service begins. */
  const joined = data.stations[served[0]].stop - data.stations[0].stop;

  const plan: Plan = {
    seed,
    leader: {
      start: joined + between(600, 720),
      speed: between(11.4, 13.2),
      dwell: data.stations.map(() => between(12, 20)),
    },
    opposingDelay: between(0, 25),
    forecast: createForecast(service, seed, now),
    incidents: [],
  };
  if (!surprises) return plan;

  const count = service.expert ? 1 + Math.floor(random() * 2) : Math.floor(random() * 2);
  // A short trip on the single line ends before it meets another train, and one that joins past the loop has missed it
  const alone = data.loop !== undefined && (end < data.loop.from || served[0] > data.loop.station);
  const middle = served.slice(1, -1);
  const kinds: Incident["kind"][] = [...(alone ? [] : ["held" as const]), "slow", ...(middle.length ? ["crowd" as const] : [])];
  for (let i = 0; i < count; i++) {
    const kind = kinds.splice(Math.floor(random() * kinds.length), 1)[0];
    if (kind === "held") {
      plan.incidents.push({ kind, at: between(joined + 1450, Math.max(end - 900, joined + 1500)), seconds: between(18, 35) });
    } else if (kind === "slow") {
      const leg = 1 + Math.floor(random() * (served.length - 1));
      const before = data.stations[served[leg - 1]].stop;
      const after = data.stations[served[leg]].stop;
      const from = Math.round((before + (after - before) * between(0.35, 0.55)) / 10) * 10;
      plan.incidents.push({ kind, from, to: from + 160, kmh: 35 });
    } else {
      plan.incidents.push({ kind, station: middle[Math.floor(random() * middle.length)], seconds: 6 });
    }
  }
  return plan;
}

export const dayKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

/** Lines and trains that can come up as the daily challenge. */
export const DAILY_ROUTES: RouteId[] = ["hoshimi", "shiokaze", "yukimi", "tenku"];
export const DAILY_TRAINS: TrainId[] = ["local", "express", "bullet", "commuter", "metro", "railcar", "sleeper", "steam"];

/** The same service and surprises for everyone on a given day. */
export function dailyChallenge(day: string): { service: Service; seed: number } {
  let seed = 2166136261;
  for (const c of day) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  const random = seeded(seed);
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  return {
    seed,
    service: {
      route: pick(DAILY_ROUTES),
      train: pick(DAILY_TRAINS),
      time: pick(TIMES),
      weather: pick(WEATHERS),
      expert: true,
      auto: false,
      short: true,
    },
  };
}
