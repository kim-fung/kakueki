import * as THREE from "three";
import { getKit, type Kit } from "./kit.ts";
import { Layout } from "./layout.ts";
import { seeded } from "./service.ts";
import { PLATFORM_BACK, PLATFORM_FRONT, type Route, type RouteData, type Span } from "./track.ts";

/** How far the approach cutting reaches in front of a tunnel. */
export const CUTTING = 70;
export const STREET_Y = -0.5;

/** Everything the scenery builders need to know about one route. */
export class Site {
  readonly kit: Kit = getKit();
  readonly layout: Layout;
  readonly route: Route;
  readonly data: RouteData;
  /** Lateral position of the second track, or 0 on a single line. */
  readonly other: number;
  /** Height of the rails above the street, or 0 on a line that runs along the ground. */
  readonly deck: number;
  /** Every road that crosses the line, on the level or underneath. */
  readonly roads: number[];
  /** Places where another line passes over or under this one. */
  readonly across: number[];
  /** Water beside the line at Kawabata, which must sit on straight track. */
  readonly canal?: Span & { lo: number; hi: number };
  readonly random: () => number;
  /** Called every frame with the seconds passed, a running clock and where the train is. */
  readonly updates: ((dt: number, time: number, trainPosition: number) => void)[] = [];
  /** Points along other lines that buildings and streets have to keep clear of. */
  readonly obstacles: THREE.Vector3[] = [];
  /** 1 while the player's train goes from the first station to the last, and -1 on its way back. */
  way: 1 | -1 = 1;
  /** How busy it is, from 0 to 1, on a journey that is tied to the clock. */
  bustle?: number;
  /** Ground beside the line that is already taken, so nothing else is built there. */
  private reserved: (Span & { lo: number; hi: number })[] = [];
  private glows: { position: THREE.Vector3; color: THREE.Color }[] = [];
  private wires: number[] = [];

  constructor(route: Route, seed: number) {
    this.route = route;
    this.data = route.data;
    this.layout = new Layout(route);
    this.other = route.data.otherTrack;
    this.deck = route.data.deck ?? 0;
    this.roads = [...route.data.crossings, ...(route.data.roads ?? [])];
    this.across = route.data.transfers.flatMap(({ station, at }) => (at === undefined ? [] : [route.data.stations[station].stop + at]));
    this.random = seeded(seed);
    const quay = route.data.places.find((z) => z.kind === "canal");
    if (quay) this.canal = { from: quay.from + 30, to: 1322, lo: -24, hi: -8.6 };
  }

  /** The share of cars, bicycles and festival-goers that are about. */
  get traffic() {
    return this.bustle === undefined ? 1 : 0.2 + this.bustle;
  }

  /** The same place for whatever belongs to trains on their way back, with everything measured as they see it. */
  turned(): Site {
    const { route, updates } = this;
    return Object.assign(Object.create(this) as Site, {
      route: route.back, data: route.back.data, layout: this.layout.turned(),
      updates: { push: (update: Site["updates"][number]) => updates.push((dt, time, position) => update(dt, time, route.flip(position))) },
    });
  }

  /** The same place, for a group of things that come and go together. They need a call to `finish` of their own. */
  apart(seed: number): Site {
    return Object.assign(Object.create(this) as Site, { layout: new Layout(this.route), random: seeded(seed), updates: [], glows: [], wires: [] });
  }

