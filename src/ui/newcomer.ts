import type { Journey, Network } from '../network';
import type { Career } from './career';
import { firstTrip } from './trip-chooser';

const KEY = 'train-simulator.chosen';

/** Tells somebody who has never driven from everybody else, by the trips saved and by whether they once picked a trip of their own. */
export class Newcomer {
  private chosen = false;

  constructor(private readonly career: Pick<Career, 'empty'>, private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    try { this.chosen = this.storage().getItem(KEY) !== null; } catch { /* Not remembered then */ }
  }

  /** Looked at afresh, as scores may have been imported. */
  get here() { return !this.chosen && this.career.empty; }

  /** A trip begins that was picked in a menu. Who only takes the one offered to newcomers, and does not finish it, is offered it again. */
  starts(n: Network, { from, to, pattern }: Journey) {
    const first = firstTrip(n);
    if (this.chosen || (from === first.from && to === first.to && pattern === first.pattern)) return;
    this.chosen = true;
    try { this.storage().setItem(KEY, '1'); } catch { /* Not remembered then */ }
  }
}
