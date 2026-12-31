import type { Season } from "./service.ts";

export type EventId = "newyear" | "hanami" | "hanabi" | "tsukimi";

/** A time of year when the stations are decorated. Its mission can be driven at any time. */
export interface SeasonalEvent {
  id: EventId;
  name: string;
  japanese: string;
  /** What there is to see. */
  detail: string;
  /** The first and last day, as a month and a date. */
  from: [month: number, date: number];
  to: [month: number, date: number];
  /** The season it belongs to. */
  season: Season;
}

export const EVENTS: SeasonalEvent[] = [
  { id: "newyear", name: "New Year", japanese: "お正月", detail: "Pine and bamboo at every station, and kites in the sky", from: [12, 26], to: [1, 7], season: "winter" },
  { id: "hanami", name: "Cherry blossom", japanese: "お花見", detail: "Paper lanterns, falling petals and picnics under the trees", from: [3, 20], to: [4, 15], season: "spring" },
  { id: "hanabi", name: "Summer fireworks", japanese: "花火大会", detail: "Fireworks over the water on clear nights, and red lanterns", from: [7, 15], to: [8, 31], season: "summer" },
  { id: "tsukimi", name: "Moon viewing", japanese: "お月見", detail: "A great harvest moon, with rice dumplings and pampas grass", from: [9, 10], to: [10, 10], season: "autumn" },
];

const order = ([month, date]: [number, number]) => month * 100 + date;

/** The event on a certain day, if there is one. */
export function eventOn(day: Date): SeasonalEvent | undefined {
  const today = order([day.getMonth() + 1, day.getDate()]);
  return EVENTS.find(({ from, to }) => {
    const [first, last] = [order(from), order(to)];
    return first <= last ? today >= first && today <= last : today >= first || today <= last;
  });
}

/** Whether an event suits the season someone has chosen. */
export const suits = ({ season }: SeasonalEvent, chosen: Season) => chosen === "mixed" || chosen === season;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const dateText = ([month, date]: [number, number]) => `${date} ${MONTHS[month - 1]}`;
