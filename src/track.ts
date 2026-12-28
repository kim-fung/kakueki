export interface Station {
  name: string;
  kanji: string;
  kana: string;
  /** Distance along the track where the front of the train should stop. */
  stop: number;
}

export interface Span {
  from: number;
  to: number;
}

export type Scenery = "city" | "suburb" | "village" | "wild";

/** Passing place on a single-track line, where trains in opposite directions meet. */
export interface Loop extends Span {
  station: number;
}

export interface RouteData {
  id: RouteId;
  name: string;
  kanji: string;
  kana: string;
  detail: string;
  length: number;
  /** Lateral position of the second track, or 0 on a single-track line. */
  otherTrack: number;
  stations: Station[];
  /** Speed limits in km/h, each applying from `from` until the next entry. */
  limits: { from: number; kmh: number }[];
  /** Each signal protects the track up to the next one. */
  signals: number[];
  crossings: number[];
  curves: (Span & { angle: number })[];
  /** Tunnels and bridges must sit on straight track. */
  tunnels: Span[];
  bridges: Span[];
  scenery: (Span & { kind: Scenery })[];
  festival?: Span;
  loop?: Loop;
}

export type RouteId = "hoshimi" | "shiokaze";

export interface TrackPoint {
  x: number;
  z: number;
  /** Clockwise from north (-z), in radians. */
  heading: number;
}

export class Route {
  readonly data: RouteData;
  private samples: TrackPoint[] = [{ x: 0, z: 0, heading: 0 }];

  constructor(data: RouteData) {
    this.data = data;
    for (let i = 1; i <= data.length; i++) {
      const last = this.samples[i - 1];
      const heading = last.heading + this.curvature(i - 0.5);
      const mid = (last.heading + heading) / 2;
      this.samples.push({ x: last.x + Math.sin(mid), z: last.z - Math.cos(mid), heading });
    }
  }

  curvature(s: number): number {
    for (const c of this.data.curves) {
      if (s > c.from && s < c.to) {
        const length = c.to - c.from;
        return ((2 * c.angle) / length) * Math.sin((Math.PI * (s - c.from)) / length) ** 2;
      }
    }
    return 0;
  }

  limitAt(s: number): number {
    let { kmh } = this.data.limits[0];
    for (const zone of this.data.limits) if (s >= zone.from) kmh = zone.kmh;
    return kmh;
  }

  sceneryAt(s: number): Scenery {
    return this.data.scenery.find((z) => s >= z.from && s < z.to)?.kind ?? "wild";
  }

  inTunnel(s: number, margin = 0): boolean {
    return within(this.data.tunnels, s, margin);
  }

  onBridge(s: number, margin = 0): boolean {
    return within(this.data.bridges, s, margin);
  }

  trackAt(s: number): TrackPoint {
    const end = this.data.length;
    const clamped = Math.min(Math.max(s, 0), end);
    const i = Math.min(Math.floor(clamped), end - 1);
    const t = clamped - i;
    const a = this.samples[i];
    const b = this.samples[i + 1];
    const heading = a.heading + (b.heading - a.heading) * t;
    const extra = s - clamped;
    return {
      x: a.x + (b.x - a.x) * t + Math.sin(heading) * extra,
      z: a.z + (b.z - a.z) * t - Math.cos(heading) * extra,
      heading,
    };
  }

  /** World position of a point offset to the right of the track (negative is left). */
  offsetAt(s: number, lateral: number): TrackPoint {
    const p = this.trackAt(s);
    return {
      x: p.x + Math.cos(p.heading) * lateral,
      z: p.z + Math.sin(p.heading) * lateral,
      heading: p.heading,
    };
  }

  distanceToTrack(x: number, z: number): number {
    let best = Infinity;
    for (let i = 0; i <= this.data.length; i += 10) {
      best = Math.min(best, Math.hypot(this.samples[i].x - x, this.samples[i].z - z));
    }
    return best;
  }

  /** Lateral position of the second track, which on a single line exists only at the loop. */
  secondTrackAt(s: number): number {
    const { loop, otherTrack } = this.data;
    if (!loop) return otherTrack;
    const ease = (t: number) => {
      const c = Math.min(Math.max(t, 0), 1);
      return c * c * (3 - 2 * c);
    };
    return LOOP_OFFSET * Math.min(ease((s - loop.from) / LOOP_TAPER), ease((loop.to - s) / LOOP_TAPER));
  }
}

const LOOP_OFFSET = 3.8;
export const LOOP_TAPER = 45;

function within(spans: Span[], s: number, margin: number) {
  return spans.some((z) => s > z.from - margin && s < z.to + margin);
}

