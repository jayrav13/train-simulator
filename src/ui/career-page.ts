import type { Region } from '../regions';
import type { Career, Run } from './career';
import type { Choice } from './trip-chooser';
import { lateness, offMark } from './units';

const cell = (tag: 'td' | 'th', text: string, small = '') => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (small) e.append(Object.assign(document.createElement('small'), { textContent: small }));
  return e;
};
const same = (a: Choice, b: Choice) => a.from === b.from && a.to === b.to;

/** The page listing every trip driven, line by line. */
export class CareerPage {
  private readonly dialog = document.querySelector<HTMLDialogElement>('#career')!;
  private readonly list = this.dialog.querySelector<HTMLElement>('[data-career=lines]')!;
  private readonly detail = this.dialog.querySelector<HTMLElement>('[data-career=runs]')!;
  private readonly note = this.dialog.querySelector<HTMLElement>('[data-career=note]')!;

  constructor(private readonly career: Career, private readonly regions: Pick<Region, 'name' | 'trips'>[]) {
    this.dialog.querySelector('#career-close')!.addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });
  }

  get open() { return this.dialog.open; }

  /** Open at the line now being driven, or close. */
  toggle(line: Choice) {
    if (this.dialog.open) { this.dialog.close(); return; }
    const { length } = this.career.runs;
    this.note.textContent = this.career.saved
      ? `${length} ${length === 1 ? 'trip' : 'trips'}, saved in this browser`
      : 'This browser refused to save trips, so they last until you close the page';
    this.show(line);
    this.dialog.showModal();
  }

  private show(line: Choice) {
    const lineButton = (l: Choice) => {
      const b = document.createElement('button');
      b.type = 'button';
      const best = this.career.best(l);
      const name = Object.assign(document.createElement('span'), { textContent: `${l.from} to ${l.to}` });
      const top = Object.assign(document.createElement('b'), { textContent: best === null ? '–' : String(best) });
      top.setAttribute('aria-label', best === null ? 'not driven yet' : `top score ${best}`);
      b.append(name, top);
      if (same(l, line)) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => {
        this.show(l);
        this.list.querySelector<HTMLElement>('[aria-current]')!.focus();
      });
      return b;
    };
    this.list.replaceChildren(...this.regions.flatMap((r) =>
      [Object.assign(document.createElement('h2'), { textContent: r.name }), ...r.trips.map(lineButton)]));

    const runs = this.career.on(line);
    const title = Object.assign(document.createElement('h2'), { textContent: `${line.from} to ${line.to}` });
    if (!runs.length) {
      const p = Object.assign(document.createElement('p'), { textContent: 'You have not finished this trip yet. Your scores will be listed here.' });
      this.detail.replaceChildren(title, p);
      return;
    }
    const best = this.career.best(line)!;
    const top = Object.assign(document.createElement('p'), { className: 'top', textContent: 'Top score ' });
    top.append(Object.assign(document.createElement('b'), { textContent: String(best) }));
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    head.append(...['Finished', 'Score', 'Time', 'Smooth', 'Stop'].map((t) => cell('th', t)));
    const body = table.createTBody();
    for (const r of [...runs].reverse()) this.row(body.insertRow(), r, r.total === best);
    this.detail.replaceChildren(title, top, table);
  }

  private row(tr: HTMLTableRowElement, r: Run, best: boolean) {
    tr.classList.toggle('best', best);
    const when = new Date(r.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    tr.append(
      cell('td', when), cell('td', String(r.total), best ? 'Top score' : ''), cell('td', String(r.time), lateness(r.late)),
      cell('td', String(r.smooth)), cell('td', String(r.stop), offMark(r.off)),
    );
  }
}
