import { servedStations, type Service } from "./service.ts";
import type { StationResult } from "./sim.ts";
import { ROUTES, otherEnd, type RouteId } from "./track.ts";

/** A place to join another line, partway along it. */
export interface Connection {
  route: RouteId;
  from: number;
}

/** The part of a trip already driven along one line. */
export interface Leg {
  route: RouteId;
  results: StationResult[];
}

/** The line you can carry on along from a station, if it has stops still to come. */
export function connectionAt(route: RouteId, station: number): Connection | undefined {
  for (const transfer of ROUTES[route].data.transfers) {
    if (transfer.station !== station) continue;
    const { line } = transfer;
    const from = otherEnd(route, transfer).station;
    if (from < ROUTES[line].data.stations.length - 1) return { route: line, from };
  }
  return undefined;
}

/** Every change of line a service offers after it sets off. */
export function changesOn(service: Pick<Service, "route" | "train" | "short" | "from">) {
  return servedStations(service).slice(1).flatMap((station) => {
    const connection = connectionAt(service.route, station);
    return connection ? [{ station, connection }] : [];
  });
}

export const totalScore = (legs: Leg[]) => legs.reduce((sum, leg) => sum + leg.results.reduce((points, r) => points + r.total, 0), 0);
export const mostPossible = (legs: Leg[]) => legs.reduce((sum, leg) => sum + leg.results.length * 100, 0);
