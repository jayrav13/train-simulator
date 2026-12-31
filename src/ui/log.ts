/** A log of what the screen said and what the player did, to share when asking for help. Off until switched on in the menu. */
import type { Simulation } from '../sim/simulation';
import { MPH } from '../sim/units';

const KEY = 'train-simulator.log.v1';
const ON = 'train-simulator.log.on';
/** The oldest lines go first, to leave room for saved trips */
const LINES = 3000;
/** Older parts go when the page opens, days */
export const LOG_DAYS = 30;
/** How often it is written to storage, and how often it says where the train is when nothing else happens, s */
const [FLUSH, BEAT] = [2, 10];
/** At most this many faults are kept while it is off */
const FAULTS = 50;
/** A frame this long is noticed as a stutter, s */
const SLOW = 0.25;

/** What the screen says now: each part by name, empty if it says nothing. */
export type Shown = Record<string, string>;

/** Percentages and distances change all the time within one message; a new speed is a new message. */
const same = (text: string) => text.replace(/\d+(\.\d+)?(%| mi?\b)/g, '#');

/** Without the parts that are too old. A part runs from one line with a date to the next. */
function recent(lines: string[], now: number) {
  const dated = lines.map((l) => (l.startsWith('== ') ? Date.parse(/\d{4}-\d\d-\d\dT[\d:.]+Z/.exec(l)?.[0] ?? '') : NaN));
  // What comes before the first date is at least as old as that.
  let old = dated.find((d) => !Number.isNaN(d))! < now - LOG_DAYS * 86400e3;
  return lines.filter((_, i) => {
    if (!Number.isNaN(dated[i])) old = dated[i] < now - LOG_DAYS * 86400e3;
    return !old;
  });
}

const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

export class Log {
  private lines: string[] = [];
  private enabled = false;
  private sim: Simulation | null = null;
  /** What is on the screen, and since when on the trip's clock */
  private up = new Map<string, { text: string; since: number }>();
  /** Faults from while it was off, for when it is switched on */
  private faults: string[] = [];
  /** How often each fault came in this trip */
  private readonly times = new Map<string, number>();
  private flushed = 0;
  private beat = 0;
  /** The browser refused to store it, so it lasts only until the page closes */
  refused = false;

  /** `about` describes the build and the browser, for the first line of each part. */
  constructor(
    private readonly about: () => string,
    private readonly storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = () => localStorage,
    private readonly now: () => number = Date.now,
  ) {
    try {
      const kept = (this.storage().getItem(KEY) ?? '').split('\n').filter(Boolean);
      this.lines = recent(kept, this.now());
      if (this.lines.length < kept.length) this.flush();
      this.enabled = this.storage().getItem(ON) !== null;
    } catch { /* Nothing kept from before */ }
    if (this.enabled) this.add(`== Page opened ${this.date()}. ${this.about()}`);
  }

  get on() { return this.enabled; }
  get size() { return this.lines.length; }
  /** All of it, as text to share */
  get text() { return this.lines.length ? `${this.lines.join('\n')}\n` : ''; }

  toggle() {
    this.enabled = !this.enabled;
    this.up.clear();
    this.add(this.enabled ? `== Log on ${this.date()}. ${this.about()}` : '== Log off');
    if (this.enabled && this.sim) this.describe(this.sim);
    if (this.enabled) for (const f of this.faults.splice(0)) this.add(`before | ${f}`);
    try {
      if (this.enabled) this.storage().setItem(ON, '1');
      else this.storage().removeItem(ON);
    } catch { this.refused = true; }
    this.flush();
  }

  clear() {
    this.lines = [];
    this.flush();
  }

  private date() { return new Date(this.now()).toISOString(); }

  private add(line: string) {
    this.lines.push(line.replace(/\s*\n\s*/g, ' '));
    if (this.lines.length > LINES) this.lines.splice(0, this.lines.length - LINES);
  }

  flush() {
    try {
      if (this.lines.length) this.storage().setItem(KEY, this.text);
      else this.storage().removeItem(KEY);
      this.refused = false;
    } catch { this.refused = true; }
  }

  /** A new trip has begun. */
  begin(sim: Simulation) {
    this.sim = sim;
    this.up.clear();
    this.beat = this.flushed = 0;
    this.times.clear();
    if (this.enabled) this.describe(sim);
  }

  private describe({ route, trip, origin, destination }: Simulation) {
    this.add(`== Trip ${this.date()}: ${origin.name} to ${destination.name}, ${trip.open ? 'open' : `${trip.calls.length} stops`}, track ${route.data.track}`);
    this.add('   clock | to go | speed | limits, track and signal | power, brake, loco brake | what happened');
  }

  /** Something that happened, with where the train was. */
  note(what: string) {
    if (this.enabled) this.add(this.line(what));
  }

  /**
   * Something that went wrong: kept while the log is off, as people switch it on after they see it. As it may come
   * in every frame, only the first time in a trip is told, then the 10th, the 100th and so on. Says whether this one was.
   */
  fault(what: string): boolean {
    const n = (this.times.get(what) ?? 0) + 1;
    this.times.set(what, n);
    if (!/^10*$/.test(String(n))) return false;
    const text = n > 1 ? `${what} (${n} times)` : what;
    if (this.enabled) this.note(text);
    else if (this.faults.length < FAULTS) this.faults.push(this.line(text));
    return true;
  }

  private line(what: string) {
    if (!this.sim) return `   ${what}`;
    const { train, safety, time, next } = this.sim;
    const { controls: c } = train;
    const percent = (x: number) => `${Math.round(x * 100)}`;
    const brake = c.emergency ? 'EMG' : train.penalty ? 'PEN' : percent(c.brake);
    return [
      clock(time), `${((next.mark - train.front) / 1609.344).toFixed(2)} mi`, `${(train.speed / MPH).toFixed(1)} mph`,
      `T${train.route.limitOver(train.rear, train.front)} S${safety.cab.mph}`, `P${percent(c.throttle)} B${brake} L${percent(c.independent)}`, what,
    ].join(' | ');
  }

  /** Look at the screen once per frame. `real` is how long the last frame took, s. */
  watch(shown: Shown, real: number) {
    if (!this.enabled || !this.sim) return;
    const { time } = this.sim;
    if (real > SLOW) this.note(`stutter: a frame took ${real.toFixed(2)} s`);
    for (const [part, text] of Object.entries(shown)) {
      const was = this.up.get(part);
      if (same(was?.text ?? '') === same(text)) continue;
      const lasted = was ? ` (after ${(time - was.since).toFixed(1)} s)` : '';
      if (text) {
        this.note(`${part}: ${text}${was ? `${lasted.slice(0, -1)} of: ${was.text})` : ''}`);
        this.up.set(part, { text, since: time });
      } else {
        this.note(`${part} gone${lasted}`);
        this.up.delete(part);
      }
      this.beat = time;
    }
    if (time - this.beat >= BEAT) {
      this.beat = time;
      this.note('.');
    }
    if (time - this.flushed >= FLUSH) {
      this.flushed = time;
      this.flush();
    }
  }
}
