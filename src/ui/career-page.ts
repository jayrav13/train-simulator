import { between, journeys, same, stationOf, type Journey } from '../network';
import { titleOf, type Region } from '../regions';
import { IMPORT, type Career, type Look, type Run } from './career';
import { driveNotes, stopNotes } from './done';
import { lateness, offMark } from './units';

/** Regions with more journeys than this list only those driven */
const MOST = 12;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') =>
  Object.assign(document.createElement(tag), { textContent: text, className });
const cell = (tag: 'td' | 'th', text: string, small = '') => {
  const e = make(tag, text);
  if (small) e.append(make('small', small));
  return e;
};

/** The page listing every trip driven, line by line. */
export class CareerPage {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#career')!;
  private readonly list = this.dialog.querySelector<HTMLElement>('[data-career=lines]')!;
  private readonly detail = this.dialog.querySelector<HTMLElement>('[data-career=runs]')!;
  private readonly note = this.dialog.querySelector<HTMLElement>('[data-career=note]')!;
  private shown: Journey | null = null;
  /** Read on opening and after an import only, not on each click */
  private saved: Look;

  constructor(private readonly career: Career, private readonly regions: Region[], closed: () => void) {
    this.saved = career.look();
    this.dialog.addEventListener('close', closed);
    const on = (id: string, act: () => void) => this.dialog.querySelector(id)!.addEventListener('click', act);
    on('#career-close', () => this.dialog.close());
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });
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

  /** Open at a line, such as the one now being driven. */
  show(line: Journey) {
    this.saved = this.career.look();
    this.fill(line);
    this.count();
    this.dialog.showModal();
  }

  private count() {
    const { length } = this.saved.runs;
    this.note.textContent = {
      refused: 'This browser refused to save trips, so they last until you close the page',
      newer: 'Saved by a newer version of the simulator. Reload the page to save new trips',
      none: `${length} ${length === 1 ? 'trip' : 'trips'}, saved in this browser`,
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
      if (this.shown) this.fill(this.shown);
      this.count();
      // If they last only until the page closes, that must still be said.
      const warning = this.career.problem ? `. ${this.note.textContent}` : '';
      this.note.textContent = [`${added} ${added === 1 ? 'trip' : 'trips'} added`, known ? `${known} already here` : '', unreadable ? `${unreadable} could not be read` : ''].filter(Boolean).join(', ') + warning;
    } catch (e) {
      this.note.textContent = e instanceof Error ? e.message : String(e);
    }
  }

  private kind(j: Journey) {
    const n = this.regions.find((r) => r.id === j.region)!;
    return between(n, j.from, j.to).length ? (j.pattern === 'local' ? 'Local' : 'Express') : '';
  }

  private fill(line: Journey) {
    this.shown = line;
    const { saved } = this;
    const lineButton = (l: Journey) => {
      const b = make('button');
      b.type = 'button';
      const best = saved.best(l);
      const name = make('span', titleOf(l));
      const kind = this.kind(l);
      if (kind) name.append(make('small', kind));
      const top = make('b', best === null ? '–' : String(best));
      top.setAttribute('aria-label', best === null ? 'not driven yet' : `top score ${best}`);
      b.append(name, top);
      if (same(l, line)) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => {
        this.fill(l);
        this.list.querySelector<HTMLElement>('[aria-current]')!.focus();
      });
      return b;
    };
    const driven = (j: Journey) => Number(saved.on(j).length > 0);
    const regions = new Set(saved.runs.map((r) => r.region));
    const here = (r: Region) => Number(regions.has(r.id));
    this.list.replaceChildren(...[...this.regions].sort((a, b) => here(b) - here(a)).flatMap((r) => {
      const all = journeys(r);
      const some = all.length <= MOST ? all : all.filter((j) => same(j, line) || driven(j));
      some.sort((a, b) => driven(b) - driven(a));
      return some.length ? [make('h2', r.name), ...some.map(lineButton)] : [];
    }));

    const mine = saved.on(line);
    const kind = this.kind(line);
    const title = make('h2', kind ? `${titleOf(line)}, ${kind.toLowerCase()}` : titleOf(line));
    if (!mine.length) {
      this.detail.replaceChildren(title, make('p', 'You have not finished this trip yet. Your scores will be listed here.'));
      return;
    }
    const best = saved.best(line);
    const top = make('p', 'Top score ', 'top');
    top.append(make('b', best === null ? '–' : String(best)));
    const table = make('table');
    table.createTHead().insertRow().append(...['Finished', 'Score', 'Time', 'Smooth', 'Stop'].map((t) => cell('th', t)));
    const body = table.createTBody();
    for (const r of [...mine].reverse()) this.row(body, r, r.result.total === best && saved.counts(r));
    this.detail.replaceChildren(title, top, table);
  }

  private row(body: HTMLTableSectionElement, { at, region, result: r }: Run, best: boolean) {
    const tr = body.insertRow();
    tr.classList.toggle('best', best);
    const when = new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const several = r.stops.length > 1;
    tr.append(
      cell('td', when), cell('td', String(r.total), best ? 'Top score' : ''), cell('td', String(r.time), lateness(r.late)),
      cell('td', String(r.smooth)), cell('td', String(r.stop), several ? `${r.stops.length} stops` : offMark(r.off)),
    );
    const n = this.regions.find((x) => x.id === region)!;
    const notes: string[] = [];
    const more = cell('td', '');
    more.colSpan = 5;
    more.className = 'stops';
    if (several) notes.push(r.stops.map((s) => `${stationOf(n, s.station)?.name ?? s.station}: ${stopNotes(s).filter(Boolean).join(', ').toLowerCase()}`).join(' · '));
    if (r.drive) notes.push(driveNotes(r.drive).join(' · '));
    if (!notes.length) return;
    more.append(...notes.map((t) => make('small', t)));
    body.insertRow().append(more);
  }
}
