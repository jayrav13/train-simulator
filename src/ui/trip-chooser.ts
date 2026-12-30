import { between, choices, possible, tidy, type Journey, type Network, type Pattern } from '../network';
import type { Direction } from '../route-file';
import { distance, duration } from './units';

/** What to say about a possible trip */
export interface Summary { direction: Direction; track: string; metres: number; schedule: number }

type End = 'from' | 'to';

/**
 * The next trip to offer after arriving: onwards if there is a station further on, otherwise
 * back to where the train came from.
 */
export function nextTrip(n: Network, { from, to, pattern }: Journey): Journey {
  const ids = choices(n).map((s) => s.id);
  const [a, b] = [ids.indexOf(from), ids.indexOf(to)];
  return tidy(n, { region: n.id, from: to, to: ids[b + Math.sign(b - a)] ?? from, pattern });
}

/** Changing one end to the station at the other end swaps them, so the two always differ. */
export function choose<T extends Pick<Journey, End>>(now: T, end: End, id: string): T {
  const other = end === 'from' ? 'to' : 'from';
  const next = { ...now, [end]: id };
  if (now[other] === id) next[other] = now[end];
  return next;
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/**
 * The main menu: picking a region, where to start and where to go, on a map of the line.
 * `summary` may answer null while the region is still loading; call `refresh` when it is there.
 */
export class TripChooser {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#trips')!;
  private readonly part = (name: string) => this.dialog.querySelector<HTMLElement>(`[data-trips=${name}]`)!;
  private readonly title = this.dialog.querySelector<HTMLElement>('h1')!;
  private readonly map = this.part('map');
  private journey: Journey;
  /** Which way the player means to run, kept while they pick neighbouring stations */
  private pattern: Pattern = 'express';
  private listed: Network | null = null;
  /** There is no run to go back to at launch */
  private canClose = false;
  private starting = false;

  constructor(
    private readonly regions: Network[], private readonly summary: (j: Journey) => Summary | null,
    private readonly best: (j: Journey) => number | null, start: (j: Journey) => void,
    /** Told when the menu opens, and when the player goes back to the train instead of starting a trip */
    private readonly shown: (open: boolean) => void,
  ) {
    this.journey = this.endToEnd(regions[0]);
    this.part('region').append(...regions.map((r) => this.radio('region', r.id, r.name, () => this.show(this.endToEnd(r)))));
    this.dialog.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      this.canClose = this.starting = true;
      this.dialog.close();
      start(this.journey);
    });
    // Browsers do not always let a page refuse Escape, so at launch the screen comes back.
    this.dialog.addEventListener('close', () => {
      if (!this.canClose) this.dialog.showModal();
      else if (!this.starting) this.shown(false);
      this.starting = false;
    });
    this.part('back').addEventListener('click', () => this.dialog.close());
    for (const input of this.part('pattern').querySelectorAll('input')) {
      input.addEventListener('change', () => {
        this.pattern = input.value as Pattern;
        this.show({ ...this.journey, pattern: this.pattern });
      });
    }
  }

  get open() { return this.dialog.open; }

  private endToEnd(n: Network): Journey {
    const all = choices(n);
    return tidy(n, { region: n.id, from: all[0].id, to: all[all.length - 1].id, pattern: this.pattern });
  }

  private radio(group: string, value: string, name: string, pick: () => void, label = name) {
    const l = make('label');
    const input = Object.assign(make('input'), { type: 'radio', name: group, value });
    input.setAttribute('aria-label', label);
    input.addEventListener('change', pick);
    l.append(input, name);
    return l;
  }

  /** One row for each station, north at the top as on a map. */
  private list(n: Network) {
    this.listed = n;
    const pick = (end: End, id: string) => () => this.show({ ...choose(this.journey, end, id), pattern: this.pattern });
    this.map.replaceChildren(...[...choices(n)].reverse().map(({ id, name }) => {
      const row = make('div', 'station');
      row.dataset.station = id;
      row.append(
        this.radio('from', id, '', pick('from', id), `Start at ${name}`), make('i'), make('span', 'name', name),
        make('span', 'best'), this.radio('to', id, '', pick('to', id), `Go to ${name}`),
      );
      return row;
    }));
  }

  private show(wanted: Journey) {
    const n = this.regions.find((r) => r.id === wanted.region)!;
    const journey = this.journey = tidy(n, wanted);
    if (n !== this.listed) this.list(n);
    const picked: Record<string, string> = { region: n.id, from: journey.from, to: journey.to, pattern: journey.pattern };
    for (const input of this.dialog.querySelectorAll('input')) input.checked = picked[input.name] === input.value;

    // Light up the stretch to be run, and mark where the train calls.
    const ids = choices(n).map((s) => s.id);
    const [a, b] = [ids.indexOf(journey.from), ids.indexOf(journey.to)];
    const calls = journey.pattern === 'local' ? between(n, journey.from, journey.to).map((s) => s.id) : [];
    for (const row of this.map.querySelectorAll<HTMLElement>('.station')) {
      const id = row.dataset.station!;
      const i = ids.indexOf(id);
      row.classList.toggle('above', i >= Math.min(a, b) && i < Math.max(a, b));
      row.classList.toggle('below', i > Math.min(a, b) && i <= Math.max(a, b));
      row.classList.toggle('call', i === a || i === b || calls.includes(id));
      const there = tidy(n, { ...journey, to: id, pattern: this.pattern });
      const best = possible(n, there) ? this.best(there) : null;
      const note = row.querySelector('.best')!;
      note.textContent = best === null ? '' : String(best);
      (note as HTMLElement).title = best === null ? '' : 'Your top score from the start you picked';
    }

    const way = between(n, journey.from, journey.to);
    this.part('pattern').hidden = !way.length;
    this.part('local').textContent = way.length === 1 ? `Stops at ${way[0].name}` : `Stops at all ${way.length} stations between`;
    this.refresh();
  }

  /** Say again what is known about the chosen trip. */
  refresh() {
    const { journey } = this;
    const s = this.summary(journey);
    const best = this.best(journey);
    this.part('about').textContent = `${s ? `${distance(s.metres)} ${s.direction}, track ${s.track}, due in ${duration(s.schedule)}` : 'Working out the timetable…'}\n${best === null ? 'No score yet' : `Top score ${best}`}`;
  }

  /** `note` explains why the player is here, such as an address that did not work. */
  launch(note = '') { this.ask('Choose your trip', note); }
  change() { this.ask('Main menu', 'Your trip is paused. Starting another one ends it.', true); }
  /** Offer the trip that follows on from a finished one. */
  next(done: Journey) {
    this.journey = nextTrip(this.regions.find((r) => r.id === done.region)!, { ...done, pattern: this.pattern });
    this.ask('Choose your next trip', '', true);
  }
  /** Remember the trip being driven, however it was started. */
  driving(j: Journey) {
    this.journey = j;
    if (between(this.regions.find((r) => r.id === j.region)!, j.from, j.to).length) this.pattern = j.pattern;
  }

  private ask(title: string, note: string, canClose = false) {
    this.canClose = canClose;
    this.part('back').hidden = !canClose;
    this.title.textContent = title;
    this.part('note').textContent = note;
    this.part('note').hidden = !note;
    this.show(this.journey);
    if (!this.dialog.open) this.dialog.showModal();
    this.shown(true);
    this.map.querySelector('.call')?.scrollIntoView({ block: 'nearest' });
    this.dialog.querySelector<HTMLButtonElement>('[type=submit]')!.focus();
  }
}

