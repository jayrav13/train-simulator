/** Made-up trips that end in every way the arrival screen has to deal with. No browser needed, and none of Node's modules, so that a page can load them too. */
import { callsOf, type Journey, type Pattern } from '../src/network';
import { REGIONS, regionOf } from '../src/regions';
import { SCORE } from '../src/sim/config';
import { stopPoints, timePoints, total, type Result, type Stop } from '../src/sim/score';
import { arrivalOf } from '../src/ui/arrival';
import { Career } from '../src/ui/career';

interface Case {
  journey: [region: string, from: string, to: string, pattern: Pattern];
  miles: number;
  /** Metres short of the mark or null if missed, seconds late, and points the ride lost on the way there */
  stops: [off: number | null, late: number, lost: number][];
  seconds: number;
  /** Seconds over the limit, automatic stops, kWh used and returned */
  drive: [number, number, number, number];
  /** Trips before it: days ago, points for time, ride and stop */
  past: [number, number, number, number][];
  /** The autopilot helped */
  helped?: boolean;
  /** The browser does not save */
  refuses?: boolean;
}

export const CASES: Record<string, Case> = {
  perfect: { journey: ['new-jersey', 'hamilton', 'metropark', 'express'], miles: 29.8, stops: [[0.4, -32, 0.3]], seconds: 1193, drive: [0, 0, 742, 61], past: [[40, 31, 22, 14], [33, 40, 24, 19], [25, 36, 25, 27], [18, 40, 27, 24], [4, 40, 28, 28]] },
  top: { journey: ['new-jersey', 'newark-penn', 'princeton-junction', 'express'], miles: 38.2, stops: [[-1.9, -14, 2.6]], seconds: 1702, drive: [0, 0, 1015, 72], past: [[46, 22, 19, 8], [38, 34, 21, 17], [29, 40, 20, 22], [26, 29, 25, 26], [20, 40, 24, 13], [12, 38, 26, 27], [9, 40, 25, 21], [2, 40, 26, 24]] },
  second: { journey: ['new-jersey', 'metropark', 'newark-penn', 'local'], miles: 14.5, stops: [[1.6, 4, 1.2], [-0.7, -12, 3.4], [4.2, 21, 0.8], [0.3, 35, 4.1], [-2.4, 8, 2], [6.1, -5, 3.5]], seconds: 1455, drive: [4, 0, 846, 97], past: [[43, 24, 20, 15], [36, 30, 22, 18], [31, 33, 25, 16], [24, 29, 24, 23], [19, 36, 26, 22], [11, 38, 27, 26], [8, 31, 25, 20], [3, 37, 26, 21]] },
  tie: { journey: ['bay-area', 'palo-alto', 'millbrae', 'express'], miles: 16.4, stops: [[2.2, 9, 2]], seconds: 936, drive: [0, 0, 281, 15], past: [[30, 28, 23, 12], [23, 40, 21, 18], [17, 40, 27, 24], [14, 35, 26, 22], [10, 40, 25, 18], [1, 33, 28, 9]] },
  first: { journey: ['maryland', 'new-carrollton', 'odenton', 'local'], miles: 13.4, stops: [[-3.4, 12, 6], [1.2, 30, 4.5], [-5.5, -4, 5]], seconds: 1044, drive: [0, 0, 791, 95], past: [] },
  poor: { journey: ['new-jersey', 'trenton', 'metropark', 'local'], miles: 33.4, stops: [[12.8, 48, 14], [7.5, 95, 9], [null, 0, 22], [-3.1, 70, 11], [15.2, 88, 16], [4.4, 64, 12]], seconds: 2184, drive: [41, 1, 1702, 118], past: [[34, 28, 21, 14], [27, 33, 22, 19], [21, 36, 24, 17], [15, 35, 25, 22], [13, 21, 18, 13], [7, 38, 25, 20], [5, 37, 27, 21]] },
  autopilot: { journey: ['new-jersey', 'newark-airport', 'new-york-penn', 'express'], miles: 12.4, stops: [[1.3, -59, 1.7]], seconds: 981, drive: [0, 0, 416, 35], helped: true, past: [[22, 30, 22, 16], [16, 37, 25, 21], [9, 40, 26, 24], [6, 40, 24, 19]] },
  long: {
    journey: ['bay-area', 'santa-clara', 'san-francisco', 'local'], miles: 44.2, seconds: 4612, drive: [12, 0, 2140, 262],
    stops: [[2.1, -9, 3], [0.6, -15, 5], [3.8, 6, 4], [-1.4, 14, 7], [0.9, 11, 2], [5.2, 25, 6], [-2.7, 31, 3], [1.1, 18, 8], [-10.6, 27, 5], [0.2, 22, 4], [4.4, 40, 9], [2.9, 52, 3], [-0.8, 47, 2], [7.3, 39, 6], [1.8, 28, 4], [-3.3, 35, 5], [0.5, 21, 3], [2.4, 12, 7], [-1.9, 3, 4], [1, -8, 5]],
    past: Array.from({ length: 33 }, (_, i) => [34 - i, 30 + ((i * 7) % 11), 20 + ((i * 5) % 9), 15 + ((i * 3) % 13)]),
  },
  refused: { journey: ['new-jersey', 'metuchen', 'metropark', 'express'], miles: 2.6, stops: [[-6.4, -21, 3.3]], seconds: 219, drive: [0, 0, 157, 20], refuses: true, past: [[0, 40, 24, 11], [0, 40, 28, 22]] },
};

