export interface Station {
  name: string;
  kanji: string;
  kana: string;
  /** Distance along the track where the front of the train should stop. */
  stop: number;
  /** The platform stands between the two tracks, so the doors open on the right. The second track swings out around it. */
  island?: boolean;
}

export interface Span {
  from: number;
  to: number;
}

export type Scenery = "city" | "suburb" | "village" | "wild";

/** The look of the district around a station. No two stations share one, unless they are the same station. */
export type Place =
  | "neon" | "canal" | "tower" | "blossom" | "estate" | "brick" | "park" | "skyline"
  | "hillside" | "resort" | "harbour" | "pines" | "flowers"
  | "thatch" | "maples" | "spa" | "bamboo" | "foxes"
  | "scramble" | "castle" | "temple" | "robot";

/** Passing place on a single-track line, where trains in opposite directions meet on either side of an island platform. */
export interface Loop extends Span {
  station: number;
}

/** A station shared with another line, whose platforms are `lateral` metres to the right (negative is left). */
export interface Transfer {
  station: number;
  line: RouteId;
  lateral: number;
  /**
   * How the other line's tracks leave: curving away at both ends under a station hall ("city"),
   * straight along the sea ("shore"), or starting here and heading into the hills ("hills").
   * One at a different height passes straight over or under this one ("across").
   */
  setting: "city" | "shore" | "hills" | "across";
  /** Where a line at a different height crosses, in metres past the stopping point. */
  at?: number;
}

/** A slope, in metres climbed per thousand. Negative goes down. */
export interface Grade extends Span {
  permille: number;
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
  /** Height of the rails above the street, on a line that runs on a viaduct. */
  deck?: number;
  stations: Station[];
  /** Speed limits in km/h, each applying from `from` until the next entry. */
  limits: { from: number; kmh: number }[];
  /** Each signal protects the track up to the next one. */
  signals: number[];
  crossings: number[];
  /** Roads that pass underneath a viaduct. */
  roads?: number[];
  /** Stretches of a viaduct that are only just wider than the trains, with a view straight down. */
  slim?: Span[];
  /** Parts of those where steel girders carry the rails and there is no floor, over the river and some roads. */
  open?: Span[];
  curves: (Span & { angle: number })[];
  /** Slopes, which ease in and out. Everywhere else is level. */
  grades?: Grade[];
  /** Tunnels and bridges must sit on straight track. */
  tunnels: Span[];
  bridges: Span[];
  scenery: (Span & { kind: Scenery })[];
  /** The district around each station, in order. */
  places: (Span & { kind: Place })[];
  festival?: Span;
  /** Woodland that closes in over the track, where outside cameras have to stay low. */
  grove?: Span;
  loop?: Loop;
  /** Listed on both of the lines that meet. */
  transfers: Transfer[];
  /** The last station a short trip can reach. */
  short: number;
  /** Station shown beside the start screen. */
  showcase: number;
  /** Heights between which snow begins to lie and covers everything, on a line that climbs that far. */
  snowLine?: [from: number, to: number];
  /** Where the line leaves the sea behind, if it starts there. */
  inland?: number;
  /** Where the line comes out beside the sea, if it does. */
  coast?: number;
}

export type RouteId = "hoshimi" | "shiokaze" | "yukimi" | "tenku";

export interface TrackPoint {
  x: number;
  z: number;
  /** Clockwise from north (-z), in radians. */
  heading: number;
}

export class Route {
  readonly data: RouteData;
  /** 1 for a train that sets off from the first station, and -1 for one on its way back. */
  readonly way: 1 | -1;
  private samples: TrackPoint[] = [{ x: 0, z: 0, heading: 0 }];
  /** Height of the rails at every metre, or empty on a level line. */
  private heights: number[] = [];
  private turned?: Route;

