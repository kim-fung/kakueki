import type { RouteId } from "./track.ts";

export type TrainId = "local" | "express" | "vintage" | "sleeper";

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
  /** Stations served on each line. */
  stops: Record<RouteId, number[]>;
}

const doorsPerCar = (cars: number, offsets: number[], first = 0) =>
  Array.from({ length: cars }, (_, car) => offsets.map((o) => first + car * 20 + o)).flat();

export const FLEET: Record<TrainId, TrainSpec> = {
  local: {
    id: "local", name: "Local", kanji: "各駅停車", kana: "かくえきていしゃ",
    detail: "Every stop, quick to respond",
    length: 60, accel: 0.9, baseSpeed: 11, brakeStep: 0.22, emergency: 1.5, response: 0.9,
    doors: doorsPerCar(3, [2.5, 7.5, 12.5, 17.5]),
    stops: { hoshimi: [0, 1, 2, 3, 4, 5, 6, 7], shiokaze: [0, 1, 2, 3, 4, 5], yukimi: [0, 1, 2, 3, 4, 5] },
  },
  express: {
    id: "express", name: "Express", kanji: "急行", kana: "きゅうこう",
    detail: "Skips stops, strong at speed",
    length: 60, accel: 0.95, baseSpeed: 15, brakeStep: 0.23, emergency: 1.55, response: 1.2,
    doors: doorsPerCar(3, [4, 16]),
    stops: { hoshimi: [0, 2, 5, 7], shiokaze: [0, 1, 4, 5], yukimi: [0, 2, 3, 5] },
  },
  vintage: {
    id: "vintage", name: "Vintage", kanji: "旧型電車", kana: "きゅうがたでんしゃ",
    detail: "Two old cars with slow brakes",
    length: 40, accel: 0.62, baseSpeed: 9.5, brakeStep: 0.18, emergency: 1.25, response: 0.5,
    doors: doorsPerCar(2, [3, 10, 17]),
    stops: { hoshimi: [0, 1, 2, 3, 4, 5, 6, 7], shiokaze: [0, 1, 2, 3, 4, 5], yukimi: [0, 1, 2, 3, 4, 5] },
  },
  sleeper: {
    id: "sleeper", name: "Night train", kanji: "寝台特急", kana: "しんだいとっきゅう",
    detail: "Heavy: brake early and gently",
    length: 77, accel: 0.46, baseSpeed: 11, brakeStep: 0.16, emergency: 1.15, response: 0.38,
    doors: doorsPerCar(3, [2, 18], 17),
    stops: { hoshimi: [0, 4, 7], shiokaze: [0, 1, 4, 5], yukimi: [0, 3, 5] },
  },
};
