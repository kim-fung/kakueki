import { PERFECT } from "./collection.ts";
import type { EventId } from "./events.ts";
import { changesOn } from "./network.ts";
import { DEFAULT_SERVICE, createPlan, servedStations, type Incident, type Plan, type Service, type Weather } from "./service.ts";
import type { Rise } from "./sun.ts";
import { tripTime, type Sim, type StationResult } from "./sim.ts";
import { ROUTES, routeOf, type RouteId } from "./track.ts";

/** Everything a goal looks at: the stops made so far, and what has happened since the last one. */
export interface Trip {
  /** Lines driven so far, the current one last. */
  lines: RouteId[];
  results: StationResult[];
  /** Stops still to come on this train. */
  left: number;
  leg: Sim["leg"];
  finished: boolean;
}

export type GoalState = "open" | "done" | "failed";

export interface Goal {
  /** What to do, in full. */
  text: string;
  /** A few words that fit beside the controls. */
  short: string;
  judge: (trip: Trip) => GoalState;
  /** How far along it is, such as "2 of 3". */
  count?: (trip: Trip) => string;
}

export interface Mission {
  id: string;
  name: string;
  japanese: string;
  /** The situation, in a sentence or two. */
  story: string;
  service: Service;
  goals: Goal[];
  incidents?: Incident[];
  /** The line to change to on the way. */
  change?: RouteId;
  /** The event it belongs to, which decorates the line whatever the date. */
  event?: EventId;
  /** Where the sun goes on the way, if not on its usual course. */
  sun?: Rise;
}

/** A goal that is lost the moment something goes wrong, and only met by reaching the end. */
const keepUp = (text: string, short: string, broken: (trip: Trip) => boolean): Goal => ({
  text, short, judge: (trip) => (broken(trip) ? "failed" : trip.finished ? "done" : "open"),
});

const everyStop = () => keepUp("Stop at every station on the way", "Every stop", ({ results }) => results.some((r) => r.missed));

const neverLate = (seconds: number) => keepUp(
  seconds ? `Arrive no more than ${seconds} seconds late anywhere` : "Arrive on time at every stop", "On time",
  ({ results }) => results.some((r) => r.missed || r.lateBy > seconds),
);

const within = (metres: number) => keepUp(
  `Stop within ${metres === 1 ? "1 metre" : `${metres} metres`} of the marker every time`, `Within ${metres} m`,
  ({ results }) => results.some((r) => r.missed || Math.abs(r.error) > metres),
);

const gently = () => keepUp(
  "Ease every stop, without a jolt or the emergency brake", "Smooth stops",
  ({ results, leg }) => leg.emergency || results.some((r) => r.missed || r.jolted || r.emergency),
);

const noEmergency = () => keepUp(
  "Never use the emergency brake, or roll back so far that it comes on", "No emergency brake",
  ({ results, leg }) => leg.emergency || results.some((r) => r.emergency),
);

const noSlipping = () => keepUp(
  "Keep the wheels from slipping", "No slipping",
  ({ results, leg }) => leg.slipped > 0.5 || results.some((r) => r.slipped > 0.5),
);

const withinLimit = () => keepUp(
  "Never go over the speed limit", "Within the limit",
  ({ results, leg }) => leg.overspeed > 0.25 || results.some((r) => r.overspeed > 0.25),
);

const noReds = () => keepUp(
  "Never pass a red signal", "No red signals",
  ({ results, leg }) => leg.passedRed || results.some((r) => r.passedRed),
);

const perfectRow = (length: number): Goal => {
  const row = (results: StationResult[]) => {
    let [now, best] = [0, 0];
    for (const r of results) {
      now = !r.missed && Math.abs(r.error) < PERFECT ? now + 1 : 0;
      best = Math.max(best, now);
    }
    return { now, best };
  };
  return {
    text: `Stop within ${PERFECT * 100} cm of the marker, ${length} times in a row`, short: "Perfect stops in a row",
    judge: ({ results, left, finished }) => {
      const { now, best } = row(results);
      return best >= length ? "done" : finished || now + left < length ? "failed" : "open";
    },
    count: ({ results }) => {
      const { now, best } = row(results);
      return `${best >= length ? length : now} of ${length}`;
    },
  };
};

const score = (share: number): Goal => ({
  text: `Score ${share}% or more`, short: `Score ${share}%`,
  judge: ({ results, left, finished }) => {
    const points = results.reduce((sum, r) => sum + r.total, 0);
    const most = (results.length + left) * share;
    return points + left * 100 < most ? "failed" : finished ? "done" : "open";
  },
});

/** Changing trains at a station, then going on to the end of the other line. */
const changeTo = (line: RouteId, station: string): Goal => ({
  text: `Change to the ${ROUTES[line].data.name} at ${station}`, short: `Change at ${station}`,
  judge: ({ lines, results, finished }) => {
    if (lines.includes(line)) return "done";
    const reached = results.findIndex((r) => r.station === station);
    return finished || (reached >= 0 && (results[reached].missed || reached < results.length - 1)) ? "failed" : "open";
  },
});

