import { SCORE } from '../sim/config';
import type { Result } from '../sim/score';
import type { Choice } from './trip-chooser';
import { duration, lateness, offMark } from './units';

/** The screen shown when a trip is finished. */
export class DoneScreen {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#done')!;
  private readonly title = this.dialog.querySelector<HTMLElement>('h1')!;
  private showing = false;

  constructor(retry: () => void, next: () => void) {
    // Closing it any other way, such as with Escape, continues.
    this.dialog.addEventListener('close', () => {
      this.showing = false;
      if (this.dialog.returnValue === 'retry') retry();
      else next();
    });
  }

  /** Stays true until the choice has been acted on. */
  get open() { return this.showing; }

  /** `best` is the top score before this trip; `saved` is false for trips that do not count. */
  show(line: Choice, r: Result, best: number | null, saved: boolean) {
    const set = (key: string, text: string) => { this.dialog.querySelector(`[data-done=${key}]`)!.textContent = text; };
    this.title.textContent = `Arrived at ${line.to}`;
    set('total', String(r.total));
    set('best', !saved ? 'Not saved: the scripted driver drove part of this trip'
      : best === null ? 'Your first score on this line'
        : r.total > best ? `New top score, up from ${best}`
          : r.total === best ? 'Equals your top score' : `Your top score is ${best}`);
    set('timeNote', `${duration(r.seconds)}, ${lateness(r.late).toLowerCase()}`);
    set('smoothNote', r.smooth >= SCORE.smooth * 0.9 ? 'A gentle ride' : r.smooth >= SCORE.smooth * 0.6 ? 'Some rough moments' : 'A rough ride');
    set('stopNote', offMark(r.off));
    for (const part of ['time', 'smooth', 'stop'] as const) {
      set(part, `${r[part]} of ${SCORE[part]}`);
      this.dialog.querySelector<HTMLElement>(`[data-done=${part}Bar]`)!.style.width = `${(r[part] / SCORE[part]) * 100}%`;
    }
    this.dialog.returnValue = '';
    this.showing = true;
    this.dialog.showModal();
    // Not a button, so that a driving key pressed late does not dismiss the score.
    this.title.focus();
  }
}
