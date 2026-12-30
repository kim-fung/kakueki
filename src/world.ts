import * as THREE from "three";
import type { Conditions } from "./kit.ts";
import { setGroundPlane, setSnow, setSnowLine, setStreetLight, setTunnels, setWet } from "./models.ts";
import { buildCoast } from "./coast.ts";
import { buildMountains } from "./mountain.ts";
import { buildElevated } from "./elevated.ts";
import { buildInterchange } from "./interchange.ts";
import { buildPlaces } from "./places.ts";
import { buildFestival, buildFireworks, buildPavements } from "./life.ts";
import { buildCrossings, buildSignals, buildTrack, buildWorks } from "./railway.ts";
import type { Season } from "./service.ts";
import type { Aspect } from "./sim.ts";
import { buildFalling } from "./sights.ts";
import { Site } from "./site.ts";
import { buildStations, type Passengers } from "./stations.ts";
import { buildGround, buildRivers, buildTunnels } from "./terrain.ts";
import { buildLandmark, buildTown } from "./town.ts";
import { ROUTES, type RouteId, type Span } from "./track.ts";

export interface World extends Passengers {
  root: THREE.Group;
  site: Site;
  /** Sets up track work along part of the line, or clears it away. */
  setWorks(zone?: Span): void;
  setCrossingLights(time: number, trainPosition: number): void;
  setSignals(aspect: (signal: number) => Aspect): void;
  /** How many people and cars are about, from 0 to 1. Leave it out for a journey that isn't tied to the clock. Call before `prepare`. */
  setBustle(busy?: number): void;
  /** Call when this world comes into view, and when the season changes. */
  setSeason(season: Season): void;
  /** Call when another world takes this one's place, to free the memory it takes up. */
  rest(): void;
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
  const passengers = buildStations(site);
  const setWorks = buildWorks(site);
  const updatePavements = site.street(() => buildPavements(site));
  buildFalling(site);
  const { festival } = route.data;
  const updateFestival = festival && buildFestival(site, festival);
  const updateFireworks = festival && buildFireworks(site, { s: festival.to + 260, lateral: -190, from: festival.from - 620, to: festival.to + 330 });
  site.finish();

  const centre = route.data.otherTrack / 2;
  const tunnels = route.data.tunnels.map((z) => {
    const [a, b] = [route.offsetAt(z.from, centre), route.offsetAt(z.to, centre)];
    return { span: z, ends: new THREE.Vector4(a.x, a.z, b.x, b.z), levels: new THREE.Vector2(route.heightAt(z.from), route.heightAt(z.to)) };
  });

  return {
    site,
    root: site.layout.root,
    ...passengers,
    setWorks,
    setCrossingLights,
    setSignals,
    setBustle(busy) { site.bustle = busy; },
    setSeason(season) {
      site.kit.seasons.set(season);
      const line = route.data.snowLine;
      setSnowLine(line && [line[0] + THAW[season], line[1] + THAW[season]]);
    },
    rest: () => site.layout.rest(),
    update(dt, time, trainPosition, reach) {
      site.layout.show(trainPosition, reach);
      setTunnels(tunnels.filter(({ span }) => span.to > trainPosition - 700 && span.from < trainPosition + reach + 160));
      const { x, z, heading } = route.trackAt(trainPosition + 40);
      const slope = route.gradeAt(trainPosition + 40);
      setGroundPlane(x, z, route.heightAt(trainPosition + 40) - site.deck, Math.sin(heading) * slope, -Math.cos(heading) * slope);
      site.kit.updateWater(time);
      site.street(() => {
        updateTraffic(dt, trainPosition);
        updatePavements(dt, trainPosition);
      });
      updateFestival?.(dt, trainPosition);
      for (const update of site.updates) update(dt, time, trainPosition);
      return updateFireworks?.(dt, trainPosition) ?? 0;
    },
  };
}