export const ROUTES: Record<RouteId, Route> = {
  hoshimi: new Route({
    id: "hoshimi",
    name: "Hoshimi Line",
    kanji: "星見線",
    kana: "ほしみせん",
    detail: "City streets, rivers and a tunnel",
    length: 8200,
    otherTrack: 3.8,
    stations: [
      { name: "Hoshimachi", kanji: "星町", kana: "ほしまち", stop: 160 },
      { name: "Kawabata", kanji: "川端", kana: "かわばた", stop: 1100 },
      { name: "Tsukimidai", kanji: "月見台", kana: "つきみだい", stop: 2200 },
      { name: "Hotarugaoka", kanji: "蛍ヶ丘", kana: "ほたるがおか", stop: 3420 },
      { name: "Subarudai", kanji: "昴台", kana: "すばるだい", stop: 4420 },
      { name: "Mikazukibashi", kanji: "三日月橋", kana: "みかづきばし", stop: 5400 },
      { name: "Gingakoen", kanji: "銀河公園", kana: "ぎんがこうえん", stop: 6500 },
      { name: "Shin-Hoshimi", kanji: "新星見", kana: "しんほしみ", stop: 7600 },
    ],
    limits: [
      { from: 0, kmh: 60 }, { from: 260, kmh: 50 }, { from: 910, kmh: 60 }, { from: 1650, kmh: 50 },
      { from: 2240, kmh: 55 }, { from: 2480, kmh: 65 }, { from: 2970, kmh: 55 }, { from: 3480, kmh: 50 },
      { from: 4080, kmh: 60 }, { from: 4550, kmh: 50 }, { from: 4960, kmh: 60 }, { from: 5480, kmh: 50 },
      { from: 6230, kmh: 60 }, { from: 6600, kmh: 50 }, { from: 7350, kmh: 55 },
    ],
    signals: [
      300, 540, 740, 930, 1135, 1400, 1640, 1860, 2030, 2235, 2480, 2720, 2960, 3240, 3455, 3700, 3950, 4250, 4455,
      4700, 4960, 5220, 5435, 5700, 5980, 6320, 6535, 6800, 7080, 7420, 7635,
    ],
    crossings: [720, 1820, 3560, 4800, 6000, 7200],
    curves: [
      { from: 260, to: 560, angle: 0.7 }, { from: 600, to: 900, angle: -0.9 },
      { from: 1670, to: 1970, angle: -0.6 }, { from: 2250, to: 2460, angle: 0.35 },
      { from: 2980, to: 3230, angle: -0.5 }, { from: 3490, to: 3780, angle: 0.75 },
      { from: 3810, to: 4080, angle: -0.7 },
      { from: 4560, to: 4920, angle: 0.5 }, { from: 5490, to: 5800, angle: -0.6 },
      { from: 5850, to: 6200, angle: 0.7 }, { from: 6610, to: 6950, angle: -0.8 },
      { from: 7000, to: 7330, angle: 0.6 },
    ],
    tunnels: [{ from: 2520, to: 2900 }],
    bridges: [{ from: 1330, to: 1600 }, { from: 5040, to: 5160 }],
    scenery: [
      { from: 0, to: 2440, kind: "city" }, { from: 2440, to: 2960, kind: "wild" }, { from: 2960, to: 4650, kind: "suburb" },
      { from: 4650, to: 8200, kind: "city" },
    ],
    festival: { from: 3590, to: 3860 },
  }),
  shiokaze: new Route({
    id: "shiokaze",
    name: "Shiokaze Line",
    kanji: "潮風線",
    kana: "しおかぜせん",
    detail: "Single track along the sea",
    length: 4900,
    otherTrack: 0,
    stations: [
      { name: "Shiomi", kanji: "汐見", kana: "しおみ", stop: 160 },
      { name: "Kamomegaura", kanji: "鴎ヶ浦", kana: "かもめがうら", stop: 1300 },
      { name: "Isonoki", kanji: "磯ノ木", kana: "いそのき", stop: 2500 },
      { name: "Todaimae", kanji: "灯台前", kana: "とうだいまえ", stop: 4300 },
    ],
    limits: [
      { from: 0, kmh: 55 }, { from: 420, kmh: 65 }, { from: 1120, kmh: 50 }, { from: 1420, kmh: 60 },
      { from: 2330, kmh: 45 }, { from: 2660, kmh: 65 }, { from: 3450, kmh: 55 }, { from: 3720, kmh: 65 },
    ],
    signals: [320, 1100, 1335, 2230, 2535, 3400, 4080, 4335],
    crossings: [880, 1395, 4000],
    curves: [
      { from: 250, to: 850, angle: 0.5 }, { from: 1420, to: 1720, angle: -0.28 },
      { from: 2060, to: 2320, angle: 0.24 }, { from: 2670, to: 3020, angle: -0.32 },
      { from: 3690, to: 4120, angle: 0.4 },
    ],
    tunnels: [{ from: 1760, to: 2020 }, { from: 3060, to: 3330 }],
    bridges: [{ from: 3480, to: 3660 }],
    scenery: [
      { from: 0, to: 480, kind: "village" }, { from: 480, to: 820, kind: "wild" }, { from: 820, to: 1500, kind: "village" },
      { from: 1500, to: 2280, kind: "wild" }, { from: 2280, to: 2800, kind: "village" }, { from: 2800, to: 3820, kind: "wild" },
      { from: 3820, to: 4420, kind: "village" }, { from: 4420, to: 4900, kind: "wild" },
    ],
    loop: { from: 2340, to: 2650, station: 2 },
  }),
};
