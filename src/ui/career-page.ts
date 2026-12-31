import type { Journey } from '../network';
import type { Region } from '../regions';
import { driveNotes, stopNotes } from './arrival';
import { IMPORT, type Career, type Look, type Run } from './career';
import { CareerMap } from './career-map';
import { beside, dayOf, drivenOf, kindOf, lineSide, longTable, nameOf, stationSide, type Side } from './career-side';
import { make, press } from './make';
import { stationResults } from './station-results';
import { gradeOf, mark } from './stop-marks';
import { lateness } from './units';

type Page = 'map' | 'trips';

/** Every trip driven, on a map of the line and as a list. Nothing here changes what is saved, except an import. */
export class CareerPage {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#career')!;
  private readonly part = (name: string) => this.dialog.querySelector<HTMLElement>(`[data-career=${name}]`)!;
  private readonly side = this.part('side');
  private readonly trips = this.part('trips');
  private readonly note = this.part('note');
  private readonly body = this.dialog.querySelector<HTMLElement>('.body')!;
  private readonly map = new CareerMap((station) => this.pick(station), () => this.beside());
  private readonly tabs = this.dialog.querySelectorAll<HTMLButtonElement>('[data-career-page]');
  private readonly lines: { region: Region; button: HTMLButtonElement }[];
  private region: Region;
  private page: Page = 'map';
  private station: string | null = null;
  /** Whether the list of trips is of the present line. It is made only when somebody looks. */
  private listed = false;
  /** The trip to unfold when the list is made */
  private wanted: string | null = null;
  private shown: Pick<Side, 'region' | 'runs' | 'results'> | null = null;
  /** Read on opening and after an import only, not on each click */
  private saved: Look;

