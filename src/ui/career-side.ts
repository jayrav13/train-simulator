/** What stands beside the map in Career: the line as a whole, or the station picked. */
import { between, choices, stationOf, type Journey, type Network } from '../network';
import { isPast, secondsOf, type Run } from './career';
import { make, press } from './make';
import type { StationResult, Visit } from './station-results';
import { bestOff, gradeOf, mark, shape, svg, WAYS } from './stop-marks';
import { distance, offMark } from './units';

export interface Side {
  region: Network;
  /** Oldest first, those of this region only */
  runs: readonly Run[];
  results: StationResult[];
  pick: (station: string | null) => void;
  drive: (journey: Journey) => void;
  /** Whether a trip is under way that another one would end */
  driving: boolean;
  /** Along the line, or null if that is not known yet */
  metres: (a: string, b: string) => number | null;
}
type Way = (typeof WAYS)[number]['way'];

/** Added at a time to a long list */
const MORE = 50;
/** As many as can be told apart in the picture of stops by date */
const DRAWN = 24;

/** With the year only where it is not this one */
export function dayOf(at: string): string {
  const d = new Date(at);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
}
export const nameOf = (n: Network, id: string) => stationOf(n, id)?.name ?? id;
export const beside = (off: number | null) => (off === null ? 'Missed' : offMark(off));
const metresOf = (off: number | null) => (off === null ? 'missed' : `${Math.abs(off).toFixed(1)} m`);

/** A table that begins with some rows, up to the one at `reach` at least, and has a button for more, as there can be thousands. */
export function longTable<T>(heads: string[], items: readonly T[], row: (item: T) => (Node | string)[], reach = 0): HTMLElement[] {
  const table = make('table', '', 'runs');
  table.createTHead().insertRow().append(...heads.map((h) => Object.assign(make('th', h), { scope: 'col' })));
  const body = table.createTBody();
  let count = 0;
  const add = () => {
    for (const item of items.slice(count, count + MORE)) {
      const tr = body.insertRow();
      for (const part of row(item)) tr.insertCell().append(part);
    }
    count += MORE;
    if (count >= items.length) {
      // The keyboard would be lost with the button.
      if (document.activeElement === more) table.closest<HTMLElement>('[tabindex]')?.focus({ preventScroll: true });
      more.remove();
    }
    else more.textContent = `Show more (${(items.length - count).toLocaleString('en')} older)`;
  };
  const more = press('', () => add(), 'more');
  do add(); while (count <= reach && count < items.length);
  return count >= items.length ? [table] : [table, more];
}

/** The way that ends at this station from the regular one before it, or null at the end the trains come from. */
export function wayTo(n: Network, to: string, way: Way): Journey | null {
  const all = way === 'north' ? choices(n) : [...choices(n)].reverse();
  const before = all.slice(0, Math.max(all.findIndex((s) => s.id === to), 0));
  const from = before.findLast((s) => s.service === 'regular') ?? before[before.length - 1];
  return from ? { region: n.id, from: from.id, to, pattern: 'express' } : null;
}

const driveButton = (side: Side, journey: Journey, text: string, note: string) => {
  const b = press(text, () => side.drive(journey), 'main');
  b.append(make('small', note));
  return b;
};
/** "from Metuchen, 2.6 mi" */
const wayNote = ({ region, metres }: Side, { from, to }: Journey) => {
  const m = metres(from, to);
  return `from ${nameOf(region, from)}${m === null ? '' : `, ${distance(m)}`}`;
};
const warning = ({ driving }: Side) => (driving ? [make('p', 'Your trip is paused. Starting another one ends it.', 'quiet')] : []);

