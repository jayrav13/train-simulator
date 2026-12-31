import { SAFETY } from './config';
import type { Route, SignalSite } from './route';

export interface CabAspect {
  name: string;
  mph: number;
  /** Pulses per minute on the 100 Hz and 250 Hz carriers; 0 means none [sourced] */
  code: [number, number];
}

/** Cab signals used here, most restrictive first. Codes and speeds: Wikipedia, "Pulse code cab signaling". */
export const CAB = {
  restricting: { name: 'Restricting', mph: 20, code: [0, 0] },
  approach: { name: 'Approach', mph: 30, code: [75, 0] },
  approachLimited: { name: 'Approach Limited', mph: 45, code: [120, 0] },
  cab80: { name: 'Cab Speed 80', mph: 80, code: [120, 120] },
  clear: { name: 'Clear', mph: 125, code: [180, 0] },
} satisfies Record<string, CabAspect>;

/** By number of signals ahead that are not at stop. */
const BY_CLEAR_AHEAD: CabAspect[] = [CAB.approach, CAB.approachLimited, CAB.cab80, CAB.clear];

export type Lamp = 'red' | 'yellow' | 'yellow-green' | 'green';

/** What the driver needs to know about the signals ahead. */
export interface Outlook {
  /** Index of the next signal, and the signal itself if there is one */
  index: number;
  site: SignalSite | undefined;
  lamp: Lamp;
  cab: CabAspect;
  /** What holds the nearest signal at stop, if it is close enough to matter */
  cause: 'train' | 'held' | 'end' | null;
  /** How many signals after the next one that signal is */
  beyond: number;
}

export interface Occupant { front: number; rear: number }

/** Where a careful driver stops for a signal. The track ends at the buffers of a terminal, so there it is close to the stop point. */
export const shortOf = (site: SignalSite | undefined, length: number) => (site ? site.s - (site.s > length ? SAFETY.stopMargin + 9 : 40) : Infinity);

/** Automatic block signalling for one direction of the player's track. Block i starts at signal i. */
export class Signals {
  readonly sites: SignalSite[];
  /** Home signals the dispatcher is holding at stop */
  readonly held = new Set<string>();
  private readonly occupied: boolean[];
  private others: Occupant[] = [];

  constructor(private readonly route: Route) {
    this.sites = route.data.signals;
    this.occupied = this.sites.map(() => false);
  }

  /** Update track circuits. `others` excludes the player, whose own train only protects its rear. */
  update(others: Occupant[]) {
    this.others = others;
    for (let i = 0; i < this.sites.length; i++) {
      const from = this.sites[i].s;
      const to = this.sites[i + 1]?.s ?? this.route.length;
      this.occupied[i] = others.some((o) => o.front >= from && o.rear < to);
    }
  }

  atStop(i: number): boolean {
    const { kind, name } = this.sites[i];
    return kind === 'end' || this.occupied[i] || (kind === 'home' && this.held.has(name));
  }

  /** Signals from i onwards showing something better than stop, up to 3. */
  private clearFrom(i: number): number {
    let n = 0;
    while (n < 3 && i + n < this.sites.length && !this.atStop(i + n)) n++;
    return n;
  }

  /** Index of the first signal ahead of a point, or sites.length. */
  nextIndex(s: number): number {
    const i = this.sites.findIndex((x) => x.s > s);
    return i < 0 ? this.sites.length : i;
  }

  cab(front: number): CabAspect {
    const next = this.nextIndex(front);
    const end = this.sites[next]?.s ?? Infinity;
    // Another train in the same block: no code reaches us.
    if (this.others.some((o) => o.rear > front && o.rear < end)) return CAB.restricting;
    return BY_CLEAR_AHEAD[this.clearFrom(next)];
  }

  lamp(i: number): Lamp {
    if (this.atStop(i)) return 'red';
    return (['yellow', 'yellow-green', 'green', 'green'] as const)[this.clearFrom(i + 1)];
  }

  outlook(front: number): Outlook {
    const index = this.nextIndex(front);
    const site = this.sites[index];
    const cab = this.cab(front);
    const beyond = this.clearFrom(index);
    const red = beyond < 3 ? this.sites[index + beyond] : undefined;
    let cause: Outlook['cause'] = null;
    if (cab === CAB.restricting || (red && this.occupied[index + beyond])) cause = 'train';
    else if (red) cause = red.kind === 'end' ? 'end' : 'held';
    return { index, site, lamp: site ? this.lamp(index) : 'red', cab, cause, beyond };
  }

  /** Nearest signal ahead that is at stop, optionally only those with an absolute stop. */
  nextStop(front: number, absolute = false): SignalSite | undefined {
    for (let i = this.nextIndex(front); i < this.sites.length; i++) {
      if (this.atStop(i) && !(absolute && this.sites[i].kind === 'block')) return this.sites[i];
    }
    return undefined;
  }
}