  constructor(
    private readonly career: Career, regions: Region[], private readonly drive: (journey: Journey) => void,
    /** Whether a trip is under way that another one would end */
    private readonly driving: () => boolean, closed: () => void,
  ) {
    this.saved = career.look();
    [this.region] = regions;
    this.lines = regions.map((region) => ({ region, button: press(region.name.split(': ')[1] ?? region.name, () => this.line(region)) }));
    this.part('regions').append(...this.lines.map((l) => l.button));
    for (const b of this.tabs) b.addEventListener('click', () => this.turn(b.dataset.careerPage as Page));
    this.dialog.addEventListener('close', () => {
      // This is told a moment later, and it may be open again by then.
      if (this.dialog.open) return;
      this.map.leave();
      this.shown = null;
      for (const e of [this.side, this.trips]) e.replaceChildren();
      closed();
    });
    const on = (id: string, act: () => void) => this.dialog.querySelector(id)!.addEventListener('click', act);
    on('#career-close', () => this.dialog.close());
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });
    // From anywhere, as a click on the map leaves nothing in the page with the keyboard.
    addEventListener('keydown', (e) => {
      if (!this.open || e.metaKey || e.ctrlKey || e.altKey || this.page !== 'map') return;
      // Without Shift, + is = on many keyboards.
      const act = { '+': () => this.map.zoom(1.8), '=': () => this.map.zoom(1.8), '-': () => this.map.zoom(1 / 1.8), 0: () => this.map.fit() }[e.key];
      if (!act) return;
      e.preventDefault();
      act();
    });
    on('#career-export', () => this.export());
    const file = this.dialog.querySelector<HTMLInputElement>('#career-file')!;
    on('#career-import', () => file.click());
    file.addEventListener('change', () => {
      const [chosen] = file.files ?? [];
      // So that choosing the same file again is noticed.
      if (chosen) void this.import(chosen).finally(() => { file.value = ''; });
    });
  }

  get open() { return this.dialog.open; }

  close() { this.dialog.close(); }

  /** Open at a line, such as the one now being driven, and there at one trip in the list or one station on the map. */
  show({ region }: Pick<Journey, 'region'>, at: { trip?: string; station?: string } = {}) {
    this.saved = this.career.look();
    this.count();
    this.dialog.showModal();
    this.turn('map');
    this.line(this.lines.find((l) => l.region.id === region)!.region);
    if (at.station) this.pick(at.station);
    if (at.trip) {
      this.wanted = at.trip;
      this.turn('trips');
      this.wanted = null;
    }
  }

  private line(region: Region) {
    this.region = region;
    this.station = null;
    for (const l of this.lines) l.button.setAttribute('aria-pressed', String(l.region === region));
    this.fill();
  }

  private turn(page: Page) {
    this.page = page;
    this.body.dataset.shows = page;
    for (const b of this.tabs) b.setAttribute('aria-pressed', String(b.dataset.careerPage === page));
    this.list();
  }

  /** Everything about the region, from what is saved */
  private fill() {
    const { region, saved } = this;
    const runs = saved.runs.filter((r) => r.region === region.id);
    this.shown = { region, runs, results: stationResults(runs, region) };
    this.map.show({ region, results: this.shown.results, driven: drivenOf(region, runs) });
    this.map.mark(this.station);
    this.beside();
    this.listed = false;
    this.list();
  }

  private pick(station: string | null) {
    this.station = station;
    this.map.mark(station);
    this.beside();
  }

  private beside() {
    const { shown, station } = this;
    if (!shown) return;
    const side: Side = { ...shown, pick: (s) => this.pick(s), drive: this.drive, driving: this.driving(), metres: (a, b) => this.map.metres(a, b) };
    const inside = this.side.contains(document.activeElement);
    this.side.replaceChildren(...(station === null ? lineSide(side) : stationSide(side, station)));
    this.side.scrollTop = 0;
    // The keyboard would be lost with the button it was on.
    if (inside) this.side.focus();
  }

  /** Every trip in the region, the latest first */
  private list() {
    if (this.page !== 'trips' || !this.shown || this.listed) return;
    this.listed = true;
    const { runs } = this.shown;
    if (!runs.length) {
      this.trips.replaceChildren(make('p', 'No trips on this line yet. Each trip you finish is listed here with its score.'));
      return;
    }
    const { saved, region } = this;
    const tops = new Map<string, number | null>();
    const isTop = (r: Run) => {
      const key = [r.from, r.to, r.pattern].join();
      if (!tops.has(key)) tops.set(key, saved.best(r));
      return r.result.total === tops.get(key) && saved.counts(r);
    };
    const small = (value: string, note: string) => {
      const e = make('span', value);
      if (note) e.append(make('small', note));
      return e;
    };
    const latest = [...runs].reverse();
    let unfolded: HTMLElement | null = null;
    this.trips.replaceChildren(...longTable(['Finished', 'Trip', 'Score', 'Time', 'Smooth', 'Stop', 'Stops'], latest, (run) => {
      const { result: r } = run;
      const when = small(dayOf(run.at), new Date(run.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
      const trip = make('details');
      if (run.id === this.wanted) {
        trip.open = true;
        unfolded = trip;
      }
      const summary = make('summary', `${nameOf(region, run.from)} to ${nameOf(region, run.to)}`);
      const kind = kindOf(region, run);
      if (kind) summary.append(make('small', kind));
      trip.append(summary, ...r.stops.map((s) => make('p', `${nameOf(region, s.station)}: ${stopNotes(s).filter(Boolean).join(', ').toLowerCase()}`)), ...(r.drive ? driveNotes(r.drive).map((t) => make('p', t)) : []));
      const score = small(String(r.total), isTop(run) ? 'Top score' : '');
      score.className = 'total';
      const marks = make('span', '', 'marks');
      marks.append(...r.stops.map((s) => mark(gradeOf(s.off), `${nameOf(region, s.station)}: ${beside(s.off).toLowerCase()}`)));
      return [when, trip, score, small(String(r.time), lateness(r.late)), String(r.smooth), String(r.stop), marks];
    }, latest.findIndex((r) => r.id === this.wanted)));
    this.trips.scrollTop = 0;
    (unfolded as HTMLElement | null)?.scrollIntoView({ block: 'center' });
  }

  private count() {
    const { length } = this.saved.runs;
    this.note.textContent = {
      refused: 'This browser refused to save trips, so they last until you close the page',
      newer: 'Saved by a newer version of the simulator. Reload the page to save new trips',
      none: `${length.toLocaleString('en')} ${length === 1 ? 'trip' : 'trips'}, saved in this browser`,
    }[this.career.problem ?? 'none'];
  }

  private export() {
    const url = URL.createObjectURL(new Blob([this.career.export()], { type: 'application/json' }));
    const a = Object.assign(make('a'), { href: url, download: `train-simulator-scores-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private async import(file: File) {
    try {
      if (file.size > IMPORT.bytes) throw new Error('That file is too large to hold exported scores');
      const { added, known, unreadable } = this.career.import(await file.text());
      this.saved = this.career.look();
      if (this.open) this.fill();
      this.count();
      // If they last only until the page closes, that must still be said.
      const warning = this.career.problem ? `. ${this.note.textContent}` : '';
      this.note.textContent = [`${added} ${added === 1 ? 'trip' : 'trips'} added`, known ? `${known} already here` : '', unreadable ? `${unreadable} could not be read` : ''].filter(Boolean).join(', ') + warning;
    } catch (e) {
      this.note.textContent = e instanceof Error ? e.message : String(e);
    }
  }
}