export function stationSide(side: Side, id: string): HTMLElement[] {
  const { region, results } = side;
  const result = results.find((r) => r.station === id)!;
  const title = make('div', '', 'title');
  title.append(make('h2', nameOf(region, id)), press('Whole line', () => side.pick(null)));
  const ways = WAYS.flatMap(({ way, title: going }) => {
    const journey = wayTo(region, id, way);
    const { visits } = result[way];
    const recent = visits.filter((v) => isPast(v.run));
    if (!journey && !visits.length) return [];
    const part = make('section', '', 'way');
    const top = make('div', '', 'top');
    const words = make('div');
    words.append(make('h3', going));
    const off = bestOff(result[way]);
    if (!visits.length) words.append(make('p', 'No stop here yet', 'nums'));
    else {
      const best = make('p', 'Best ', 'nums');
      best.append(make('b', off === undefined ? '–' : metresOf(off)));
      const last = recent.slice(-5);
      const five = make('p', last.length === 5 ? 'Last five' : `Last ${last.length}`, 'nums five');
      five.append(...last.map(({ stop }) => mark(gradeOf(stop.off), `${gradeOf(stop.off).name}, ${beside(stop.off).toLowerCase()}`)));
      words.append(best);
      if (last.length) words.append(five);
    }
    top.append(words);
    if (journey) top.append(driveButton(side, journey, 'Drive here', wayNote(side, journey)));
    part.append(top);
    if (recent.length) part.append(graph(recent.slice(-DRAWN), going));
    return [part];
  });
  const calls = [...result.north.visits, ...result.south.visits].sort((a, b) => Date.parse(b.run.at) - Date.parse(a.run.at));
  return [title, ...warning(side), ...ways, ...(calls.length ? [
    make('h3', 'Trips that stopped here'),
    ...longTable(['Date', 'Trip', 'Score', 'Stop here'], calls, ({ run, stop }) => {
      const got = make('span', '', 'got');
      got.append(mark(gradeOf(stop.off)), beside(stop.off));
      return [dayOf(run.at), `${nameOf(region, run.from)} to ${nameOf(region, run.to)}`, make('b', String(run.result.total)), got];
    }),
  ] : [])];
}

