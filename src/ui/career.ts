import type { Result } from '../sim/score';
import type { Choice } from './trip-chooser';

/** One finished trip, as saved. */
export interface Run extends Choice, Result {
  /** When it finished, ISO 8601 */
  at: string;
}

const KEY = 'train-simulator.career.v1';
const NUMBERS = ['total', 'time', 'smooth', 'stop', 'seconds', 'late', 'off'] as const;

const isRun = (x: unknown): x is Run => {
  if (typeof x !== 'object' || x === null) return false;
  const r = x as Record<string, unknown>;
  return ['from', 'to'].every((k) => typeof r[k] === 'string') && !Number.isNaN(Date.parse(String(r.at)))
    && NUMBERS.every((k) => Number.isFinite(r[k]));
};

/** Every finished trip, kept in the browser's local storage. */
export class Career {
  /** False once saving has failed; trips are then kept only until the page closes */
  saved = true;
  private kept: Run[] = [];

  constructor(private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {}

  /** Oldest first. Read afresh each time, as another tab may have added some. */
  get runs(): Run[] {
    if (!this.saved) return this.kept;
    try {
      const list: unknown = JSON.parse(this.storage().getItem(KEY) ?? '[]');
      return Array.isArray(list) ? list.filter(isRun) : [];
    } catch {
      return [];
    }
  }

  on({ from, to }: Choice): Run[] { return this.runs.filter((r) => r.from === from && r.to === to); }

  /** Top score on a line, or null if it has not been driven. */
  best(line: Choice): number | null {
    const runs = this.on(line);
    return runs.length ? Math.max(...runs.map((r) => r.total)) : null;
  }

  add(run: Run) {
    const runs = [...this.runs, run];
    this.kept = runs;
    try {
      this.storage().setItem(KEY, JSON.stringify(runs));
    } catch {
      this.saved = false;
    }
  }
}
