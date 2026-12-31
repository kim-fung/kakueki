import { buildElevated } from "./elevated.ts";
import { buildPavements } from "./life.ts";
import { buildTrack } from "./railway.ts";
import { Site } from "./site.ts";
import { buildTown } from "./town.ts";
import { ROUTES, RUNOUT, Route, plainLine } from "./track.ts";

/** Track and streets beyond the first station, where trains on their way back carry on out of sight. Returns what keeps them moving. */
export function buildRunout(site: Site) {
  const { data } = site;
  const [first] = data.places;
  const kept = first.kind === "neon" || first.kind === "scramble";
  const beside = new Site(new Route({
    ...plainLine(ROUTES[data.id].data, RUNOUT),
    scenery: [{ from: 0, to: RUNOUT, kind: data.scenery[0].kind }],
    // Places with buildings all their own give way to ordinary streets
    places: kept ? [{ from: 0, to: RUNOUT, kind: first.kind }] : [],
  }), 47);
  const { root } = beside.layout;
  // It ends where the line begins
  root.position.z = RUNOUT;
  site.layout.nest(beside.layout);

  buildTrack(beside);
  if (beside.deck) buildElevated(beside);
  const updateTraffic = beside.street(() => buildTown(beside));
  const updatePavements = beside.street(() => buildPavements(beside));
  beside.finish();

  return (dt: number, time: number, position: number, reach: number) => {
    root.visible = position < reach;
    if (!root.visible) return;
    beside.way = site.way;
    beside.bustle = site.bustle;
    const here = position + RUNOUT;
    beside.layout.show(here, reach, site.way);
    beside.street(() => {
      updateTraffic(dt, here);
      updatePavements(dt, here);
    });
    for (const update of beside.updates) update(dt, time, here);
  };
}
