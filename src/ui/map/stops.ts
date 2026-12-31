/** What each station is to the train right now. */
import { zoneOf } from '../../sim/config';
import type { Station } from '../../sim/route';
import type { Simulation } from '../../sim/simulation';

export type Drive = Pick<Simulation, 'train' | 'calls' | 'next' | 'origin' | 'destination' | 'doors'> & {
  trip: { open: boolean }; score: { result: unknown } | null; route: { data: { stations: Station[] } };
};

/** Standing this close to a stop mark is being at the station, and passing it is being closer than this, m */
const AT = 140;
const PASSING = 350;

/**
 * The station the train stands at, or null. One where it still has to stop counts only from where the stop counts, as the
 * panel at the top says how far it is until then. `was` is the last answer: setting off slowly does not change it at once.
 */
export function standing(sim: Drive, was: Station | null): Station | null {
  const { train: { front, speed }, next } = sim;
  if (Math.abs(speed) >= 2) return null;
  for (const st of sim.route.data.stations) {
    const reach = st === next && sim.doors === null && !sim.score?.result ? zoneOf(sim.trip.open) : AT;
    if (Math.abs(st.mark - front) <= reach && (st === was || Math.abs(speed) < 0.5)) return st;
  }
  return null;
}

/** The next stop after the one the train stands at, or null if there is none. */
export function upcoming({ next, calls, score }: Drive, here: Station | null): Station | null {
  const i = calls.indexOf(next);
  // Nothing comes after a trip that is over, even if one drives on.
  if (i < 0 || score?.result) return null;
  return next === here ? calls[i + 1] ?? null : next;
}

/** `pass`: the train does not stop there */
export type Kind = 'here' | 'next' | 'stop' | 'pass' | 'past';
export interface Mark {
  station: Station; kind: Kind;
  /** Said below the name */
  note: string;
  /** Names with more of it are placed first */
  rank: number;
}

export function marks(sim: Drive, here: Station | null, next: Station | null): Mark[] {
  const { calls, origin, destination, train: { front }, trip: { open } } = sim;
  return sim.route.data.stations.map((station) => {
    const away = station.mark - front;
    const last = station === destination;
    const stops = station === origin || calls.includes(station);
    if (station === next) return { station, kind: 'next', note: noteOf(last, open), rank: 110 };
    if (station === here) return { station, kind: 'here', note: last ? noteOf(last, open) : 'You are here', rank: 100 };
    const passing = !stops && Math.abs(away) < PASSING;
    return {
      station, kind: away < 0 ? 'past' : stops ? 'stop' : 'pass', note: passing ? 'Passing' : '',
      rank: passing ? 80 : last ? 70 : (away < 0 ? 0 : 40) + (stops ? 10 : 0) - Math.abs(away) / 1e5,
    };
  });
}

/** Nobody has to stop in open mode, so there it is a station. */
export const noteOf = (last: boolean, open: boolean) => `${last ? 'Last' : 'Next'} ${open ? 'station' : 'stop'}`;

/** For those who cannot see the map */
export function describe({ destination, trip: { open } }: Drive, here: Station | null, next: Station | null): string {
  const then = next ? `${noteOf(next === destination, open)}: ${next.name}.` : '';
  return [here ? `At ${here.name}${here === destination ? `, the ${noteOf(true, open).toLowerCase()}` : ''}.` : '', then].filter(Boolean).join(' ') || 'No more stops.';
}
