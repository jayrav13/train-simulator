import { between, choices, endsOf, possible, tidy, type Journey, type Network, type Pattern } from '../network';
import type { Direction } from '../route-file';
import { distance, duration } from './units';

/** What to say about a possible trip */
export interface Summary { direction: Direction; track: string; metres: number; /** Seconds; none in open mode */ schedule: number | null }

type End = 'from' | 'to';

/**
 * The next trip to offer after arriving: onwards if there is a station further on, otherwise
 * back to where the train came from.
 */
export function nextTrip(n: Network, { from, to, pattern }: Journey): Journey {
  // Back from the end of the line: towards the other end.
  if (pattern === 'open') return tidy(n, { region: n.id, from: to, to: from, pattern });
  const ids = choices(n).map((s) => s.id);
  const [a, b] = [ids.indexOf(from), ids.indexOf(to)];
  return tidy(n, { region: n.id, from: to, to: ids[b + Math.sign(b - a)] ?? from, pattern });
}

/** From one end of the line to the other */
export function endToEnd(n: Network, pattern: Journey['pattern'] = 'express'): Journey {
  const [south, north] = endsOf(n);
  return tidy(n, { region: n.id, from: south.id, to: north.id, pattern });
}

/** For somebody who has never driven: a few minutes from the first station to the next, rather than the whole line */
export function firstTrip(n: Network, pattern: Journey['pattern'] = 'express'): Journey {
  const [from, to] = choices(n);
  return tidy(n, { region: n.id, from: from.id, to: to.id, pattern });
}

/** The trip picked in the menu, and whether it is only what the menu offers */
export class Picked {
  offered = true;
  journey: Journey;

  /** `newcomer`: whether the player has never driven, and so is offered a short trip first */
  constructor(n: Network, private readonly newcomer: () => boolean) { this.journey = this.offer(n); }

  offer(n: Network, pattern: Journey['pattern'] = 'express'): Journey {
    this.offered = true;
    return this.journey = (this.newcomer() ? firstTrip : endToEnd)(n, pattern);
  }

  take(journey: Journey): Journey {
    this.offered = false;
    return this.journey = journey;
  }

  /** Career or open. To look at the other one is not picking a trip, and open mode moves the destination to the end of the line. */
  mode(n: Network, pattern: Journey['pattern']): Journey {
    return this.offered ? this.offer(n, pattern) : this.take({ ...this.journey, pattern });
  }

  /** As it is now: who has just imported their scores is no newcomer. */
  renew(n: Network, pattern: Journey['pattern']): Journey { return this.offered ? this.offer(n, pattern) : this.journey; }
}

