import type { Time } from "./service.ts";

/** Where the sun is: degrees above the horizon, and its compass bearing. */
export interface Sun {
  height: number;
  bearing: number;
}

/** How high the sun is at the start and end of a journey, and its compass bearing. */
export interface Rise {
  from: number;
  to: number;
  bearing: number;
}

/** How high the sun is at the start and end of a journey, and where it stands. */
const JOURNEYS: Record<Time, Rise> = {
  sunrise: { from: -6, to: 17, bearing: 58 },
  day: { from: 47, to: 40, bearing: 140 },
  sunset: { from: 13, to: -11, bearing: -56 },
  night: { from: -18, to: -18, bearing: -56 },
};

/** The sun's way across the sky over a whole day. It passes through the places it has on each kind of journey. */
const COURSE: [hour: number, height: number, bearing: number][] = [
  [0, -18, 58], [4.5, -18, 58], [5.5, -6, 58], [6.25, 3, 60], [7.5, 17, 68], [9.5, 37, 104], [11.25, 47, 140], [12.5, 50, 178],
  [14.5, 40, 226], [16.25, 22, 270], [17.25, 13, 296], [18.5, 0, 304], [19.5, -11, 304], [20.25, -18, 304], [24, -18, 304],
];

/** The hours to look through for the one that matches a journey. */
const HOURS: Record<Time, [from: number, to: number]> = { sunrise: [5.5, 9], day: [11.25, 11.25], sunset: [16.5, 19.5], night: [21.25, 21.25] };

/** The sun during a journey, from 0 at the start to 1 at the end. */
export function sunDuring(time: Time, progress: number, { from, to, bearing }: Rise = JOURNEYS[time]): Sun {
  return { height: from + (to - from) * progress, bearing };
}

/** The sun at an hour of the day, from 0 to 24. */
export function sunAt(hour: number): Sun {
  const i = Math.min(Math.max(COURSE.findIndex(([h]) => h > hour), 1), COURSE.length - 1);
  const [[h0, height, bearing], [h1, nextHeight, nextBearing]] = [COURSE[i - 1], COURSE[i]];
  const t = Math.min((hour - h0) / (h1 - h0), 1);
  return { height: height + (nextHeight - height) * t, bearing: bearing + (nextBearing - bearing) * t };
}

/** The quarter of an hour that looks most like this moment of a journey. */
export function hourDuring(time: Time, progress: number): number {
  const { height } = sunDuring(time, progress);
  const [from, to] = HOURS[time];
  let best = from;
  for (let hour = from; hour <= to; hour += 0.25) if (Math.abs(sunAt(hour).height - height) < Math.abs(sunAt(best).height - height)) best = hour;
  return best;
}
