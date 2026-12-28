import * as THREE from "three";
import type { Conditions } from "./kit.ts";
import { setSnow, setStreetLight, setTunnels } from "./models.ts";
import { buildCrossings, buildSignals, buildStations, buildTrack, type SetBoarding } from "./railway.ts";
import type { Aspect } from "./sim.ts";
import { Site } from "./site.ts";
import { buildGround, buildRivers, buildTunnels } from "./terrain.ts";
import { buildLandmark, buildTown } from "./town.ts";
import { ROUTES, type RouteId } from "./track.ts";

export interface World {
  root: THREE.Group;
  setBoarding: SetBoarding;
  setCrossingLights(time: number, trainPosition: number): void;
  setSignals(aspect: (signal: number) => Aspect): void;
  /** Call when this world comes into view. */
  activate(): void;
  update(dt: number, time: number, trainPosition: number, reach: number): void;
}

const lampColor = new THREE.Color();

/** Changes how lit, wet and snowy everything looks. */
export function setConditions(site: Site, conditions: Conditions) {
  setStreetLight(lampColor.setRGB(0.2, 0.135, 0.08).multiplyScalar(conditions.night ** 1.5));
  setSnow(conditions.snow);
  for (const change of site.kit.changes) change(conditions);
}

export function createWorld(id: RouteId): World & { site: Site } {
  const route = ROUTES[id];
  const site = new Site(route, 20);
  buildGround(site);
  buildTrack(site);
  buildRivers(site);
  buildTunnels(site, { crest: 34, names: ["月見トンネル"] });
  const updateTraffic = buildTown(site);
  buildLandmark(site);
  const setSignals = buildSignals(site);
  const setCrossingLights = buildCrossings(site);
  const setBoarding = buildStations(site);
  site.finish();

  const centre = route.data.otherTrack / 2;
  const tunnels = route.data.tunnels.map((z) => {
    const [a, b] = [route.offsetAt(z.from, centre), route.offsetAt(z.to, centre)];
    return new THREE.Vector4(a.x, a.z, b.x, b.z);
  });

  return {
    site,
    root: site.layout.root,
    setBoarding,
    setCrossingLights,
    setSignals,
    activate: () => setTunnels(tunnels),
    update(dt, time, trainPosition, reach) {
      site.layout.show(trainPosition, reach);
      site.kit.updateWater(time);
      updateTraffic(dt, trainPosition);
      for (const update of site.updates) update(dt, time);
    },
  };
}