const DAY = 86400e3;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

/** The case as the game would have it, with a Career of its own that has the trips before it and, if it counts, this one. */
export function play(name: string, now = Date.now()) {
  const { journey: [region, from, to, pattern], miles, stops, seconds, drive: [over, stopped, used, returned], past, helped, refuses } = CASES[name];
  const journey: Journey & { pattern: Pattern } = { region, from, to, pattern };
  const calls = callsOf(regionOf(region), journey);
  if (calls.length !== stops.length) throw new Error(`${name} needs ${calls.length} stops`);
  const store = new Map<string, string>();
  const career = new Career(REGIONS, () => ({
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => { if (refuses) throw new Error('full'); store.set(k, v); },
  }));
  const saved = (at: number, result: Result) => career.add({ ...journey, at: new Date(at).toISOString(), train: 't', rail: 'dry', rules: SCORE.rules, result });
  past.forEach(([ago, time, smooth, stop], i) => saved(now - ago * DAY - (past.length - i) * 1000, {
    time, smooth, stop, total: time + smooth + stop, seconds: 900, late: 0, off: 1, stops: calls.map((station) => ({ station, late: 0, off: 1 })),
  }));
  const made = stops.map(([off, late, lost], i): Stop => ({ station: calls[i], off, late, at: 60 * i, smooth: Math.round(Math.max(SCORE.smooth - lost, 0)), over: 0 }));
  const last = made[made.length - 1];
  const parts = {
    time: Math.round(mean(made.map((s) => (s.off === null ? 0 : timePoints(s.late))))),
    smooth: Math.round(Math.max(SCORE.smooth - mean(stops.map((s) => s[2])), 0)),
    stop: Math.round(mean(made.map((s) => (s.off === null ? 0 : stopPoints(s.off))))),
  };
  const result: Result = { ...parts, total: total(parts), seconds, late: last.late, off: last.off!, stops: made, drive: { over, stopped, used: used * 3.6e6, returned: returned * 3.6e6 } };
  const trip = { region: regionOf(region), journey, result, metres: miles * 1609.344, at: new Date(now).toISOString(), id: helped ? null : saved(now, result) };
  return { career, trip, read: () => arrivalOf(trip, career.look(), career.problem) };
}
