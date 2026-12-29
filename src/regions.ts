import type { Trip } from './sim/simulation';
import bayArea from '../data/caltrain-sj-mv/trips.json';
import newJersey from '../data/nec-trenton-pj/trips.json';

/** A stretch of railway with its own world. Only one is in memory at a time. */
export interface Region {
  /** Folder under data and public/route */
  id: string;
  name: string;
  trips: Trip[];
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
    id: 'nec-trenton-pj', name: 'Northern New Jersey', trips: newJersey,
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
    id: 'caltrain-sj-mv', name: 'Bay Area', trips: bayArea,
    about: {
      railway: 'Caltrain line between San Jose and San Francisco',
      tracks: 'Trains going north use track 1 and trains going south track 2, on the right as in reality. At San Jose Diridon and Santa Clara these change to other track numbers and platforms on the way. Side tracks near the line are drawn but nothing runs on them, and tracks curve apart at switches, which do not move.',
      invented: 'The train is not what runs here: Caltrain uses its own electric trains, which this simulator does not have yet. You drive the same Amtrak locomotive with fewer coaches, because the platforms are shorter. Caltrain relies on signals beside the track, with a computer system on top that can stop the train. This simulator uses the Northeast Corridor’s cab signals and automatic braking here too, so signals and alarms do not behave as they would for a Caltrain driver.',
      signals: 'The signals stand where they are mapped. Where the next track is too close for a post, they hang from an arm over it, which is an estimate. All but the one north of San Jose Diridon are treated as automatic.',
      wires: 'Supports stand every 80 m or so on plain poles, by rule. Their shape and the height of the wire are estimates: the wire is placed to suit the locomotive, and the real one is probably higher, to clear tall freight cars. Side tracks have no wires.',
      missing: 'working switches, cars at the level crossings (so their gates stay down), Caltrain’s own trains and signalling',
      owners: 'Amtrak, Caltrain or Siemens',
    },
  },
];

/** Station names are unique, so a trip's ends say which region and which trip it is. */
export function findTrip({ from, to }: { from: string; to: string }): { region: Region; trip: Trip } {
  for (const region of REGIONS) {
    const trip = region.trips.find((t) => t.from === from && t.to === to);
    if (trip) return { region, trip };
  }
  throw new Error(`No trip from ${from} to ${to}`);
}
