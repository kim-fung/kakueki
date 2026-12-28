export const TRACK_LENGTH = 2800;
export const TRAIN_LENGTH = 60;

export interface Station {
  name: string;
  kanji: string;
  kana: string;
  /** Distance along the track where the front of the train should stop. */
  stop: number;
  /** Seconds allowed from the previous station. */
  legTime: number;
}

export const STATIONS: Station[] = [
  { name: "Hoshimachi", kanji: "星町", kana: "ほしまち", stop: 160, legTime: 0 },
  { name: "Kawabata", kanji: "川端", kana: "かわばた", stop: 1100, legTime: 110 },
  { name: "Tsukimidai", kanji: "月見台", kana: "つきみだい", stop: 2200, legTime: 120 },
];

export const CROSSINGS = [720, 1820];

/** Each signal protects the track up to the next one. */
export const SIGNALS = [300, 540, 740, 930, 1135, 1400, 1640, 1860, 2030, 2235];

/** Speed limits in km/h, each applying from `from` until the next entry. */
export const LIMITS = [
  { from: 0, kmh: 60 },
  { from: 260, kmh: 50 },
  { from: 910, kmh: 60 },
  { from: 1290, kmh: 55 },
  { from: 1990, kmh: 45 },
];

export function limitAt(s: number): number {
  let kmh = LIMITS[0].kmh;
  for (const zone of LIMITS) if (s >= zone.from) kmh = zone.kmh;
  return kmh;
}

const CURVES = [
  { from: 260, to: 560, angle: 0.7 },
  { from: 600, to: 900, angle: -0.9 },
  { from: 1290, to: 1600, angle: -0.6 },
  { from: 1640, to: 1980, angle: 0.95 },
];

function curvature(s: number): number {
  for (const c of CURVES) {
    if (s > c.from && s < c.to) {
      const length = c.to - c.from;
      return ((2 * c.angle) / length) * Math.sin((Math.PI * (s - c.from)) / length) ** 2;
    }
  }
  return 0;
}

export interface TrackPoint {
  x: number;
  z: number;
  /** Clockwise from north (-z), in radians. */
  heading: number;
}

const samples: TrackPoint[] = [{ x: 0, z: 0, heading: 0 }];
for (let i = 1; i <= TRACK_LENGTH; i++) {
  const last = samples[i - 1];
  const heading = last.heading + curvature(i - 0.5);
  const mid = (last.heading + heading) / 2;
  samples.push({ x: last.x + Math.sin(mid), z: last.z - Math.cos(mid), heading });
}

export function trackAt(s: number): TrackPoint {
  const clamped = Math.min(Math.max(s, 0), TRACK_LENGTH);
  const i = Math.min(Math.floor(clamped), TRACK_LENGTH - 1);
  const t = clamped - i;
  const a = samples[i];
  const b = samples[i + 1];
  const heading = a.heading + (b.heading - a.heading) * t;
  const extra = s - clamped;
  return {
    x: a.x + (b.x - a.x) * t + Math.sin(heading) * extra,
    z: a.z + (b.z - a.z) * t - Math.cos(heading) * extra,
    heading,
  };
}

/** World position of a point offset to the right of the track (negative is left). */
export function offsetAt(s: number, lateral: number): TrackPoint {
  const p = trackAt(s);
  return {
    x: p.x + Math.cos(p.heading) * lateral,
    z: p.z + Math.sin(p.heading) * lateral,
    heading: p.heading,
  };
}

export function distanceToTrack(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i <= TRACK_LENGTH; i += 10) {
    best = Math.min(best, Math.hypot(samples[i].x - x, samples[i].z - z));
  }
  return best;
}
