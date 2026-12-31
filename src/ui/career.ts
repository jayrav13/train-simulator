import { findRegion } from '../address';
import { callsOf, same, stationOf, tidy, type Journey, type Network, type Pattern } from '../network';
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

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const NUMBERS = ['total', 'time', 'smooth', 'stop', 'seconds', 'late', 'off'];
const hasResult = (r: Record<string, unknown>) => NUMBERS.every((k) => Number.isFinite(r[k]));
const isStop = (s: unknown) => isObject(s) && typeof s.station === 'string' && Number.isFinite(s.late) && (s.off === null || Number.isFinite(s.off))
  && ['at', 'smooth', 'over'].every((k) => s[k] === undefined || Number.isFinite(s[k]));
const isRun = (x: unknown): x is Run => isObject(x)
  && ['id', 'region', 'from', 'to'].every((k) => typeof x[k] === 'string') && (x.pattern === 'local' || x.pattern === 'express')
  && Number.isFinite(x.rules) && !Number.isNaN(Date.parse(String(x.at)))
  && isObject(x.result) && hasResult(x.result) && Array.isArray(x.result.stops) && x.result.stops.every(isStop);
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
      return n && stationOf(n, r.from) && stationOf(n, r.to) ? [{ ...r, ...tidy(n, r), pattern: tidy(n, r).pattern as Pattern }] : [];
    }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }

  on(journey: Journey): Run[] { return this.runs.filter((r) => same(r, journey)); }

  /** Whether a run can hold the top score: driven under the present rules, and for a local, with the stops it has now. */
  counts(run: Run): boolean {
    if (run.rules !== SCORE.rules) return false;
    if (run.pattern !== 'local') return true;
    const n = findRegion(this.regions, run.region);
    return !!n && callsOf(n, run).join() === run.result.stops.map((s) => s.station).join();
  }

  /** Top score on a line, or null if there is none. */
  best(journey: Journey): number | null {
    const scores = this.on(journey).filter((r) => this.counts(r)).map((r) => r.result.total);
    return scores.length ? Math.max(...scores) : null;
  }

  add(run: Omit<Run, 'id'>) {
    const id = `${Date.parse(run.at).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    this.write([...this.read(), { id, ...run }]);
  }

  /** Everything saved, as the text of a file. */
  export(): string { return `${JSON.stringify({ version: VERSION, runs: this.read() } satisfies File, null, 1)}\n`; }

  /** Add the trips of an exported file that are not here yet. Throws with a message for the player if it is no such file. */
  import(text: string): Imported {
    let file: unknown;
    try { file = JSON.parse(text); } catch { throw new Error('That file does not hold exported scores'); }
    if (!isFile(file)) throw new Error('That file does not hold exported scores');
    if (file.version > VERSION) throw new Error('That file comes from a newer version of the simulator. Reload the page and try again');
    const have = this.read();
    const ids = new Set(have.map(idOf));
    const readable = file.runs.filter(isRun);
    const fresh = readable.filter((r) => !ids.has(r.id) && ids.add(r.id));
    if (fresh.length) this.write([...have, ...fresh]);
    return { added: fresh.length, known: readable.length - fresh.length, unreadable: file.runs.length - readable.length };
  }
}
