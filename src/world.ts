import * as THREE from "three";
import type { Conditions } from "./kit.ts";
import { setGroundPlane, setSnow, setSnowLine, setStreetLight, setTunnels, setWet } from "./models.ts";
import { buildCoast } from "./coast.ts";
import { buildMountains } from "./mountain.ts";
import { decorate } from "./decorations.ts";
import { buildElevated } from "./elevated.ts";
import type { EventId } from "./events.ts";
import { buildInterchange } from "./interchange.ts";
import { buildPlaces } from "./places.ts";
import { buildFestival, buildFireworks, buildPavements } from "./life.ts";
import { buildCrossings, buildSignals, buildSigns, buildTrack, buildWorks } from "./railway.ts";
import { buildRunout } from "./runout.ts";
import type { Seen } from "./layout.ts";
import type { Season } from "./service.ts";
import type { Aspect } from "./sim.ts";
import { buildFalling } from "./sights.ts";
import { Site } from "./site.ts";
import { buildPassengers, buildStations, type Passengers } from "./stations.ts";
import { buildGround, buildRivers, buildTunnels } from "./terrain.ts";
import { buildLandmark, buildTown } from "./town.ts";
import { ROUTES, type RouteId, type Span } from "./track.ts";

/** Stations, signals and distances are counted the way the player's train goes. */
export interface World extends Passengers {
  root: THREE.Group;
  site: Site;
  /** Gets the platforms and signals ready for a train going one way or the other. Call before anything else. */
  face(way: 1 | -1): void;
  /** Sets up track work along part of the line, or clears it away. */
  setWorks(zone?: Span): void;
  setCrossingLights(time: number, trainPosition: number): void;
  setSignals(aspect: (signal: number) => Aspect): void;
  /** How many people and cars are about, from 0 to 1. Leave it out for a journey that isn't tied to the clock. Call before `prepare`. */
  setBustle(busy?: number): void;
  /** Puts up the decorations for an event, or takes them down. The conditions have to be set again after this. */
  setEvent(event?: EventId): void;
  /** Call when this world comes into view, and when the season changes. */
  setSeason(season: Season): void;
  /** Call when another world takes this one's place, to free the memory it takes up. */
  rest(): void;
  /** Leaves out detailed things that are out of view. Call once the camera is in place. */
  trim(seen: Seen): void;
  /** Returns how many fireworks have just burst. */
  update(dt: number, time: number, trainPosition: number, reach: number): number;
}

/** How much higher than usual snow starts to lie. Winter covers everything anyway. */
const THAW: Record<Season, number> = { mixed: 0, spring: 24, summer: 1000, autumn: 70, winter: 0 };
const lampColor = new THREE.Color();

/** Changes how lit, wet and snowy everything looks. */
export function setConditions(site: Site, conditions: Conditions) {
  setStreetLight(lampColor.setRGB(0.2, 0.135, 0.08).multiplyScalar(conditions.night ** 1.5));
  setSnow(conditions.snow);
  setWet(conditions.wet);
  for (const change of site.kit.changes) change(conditions);
}

