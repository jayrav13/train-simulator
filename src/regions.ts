import bayArea from '../data/bay-area/network.json';
import maryland from '../data/maryland/network.json';
import newJersey from '../data/new-jersey/network.json';
import { callsOf, stationOf, type Journey, type Network } from './network';
import { directionOf, routeFor, type RouteFile } from './route-file';
import { planTrip } from './sim/plan';

/** A stretch of railway with its own world. Only one is in memory at a time. */
export interface Region extends Network {
  /** What the Info page says about this region only, as HTML */
  about: {
    /** Completes "from A to B on the ..." */
    railway: string;
    /** Which tracks there are and which you use */
    tracks: string;
    /** What differs from the real trains and signals here, or nothing */
    invented: string;
    /** Where the signals stand */
    signals: string;
    wires: string;
    missing: string;
    /** Railroads this project is not connected with */
    owners: string;
  };
}

export const REGIONS: Region[] = [
  {
    ...newJersey,
    about: {
      railway: 'Northeast Corridor',
      tracks: 'All four main tracks are shown; trains going north use track 1 and trains going south use track 4, the ones beside the platforms. The inner tracks are faster, but switches are not modelled yet, so a stopping train stays at 110 mph.',
      invented: '',
      signals: 'Most automatic signals are placed by rule about 1.8 km apart, near the short end of the real range of 6,000 to 12,000 ft.',
      wires: 'Supports stand every 80 m or so, closer to or further from a bridge as needed, in the style the Pennsylvania Railroad built here. The lines at the very top carry power along the railway.',
      missing: 'switches and side tracks (only the four main tracks are drawn)',
      owners: 'Amtrak, NJ Transit or Siemens',
    },
  },
  {
    ...maryland,
    about: {
      railway: 'Northeast Corridor',
      tracks: 'All three main tracks are shown. New Carrollton’s one platform is between tracks 2 and 3, and the northbound platforms of the other stations are beside track 1. So trains going north start on track 2 and cross over to track 1 just past New Carrollton, as they must in reality, and trains going south use track 3 all the way. Other switches and side tracks are drawn, but nothing uses them.',
      invented: 'The trains that stop at Seabrook, Bowie State and Odenton are really MARC commuter trains, which this simulator does not have. The platforms at Seabrook and Bowie State are only about 76 m long, so just the front of your train is beside them.',
      signals: 'Only a few signals near New Carrollton are on the map, among them those at Carroll, where trains change tracks. The others are placed by rule about 1.8 km apart. The 50 mph limit through the crossover there is an estimate: it is that of the track it joins.',
      wires: 'Supports stand every 80 m or so, closer to or further from a bridge as needed, in the style the Pennsylvania Railroad built here. Side tracks and the crossovers have no wires.',
      missing: 'working switches, wires over the crossovers and side tracks, the Washington Metro beside the line at New Carrollton, MARC’s own trains',
      owners: 'Amtrak, MARC or Siemens',
    },
  },
  {
    ...bayArea,
    about: {
      railway: 'Caltrain line between San Jose and San Francisco',
      tracks: 'Trains going north use track 1 and trains going south track 2, on the right as in reality. Only the southern part of the line is here so far, up to Millbrae. Broadway has trains on weekends only, so local trains pass it, but you can start or end there. The platforms at Millbrae are not on the map, so their size is estimated from the stairs and walkways that are. At San Jose Diridon and Santa Clara the tracks change to other track numbers and platforms on the way. At Lawrence there are four tracks with platforms beside the outer two only, so your train always takes those, at 70 mph; real trains that do not stop there can use the inner ones at 79. Side tracks near the line are drawn but nothing runs on them, and tracks curve apart at switches, which do not move.',
      invented: 'The train is not what runs here: Caltrain uses its own electric trains, which this simulator does not have yet. You drive the same Amtrak locomotive with fewer coaches, because the platforms are shorter. Caltrain relies on signals beside the track, with a computer system on top that can stop the train. This simulator uses the Northeast Corridor’s cab signals and automatic braking here too, so signals and alarms do not behave as they would for a Caltrain driver.',
      signals: 'The signals stand where they are mapped. Where the next track is too close for a post, they hang from an arm over it, which is an estimate. All but the one north of San Jose Diridon are treated as automatic.',
      wires: 'Supports stand every 80 m or so on plain poles, by rule. Their shape and the height of the wire are estimates: the wire is placed to suit the locomotive, and the real one is probably higher, to clear tall freight cars. Side tracks have no wires.',
      missing: 'working switches, cars at the level crossings (so their gates stay down), Caltrain’s own trains and signalling',
      owners: 'Amtrak, Caltrain or Siemens',
    },
  },
];

export function regionOf(id: string): Region {
  const region = REGIONS.find((r) => r.id === id);
  if (!region) throw new Error(`No region ${id}`);
  return region;
}

/** "Trenton to Hamilton" */
export const titleOf = ({ region, from, to }: Journey) => {
  const n = REGIONS.find((r) => r.id === region);
  const name = (id: string) => (n && stationOf(n, id)?.name) ?? id;
  return `${name(from)} to ${name(to)}`;
};

/** The railway and the trip for a journey, worked out from its region's route data. */
export function prepare(file: RouteFile, journey: Journey) {
  const region = regionOf(journey.region);
  const direction = directionOf(file, journey);
  const route = routeFor(file, direction);
  const open = journey.pattern === 'open';
  const trip = planTrip(route, {
    open, from: journey.from, calls: callsOf(region, journey), coaches: region.coaches,
    holds: open ? undefined : stationOf(region, journey.from)?.holds,
  });
  return { region, direction, route, trip };
}
