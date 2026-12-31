/** How the player has stopped at each station of a region, from every saved trip that called there. */
import type { Network } from '../network';
import { SCORE } from '../sim/config';
import type { Stop } from '../sim/score';
import type { Run } from './career';

/** One call at a station, as saved. Nothing is worked out or filled in. */
export interface Visit {
  /** The trip it was part of; `run.at` is when that finished, and dates the call */
  run: Run;
  /** If `off` is null the train ran past, and `late` then says nothing. Older trips lack `at`, `smooth` and `over` */
  stop: Stop;
}

/** The calls at one station from one direction. */
export interface Arrivals {
  /** Oldest first, including those missed. The last five are `visits.slice(-5)` */
  visits: Visit[];
  /**
   * The closest to the mark under the present scoring rules, the earliest of equals; null if there is none.
   * Stop points depend on that distance only, but are saved only as a trip's average.
   */
  best: Visit | null;
}

export interface StationResult {
  station: string;
  /** Arrivals running north, and south */
  north: Arrivals;
  south: Arrivals;
}

/** Every station of a region, from south to north, whether or not it was ever called at. */
export function stationResults(runs: readonly Run[], region: Network): StationResult[] {
  const line = region.lines[0].stops;
  const results = line.map((station): StationResult => ({
    station, north: { visits: [], best: null }, south: { visits: [], best: null },
  }));
  const ids = [region.id, ...region.formerly];
  // Imported trips are saved after those already here, however old they are.
  for (const run of [...runs].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const [from, to] = [line.indexOf(run.from), line.indexOf(run.to)];
    // Without both ends on the line, there is no telling which way it went.
    if (!ids.includes(run.region) || from < 0 || to < 0) continue;
    const called = new Set<number>();
    for (const stop of run.result.stops) {
      const i = line.indexOf(stop.station);
      // Only a file made by hand has a stop outside its trip, or two at one station.
      if ((to > from ? i <= from || i > to : i >= from || i < to) || called.has(i)) continue;
      called.add(i);
      const at = results[i];
      const arrivals = at[to > from ? 'north' : 'south'];
      const visit = { run, stop };
      arrivals.visits.push(visit);
      const best = arrivals.best?.stop.off ?? Infinity;
      if (run.rules === SCORE.rules && stop.off !== null && Math.abs(stop.off) < Math.abs(best)) arrivals.best = visit;
    }
  }
  return results;
}
