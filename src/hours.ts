/** How busy the city is through the day, from 0 to 1. */
const BUSTLE: [hour: number, busy: number][] = [
  [0, 0.12], [4.5, 0.1], [5.2, 0.2], [6.5, 0.55], [7.5, 1], [8.7, 1], [10, 0.5], [12, 0.66], [14, 0.5], [15.5, 0.66],
  [17, 0.9], [18, 1], [19.2, 0.9], [20.5, 0.6], [22.5, 0.3], [24, 0.14],
];

/** How busy it is on a journey that isn't tied to the clock. */
export const USUAL = 2 / 3;

export function busyAt(hour: number): number {
  const i = Math.max(BUSTLE.findIndex(([h]) => h >= hour), 1);
  const [[h0, before], [h1, after]] = [BUSTLE[i - 1], BUSTLE[i]];
  return before + ((after - before) * (hour - h0)) / (h1 - h0);
}

/** How many times the usual crowd waits on platforms at the busiest times. */
export const PACKED = 2.3;

/** How many wait on a platform, compared with how many usually do. */
export const waiting = (busy = USUAL) => (busy < USUAL ? busy / USUAL : 1 + ((busy - USUAL) / (1 - USUAL)) * (PACKED - 1));

/** Whether most people are in bed, with their windows dark and the shops shut. */
export const isLate = (hour: number) => hour >= 22.75 || hour < 6.75;

/** Whether one of many is about when only a share of them are. Each always gives the same answer. */
export const isAbout = (index: number, share: number) => (index * 0.618) % 1 < share;
