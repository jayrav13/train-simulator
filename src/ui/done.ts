import type { Arrival } from './arrival';
import { CROWD, lineOf, partsOf, pastOf } from './arrival-view';
import { make } from './make';
import { GRADES, mark } from './stop-marks';

/** Offers a run back at the end of the line, in open mode. */
export class TurnScreen {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#turn')!;
  private showing = false;

  constructor(back: () => void, menu: () => void) {
    this.dialog.addEventListener('close', () => {
      this.showing = false;
      if (this.dialog.returnValue === 'back') back();
      else if (this.dialog.returnValue === 'menu') menu();
    });
  }

  /** Stays true until the choice has been acted on. */
  get open() { return this.showing; }

  /** `at` is the last station and `other` the one at the far end. */
  show(at: string, other: string) {
    this.dialog.querySelector('[data-turn=note]')!.textContent = `The line is not modelled beyond ${at}, and its last signal stays red.`;
    this.dialog.querySelector('[data-turn=back]')!.textContent = `Run back to ${other}`;
    this.dialog.returnValue = '';
    this.showing = true;
    this.dialog.showModal();
    // Not a button, so that a driving key pressed late does not choose.
    this.dialog.querySelector('h1')!.focus();
  }
}

/** The screen shown when a trip is finished: the run as the line it ran over, with its score and those before. */
export class DoneScreen {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#done')!;
  private readonly title = this.dialog.querySelector<HTMLElement>('h1')!;
  private showing = false;
  private read: (() => Arrival) | null = null;

  /** `career` opens over this screen, which is still there when it closes. */
  constructor(retry: () => void, menu: () => void, career: () => void) {
    // Closing it any other way, such as with Escape, leaves the player driving on without a score.
    this.dialog.addEventListener('close', () => {
      this.showing = false;
      if (this.dialog.returnValue === 'retry') retry();
      else if (this.dialog.returnValue === 'menu') menu();
    });
    // Escape held down to leave Career closes Career only. On the window, as Safari gives a clicked button no focus and the key may then go to the page.
    addEventListener('keydown', (e) => { if (this.dialog.open && e.code === 'Escape' && e.repeat) e.preventDefault(); });
    this.dialog.querySelector('[data-done=career]')!.addEventListener('click', career);
  }

  /** Stays true until the choice has been acted on. */
  get open() { return this.showing; }

  /** `read` works out what to say, now and again when trips may have been imported. */
  show(read: () => Arrival) {
    this.read = read;
    this.draw(true);
    this.dialog.returnValue = '';
    this.showing = true;
    this.dialog.showModal();
    // Not a button, so that a driving key pressed late does not dismiss the score.
    this.title.focus();
  }

  /** Career has closed over it. */
  renew() { if (this.dialog.open) this.draw(false); }

  /** Make way for a trip picked in Career. */
  leave() { if (this.dialog.open) this.dialog.close(); }

  /** `fresh` is whether a 100 gets its moment. */
  private draw(fresh: boolean) {
    const a = this.read!();
    const part = (key: string) => this.dialog.querySelector<HTMLElement>(`[data-done=${key}]`)!;
    this.title.textContent = a.title;
    for (const key of ['about', 'rank', 'note', 'warning', 'tip', 'drive'] as const) part(key).textContent = a[key];
    part('warning').hidden = !a.warning;
    part('total').replaceChildren(make('b', String(a.total)), ...(a.full ? [mark(GRADES[0])] : []));
    part('total').setAttribute('aria-label', `${a.total} out of 100`);
    part('line').replaceChildren(...lineOf(a));
    part('parts').replaceChildren(...partsOf(a));
    part('past').replaceChildren(...pastOf(a));
    this.dialog.classList.toggle('full', a.full);
    this.dialog.classList.toggle('fresh', fresh);
    this.dialog.classList.toggle('crowd', a.places.length > CROWD);
    this.dialog.classList.toggle('rows', a.places.filter((p) => p.stop).length > 1);
    part('sheet').scrollTop = 0;
  }
}
