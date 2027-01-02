import bayAreaAbout from '../data/bay-area/about.json';
import bayArea from '../data/bay-area/network.json';
import marylandAbout from '../data/maryland/about.json';
import maryland from '../data/maryland/network.json';
import newJerseyAbout from '../data/new-jersey/about.json';
import newJersey from '../data/new-jersey/network.json';
import { callsOf, stationOf, type Journey, type Network } from './network';
import { directionOf, routeFor, trackBetween, type RouteFile } from './route-file';
import { planTrip } from './sim/plan';
import { Route } from './sim/route';

/** A stretch of railway with its own world. Only one is in memory at a time. */
export interface Region extends Network {
  /** What the Info page says about this region only, as HTML, from its about.json. data/README.md describes each field. */
  about: {
    railway: string;
    tracks: string;
    invented: string;
    signals: string;
    wires: string;
    missing: string;
    /** Of buildings that come from another source than the map */
    buildings?: string;
    buildingCredit?: string;
    owners: string;
  };
}

export const REGIONS: Region[] = [
  { ...newJersey, about: newJerseyAbout },
  { ...maryland, about: marylandAbout },
  { ...bayArea, about: bayAreaAbout },
];

export function regionOf(id: string): Region {
  const region = REGIONS.find((r) => r.id === id);
  if (!region) throw new Error(`No region ${id}`);
  return region;
}

/** The railway and the trip for a journey, worked out from its region's route data. */
export function prepare(file: RouteFile, journey: Journey) {
  const region = regionOf(journey.region);
  const direction = directionOf(file, journey);
  const line = routeFor(file, direction);
  const mark = (id: string) => line.data.stations.find((s) => s.id === id)!.mark;
  const route = new Route({ ...line.data, track: trackBetween(file, direction, line, mark(journey.from), mark(journey.to)) });
  const open = journey.pattern === 'open';
  const holds = open ? undefined : stationOf(region, journey.from)?.holds;
  const trip = planTrip(route, {
    open, from: journey.from, calls: callsOf(region, journey), coaches: region.coaches,
    holds: holds && { ...holds, signal: typeof holds.signal === 'string' ? holds.signal : holds.signal[direction] },
  });
  return { region, direction, route, trip };
}
