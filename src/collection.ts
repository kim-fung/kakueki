import type { TrainId } from "./fleet.ts";
import { ROUTES, type RouteId } from "./track.ts";

/** How close to the marker counts as a perfect stop, in metres. */
export const PERFECT = 0.3;
const GOOD_SHARE = 0.8;
const PERFECT_STOPS = 5;

export type PaintId = "starlight" | "breeze" | "snowfall" | "meteor" | "bluesky" | "leaf" | "midnight" | "evergreen";
export type HornId = "melody" | "whistle" | "bell" | "drum";
export type RewardId = PaintId | HornId;

export interface Reward {
  id: RewardId;
  name: string;
  japanese: string;
  /** What it changes. */
  detail: string;
  goal: string;
  /** The train a livery belongs to. Horns fit every train. */
  train?: TrainId;
}

export const REWARDS: Reward[] = [
  { id: "starlight", train: "local", name: "Starlight", japanese: "星空塗装", detail: "Livery for the Local", goal: "Score 80% or more on the Hoshimi Line" },
  { id: "breeze", train: "express", name: "Sea breeze", japanese: "潮風塗装", detail: "Livery for the Express", goal: "Score 80% or more on the Shiokaze Line" },
  { id: "snowfall", train: "commuter", name: "Fresh snow", japanese: "新雪塗装", detail: "Livery for the Commuter", goal: "Score 80% or more on the Yukimi Line" },
  { id: "bluesky", train: "bullet", name: "Blue sky", japanese: "青空塗装", detail: "Livery for the Bullet", goal: "Score 80% or more on the Tenku Line" },
  { id: "meteor", train: "sleeper", name: "Meteor", japanese: "流星塗装", detail: "Livery for the Night train", goal: "Collect every stamp" },
  { id: "melody", name: "Melody horn", japanese: "ミュージックホーン", detail: "Horn for every train", goal: `Get a gold star on ${PERFECT_STOPS} stamps` },
  { id: "whistle", name: "Steam whistle", japanese: "汽笛", detail: "Horn for every train", goal: "Drive all four lines in one trip" },
  { id: "leaf", train: "railcar", name: "New leaf", japanese: "若葉塗装", detail: "Livery for the Country railcar", goal: "Complete 3 missions" },
  { id: "midnight", train: "metro", name: "Midnight", japanese: "真夜中塗装", detail: "Livery for the Metro", goal: "Complete 6 missions" },
  { id: "evergreen", train: "steam", name: "Evergreen", japanese: "常磐塗装", detail: "Livery for the Steam train", goal: "Complete 9 missions" },
  { id: "bell", name: "Temple bell", japanese: "梵鐘", detail: "Horn for every train", goal: "Complete 12 missions" },
  { id: "drum", name: "Festival drum", japanese: "祭り太鼓", detail: "Horn for every train", goal: "Complete every mission" },
];
/** How many missions earn each reward. */
export const MISSION_REWARDS: [count: number, id: RewardId][] = [[3, "leaf"], [6, "midnight"], [9, "evergreen"], [12, "bell"], [20, "drum"]];
const LINE_REWARDS: Record<RouteId, RewardId> = { hoshimi: "starlight", shiokaze: "breeze", yukimi: "snowfall", tenku: "bluesky" };

/** The stations that have a stamp, once each, under the first line that calls there. */
export const STAMP_STATIONS = Object.values(ROUTES).flatMap(({ data }) => data.stations.map((station) => ({ ...station, line: data.id })))
  .filter((station, i, all) => all.findIndex((other) => other.name === station.name) === i);

export interface Stamp {
  /** The day it was collected. */
  day: string;
  /** Whether the train has ever stopped right on the marker here. */
  perfect: boolean;
}

export interface Saved {
  stamps: Record<string, Stamp>;
  /** Missions completed. */
  missions: string[];
  /** Full days worked, and the one with the best share of its points. */
  days?: { count: number; best: number; date: string };
  earned: RewardId[];
  using: RewardId[];
}

/** Stamps and rewards collected so far. */
export class Collection {
  private data: Saved;
  private save: (data: Saved) => void;