const service = (choices: Partial<Service>): Service => ({ ...DEFAULT_SERVICE, short: false, ...choices });

/** Goals to drive for, roughly from the easiest to the hardest. Those on the way back and those for events come last. */
export const MISSIONS: Mission[] = [
  {
    id: "first", name: "First day", japanese: "初乗務",
    story: "Your first morning in the cab. Take the local out of Hoshimachi and bring everyone home.",
    service: service({ route: "hoshimi", train: "local", season: "spring", time: "day", short: true }),
    goals: [everyStop(), score(60)],
  },
  {
    id: "seaside", name: "Don't spill the tea", japanese: "お茶をこぼさずに",
    story: "The little railcar is serving tea along the coast, and every cup is full to the brim.",
    service: service({ route: "shiokaze", train: "railcar", season: "summer", time: "sunset", short: true }),
    goals: [everyStop(), gently()],
  },
  {
    id: "mark", name: "On the mark", japanese: "停止位置よし",
    story: "Passengers are queueing at the painted lines. Put the doors exactly where they expect them.",
    service: service({ route: "hoshimi", train: "commuter", season: "autumn", time: "day" }),
    goals: [perfectRow(3)],
  },
  {
    id: "rush", name: "Rush hour", japanese: "朝のラッシュ",
    story: "It's early morning and the platforms are packed. Nobody on board has a minute to spare.",
    service: service({ route: "hoshimi", train: "metro", season: "spring", time: "sunrise" }),
    incidents: [1, 2, 4, 5].map((station) => ({ kind: "crowd", station, seconds: 6 })),
    goals: [everyStop(), neverLate(0)],
  },
  {
    id: "fog", name: "Into the fog", japanese: "霧の中へ",
    story: "You can hardly see the next mast, and a train is coming the other way on the single track.",
    service: service({ route: "shiokaze", train: "local", season: "autumn", time: "sunrise", weather: "fog" }),
    incidents: [{ kind: "held", at: 3000, seconds: 30 }],
    goals: [everyStop(), noReds()],
  },
  {
    id: "steam", name: "Steam over the pass", japanese: "峠の汽車",
    story: "Snow is falling and the climb is long. Take the old engine up to the hot springs.",
    service: service({ route: "yukimi", train: "steam", season: "winter", time: "day", weather: "snow", short: true }),
    goals: [neverLate(10), noEmergency(), noSlipping()],
  },
  {
    id: "rain", name: "Night rain", japanese: "雨の急行",
    story: "The last express of the evening, on wet rails under the neon. Hold it back, but don't be late.",
    service: service({ route: "hoshimi", train: "express", season: "summer", time: "night", weather: "rain" }),
    goals: [neverLate(10), noSlipping()],
  },
  {
    id: "festival", name: "Fox festival", japanese: "狐火まつり",
    story: "Lanterns are lit at the shrine tonight. Bring the city's visitors up to Kitsunebi.",
    service: service({ route: "hoshimi", train: "commuter", season: "autumn", time: "night" }),
    change: "yukimi",
    goals: [changeTo("yukimi", "Tsukimidai"), neverLate(5), within(2)],
  },
  {
    id: "gorge", name: "Down the gorge", japanese: "下り坂の夜行",
    story: "The heavy night train is coming down from the mountains, and it would love to run away.",
    service: service({ route: "yukimi", train: "sleeper", season: "winter", time: "night", from: 3 }),
    goals: [withinLimit(), noEmergency(), within(2)],
  },
  {
    id: "sky", name: "Above the rooftops", japanese: "天空の超特急",
    story: "Take the bullet train over the city at full stretch, right up to the limit and never past it.",
    service: service({ route: "tenku", train: "bullet", season: "autumn", time: "sunset", expert: true }),
    goals: [withinLimit(), neverLate(0), within(1)],
  },
  {
    id: "dream", name: "Let them sleep", japanese: "夢の寝台特急",
    story: "Everyone in the berths is fast asleep, with rain on the windows. Keep it that way.",
    service: service({ route: "shiokaze", train: "sleeper", season: "summer", time: "night", weather: "rain", expert: true }),
    incidents: [{ kind: "held", at: 3000, seconds: 20 }],
    goals: [gently(), noSlipping(), noReds()],
  },
  {
    id: "last", name: "The last train", japanese: "最終電車",
    story: "Snow on the pass and the final train of the night. All the way from the sea to the fox shrine.",
    service: service({ route: "yukimi", train: "local", season: "winter", time: "night", weather: "snow", expert: true }),
    incidents: [{ kind: "held", at: 3000, seconds: 25 }, { kind: "slow", from: 6500, to: 6660, kmh: 35 }],
    goals: [everyStop(), neverLate(10), noSlipping(), score(90)],
  },
  {
    id: "market", name: "Fish for the market", japanese: "朝市の魚",
    story: "This morning's catch is on board, packed in ice. Bring it up the coast to the city while it's fresh, and don't tip the crates.",
    service: service({ route: "shiokaze", back: true, train: "railcar", season: "summer", time: "sunrise" }),
    goals: [everyStop(), gently(), neverLate(20)],
  },
  {
    id: "homeward", name: "The way home", japanese: "家路",
    story: "The offices are closing and everyone wants to be home for dinner. Three platforms are full to the edge.",
    service: service({ route: "hoshimi", back: true, train: "metro", season: "autumn", time: "sunset" }),
    incidents: [2, 3, 5].map((station) => ({ kind: "crowd", station, seconds: 6 })),
    goals: [everyStop(), neverLate(0), within(2)],
  },
  {
    id: "ski", name: "Back from the slopes", japanese: "週末のスキー列車",
    story: "The weekend is over and the snow is still falling. Take the skiers over the pass and down to the sea.",
    service: service({ route: "yukimi", back: true, train: "express", season: "winter", time: "day", weather: "snow" }),
    incidents: [{ kind: "slow", from: 5900, to: 6060, kmh: 35 }],
    goals: [neverLate(10), noEmergency(), noSlipping(), withinLimit()],
  },
  {
    id: "sea", name: "A day by the sea", japanese: "海が見たい",
    story: "It's the first warm day of the year. Leave the rooftops behind, change trains and follow the coast to the lighthouse.",
    service: service({ route: "tenku", back: true, train: "commuter", season: "spring", time: "day" }),
    change: "shiokaze",
    goals: [changeTo("shiokaze", "Kazamizaka"), neverLate(5), perfectRow(3)],
  },
  {
    id: "hatsuhinode", name: "First sunrise", japanese: "初日の出", event: "newyear",
    story: "It's the first morning of the year. Leave the hot springs in the dark, and reach the lighthouse as the sun comes up over the sea.",
    service: service({ route: "yukimi", back: true, train: "local", season: "winter", time: "sunrise", from: 3 }),
    sun: { from: -9, to: 5, bearing: 122 },
    goals: [everyStop(), neverLate(0), withinLimit()],
  },
  {
    id: "yozakura", name: "Under the blossom", japanese: "夜桜", event: "hanami",
    story: "The lanterns are coming on below the castle, and the trees are in full bloom. Drive so gently that not a petal falls.",
    service: service({ route: "tenku", back: true, train: "metro", season: "spring", time: "sunset" }),
    goals: [everyStop(), gently(), within(2)],
  },
  {
    id: "hanabi", name: "Home from the fireworks", japanese: "花火の帰り道", event: "hanabi",
    story: "The sky over the bay is still full of light, and half the city is on the platforms. Get them all home.",
    service: service({ route: "shiokaze", back: true, train: "commuter", season: "summer", time: "night" }),
    incidents: [2, 3].map((station) => ({ kind: "crowd", station, seconds: 6 })),
    goals: [everyStop(), neverLate(10), within(1)],
  },
  {
    id: "tsukimi", name: "The moon train", japanese: "お月見列車", event: "tsukimi",
    story: "The old steam engine is out for the harvest moon. Take your time over the stops, but not over the timetable.",
    service: service({ route: "hoshimi", back: true, train: "steam", season: "autumn", time: "night" }),
    goals: [neverLate(10), perfectRow(3), noReds()],
  },
];

