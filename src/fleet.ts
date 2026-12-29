import type { RouteId } from "./track.ts";

export type TrainId = "local" | "express" | "bullet" | "commuter" | "metro" | "railcar" | "sleeper" | "steam";

export interface TrainSpec {
  id: TrainId;
  name: string;
  kanji: string;
  kana: string;
  detail: string;
  /** Overall length in metres, used by signals and platforms. */
  length: number;
  /** Full-power acceleration in m/s², held until `baseSpeed` (m/s) and then falling away. */
  accel: number;
  baseSpeed: number;
  /** Deceleration in m/s² added by each brake notch. */
  brakeStep: number;
  emergency: number;
  /** How quickly power and brakes build up, in m/s³. */
  response: number;
  /** Distance of each passenger door behind the front of the train. */
  doors: number[];
  /** What drives it, if not electricity. */
  engine?: "diesel" | "steam";
  /** Where the driver sits, compared with the usual seat at the very front. */
  seat?: { back: number; lateral: number; height: number };
  /** Stations served on each line. */
  stops: Record<RouteId, number[]>;
}

/** Every platform has room for a train this long. */
export const LONGEST_TRAIN = 120;

const doorsPerCar = (cars: number, offsets: number[], first = 0) =>
  Array.from({ length: cars }, (_, car) => offsets.map((o) => first + car * 20 + o)).flat();

export const FLEET: Record<TrainId, TrainSpec> = {
  local: {
    id: "local", name: "Local", kanji: "各駅停車", kana: "かくえきていしゃ",
    detail: "Every stop, quick to respond",
    length: 120, accel: 0.9, baseSpeed: 11, brakeStep: 0.22, emergency: 1.5, response: 0.9,
    doors: doorsPerCar(6, [2.5, 7.5, 12.5, 17.5]),
    stops: { hoshimi: [0, 1, 2, 3, 4, 5, 6, 7], shiokaze: [0, 1, 2, 3, 4, 5], yukimi: [0, 1, 2, 3, 4, 5, 6], tenku: [0, 1, 2, 3, 4, 5] },
  },
  express: {
    id: "express", name: "Express", kanji: "急行", kana: "きゅうこう",
    detail: "Skips stops, strong at speed",
    length: 120, accel: 0.95, baseSpeed: 15, brakeStep: 0.23, emergency: 1.55, response: 1.2,
    doors: doorsPerCar(6, [4, 16]),
    stops: { hoshimi: [0, 2, 5, 7], shiokaze: [0, 1, 4, 5], yukimi: [0, 2, 3, 5, 6], tenku: [0, 1, 4, 5] },
  },
  bullet: {
    id: "bullet", name: "Bullet", kanji: "超特急", kana: "ちょうとっきゅう",
    detail: "Quickest of all, with few stops",
    length: 120, accel: 1.15, baseSpeed: 18, brakeStep: 0.26, emergency: 1.7, response: 1.4,
    // The long noses leave no room for a door at either end
    doors: doorsPerCar(6, [2.5, 17.5]).slice(1, -1),
    stops: { hoshimi: [0, 5, 7], shiokaze: [0, 1, 4, 5], yukimi: [0, 3, 5, 6], tenku: [0, 1, 5] },
  },
  commuter: {
    id: "commuter", name: "Commuter", kanji: "通勤電車", kana: "つうきんでんしゃ",
    detail: "The city's newest train, with strong brakes",
    length: 120, accel: 1, baseSpeed: 12, brakeStep: 0.245, emergency: 1.62, response: 1.3,
    doors: doorsPerCar(6, [2.5, 7.5, 12.5, 17.5]),
    stops: { hoshimi: [0, 1, 2, 3, 4, 5, 6, 7], shiokaze: [0, 1, 2, 3, 4, 5], yukimi: [0, 1, 2, 3, 4, 5, 6], tenku: [0, 1, 2, 3, 4, 5] },
  },
  metro: {
    id: "metro", name: "Metro", kanji: "地下鉄", kana: "ちかてつ",
    detail: "Six round red cars, quick to set off",
    length: 120, accel: 0.98, baseSpeed: 8.5, brakeStep: 0.2, emergency: 1.4, response: 0.7,
    doors: doorsPerCar(6, [3.5, 10, 16.5]),
    stops: { hoshimi: [0, 1, 2, 3, 4, 5, 6, 7], shiokaze: [0, 1, 2, 3, 4, 5], yukimi: [0, 1, 2, 3, 4, 5, 6], tenku: [0, 1, 2, 3, 4, 5] },
  },
  railcar: {
    id: "railcar", name: "Country railcar", kanji: "気動車", kana: "きどうしゃ",
    detail: "Two small cars with diesel engines",
    length: 40, accel: 0.56, baseSpeed: 8.5, brakeStep: 0.21, emergency: 1.4, response: 0.6, engine: "diesel",
    doors: doorsPerCar(2, [3, 17]),
    stops: { hoshimi: [0, 1, 2, 3, 4, 5, 6, 7], shiokaze: [0, 1, 2, 3, 4, 5], yukimi: [0, 1, 2, 3, 4, 5, 6], tenku: [0, 1, 2, 3, 4, 5] },
  },
  sleeper: {
    id: "sleeper", name: "Night train", kanji: "寝台特急", kana: "しんだいとっきゅう",
    detail: "Heavy: brake early and gently",
    length: 117, accel: 0.46, baseSpeed: 11, brakeStep: 0.16, emergency: 1.15, response: 0.38,
    doors: doorsPerCar(5, [2, 18], 17),
    stops: { hoshimi: [0, 5, 7], shiokaze: [0, 1, 4, 5], yukimi: [0, 3, 5, 6], tenku: [0, 4, 5] },
  },
  steam: {
    id: "steam", name: "Steam", kanji: "蒸気機関車", kana: "じょうききかんしゃ",
    detail: "Slow to start and slow to stop",
    length: 100, accel: 0.5, baseSpeed: 9, brakeStep: 0.17, emergency: 1.2, response: 0.42, engine: "steam",
    seat: { back: 11.8, lateral: -0.6, height: 0.32 },
    doors: doorsPerCar(4, [2, 18], 20),
    stops: { hoshimi: [0, 1, 3, 5, 6, 7], shiokaze: [0, 1, 3, 4, 5], yukimi: [0, 1, 2, 3, 5, 6], tenku: [0, 1, 2, 3, 5] },
  },
};