  constructor(saved: Partial<Saved> = {}, save: (data: Saved) => void = () => {}) {
    const known = (ids: unknown) => REWARDS.map((r) => r.id).filter((id) => Array.isArray(ids) && ids.includes(id));
    const stamps = Object.entries(saved.stamps ?? {}).filter(([name, stamp]) => stamp && STAMP_STATIONS.some((s) => s.name === name));
    const earned = known(saved.earned);
    const missions = Array.isArray(saved.missions) ? [...new Set(saved.missions.filter((id) => typeof id === "string"))] : [];
    const { days } = saved;
    const worked = days && Number.isInteger(days.count) && days.count > 0 && days.best >= 0 && days.best <= 1 && /^\d{4}-\d\d-\d\d$/.test(days.date);
    this.data = { stamps: Object.fromEntries(stamps), missions, ...(worked && { days }), earned, using: known(saved.using).filter((id) => earned.includes(id)) };
    this.save = save;
  }

  get count(): number {
    return Object.keys(this.data.stamps).length;
  }

  get perfect(): number {
    return Object.values(this.data.stamps).filter((s) => s.perfect).length;
  }

  completed(mission: string): boolean {
    return this.data.missions.includes(mission);
  }

  /** Marks a mission as done, and returns any rewards that brings. */
  complete(mission: string): Reward[] {
    if (this.completed(mission)) return [];
    this.data.missions.push(mission);
    const rewards = MISSION_REWARDS.flatMap(([count, id]) => (this.data.missions.length >= count ? this.earn(id) : []));
    this.save(this.data);
    return rewards;
  }

  get days() {
    return this.data.days;
  }

  /** Notes that a full day is over, with the share of its points that were scored. */
  finishDay(date: string, share: number) {
    const { days } = this.data;
    this.data.days = { count: (days?.count ?? 0) + 1, ...(days && days.best >= share ? { best: days.best, date: days.date } : { best: share, date }) };
    this.save(this.data);
  }

  stamp(station: string): Stamp | undefined {
    return this.data.stamps[station];
  }

  has(id: RewardId): boolean {
    return this.data.earned.includes(id);
  }

  isUsing(id: RewardId): boolean {
    return this.data.using.includes(id);
  }

  /** The livery a train wears, or undefined for its own. */
  paintFor(train: TrainId): PaintId | undefined {
    return REWARDS.find((r) => r.train === train && this.isUsing(r.id))?.id as PaintId | undefined;
  }

  get horn(): HornId | undefined {
    return REWARDS.find((r) => !r.train && this.isUsing(r.id))?.id as HornId | undefined;
  }

  /** Turns a reward on or off. Only one horn sounds at a time. */
  use(id: RewardId, on: boolean) {
    if (!this.has(id)) return;
    const horn = !REWARDS.find((r) => r.id === id)!.train;
    const others = this.data.using.filter((other) => other !== id && !(on && horn && !REWARDS.find((r) => r.id === other)!.train));
    this.data.using = on ? [...others, id] : others;
    this.save(this.data);
  }

  /** Stamps the book for a station. Returns what this added to it, if anything, and any rewards. */
  visit(station: string, day: string, perfect: boolean): { added?: "stamp" | "star"; rewards: Reward[] } {
    const before = this.stamp(station);
    if (before && (before.perfect || !perfect)) return { rewards: [] };
    this.data.stamps[station] = { day: before?.day ?? day, perfect };
    const rewards = [
      ...(this.count === STAMP_STATIONS.length ? this.earn("meteor") : []),
      ...(this.perfect >= PERFECT_STOPS ? this.earn("melody") : []),
    ];
    this.save(this.data);
    return { added: before ? "star" : "stamp", rewards };
  }

  /** Rewards for reaching the end of a line with a share of its points, having driven these lines on the way. */
  finish(route: RouteId, share: number, driven: RouteId[]): Reward[] {
    return [
      ...(share >= GOOD_SHARE ? this.earn(LINE_REWARDS[route]) : []),
      ...(new Set(driven).size === Object.keys(ROUTES).length ? this.earn("whistle") : []),
    ];
  }

  /** New rewards are put to use straight away. */
  private earn(id: RewardId): Reward[] {
    if (this.has(id)) return [];
    this.data.earned.push(id);
    this.use(id, true);
    return REWARDS.filter((r) => r.id === id);
  }
}
