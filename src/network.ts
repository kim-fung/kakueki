import { servedStations, type Service } from "./service.ts";
import type { StationResult } from "./sim.ts";
import { ROUTES, otherEnd, routeOf, type RouteId } from "./track.ts";

/** A place to join another line, partway along it. */
export interface Connection {
  route: RouteId;
  back: boolean;
  from: number;
}

/** The part of a trip already driven along one line. */
export interface Leg {
  route: RouteId;
  back?: boolean;
  results: StationResult[];
}

/** The line you can carry on along from a station. It goes the same way as this one, or the other way if that is where its stops are. */
export function connectionAt(route: RouteId, station: number, back = false): Connection | undefined {
  const here = routeOf({ route, back }).numberOf(station);
  const transfer = ROUTES[route].data.transfers.find((t) => t.station === here);
  if (!transfer) return undefined;
  const { line } = transfer;
  const there = otherEnd(route, transfer).station;
  const last = ROUTES[line].data.stations.length - 1;
  const turned = back ? there > 0 : there === last;
  return { route: line, back: turned, from: turned ? last - there : there };
}

/** Every change of line a service offers after it sets off. */
export function changesOn(service: Pick<Service, "route" | "back" | "train" | "short" | "from">) {
  return servedStations(service).slice(1).flatMap((station) => {
    const connection = connectionAt(service.route, station, service.back);
    return connection ? [{ station, connection }] : [];
  });
}

export const totalScore = (legs: Leg[]) => legs.reduce((sum, leg) => sum + leg.results.reduce((points, r) => points + r.total, 0), 0);
export const mostPossible = (legs: Leg[]) => legs.reduce((sum, leg) => sum + leg.results.length * 100, 0);
