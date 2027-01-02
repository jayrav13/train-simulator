import { findRegion } from '../address';
import { callsOf, stationOf, tidy, type Journey, type Network, type Pattern } from '../network';
import { SCORE } from '../sim/config';
import type { Result } from '../sim/score';

/** One finished trip, as saved. */
export interface Run extends Journey {
  pattern: Pattern;
  id: string;
  /** When it finished, ISO 8601 */
  at: string;
  train: string;
  rail: string;
  /** Version of the scoring rules, `SCORE.rules` */
  rules: number;
  result: Result;
}

const KEY = 'train-simulator.career.v2';
/** The first format: a bare list, with station names. It is read once and left as it was. */
const OLD_KEY = 'train-simulator.career.v1';
const VERSION = 2;
interface File { version: number; runs: unknown[] }

/**
 * What an import takes. A browser's storage holds some 5 million characters: at most 17,500 of the shortest trips, or
 * 7.4 MB as an exported file. The longest trip has 3,500 characters. So a player's own export always fits.
 */
export const IMPORT = { bytes: 16e6, trips: 20_000, length: 8_000 };
/** No trip takes longer, s: a year on its own clock, so half a year with the page open at twice the speed */
const LONGEST = 365 * 86400;
/** How far ahead of this clock another one may be, ms */
const AHEAD = 86400e3;
/** Whether a trip can have finished by now. A saved one from the future stays and is listed, but not as one of the latest. */
export const isPast = (run: Pick<Run, 'at'>) => Date.parse(run.at) <= Date.now() + AHEAD;
/** What it adds to the time driven, s */
export const secondsOf = ({ result: { seconds } }: Pick<Run, 'result'>) => (seconds >= 0 && seconds <= LONGEST ? seconds : 0);

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const NUMBERS = ['total', 'time', 'smooth', 'stop', 'seconds', 'late', 'off'];
const hasResult = (r: Record<string, unknown>) => NUMBERS.every((k) => Number.isFinite(r[k]));
const isStop = (s: unknown) => isObject(s) && typeof s.station === 'string' && Number.isFinite(s.late) && (s.off === null || Number.isFinite(s.off))
  && ['at', 'smooth', 'over'].every((k) => s[k] === undefined || Number.isFinite(s[k]));
/** Missing for the earliest trips */
const isDrive = (d: unknown) => d === undefined || (isObject(d) && ['over', 'stopped', 'used', 'returned'].every((k) => Number.isFinite(d[k])));
const isRun = (x: unknown): x is Run => isObject(x)
  && ['id', 'region', 'from', 'to'].every((k) => typeof x[k] === 'string') && (x.pattern === 'local' || x.pattern === 'express')
  && Number.isFinite(x.rules) && !Number.isNaN(Date.parse(String(x.at)))
  && isObject(x.result) && hasResult(x.result) && Array.isArray(x.result.stops) && x.result.stops.every(isStop) && isDrive(x.result.drive);
/** Points are out of 100, whatever the rules. */
const inRange = ({ result: r }: Run) => [r.total, r.time, r.smooth, r.stop, ...r.stops.map((s) => s.smooth ?? 0)].every((v) => v >= 0 && v <= 100) && r.seconds >= 0 && r.seconds <= LONGEST;
/** Stricter than for what is saved already, as a file can come from anywhere. */
const canImport = (x: unknown): x is Run => isRun(x) && typeof x.at === 'string' && isPast(x) && inRange(x) && JSON.stringify(x).length <= IMPORT.length;
const isFile = (x: unknown): x is File => isObject(x) && Number.isInteger(x.version) && Array.isArray(x.runs);
const idOf = (x: unknown) => (isObject(x) && typeof x.id === 'string' ? x.id : null);

/** Runs saved in the first format. None of them stopped on the way. */
export function convert(old: unknown, regions: Network[]): Run[] {
  if (!Array.isArray(old)) return [];
  return old.flatMap((r: unknown, i): Run[] => {
    if (!isObject(r) || !hasResult(r) || Number.isNaN(Date.parse(String(r.at)))) return [];
    const find = (n: Network, name: unknown) => n.stations.find((s) => s.name === name)?.id;
    const n = regions.find((x) => find(x, r.from) && find(x, r.to));
    if (!n) return [];
    const [from, to] = [find(n, r.from)!, find(n, r.to)!];
    const [total, time, smooth, stop, seconds, late, off] = NUMBERS.map((k) => r[k] as number);
    return [{
      // The same id each time, so that importing a file made elsewhere does not double them.
      id: `v1-${Date.parse(String(r.at)).toString(36)}-${i}`, at: String(r.at),
      region: n.id, from, to, pattern: 'express', train: 'acs-64-amfleet', rail: 'unknown', rules: 1,
      result: { total, time, smooth, stop, seconds, late, off, stops: [{ station: to, late, off }] },
    }];
  });
}

const keyOf = (j: Journey) => [j.region, j.from, j.to, j.pattern].join();

