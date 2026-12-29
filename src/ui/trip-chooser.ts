import type { Direction } from '../route-file';
import { distance, duration } from './units';

export interface Choice { from: string; to: string }
/** A region to choose from, with its stations from south to north */
export interface Place { name: string; stations: string[] }
/** What to say about a possible trip */
export interface Summary { direction: Direction; track: string; metres: number; schedule: number; best: number | null }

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

const placeOf = (places: Place[], { from }: Choice) => places.find((p) => p.stations.includes(from))!;
const endToEnd = ({ stations }: Place): Choice => ({ from: stations[0], to: stations[stations.length - 1] });

/** The screen for picking a region, where to start and where to go. */
export class TripChooser {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#trips')!;
  private readonly title = this.dialog.querySelector<HTMLElement>('h1')!;
  private readonly note = this.dialog.querySelector<HTMLElement>('[data-trips=note]')!;
  private readonly about = this.dialog.querySelector<HTMLElement>('[data-trips=about]')!;
  private readonly back = this.dialog.querySelector<HTMLButtonElement>('[data-trips=back]')!;
  private choice: Choice;
  /** The region whose stations are on show */
  private listed: Place | null = null;
  /** There is no run to go back to at launch */
  private canClose = false;

  constructor(private readonly places: Place[], private readonly summary: (c: Choice) => Summary, start: (c: Choice) => void) {
    this.choice = endToEnd(places[0]);
    this.list('region', places.map((p) => p.name), (name) => this.show(endToEnd(places.find((p) => p.name === name)!)));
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

  /** Fill one group of options. */
  private list(group: string, names: string[], pick: (name: string) => void) {
    const labels = names.map((name) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      Object.assign(input, { type: 'radio', name: group, value: name });
      input.addEventListener('change', () => pick(name));
      label.append(input, name);
      return label;
    });
    const list = this.dialog.querySelector(`[data-trips=${group}]`)!;
    list.replaceChildren(list.querySelector('legend')!, ...labels);
  }

  private show(choice: Choice) {
    this.choice = choice;
    const place = placeOf(this.places, choice);
    if (place !== this.listed) {
      this.listed = place;
      for (const end of ['from', 'to'] as const) this.list(end, place.stations, (name) => this.show(choose(this.choice, end, name)));
    }
    const picked: Record<string, string> = { region: place.name, ...choice };
    for (const input of this.dialog.querySelectorAll('input')) input.checked = picked[input.name] === input.value;
    const { direction, track, metres, schedule, best } = this.summary(choice);
    this.about.textContent = `${distance(metres)} ${direction}, track ${track}, due in ${duration(schedule)}${best === null ? '' : `\nTop score ${best}`}`;
  }

  launch() { this.ask('Choose your trip', ''); }
  change() { this.ask('Choose another trip', 'Starting a trip ends the one you are on.', true); }
  /** Offer the trip that follows on from a finished one. */
  next(done: Choice) {
    this.choice = nextTrip(placeOf(this.places, done).stations, done);
    this.ask('Choose your next trip', '', true);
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
