import { Outdated } from '../files';

/** What a part gives when it can only go on in a later frame, as it waits for the graphics card */
export const WAIT = 'wait';

/** A part of the world that is there only while the camera is near. */
export interface Part {
  /** From the camera, given in scene coordinates, m */
  distance(x: number, z: number): number;
  /** It is there when nearer than this, m */
  reach: number;
  /** Fetch what it is made from, if that is not here yet */
  load?(): Promise<void>;
  /** Put it in the world, pausing often */
  make(): Generator<void | typeof WAIT>;
  /** Take it away again, also when only partly made */
  leave(): void;
}

/** Parts stay until they are this much beyond their reach, so that small movements do not reload them, m. */
const KEEP = 600;
export const AT_ONCE = 6;
/** Wait before asking again for something that failed to arrive, ms */
const RETRY = 3000;
/** What this page seems too old for may only be a publish that is not there everywhere yet: it is final after so many tries. After that, ask this seldom, ms */
const [FINAL, RETRY_OUTDATED] = [3, 60_000];

interface Entry {
  part: Part;
  state: 'away' | 'loading' | 'loaded' | 'making' | 'here';
  work: Generator<void | typeof WAIT> | null;
  distance: number;
  retryAt: number;
  /** How often in a row this page was too old for it */
  outdated: number;
}

/** Decides which parts to load, make and take away as the camera moves. */
export class Sections {
  private readonly entries: Entry[];
  /** How many downloads in a row did not arrive, and why the last did not */
  failures = 0;
  error: unknown;
  private busy = 0;
  private closed = false;

  constructor(parts: Part[], private readonly now = () => performance.now()) {
    this.entries = parts.map((part) => ({ part, state: 'away', work: null, distance: Infinity, retryAt: 0, outdated: 0 }));
  }

  /** Take away what is far, and start loading what is near, nearest first. */
  plan(x: number, z: number) {
    const wanted: Entry[] = [];
    for (const e of this.entries) {
      e.distance = e.part.distance(x, z);
      if (e.state !== 'away' && e.state !== 'loading' && e.distance > e.part.reach + KEEP) this.leave(e);
      if (e.state === 'away' && e.distance < e.part.reach && this.now() >= e.retryAt) wanted.push(e);
    }
    wanted.sort((a, b) => a.distance - b.distance);
    for (const e of wanted) {
      if (!e.part.load) e.state = 'loaded';
      else if (this.busy < AT_ONCE) void this.load(e);
    }
  }

  /** Make parts, nearest first, for about `ms`. */
  work(ms: number) {
    const end = this.now() + ms;
    do {
      const e = this.next();
      if (!e) return;
      e.work ??= e.part.make();
      e.state = 'making';
      const { done, value } = e.work.next();
      if (done) {
        e.state = 'here';
        e.work = null;
      } else if (value === WAIT) return;
    } while (this.now() < end);
  }

  /** Finish what was begun before starting on another. */
  private next() {
    let best: Entry | null = null;
    for (const e of this.entries) {
      if (e.state === 'making') return e;
      if (e.state === 'loaded' && (!best || e.distance < best.distance)) best = e;
    }
    return best;
  }

  /** Share of what belongs within a distance of a place that is there, 0 to 1. */
  share(x: number, z: number, within = Infinity) {
    let [all, here] = [0, 0];
    for (const e of this.entries) {
      if (e.part.distance(x, z) >= Math.min(e.part.reach, within)) continue;
      all++;
      if (e.state === 'here') here++;
    }
    return all ? here / all : 1;
  }

  /** Whether something within a distance of a place cannot come any more, as this page is too old for it */
  outdated(x: number, z: number, within = Infinity) {
    return this.entries.some((e) => e.outdated >= FINAL && e.part.distance(x, z) < Math.min(e.part.reach, within));
  }

  /** Forget what failed before, as when a trip begins. */
  renew() {
    this.failures = 0;
    for (const e of this.entries) if (e.state === 'away') [e.outdated, e.retryAt] = [0, 0];
  }

  /** Take everything away for good. */
  close() {
    this.closed = true;
    for (const e of this.entries) if (e.state !== 'away') this.leave(e);
  }

  private leave(e: Entry) {
    e.work = null;
    e.state = 'away';
    e.part.leave();
  }

  private async load(e: Entry) {
    e.state = 'loading';
    this.busy++;
    try {
      await e.part.load!();
      this.failures = 0;
      e.outdated = 0;
      if (!this.closed) e.state = 'loaded';
    } catch (error) {
      e.state = 'away';
      e.outdated = error instanceof Outdated ? e.outdated + 1 : 0;
      e.retryAt = this.now() + (e.outdated >= FINAL ? RETRY_OUTDATED : RETRY);
      this.failures++;
      this.error = error;
      if (!this.closed) console.warn('Part of the world did not load; trying again', error);
    } finally {
      this.busy--;
    }
  }
}