/** Every trip as read at one moment, for a page that asks about many journeys. Reading them anew for each takes far too long. */
export class Look {
  private readonly lines = new Map<string, Run[]>();

  constructor(readonly runs: readonly Run[], private readonly regions: Network[]) {
    for (const r of runs) {
      const line = this.lines.get(keyOf(r));
      if (line) line.push(r); else this.lines.set(keyOf(r), [r]);
    }
  }

  on(journey: Journey): readonly Run[] { return this.lines.get(keyOf(journey)) ?? []; }

  /** Whether a run can hold the top score: driven under the present rules, and with the stops such a trip has now. */
  counts(run: Run): boolean {
    if (run.rules !== SCORE.rules) return false;
    const n = findRegion(this.regions, run.region);
    return !!n && callsOf(n, run).join() === run.result.stops.map((s) => s.station).join();
  }

  /** Top score on a line, or null if there is none. */
  best(journey: Journey): number | null {
    return this.on(journey).reduce((top: number | null, r) => (this.counts(r) ? Math.max(top ?? 0, r.result.total) : top), null);
  }
}

export interface Imported { added: number; known: number; unreadable: number }

/** Every finished trip, kept in the browser's local storage. */
export class Career {
  /** Why trips are kept only until the page closes, if they are */
  problem: 'refused' | 'newer' | null = null;
  /** Everything found, including what this version cannot show, so that nothing is lost on saving */
  private kept: unknown[] = [];

  constructor(private readonly regions: Network[], private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    try {
      if (this.storage().getItem(KEY) !== null) return;
      const old = this.storage().getItem(OLD_KEY);
      if (old !== null) this.write(convert(JSON.parse(old), regions));
    } catch { /* Nothing to bring along */ }
  }

  /** Read afresh each time, as another tab may have added some. */
  private read(): unknown[] {
    if (this.problem) return this.kept;
    let text: string | null;
    try { text = this.storage().getItem(KEY); } catch { return this.kept; }
    if (text === null) return [];
    try {
      const file: unknown = JSON.parse(text);
      if (!isFile(file)) return [];
      // Saved by a later version of the game: show what can be shown, and do not overwrite it.
      if (file.version > VERSION) { this.problem = 'newer'; this.kept = file.runs; }
      return file.runs;
    } catch {
      return [];
    }
  }

  private write(runs: unknown[]) {
    this.kept = runs;
    if (this.problem) return;
    try {
      this.storage().setItem(KEY, JSON.stringify({ version: VERSION, runs } satisfies File));
    } catch {
      this.problem = 'refused';
    }
  }

  /**
   * By when they finished, oldest first, without any whose stations are unknown here. Those of a region that has
   * become part of another are listed there. What is saved stays as it was driven or imported: only the reading adapts.
   */
  get runs(): Run[] {
    return this.read().filter(isRun).flatMap((r) => {
      const n = findRegion(this.regions, r.region);
      if (!n || !stationOf(n, r.from) || !stationOf(n, r.to)) return [];
      const journey = tidy(n, r);
      return [{ when: Date.parse(r.at), run: { ...r, ...journey, pattern: journey.pattern as Pattern } }];
    }).sort((a, b) => a.when - b.when).map(({ run }) => run);
  }

  /** Whether nothing at all is saved, not even what cannot be shown here */
  get empty() { return !this.read().length; }

  look() { return new Look(this.runs, this.regions); }

  /** Returns its id. */
  add(run: Omit<Run, 'id'>): string {
    const id = `${Date.parse(run.at).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    this.write([...this.read(), { id, ...run }]);
    return id;
  }

  /** Everything saved, as the text of a file. */
  export(): string { return `${JSON.stringify({ version: VERSION, runs: this.read() } satisfies File, null, 1)}\n`; }

  /** Add the trips of an exported file that are not here yet, all or none. Throws with a message for the player if that cannot be. */
  import(text: string): Imported {
    let file: unknown;
    try { file = JSON.parse(text); } catch { throw new Error('That file does not hold exported scores'); }
    if (!isFile(file)) throw new Error('That file does not hold exported scores');
    if (file.version > VERSION) throw new Error('That file comes from a newer version of the simulator. Reload the page and try again');
    if (file.runs.length > IMPORT.trips) throw new Error(`That file holds more than ${IMPORT.trips.toLocaleString('en')} trips, so none were added`);
    const have = this.read();
    const ids = new Set(have.map(idOf));
    const readable = file.runs.filter(canImport);
    const fresh = readable.filter((r) => !ids.has(r.id) && ids.add(r.id));
    const { problem } = this;
    if (fresh.length) this.write([...have, ...fresh]);
    if (this.problem !== problem) {
      // A refused text leaves the one before in place. Trips driven later may still fit.
      [this.kept, this.problem] = [have, problem];
      throw new Error('This browser has no room for the trips in that file, so none were added');
    }
    return { added: fresh.length, known: readable.length - fresh.length, unreadable: file.runs.length - readable.length };
  }
}