  /** `out` is the line that this one goes back along. */
  constructor(data: RouteData, out?: Route) {
    this.data = data;
    this.way = out ? -1 : 1;
    if (out) {
      this.turned = out;
      const { length } = data;
      const steps = Array.from({ length: length + 1 }, (_, i) => length - i);
      this.samples = steps.map((s) => {
        const [x, step] = [out.secondTrackAt(s), out.secondTrackAt(s + 0.5) - out.secondTrackAt(s - 0.5)];
        const p = out.offsetAt(s, x);
        return { ...p, heading: p.heading + Math.PI + Math.atan(step) };
      });
      if (data.grades) this.heights = steps.map((s) => out.heightAt(s));
      return;
    }
    for (let i = 1; i <= data.length; i++) {
      const last = this.samples[i - 1];
      const heading = last.heading + this.curvature(i - 0.5);
      const mid = (last.heading + heading) / 2;
      this.samples.push({ x: last.x + Math.sin(mid), z: last.z - Math.cos(mid), heading });
    }
    if (!data.grades) return;
    this.heights.push(0);
    for (let i = 1; i <= data.length; i++) this.heights.push(this.heights[i - 1] + this.gradeAt(i - 0.5));
  }

  /**
   * The same line driven the other way. Distances are measured from its last station's end, sideways is measured from the track
   * those trains use, and everything on the left is now on the right.
   */
  get back(): Route {
    return (this.turned ??= new Route(turnedData(this.data), this));
  }

  /** A distance measured from the other end of the line. The same sum works both ways. */
  flip(s: number): number {
    return this.data.length - s;
  }

  /** A distance measured from the start of the line, whichever way this goes. */
  along(s: number): number {
    return this.way > 0 ? s : this.flip(s);
  }

  /** The number of a station counted from the start of the line, whichever way this goes. */
  numberOf(station: number): number {
    return this.way > 0 ? station : this.data.stations.length - 1 - station;
  }

  /** Where the rails run out ahead, past the last station. */
  get end(): number {
    return this.data.length + (this.way > 0 ? 0 : RUNOUT);
  }

  /** Where they run out behind. */
  get start(): number {
    return this.way > 0 ? -RUNOUT : 0;
  }

  /** The stretch beside a platform. */
  private platform({ stop }: Station): Span {
    return this.way > 0 ? { from: stop - PLATFORM_BACK, to: stop + PLATFORM_FRONT } : { from: stop - PLATFORM_FRONT - TURNED, to: stop + PLATFORM_BACK - TURNED };
  }

  /** How steeply the line climbs, as a fraction. Negative goes down. */
  gradeAt(s: number): number {
    const slope = this.data.grades?.find((g) => s > g.from && s < g.to);
    if (!slope) return 0;
    return (slope.permille / 1000) * ease((s - slope.from) / GRADE_EASE) * ease((slope.to - s) / GRADE_EASE);
  }