/** The other end, if the train would start at the one it heads for. */
export function headFor(n: Network, from: string, to: string): string {
  const [south, north] = endsOf(n).map((s) => s.id);
  return from !== to ? to : from === south ? north : south;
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
  private readonly picked: Picked;
  /** Which way the player means to run, kept while they pick neighbouring stations */
  private pattern: Pattern = 'express';
  private free = false;
  private listed: Network | null = null;
  /** There is no run to go back to at launch */
  private canClose = false;
  private starting = false;
  /** The top scores, read when the menu opens */
  private saved: { best(j: Journey): number | null };

  constructor(
    private readonly regions: Network[], private readonly summary: (j: Journey) => Summary | null,
    private readonly look: () => { best(j: Journey): number | null }, start: (j: Journey) => void,
    /** Told when the menu opens, and when the player goes back to the train instead of starting a trip */
    private readonly shown: (open: boolean) => void,
    /** Show past trips, starting with the one picked */
    career: (j: Journey) => void,
    /** Told of a trip the player seems to be about to start, as they picked a station or a kind of trip or reached for Start, and null when that is over */
    private readonly soon: (j: Journey | null) => void = () => {},
    /** Whether the player has never driven, and so is offered a short trip first */
    newcomer: () => boolean = () => false,
  ) {
    this.saved = look();
    this.part('career').addEventListener('click', () => career(this.journey));
    this.picked = new Picked(regions[0], newcomer);
    this.part('region').append(...regions.map((r) => {
      // The line, with the place in smaller type below it.
      const [line, place] = r.name.split(': ');
      const label = this.radio('region', r.id, '', () => {
        // Looking at a region is not wanting a trip there yet.
        this.soon(null);
        this.show(this.picked.offer(r, this.kind));
      }, r.name);
      const text = make('span', '', line);
      if (place) text.append(make('small', '', place));
      label.append(text);
      return label;
    }));
    this.dialog.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      this.canClose = this.starting = true;
      this.dialog.close();
      start(this.journey);
    });
    // Browsers do not always let a page refuse Escape, so at launch the screen comes back.
    this.dialog.addEventListener('close', () => {
      if (!this.canClose) this.dialog.showModal();
      else if (!this.starting) { this.soon(null); this.shown(false); }
      this.starting = false;
    });
    this.part('back').addEventListener('click', () => this.dialog.close());
    this.dialog.querySelector('[type=submit]')!.addEventListener('pointerenter', () => this.soon(this.journey));
    for (const input of this.part('pattern').querySelectorAll('input')) {
      input.addEventListener('change', () => {
        this.pattern = input.value as Pattern;
        this.pick({ ...this.journey, pattern: this.pattern });
      });
    }
    for (const input of this.part('mode').querySelectorAll('input')) {
      input.addEventListener('change', () => {
        this.free = input.value === 'open';
        this.show(this.picked.mode(this.region, this.kind));
        this.soon(this.journey);
      });
    }
  }

  get open() { return this.dialog.open; }

  private get kind() { return this.free ? 'open' as const : this.pattern; }

  private get journey() { return this.picked.journey; }
  private get region() { return this.regions.find((r) => r.id === this.journey.region)!; }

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
    const pick = (end: End, id: string) => () => {
      const next = this.free
        ? { ...this.journey, [end]: id, ...(end === 'from' && { to: headFor(n, id, this.journey.to) }) }
        : choose(this.journey, end, id);
      this.pick({ ...next, pattern: this.kind });
    };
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

  private pick(wanted: Journey) {
    this.show(this.picked.take(wanted));
    this.soon(this.journey);
  }

  private show(wanted: Journey) {
    const n = this.regions.find((r) => r.id === wanted.region)!;
    const journey = this.picked.journey = tidy(n, wanted);
    const other = n !== this.listed;
    if (other) this.list(n);
    const picked: Record<string, string> = { region: n.id, from: journey.from, to: journey.to, pattern: journey.pattern, mode: this.free ? 'open' : 'career' };
    const ends = endsOf(n).map((s) => s.id);
    for (const input of this.dialog.querySelectorAll('input')) input.checked = picked[input.name] === input.value;

    // Light up the stretch to be run, and mark where the train calls.
    const ids = choices(n).map((s) => s.id);
    const [a, b] = [ids.indexOf(journey.from), ids.indexOf(journey.to)];
    const calls = journey.pattern !== 'express' ? between(n, journey.from, journey.to).map((s) => s.id) : [];
    for (const row of this.map.querySelectorAll<HTMLElement>('.station')) {
      const id = row.dataset.station!;
      const i = ids.indexOf(id);
      row.classList.toggle('above', i >= Math.min(a, b) && i < Math.max(a, b));
      row.classList.toggle('below', i > Math.min(a, b) && i <= Math.max(a, b));
      row.classList.toggle('call', i === a || i === b || calls.includes(id));
      // Open mode heads for either end, but not the one it starts at.
      (row.lastElementChild as HTMLElement).hidden = this.free && (!ends.includes(id) || id === journey.from);
      const there = tidy(n, { ...journey, to: id, pattern: this.pattern });
      const best = !this.free && possible(n, there) ? this.saved.best(there) : null;
      const note = row.querySelector('.best')!;
      note.textContent = best === null ? '' : String(best);
      (note as HTMLElement).title = best === null ? '' : 'Your top score from the start you picked';
    }

    const way = between(n, journey.from, journey.to);
    this.part('pattern').hidden = this.free || !way.length;
    this.part('scores').textContent = this.free ? '' : 'Top score';
    this.part('goal').textContent = this.free ? 'Toward' : 'Go to';
    this.part('local').textContent = way.length === 1 ? `Stops at ${way[0].name}` : way.length === 2 ? 'Stops at both stations between' : `Stops at all ${way.length} stations between`;
    this.refresh();
    if (other) this.reveal();
  }

  /** Scroll the list to the trip: the start comes last, so that it is in sight even where both ends do not fit. */
  private reveal() {
    for (const id of [this.journey.to, this.journey.from]) this.map.querySelector(`[data-station="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  /** Say again what is known about the chosen trip. */
  refresh() {
    const { journey } = this;
    const s = this.summary(journey);
    if (this.free) {
      this.part('about').textContent = s ? `${distance(s.metres)} ${s.direction} to the last station, track ${s.track}\nNo timetable, no score` : 'Loading the line…';
      return;
    }
    const best = this.saved.best(journey);
    this.part('about').textContent = `${s ? `${distance(s.metres)} ${s.direction}, track ${s.track}, due in ${duration(s.schedule ?? 0)}` : 'Working out the timetable…'}\n${best === null ? 'No score yet' : `Top score ${best}`}`;
  }

  /** Look again at the top scores. */
  renew() {
    this.saved = this.look();
    this.show(this.picked.renew(this.region, this.kind));
  }

  /** `note` explains why the player is here, such as an address that did not work. */
  launch(note = '') { this.ask('Choose your trip', note); }
  change() { this.ask('Main menu', 'Your trip is paused. Starting another one ends it.', true); }
  /** Offer the trip that follows on from a finished one. */
  next(done: Journey) {
    this.picked.take(nextTrip(this.regions.find((r) => r.id === done.region)!, { ...done, pattern: this.kind }));
    this.ask('Choose your next trip', '', true);
  }
  /** Make way for a trip picked on another page. */
  leave() {
    if (!this.dialog.open) return;
    this.canClose = this.starting = true;
    this.dialog.close();
  }
  /** Remember the trip being driven, however it was started. */
  driving(j: Journey) {
    this.picked.take(j);
    this.free = j.pattern === 'open';
    if (j.pattern !== 'open' && between(this.regions.find((r) => r.id === j.region)!, j.from, j.to).length) this.pattern = j.pattern;
  }

  private ask(title: string, note: string, canClose = false) {
    this.canClose = canClose;
    this.part('back').hidden = !canClose;
    this.title.textContent = title;
    this.part('note').textContent = note;
    this.part('note').hidden = !note;
    this.renew();
    if (!this.dialog.open) this.dialog.showModal();
    this.shown(true);
    this.reveal();
    this.dialog.querySelector<HTMLButtonElement>('[type=submit]')!.focus();
  }
}