/** Stops by date: the lower, the closer to the mark. */
function graph(visits: Visit[], going: string) {
  const [width, height, left, foot, top, most] = [380, 96, 36, 18, 12, 12];
  const floor = height - foot - 7;
  const y = (off: number | null) => (off === null ? 7 : floor - ((floor - top) * Math.min(Math.abs(off), most)) / most);
  const step = Math.min((width - left - 24) / Math.max(visits.length - 1, 1), 46);
  const x = (i: number) => left + 10 + i * step;
  const text = (at: number, high: number, t: string, end: boolean) => svg('text', { x: at, y: high, 'text-anchor': end ? 'end' : 'start' }, t);
  const last = visits.length - 1;
  return svg('svg', { class: 'graph', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': `${going}: distance from the mark by date, ${visits.length === 1 ? 'one stop' : `last ${visits.length} stops`}. The last one: ${beside(visits[last].stop.off).toLowerCase()}` },
    ...[0, 5, 10].flatMap((m) => [svg('path', { class: 'grid', d: `M${left} ${y(m)}H${width}` }), text(left - 6, y(m) + 4, `${m} m`, true)]),
    svg('polyline', { points: visits.flatMap(({ stop: { off } }, i) => (off === null ? [] : [`${x(i).toFixed(1)},${y(off).toFixed(1)}`])).join(' ') }),
    ...visits.map(({ stop: { off }, run }, i) => svg('g', { transform: `translate(${(x(i) - 6.5).toFixed(1)} ${(y(off) - 6.5).toFixed(1)}) scale(.81)` },
      svg('title', {}, `${dayOf(run.at)}: ${beside(off)}`), svg('circle', { cx: 8, cy: 8, r: 8 }), shape(gradeOf(off)))),
    text(left + 4, height - 3, dayOf(visits[0].run.at), false),
    ...(x(last) - left > 150 ? [text(x(last) + 12, height - 3, dayOf(visits[last].run.at), true)] : []));
}

export function lineSide(side: Side): HTMLElement[] {
  const { region, runs, results, pick } = side;
  const title = make('h2', region.name.split(': ')[1] ?? region.name);
  // Every way to arrive at a station of the line
  const all = choices(region).flatMap(({ id }) => WAYS.flatMap(({ way, title: going }) => {
    const journey = wayTo(region, id, way);
    const arrivals = results.find((r) => r.station === id)![way];
    return journey ? [{ id, going, journey, driven: arrivals.visits.length > 0, off: bestOff(arrivals) }] : [];
  }));
  const driven = all.filter((a) => a.driven);
  const big = make('div', '', 'big');
  const number = (value: string, text: string) => {
    const d = make('div', text);
    d.prepend(make('b', value));
    big.append(d);
  };
  number(`${driven.length} of ${all.length}`, 'arrivals driven');
  if (!runs.length) {
    const first = all.find((a) => a.going === WAYS[0].title)!;
    const [p, m] = [make('p', 'The line lights up as you drive it. Each station then shows how close to the mark you stopped, going north and going south.'), side.metres(first.journey.from, first.id)];
    return [title, big, p, ...warning(side),
      driveButton(side, first.journey, `Drive ${nameOf(region, first.journey.from)} to ${nameOf(region, first.id)}`, m === null ? 'One stop' : `${distance(m)}, one stop`), make('h3', 'Or pick any station on the map')];
  }
  const hours = runs.reduce((sum, r) => sum + secondsOf(r), 0) / 3600;
  number(runs.length.toLocaleString('en'), runs.length === 1 ? 'trip' : 'trips');
  number(`${hours < 10 ? hours.toFixed(1) : Math.round(hours).toLocaleString('en')} h`, 'driving');
  const bar = make('div', '', 'bar');
  bar.append(make('i'));
  bar.querySelector('i')!.style.width = `${(driven.length / all.length) * 100}%`;

  const list = (head: string, some: typeof all, note: (a: (typeof all)[number]) => string) => {
    if (!some.length) return [];
    const box = make('div', '', 'again');
    box.append(...some.map((a) => {
      const b = press('', () => pick(a.id));
      const words = make('span', nameOf(region, a.id));
      words.append(make('small', note(a)));
      if (a.off !== undefined) b.append(mark(gradeOf(a.off)));
      b.append(words);
      return b;
    }));
    return [make('h3', head), box];
  };
  const far = (off: number | null | undefined) => (off === null ? Infinity : Math.abs(off ?? 0));
  const poor = driven.filter((a) => a.off !== undefined && gradeOf(a.off).name !== 'Perfect').sort((a, b) => far(b.off) - far(a.off));
  const open = all.filter((a) => !a.driven);
  const two = poor.slice(0, open.length ? 2 : 3);
  const latest = make('table', '', 'runs');
  for (const r of runs.filter(isPast).slice(-4).reverse()) {
    const row = latest.insertRow();
    for (const part of [dayOf(r.at), `${nameOf(region, r.from)} to ${nameOf(region, r.to)}`, make('b', String(r.result.total))]) row.insertCell().append(part);
  }
  return [title, big, bar,
    ...list('Worth another go', two, (a) => `${a.going}, ${a.off === null ? 'missed' : `${metresOf(a.off!)} from the mark`}`),
    ...list('Not driven yet', open.slice(0, 3 - Math.min(two.length, 2)), (a) => a.going),
    make('h3', 'Latest trips'), latest];
}

/** Stretches of the line that some trip ran over, each by the station at its south end. */
export function drivenOf({ lines: [{ stops }] }: Network, runs: readonly Run[]): Set<string> {
  const driven = new Set<string>();
  for (const r of runs) {
    const [a, b] = [stops.indexOf(r.from), stops.indexOf(r.to)];
    if (a >= 0 && b >= 0) for (const id of stops.slice(Math.min(a, b), Math.max(a, b))) driven.add(id);
  }
  return driven;
}

/** Local or express, where there is a difference */
export const kindOf = (n: Network, j: Journey) => (between(n, j.from, j.to).length ? (j.pattern === 'local' ? 'Local' : 'Express') : '');
