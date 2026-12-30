import { stationOf, type Journey } from '../network';
import { regionOf } from '../regions';
import { SCORE } from '../sim/config';
import type { Drive, Result, Stop } from '../sim/score';
import { duration, lateness, offMark } from './units';

/** How a stop went: against the timetable, and against the mark. */
export const stopNotes = ({ late, off }: Stop) => (off === null ? ['', 'Missed'] : [lateness(late), offMark(off)]);

const kWh = (joules: number) => `${Math.round(joules / 3.6e6)} kWh`;

/** Speeding, automatic stops and energy, in a few words each. */
export const driveNotes = ({ over, stopped, used, returned }: Drive) => [
  over < 1 ? 'No speeding' : `${duration(over)} over the track limit`,
  stopped === 0 ? 'No automatic stops' : stopped === 1 ? '1 automatic stop' : `${stopped} automatic stops`,
  `${kWh(used)} used, ${kWh(returned)} returned by braking`,
];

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

/** The screen shown when a trip is finished. */
export class DoneScreen {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#done')!;
  private readonly title = this.dialog.querySelector<HTMLElement>('h1')!;
  private showing = false;

  constructor(retry: () => void, menu: () => void) {
    // Closing it any other way, such as with Escape, leaves the player driving on without a score.
    this.dialog.addEventListener('close', () => {
      this.showing = false;
      if (this.dialog.returnValue === 'retry') retry();
      else if (this.dialog.returnValue === 'menu') menu();
    });
  }

  /** Stays true until the choice has been acted on. */
  get open() { return this.showing; }

  /** `best` is the top score before this trip; `saved` is false for trips that do not count. */
  show(line: Journey, r: Result, best: number | null, saved: boolean) {
    const set = (key: string, text: string) => { this.dialog.querySelector(`[data-done=${key}]`)!.textContent = text; };
    const nameOf = (id: string) => stationOf(regionOf(line.region), id)?.name ?? id;
    this.title.textContent = `Arrived at ${nameOf(line.to)}`;
    set('total', String(r.total));
    set('best', !saved ? 'Not saved: the autopilot drove part of this trip'
      : best === null ? 'Your first score on this line'
        : r.total > best ? `New top score, up from ${best}`
          : r.total === best ? 'Equals your top score' : `Your top score is ${best}`);
    set('timeNote', `${duration(r.seconds)}, ${lateness(r.late).toLowerCase()}`);
    set('smoothNote', r.smooth >= SCORE.smooth * 0.9 ? 'A gentle ride' : r.smooth >= SCORE.smooth * 0.6 ? 'Some rough moments' : 'A rough ride');
    const several = r.stops.length > 1;
    set('stopNote', several ? `Average of ${r.stops.length} stops` : offMark(r.off));
    const table = this.dialog.querySelector<HTMLTableElement>('[data-done=stops]')!;
    table.hidden = !several;
    table.replaceChildren();
    if (several) for (const s of r.stops) {
      const row = table.insertRow();
      for (const text of [nameOf(s.station), ...stopNotes(s)]) row.insertCell().textContent = text;
    }
    for (const part of ['time', 'smooth', 'stop'] as const) {
      set(part, `${r[part]} of ${SCORE[part]}`);
      this.dialog.querySelector<HTMLElement>(`[data-done=${part}Bar]`)!.style.width = `${(r[part] / SCORE[part]) * 100}%`;
    }
    set('drive', r.drive ? driveNotes(r.drive).join(' · ') : '');
    this.dialog.returnValue = '';
    this.showing = true;
    this.dialog.showModal();
    // Not a button, so that a driving key pressed late does not dismiss the score.
    this.title.focus();
  }
}
