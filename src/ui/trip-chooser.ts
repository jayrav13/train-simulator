import type { Direction } from '../route-file';
import { distance } from './units';

export interface Choice { from: string; to: string }
/** What to say about a possible trip */
export interface Summary { direction: Direction; track: string; metres: number }

/**
 * The next trip to offer after arriving: onwards if there is a station further on, otherwise
 * back to where the train came from.
 */
export function nextTrip(names: string[], { from, to }: Choice): Choice {
  const [a, b] = [names.indexOf(from), names.indexOf(to)];
  return { from: to, to: names[b + Math.sign(b - a)] ?? from };
}

/** Changing one end to the station at the other end swaps them, so the two always differ. */
export function choose(now: Choice, end: keyof Choice, name: string): Choice {
  const other = end === 'from' ? 'to' : 'from';
  const next = { ...now, [end]: name };
  if (now[other] === name) next[other] = now[end];
  return next;
}

/** The screen for picking where to start and where to go. */
export class TripChooser {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#trips')!;
  private readonly title = this.dialog.querySelector<HTMLElement>('h1')!;
  private readonly note = this.dialog.querySelector<HTMLElement>('[data-trips=note]')!;
  private readonly about = this.dialog.querySelector<HTMLElement>('[data-trips=about]')!;
  private readonly back = this.dialog.querySelector<HTMLButtonElement>('[data-trips=back]')!;
  private choice: Choice;
  /** There is no run to go back to at launch */
  private canClose = false;

  constructor(private readonly names: string[], private readonly summary: (c: Choice) => Summary, start: (c: Choice) => void) {
    this.choice = { from: names[0], to: names[names.length - 1] };
    for (const end of ['from', 'to'] as const) {
      const list = this.dialog.querySelector(`[data-trips=${end}]`)!;
      for (const name of names) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        Object.assign(input, { type: 'radio', name: end, value: name });
        input.addEventListener('change', () => this.show(choose(this.choice, end, name)));
        label.append(input, name);
        list.append(label);
      }
    }
    this.dialog.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      this.canClose = true;
      this.dialog.close();
      start(this.choice);
    });
    // Browsers do not always let a page refuse Escape, so at launch the screen comes back.
    this.dialog.addEventListener('close', () => { if (!this.canClose) this.dialog.showModal(); });
    this.back.addEventListener('click', () => this.dialog.close());
  }

  get open() { return this.dialog.open; }

  private show(choice: Choice) {
    this.choice = choice;
    for (const input of this.dialog.querySelectorAll('input')) input.checked = choice[input.name as keyof Choice] === input.value;
    const { direction, track, metres } = this.summary(choice);
    this.about.textContent = `${distance(metres)} ${direction} on track ${track}`;
  }

  launch() { this.ask('Choose your trip', ''); }
  change() { this.ask('Choose another trip', 'Starting a trip ends the one you are on.', true); }
  arrived(trip: Choice, seconds: number, off: number) {
    this.choice = nextTrip(this.names, trip);
    const time = `${Math.floor(seconds / 60)} min ${Math.floor(seconds % 60)} s`;
    this.ask(`Arrived at ${trip.to}`, `${time} from ${trip.from}, stopped ${Math.abs(off).toFixed(1)} m ${off >= 0 ? 'short of' : 'past'} the mark.`, true);
  }

  private ask(title: string, note: string, canClose = false) {
    this.canClose = canClose;
    this.back.hidden = !canClose;
    this.title.textContent = title;
    this.note.textContent = note;
    this.note.hidden = !note;
    this.show(this.choice);
    if (!this.dialog.open) this.dialog.showModal();
    this.dialog.querySelector<HTMLButtonElement>('[type=submit]')!.focus();
  }
}