  /** Whether the train is up to `before` metres short of a stretch or `after` metres past it, whichever way it goes. */
  near(position: number, { from, to }: Span, before: number, after: number) {
    const [low, high] = this.way > 0 ? [before, after] : [after, before];
    return position > from - low && position < to + high;
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.random() * items.length)];
  }

  between(lo: number, hi: number) {
    return lo + this.random() * (hi - lo);
  }

  /** Lateral position at a distance outwards from the railway on either side. */
  out(side: number, distance: number) {
    return side < 0 ? -distance : this.other + distance;
  }

  /** Runs something with its heights measured from the street, and does the same for whatever it goes on to move. */
  street<T>(run: () => T): T {
    if (!this.deck) return run();
    const { layout, updates } = this;
    const first = updates.length;
    const before = layout.base;
    layout.base = -this.deck;
    const result = run();
    layout.base = before;
    for (let i = first; i < updates.length; i++) {
      const update = updates[i];
      updates[i] = (...now) => this.street(() => update(...now));
    }
    return result;
  }

  /** Distance from the middle of the nearest track to the edge of the line on either side, where it is `wide` in most places and `tight` on a slim viaduct or beside an island platform. */
  edge(s: number, side: number, wide: number, tight: number) {
    const { route } = this;
    const near = Math.max(route.slimAt(s), side > 0 ? route.swingAt(s) : 0);
    const distance = wide + (tight - wide) * near;
    return side < 0 ? -distance : route.secondTrackAt(s) + distance;
  }

  inStation(s: number, margin = 0) {
    return this.data.stations.some((st) => s > st.stop - PLATFORM_BACK - margin && s < st.stop + PLATFORM_FRONT + margin);
  }

  /** Whether there are platforms on the outside of the tracks here. */
  hasSidePlatforms(s: number, margin = 0) {
    return this.data.stations.some((st) => !st.island && s > st.stop - PLATFORM_BACK - margin && s < st.stop + PLATFORM_FRONT + margin);
  }

  nearCrossing(s: number, margin: number) {
    return this.roads.some((c) => Math.abs(c - s) < margin);
  }

  /** Room to leave at each end of a tunnel, for its cutting or the front of the building it runs through. */
  get cutting() {
    return this.deck ? 4 : CUTTING;
  }

  /** How far a building has to sit into a slope so that no gap shows under its lower end. */
  sink(s: number, length: number) {
    return (Math.abs(this.route.gradeAt(s)) * length) / 2;
  }

  /** Keeps other builders off the ground between two distances sideways from the track. */
  reserve(from: number, to: number, lo: number, hi: number) {
    this.reserved.push({ from, to, lo, hi });
  }

  /** Whether another line, or something already built, is within a distance of this spot. */
  blocked(s: number, lateral: number, margin: number) {
    if (this.reserved.some((r) => s > r.from - margin && s < r.to + margin && lateral > r.lo - margin && lateral < r.hi + margin)) return true;
    if (!this.obstacles.length) return false;
    const p = this.route.offsetAt(s, lateral);
    return this.obstacles.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < margin);
  }

  /** Stretches of the route left over once the given spans are taken out. */
  except(spans: Span[], margin = 0, from = 0, to = this.data.length): Span[] {
    const gaps = spans.map((z) => ({ from: z.from - margin, to: z.to + margin })).sort((a, b) => a.from - b.from);
    const result: Span[] = [];
    let cursor = from;
    for (const gap of gaps) {
      if (gap.from > cursor) result.push({ from: cursor, to: Math.min(gap.from, to) });
      cursor = Math.max(cursor, gap.to);
    }
    if (cursor < to) result.push({ from: cursor, to });
    return result.filter((z) => z.to - z.from > 1);
  }

  glow(s: number, lateral: number, y: number, color: number, strength = 1) {
    this.glows.push({ position: this.layout.point([s, lateral, y]), color: new THREE.Color(color).multiplyScalar(strength) });
  }

  cable(s0: number, x0: number, y0: number, s1: number, x1: number, y1: number, sag: number, pieces = 6) {
    for (let i = 0; i < pieces; i++) {
      for (const t of [i / pieces, (i + 1) / pieces]) {
        const s = s0 + (s1 - s0) * t;
        const p = this.route.offsetAt(s, x0 + (x1 - x0) * t);
        this.wires.push(p.x, y0 + (y1 - y0) * t - sag * 4 * t * (1 - t) + this.layout.heightAt(s), p.z);
      }
    }
  }

  /** Call once every builder has run. */
  finish() {
    const { layout, kit, glows, wires } = this;
    layout.build();
    const wireGeometry = new THREE.BufferGeometry();
    wireGeometry.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
    layout.root.add(new THREE.LineSegments(wireGeometry, kit.wire));
    const glowGeometry = new THREE.BufferGeometry();
    glowGeometry.setAttribute("position", new THREE.Float32BufferAttribute(glows.flatMap((g) => g.position.toArray()), 3));
    glowGeometry.setAttribute("color", new THREE.Float32BufferAttribute(glows.flatMap((g) => g.color.toArray()), 3));
    layout.root.add(new THREE.Points(glowGeometry, kit.points));
  }
}