  /** Height of the rails above the start of the line. */
  heightAt(s: number): number {
    const { heights } = this;
    if (!heights.length) return 0;
    const at = Math.min(Math.max(s, 0), heights.length - 1);
    const i = Math.min(Math.floor(at), heights.length - 2);
    return heights[i] + (heights[i + 1] - heights[i]) * (at - i);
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

  placeAt(s: number): Place | undefined {
    return this.data.places.find((z) => s >= z.from && s < z.to)?.kind;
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
    if (this.way < 0) {
      // Measured straight across the line, even where this track slants away from the other
      const there = this.flip(s);
      const p = this.back.offsetAt(there, this.back.secondTrackAt(there) - lateral);
      return { ...p, heading: p.heading + Math.PI };
    }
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
    if (!loop) return otherTrack + (ISLAND_OFFSET - otherTrack) * this.swingAt(s);
    return ISLAND_OFFSET * between(s, loop, LOOP_TAPER);
  }

  /** How far the second track of a double line has swung out around an island platform, from 0 to 1. */
  swingAt(s: number): number {
    if (!this.data.otherTrack) return 0;
    const station = this.data.stations.find((st) => st.island && within([this.platform(st)], s, ISLAND_ROOM));
    if (!station) return 0;
    const { from, to } = this.platform(station);
    return between(s, { from: from - ISLAND_ROOM, to: to + ISLAND_ROOM }, LOOP_TAPER);
  }

  /** How narrow a viaduct is, from 0 for the usual width to 1. */
  slimAt(s: number): number {
    return Math.max(0, ...(this.data.slim ?? []).map((z) => between(s, z, 26)));
  }

  /** Whether there is no floor between and beside the rails here. */
  isOpen(s: number): boolean {
    return within(this.data.open ?? [], s, 0);
  }

  /** The side of the train that is next to the platform: -1 for the left and 1 for the right. */
  doorSideAt(s: number): -1 | 1 {
    // The platforms of a single line are all on its left, so they are on the right on the way back
    if (this.way < 0 && !this.data.otherTrack) return 1;
    return this.data.stations.some((st) => st.island && within([this.platform(st)], s, 0)) ? 1 : -1;
  }
}

const ease = (t: number) => {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
};

/** From 0 at both ends of a stretch to 1 inside it. */
const between = (s: number, { from, to }: Span, taper: number) => Math.min(ease((s - from) / taper), ease((to - s) / taper));

/** How far platforms reach behind and ahead of the stopping point. */
export const PLATFORM_BACK = 126;
export const PLATFORM_FRONT = 14;
/** How far back from the usual stopping point a train going the other way stops, which leaves as much platform beyond each end of a long one. */
export const TURNED = 116;
/** Metres of track beyond the first station, where trains on their way back carry on out of sight. */
export const RUNOUT = 480;
/** Metres over which a slope begins and ends. */
const GRADE_EASE = 50;
/** Distance between the two tracks at an island platform, and over how many metres they part. */
export const ISLAND_OFFSET = 9;
const LOOP_TAPER = 80;
/** How far the second track runs out past both ends of an island platform before it is back beside the first. */
export const ISLAND_ROOM = LOOP_TAPER + 5;

function within(spans: Span[], s: number, margin: number) {
  return spans.some((z) => s > z.from - margin && s < z.to + margin);
}

/** Where the signals stand for trains on their way back, measured from the start of the line. */
function turnedSignals({ stations, otherTrack, loop, crossings, roads = [], limits }: RouteData): number[] {
  const signals: number[] = [];
  /** Keeps out of the road, and away from signs. */
  const add = (at: number) => {
    let s = at;
    while ([...crossings, ...roads].some((c) => Math.abs(c - s) < 13) || limits.some((z) => z.from && Math.abs(z.from - s) < 7)) s += 3;
    signals.push(s);
  };
  stations.forEach(({ stop }, i) => {
    // One lets a train leave, and one guards the platform or the passing loop
    add(stop - TURNED - 35);
    const next = stations[i + 1];
    if (!next) return;
    const guard = loop?.station === i ? loop.to + 50 : stop + 54;
    add(guard);
    const gap = next.stop - TURNED - 35 - guard;
    const pieces = otherTrack ? Math.max(Math.round(gap / 260), 1) : gap > 900 ? 2 : 1;
    for (let n = 1; n < pieces; n++) add(guard + Math.round((gap * n) / pieces));
  });
  return signals;
}

/** Everything about a line, measured from its other end for trains on their way back. */
function turnedData(data: RouteData): RouteData {
  const { length, stations, limits, loop, transfers, otherTrack, inland, coast } = data;
  const flip = (s: number) => length - s;
  const last = stations.length - 1;
  const span = <T extends Span>(z: T): T => ({ ...z, from: flip(z.to), to: flip(z.from) });
  const spans = <T extends Span>(zones: T[]) => zones.map(span).reverse();
  const places = (all: number[]) => all.map(flip).reverse();
  return {
    ...data,
    stations: stations.map((st) => ({ ...st, stop: flip(st.stop - TURNED) })).reverse(),
    limits: limits.map(({ kmh }, i) => ({ from: flip(limits[i + 1]?.from ?? length), kmh })).reverse(),
    signals: turnedSignals(data).map(flip).sort((a, b) => a - b),
    crossings: places(data.crossings), roads: data.roads && places(data.roads),
    slim: data.slim && spans(data.slim), open: data.open && spans(data.open),
    curves: spans(data.curves).map((c) => ({ ...c, angle: -c.angle })), grades: data.grades && spans(data.grades).map((g) => ({ ...g, permille: -g.permille })),
    tunnels: spans(data.tunnels), bridges: spans(data.bridges), scenery: spans(data.scenery), places: spans(data.places),
    festival: data.festival && span(data.festival), grove: data.grove && span(data.grove),
    loop: loop && { ...span(loop), station: last - loop.station },
    transfers: transfers.map((t) => ({ ...t, station: last - t.station, lateral: otherTrack - t.lateral, at: t.at === undefined ? undefined : -TURNED - t.at })),
    showcase: last - data.showcase,
    inland: coast === undefined ? undefined : flip(coast), coast: inland === undefined ? undefined : flip(inland),
  };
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
      { name: "Hotarugaoka", kanji: "蛍ヶ丘", kana: "ほたるがおか", stop: 3420, island: true },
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
    crossings: [720, 1800, 3560, 4800, 6000, 7200],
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
    places: [
      { from: 0, to: 700, kind: "neon" }, { from: 880, to: 1640, kind: "canal" }, { from: 1830, to: 2440, kind: "tower" },
      { from: 2960, to: 3580, kind: "blossom" }, { from: 4090, to: 4650, kind: "estate" }, { from: 4970, to: 5700, kind: "brick" },
      { from: 6230, to: 6900, kind: "park" }, { from: 7330, to: 8200, kind: "skyline" },
    ],
    festival: { from: 3590, to: 3860 },
    transfers: [
      { station: 2, line: "yukimi", lateral: -12, setting: "city" }, { station: 4, line: "tenku", lateral: 0, setting: "across", at: -128 },
      { station: 5, line: "shiokaze", lateral: -12, setting: "city" },
    ],
    short: 3,
    showcase: 0,
  }),
  shiokaze: new Route({
    id: "shiokaze",
    name: "Shiokaze Line",
    kanji: "潮風線",
    kana: "しおかぜせん",
    detail: "Out of the city and along the sea",
    length: 7100,
    otherTrack: 0,
    stations: [
      { name: "Kazamizaka", kanji: "風見坂", kana: "かざみざか", stop: 160 },
      { name: "Mikazukibashi", kanji: "三日月橋", kana: "みかづきばし", stop: 1180 },
      { name: "Shiomi", kanji: "汐見", kana: "しおみ", stop: 2360 },
      { name: "Kamomegaura", kanji: "鴎ヶ浦", kana: "かもめがうら", stop: 3500 },
      { name: "Isonoki", kanji: "磯ノ木", kana: "いそのき", stop: 4700, island: true },
      { name: "Todaimae", kanji: "灯台前", kana: "とうだいまえ", stop: 6500 },
    ],
    transfers: [{ station: 0, line: "tenku", lateral: 0, setting: "across", at: 59 }, { station: 1, line: "hoshimi", lateral: 12, setting: "city" }, { station: 5, line: "yukimi", lateral: -12, setting: "hills" }],
    short: 3,
    showcase: 2,
    coast: 1960,
    limits: [
      { from: 0, kmh: 50 }, { from: 620, kmh: 55 }, { from: 1000, kmh: 50 }, { from: 1570, kmh: 60 },
      { from: 2200, kmh: 55 }, { from: 2620, kmh: 65 }, { from: 3320, kmh: 50 }, { from: 3620, kmh: 60 },
      { from: 4530, kmh: 45 }, { from: 4860, kmh: 65 }, { from: 5650, kmh: 55 }, { from: 5920, kmh: 65 },
    ],
    signals: [320, 1000, 1215, 1580, 2160, 2395, 3300, 3535, 4430, 4735, 5600, 6280, 6535],
    crossings: [430, 960, 1440, 3080, 3595, 6200],
    curves: [
      { from: 250, to: 600, angle: 0.45 }, { from: 640, to: 900, angle: -0.5 }, { from: 1270, to: 1560, angle: -0.3 },
      { from: 1980, to: 2230, angle: 0.25 },
      { from: 2450, to: 3050, angle: 0.5 }, { from: 3620, to: 3920, angle: -0.28 },
      { from: 4260, to: 4520, angle: 0.24 }, { from: 4870, to: 5220, angle: -0.32 },
      { from: 5890, to: 6320, angle: 0.4 },
    ],
    tunnels: [{ from: 1640, to: 1960 }, { from: 3960, to: 4220 }, { from: 5260, to: 5530 }],
    bridges: [{ from: 5680, to: 5860 }],
    scenery: [
      { from: 0, to: 1480, kind: "city" }, { from: 1480, to: 2200, kind: "wild" },
      { from: 2200, to: 2680, kind: "village" }, { from: 2680, to: 3020, kind: "wild" }, { from: 3020, to: 3700, kind: "village" },
      { from: 3700, to: 4480, kind: "wild" }, { from: 4480, to: 5000, kind: "village" }, { from: 5000, to: 6020, kind: "wild" },
      { from: 6020, to: 6830, kind: "village" }, { from: 6830, to: 7100, kind: "wild" },
    ],
    places: [
      { from: 0, to: 640, kind: "hillside" }, { from: 880, to: 1480, kind: "brick" }, { from: 2200, to: 2680, kind: "resort" },
      { from: 3020, to: 3700, kind: "harbour" }, { from: 4480, to: 5000, kind: "pines" }, { from: 6020, to: 6830, kind: "flowers" },
    ],
    loop: { from: 4480, to: 4850, station: 4 },
  }),
  yukimi: new Route({
    id: "yukimi",
    name: "Yukimi Line",
    kanji: "雪見線",
    kana: "ゆきみせん",
    detail: "Over the snowy mountains, with steep hills",
    length: 9300,
    otherTrack: 0,
    stations: [
      { name: "Todaimae", kanji: "灯台前", kana: "とうだいまえ", stop: 160 },
      { name: "Kasumidani", kanji: "霞谷", kana: "かすみだに", stop: 1500 },
      { name: "Takinoue", kanji: "滝ノ上", kana: "たきのうえ", stop: 2800 },
      { name: "Yukimi-Onsen", kanji: "雪見温泉", kana: "ゆきみおんせん", stop: 4330, island: true },
      { name: "Sasamori", kanji: "笹森", kana: "ささもり", stop: 5720 },
      { name: "Tsukimidai", kanji: "月見台", kana: "つきみだい", stop: 7500 },
      { name: "Kitsunebi", kanji: "狐火", kana: "きつねび", stop: 8900 },
    ],
    transfers: [{ station: 0, line: "shiokaze", lateral: 12, setting: "shore" }, { station: 5, line: "hoshimi", lateral: 12, setting: "city" }],
    short: 3,
    showcase: 3,
    snowLine: [69, 80],
    inland: 560,
    grove: { from: 5470, to: 6160 },
    limits: [
      { from: 0, kmh: 50 }, { from: 240, kmh: 55 }, { from: 820, kmh: 60 }, { from: 1340, kmh: 50 }, { from: 1540, kmh: 60 },
      { from: 2640, kmh: 50 }, { from: 2840, kmh: 55 }, { from: 3290, kmh: 60 }, { from: 4150, kmh: 45 }, { from: 4500, kmh: 55 },
      { from: 5560, kmh: 50 }, { from: 5770, kmh: 55 }, { from: 6820, kmh: 60 }, { from: 7340, kmh: 50 },
      { from: 7560, kmh: 60 }, { from: 8680, kmh: 50 },
    ],
    signals: [320, 860, 1350, 1535, 2080, 2650, 2835, 3270, 3910, 4100, 4365, 5040, 5570, 5755, 6250, 6815, 7350, 7535, 8050, 8600, 8935],
    crossings: [1640, 4560, 6600, 7000, 7240, 7840, 8240, 8560],
    curves: [
      { from: 240, to: 780, angle: -0.6 }, { from: 820, to: 1360, angle: 0.5 }, { from: 1560, to: 2060, angle: -0.45 },
      { from: 2100, to: 2640, angle: 0.55 }, { from: 3290, to: 3530, angle: 0.25 }, { from: 3930, to: 4150, angle: -0.24 },
      { from: 4510, to: 5030, angle: -0.55 }, { from: 5060, to: 5560, angle: 0.5 }, { from: 5770, to: 6230, angle: 0.5 },
      { from: 6270, to: 6800, angle: -0.55 }, { from: 6830, to: 7200, angle: 0.35 },
      { from: 7580, to: 8000, angle: -0.5 }, { from: 8040, to: 8540, angle: 0.4 },
    ],
    grades: [
      { from: 480, to: 1370, permille: 29 }, { from: 1560, to: 2670, permille: 30.5 }, { from: 2840, to: 3040, permille: 25 },
      { from: 3290, to: 4140, permille: 30 }, { from: 4500, to: 5590, permille: -34 }, { from: 5770, to: 7310, permille: -33 },
      { from: 7700, to: 8660, permille: 22 },
    ],
    tunnels: [{ from: 3560, to: 3900 }],
    bridges: [{ from: 3060, to: 3250 }],
    scenery: [
      { from: 0, to: 480, kind: "village" }, { from: 480, to: 1340, kind: "wild" }, { from: 1340, to: 1760, kind: "village" },
      { from: 1760, to: 2660, kind: "wild" }, { from: 2660, to: 2900, kind: "village" }, { from: 2900, to: 4140, kind: "wild" },
      { from: 4140, to: 4640, kind: "village" }, { from: 4640, to: 6180, kind: "wild" }, { from: 6180, to: 6480, kind: "suburb" },
      { from: 6480, to: 8060, kind: "city" }, { from: 8060, to: 8420, kind: "suburb" }, { from: 8420, to: 9300, kind: "village" },
    ],
    places: [
      { from: 0, to: 480, kind: "flowers" }, { from: 1340, to: 1760, kind: "thatch" }, { from: 2480, to: 3040, kind: "maples" },
      { from: 4140, to: 4640, kind: "spa" }, { from: 5470, to: 6160, kind: "bamboo" }, { from: 7060, to: 7900, kind: "tower" },
      { from: 8640, to: 9160, kind: "foxes" },
    ],
    loop: { from: 4115, to: 4480, station: 3 },
  }),
  tenku: new Route({
    id: "tenku",
    name: "Tenku Line",
    kanji: "天空線",
    kana: "てんくうせん",
    detail: "High above the streets, through the middle of the city",
    length: 6080,
    otherTrack: 3.8,
    deck: 10,
    stations: [
      { name: "Akariza", kanji: "灯座", kana: "あかりざ", stop: 160 },
      { name: "Subarudai", kanji: "昴台", kana: "すばるだい", stop: 1200 },
      { name: "Shiromi", kanji: "城見", kana: "しろみ", stop: 2250, island: true },
      { name: "Teramachi", kanji: "寺町", kana: "てらまち", stop: 3350 },
      { name: "Kazamizaka", kanji: "風見坂", kana: "かざみざか", stop: 4450 },
      { name: "Karakuricho", kanji: "からくり町", kana: "からくりちょう", stop: 5480 },
    ],
    transfers: [{ station: 1, line: "hoshimi", lateral: 0, setting: "across", at: 75 }, { station: 4, line: "shiokaze", lateral: 0, setting: "across", at: -130 }],
    short: 3,
    showcase: 1,
    limits: [
      { from: 0, kmh: 60 }, { from: 980, kmh: 55 }, { from: 1240, kmh: 65 }, { from: 2060, kmh: 55 }, { from: 2290, kmh: 70 },
      { from: 2880, kmh: 60 }, { from: 3200, kmh: 55 }, { from: 3400, kmh: 65 }, { from: 4280, kmh: 55 }, { from: 4490, kmh: 65 }, { from: 5250, kmh: 50 },
    ],
    signals: [
      300, 540, 790, 1010, 1235, 1480, 1700, 1900, 2070, 2285, 2520, 2760, 2980, 3170, 3385, 3620, 3860, 4080, 4270, 4485, 4720, 4960, 5120, 5300, 5515,
    ],
    crossings: [],
    slim: [{ from: 370, to: 880 }, { from: 2010, to: 3090 }, { from: 3440, to: 4110 }, { from: 4630, to: 5160 }],
    open: [{ from: 624, to: 656 }, { from: 2544, to: 2576 }, { from: 2704, to: 2866 }, { from: 3544, to: 3576 }, { from: 3764, to: 3796 }, { from: 4864, to: 4896 }],
    roads: [290, 640, 900, 1090, 1420, 1640, 1960, 2560, 3080, 3560, 3780, 4120, 4880, 5190, 5640],
    curves: [
      { from: 320, to: 620, angle: 0.5 }, { from: 660, to: 960, angle: -0.6 }, { from: 1300, to: 1600, angle: 0.45 },
      { from: 1830, to: 2080, angle: -0.4 }, { from: 2440, to: 2660, angle: 0.3 }, { from: 2890, to: 3200, angle: 0.55 },
      { from: 3440, to: 3740, angle: -0.5 }, { from: 3800, to: 4100, angle: 0.4 }, { from: 4580, to: 4860, angle: -0.45 }, { from: 4900, to: 5180, angle: 0.4 },
    ],
    tunnels: [{ from: 1720, to: 1789 }],
    bridges: [{ from: 2710, to: 2860 }],
    scenery: [{ from: 0, to: 6080, kind: "city" }],
    places: [
      { from: 0, to: 600, kind: "scramble" }, { from: 960, to: 1600, kind: "estate" }, { from: 2020, to: 2600, kind: "castle" },
      { from: 3090, to: 3770, kind: "temple" }, { from: 4150, to: 4860, kind: "hillside" }, { from: 5170, to: 6080, kind: "robot" },
    ],
  }),
};

/** A line in the direction a train is going along it. */
export const routeOf = ({ route, back }: { route: RouteId; back?: boolean }): Route => (back ? ROUTES[route].back : ROUTES[route]);

/** A short piece of a line with nothing along it but its tracks, to build as scenery. */
export const plainLine = (line: RouteData, length: number): RouteData => ({
  ...line, length, stations: [], transfers: [], limits: [{ from: 0, kmh: 60 }], signals: [], crossings: [], curves: [], tunnels: [], bridges: [], places: [], scenery: [],
  roads: undefined, slim: undefined, open: undefined, loop: undefined, festival: undefined, grove: undefined, coast: undefined, inland: undefined, grades: undefined, snowLine: undefined,
});

/** The same meeting of two lines, as the other line sees it. Lines can meet more than once. */
export function otherEnd(id: RouteId, { station, line }: Transfer): Transfer {
  const { name } = ROUTES[id].data.stations[station];
  const { stations, transfers } = ROUTES[line].data;
  return transfers.find((t) => t.line === id && stations[t.station].name === name)!;
}