/** The missions in the order they are listed, under a heading each. */
export const MISSION_GROUPS: { name: string; japanese: string; missions: Mission[] }[] = [
  { name: "First to last", japanese: "本線", missions: MISSIONS.filter((m) => !m.service.back && !m.event) },
  { name: "The way back", japanese: "折り返し", missions: MISSIONS.filter((m) => m.service.back && !m.event) },
  { name: "Seasonal events", japanese: "季節の行事", missions: MISSIONS.filter((m) => m.event) },
];

/** Other trains and surprises are the same every time, so a mission can be learnt. */
export function missionPlan(mission: Mission, driven: Service, now?: Weather): Plan {
  const index = MISSIONS.indexOf(mission);
  const plan = createPlan(driven, 700 + index, false, now);
  if (driven.route === mission.service.route) plan.incidents = mission.incidents ?? [];
  return plan;
}

export const tripOf = (sim: Sim, before: { route: RouteId; results: StationResult[] }[] = []): Trip => ({
  lines: [...before.map((leg) => leg.route), sim.service.route],
  results: [...before.flatMap((leg) => leg.results), ...sim.results],
  left: sim.stops.length - 1 - sim.results.length,
  leg: sim.leg,
  finished: sim.finished,
});

/** Where a mission begins and ends and how long it takes, following its change of line if it has one. */
export function missionTrip({ service: driven, change }: Mission): { from: string; to: string; minutes: number } {
  const { stations } = routeOf(driven).data;
  const stops = servedStations(driven);
  const from = stations[stops[0]].name;
  const there = change && changesOn(driven).find(({ connection }) => connection.route === change);
  if (!there) return { from, to: stations[stops.at(-1)!].name, minutes: Math.round(tripTime(driven) / 60) };
  return {
    from, to: routeOf(there.connection).data.stations.at(-1)!.name,
    minutes: Math.round((tripTime(driven, there.station) + tripTime({ ...driven, ...there.connection })) / 60),
  };
}
