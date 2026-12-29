import { centralPlaces } from "./centralsights.ts";
import { cityPlaces } from "./citysights.ts";
import { countryPlaces } from "./countrysights.ts";
import type { Builder } from "./sights.ts";
import type { Site } from "./site.ts";
import type { Place } from "./track.ts";

/** The hot spring town, bamboo grove and fox shrine are part of the mountains, so they aren't listed here. */
const BUILDERS: Partial<Record<Place, Builder>> = { ...cityPlaces, ...centralPlaces, ...countryPlaces };

/** Gives each station a district of its own. Call before the ordinary streets and houses fill in the rest. */
export function buildPlaces(site: Site) {
  for (const { kind, ...span } of site.data.places) BUILDERS[kind]?.(site, span);
}
