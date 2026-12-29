import type { Trip } from './sim/simulation';
import newJersey from '../data/nec-trenton-pj/trips.json';

/** A stretch of railway with its own world. Only one is in memory at a time. */
export interface Region {
  /** Folder under data and public/route */
  id: string;
  name: string;
  trips: Trip[];
}

export const REGIONS: Region[] = [
  { id: 'nec-trenton-pj', name: 'Northern New Jersey', trips: newJersey },
];

/** Station names are unique, so a trip's ends say which region and which trip it is. */
export function findTrip({ from, to }: { from: string; to: string }): { region: Region; trip: Trip } {
  for (const region of REGIONS) {
    const trip = region.trips.find((t) => t.from === from && t.to === to);
    if (trip) return { region, trip };
  }
  throw new Error(`No trip from ${from} to ${to}`);
}