export function createWorld(id: RouteId): World {
  const route = ROUTES[id];
  const site = new Site(route, 20);
  buildTrack(site);
  buildSigns(site);
  if (route.data.grades) {
    buildMountains(site);
    // The tower at Tsukimidai, seen from this line's platforms
    buildLandmark(site, { s: 7470, lateral: -248 });
  }
  else if (route.data.coast !== undefined) buildCoast(site);
  else if (site.deck) {
    site.street(() => {
      buildGround(site);
      buildRivers(site);
      buildLandmark(site, { s: 900, lateral: -330 });
    });
    buildElevated(site);
  } else {
    buildGround(site);
    buildRivers(site);
    buildTunnels(site, { crest: 34, names: ["月見トンネル"] });
    buildLandmark(site);
  }
  for (const transfer of route.data.transfers) buildInterchange(site, transfer);
  site.street(() => buildPlaces(site));
  const updateTraffic = site.street(() => buildTown(site));
  const setSignals = buildSignals(site);
  const setCrossingLights = buildCrossings(site);
  buildStations(site);
  const passengers = buildPassengers(site);
  const setWorks = buildWorks(site);
  const updatePavements = site.street(() => buildPavements(site));
  buildFalling(site);
  const { festival } = route.data;
  const updateFestival = festival && buildFestival(site, festival);
  const updateFireworks = festival && buildFireworks(site, { s: festival.to + 260, lateral: -190, festival });
  const updateRunout = buildRunout(site);

  // The same again for trains on their way back
  const back = site.turned();
  buildSigns(back);
  const ways = [
    { passengers, setSignals, setWorks }, { setSignals: buildSignals(back), passengers: buildPassengers(back), setWorks: buildWorks(back) },
  ];
  let [now, other] = ways;
  site.finish();

  const centre = route.data.otherTrack / 2;
  const tunnels = route.data.tunnels.map((z) => {
    const [a, b] = [route.offsetAt(z.from, centre), route.offsetAt(z.to, centre)];
    return { span: z, ends: new THREE.Vector4(a.x, a.z, b.x, b.z), levels: new THREE.Vector2(route.heightAt(z.from), route.heightAt(z.to)) };
  });

  const decorations = new Map<EventId, ReturnType<typeof decorate>>();
  let decorated: ReturnType<typeof decorate> | undefined;
  const along = (position: number) => (site.way > 0 ? position : route.flip(position));

  return {
    site,
    root: site.layout.root,
    face(way) {
      if (site.way !== way) now.setWorks();
      site.way = way;
      [now, other] = way > 0 ? ways : [...ways].reverse();
      now.passengers.show(true);
      other.passengers.show(false);
      other.setSignals(() => "green");
    },
    prepare(doors, length) {
      for (const { passengers } of ways) passengers.prepare(doors, length);
    },
    setBoarding: (station, progress, front) => now.passengers.setBoarding(station, progress, front),
    alight: (station, front) => now.passengers.alight(station, front),
    setGates: (station, dt) => now.passengers.setGates(station, dt),
    setWorks: (zone) => now.setWorks(zone),
    setCrossingLights: (time, trainPosition) => setCrossingLights(time, along(trainPosition)),
    setSignals: (aspect) => now.setSignals(aspect),
    setBustle(busy) { site.bustle = busy; },
    setEvent(event) {
      if (event && !decorations.has(event)) decorations.set(event, decorate(site, event));
      const next = event && decorations.get(event);
      if (next === decorated) return;
      if (decorated) {
        site.layout.remove(decorated.layout);
        decorated.layout.rest();
      }
      decorated = next;
      if (next) site.layout.nest(next.layout);
    },
    setSeason(season) {
      site.kit.seasons.set(season);
      const line = route.data.snowLine;
      setSnowLine(line && [line[0] + THAW[season], line[1] + THAW[season]]);
    },
    rest: () => site.layout.rest(),
    trim: (seen) => site.layout.trim(seen),
    update(dt, time, position, reach) {
      const trainPosition = along(position);
      const ahead = trainPosition + 40 * site.way;
      site.layout.show(trainPosition, reach, site.way);
      setTunnels(tunnels.filter(({ span }) => site.near(trainPosition, span, reach + 160, 700)));
      const { x, z, heading } = route.trackAt(ahead);
      const slope = route.gradeAt(ahead);
      setGroundPlane(x, z, route.heightAt(ahead) - site.deck, Math.sin(heading) * slope, -Math.cos(heading) * slope);
      site.kit.updateWater(time);
      site.street(() => {
        updateTraffic(dt, trainPosition);
        updatePavements(dt, trainPosition);
      });
      updateRunout(dt, time, trainPosition, reach);
      updateFestival?.(dt, trainPosition);
      for (const update of site.updates) update(dt, time, trainPosition);
      return (updateFireworks?.(dt, trainPosition) ?? 0) + (decorated?.update(dt, time, trainPosition, reach) ?? 0);
    },
  };
}
