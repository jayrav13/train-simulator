/** Draws the parts of the arrival screen that change with each trip: the line with its stops, the points, and past scores. */
import { SCORE } from '../sim/config';
import type { Arrival, Place } from './arrival';
import { make } from './make';
import { GRADES, mark, shape, svg } from './stop-marks';

/** With more stations than this, their names stand at a slant and marks have no words */
export const CROWD = 10;
/** Room for the names of the rows, px */
const HEAD = 82;

/** The run as the line it ran over, with a mark and the points under each stop. A table to those who hear it. */
export function lineOf({ places }: Arrival): HTMLElement[] {
  const stops = places.filter((p) => p.stop);
  const one = stops.length === 1;
  const crowd = places.length > CROWD;
  // Slanted names reach out to the left of the first station.
  const head = one && !crowd ? 0 : HEAD;
  const at = (e: HTMLElement, row: number, column: number) => { e.style.gridArea = `${row} / ${column}`; return e; };
  const role = <E extends Element>(e: E, name: string) => { e.setAttribute('role', name); return e; };
  const row = (n: number, title: string, cell: (p: Place) => Node | string | null, className = '') => {
    const r = role(make('div'), 'row');
    r.append(role(at(make('div', title, 'h'), n, 1), title ? 'rowheader' : 'cell'));
    places.forEach((p, i) => {
      const inside = cell(p);
      const c = role(at(make('div', '', className), n, i + 2), n === 1 ? 'columnheader' : 'cell');
      if (inside !== null) c.append(inside);
      r.append(c);
    });
    return r;
  };
  const names = row(1, '', (p) => make('span', p.name), 'nm');
  places.forEach((p, i) => names.children[i + 1].classList.toggle('passed', p.passed));

  const track = make('div', '', 'rail');
  track.setAttribute('aria-hidden', 'true');
  track.append(...places.map((p, i) => at(make('div', '', `t${p.passed ? ' passed' : ''}${i ? '' : ' first'}${i === places.length - 1 ? ' last' : ''}`), 2, i + 2)));
  const light = make('div', '', 'light');
  light.append(make('i'));
  track.append(light);

  const number = (get: (s: NonNullable<Place['stop']>) => { value: number; low: boolean }) => ({ stop }: Place) => {
    if (!stop) return null;
    const { value, low } = get(stop);
    return make(low ? 'b' : 'span', String(value));
  };
  const words = one || !crowd;
  const table = role(make('div', '', `ran${crowd ? ' many' : ''}`), 'table');
  table.setAttribute('aria-label', 'Stops of this trip');
  table.style.gridTemplateColumns = `${head}px repeat(${places.length}, minmax(0, 1fr))`;
  table.style.setProperty('--from', `calc(${head}px + (100% - ${head}px) / ${places.length * 2})`);
  table.style.setProperty('--to', `calc(100% - (100% - ${head}px) / ${places.length * 2})`);
  // How high slanted names reach
  table.style.setProperty('--letters', String(Math.max(...places.map((p) => p.name.length))));
  table.append(names, track, row(3, one ? '' : 'Stop', ({ stop }) => {
    if (!stop) return null;
    const got = make('span', '', 'got');
    got.append(mark(stop.grade, words ? '' : stop.grade.name), words ? stop.grade.name : '');
    return got;
  }, 'g'));
  if (one) return [table];
  table.append(
    row(4, 'Metres off', ({ stop }) => stop && stop.off),
    row(5, `Time of ${SCORE.time}`, number((s) => s.time)), row(6, `Ride of ${SCORE.smooth}`, number((s) => s.ride)), row(7, `Stop of ${SCORE.stop}`, number((s) => s.stop)),
  );
  if (words) return [table];
  const key = make('p', '', 'key');
  key.append(...GRADES.map((g) => { const s = make('span'); s.append(mark(g), g.name); return s; }));
  return [table, key];
}

export function partsOf({ parts }: Arrival): HTMLElement[] {
  return parts.map(({ name, got, of, note }) => {
    const row = make('div');
    const bar = make('dd', '', 'bar');
    const full = make('i');
    // A point is as long in every bar.
    bar.style.width = `${(of / SCORE.time) * 100}%`;
    full.style.width = `${(got / of) * 100}%`;
    bar.append(full);
    row.append(make('dt', name), make('dd', `${got} of ${of}`, 'n'), bar, make('dd', note));
    return row;
  });
}

const [WIDTH, HEIGHT] = [400, 92];

/** Past scores by date and this one at the end; dashed if it does not count. */
export function pastOf({ past, total, best, full, ranked, day, heading }: Arrival): Element[] {
  if (!past.length) return [make('h2', 'Your scores by date'), make('p', ranked ? 'This is the first. The next ones will stand beside it.' : 'There are none on this line yet.', 'note')];
  const scores = [...past.map((p) => p.total), total];
  const low = Math.min(...scores, best ?? 100) - 6;
  const y = (v: number) => 14 + ((100 - v) / (100 - low)) * 58;
  const x = (i: number) => 14 + i * Math.min(34, 285 / past.length);
  const end = past.length;
  const beside = x(end) + 20;
  const text = (at: number, high: number, t: string, more: Record<string, string> = {}) => svg('text', { x: at, y: high, ...more }, t);
  const own = y(total);
  const picture = svg('svg', {
    class: 'graph', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, preserveAspectRatio: 'xMinYMid meet', role: 'img',
    'aria-label': `Scores by date: ${scores.join(', ')}. The last is this trip${ranked ? '' : ', which does not count'}.`,
  });
  if (best !== null) picture.append(svg('path', { class: 'best', d: `M8 ${y(best)}H${x(end) + 12}` }));
  picture.append(
    svg('polyline', { points: (ranked ? scores : scores.slice(0, -1)).map((v, i) => `${x(i)},${y(v)}`).join(' ') }),
    ...past.map((p, i) => svg('circle', { cx: x(i), cy: y(p.total), r: 3.4 }, svg('title', {}, `${p.day}: ${p.total}`))),
    full ? svg('g', { transform: `translate(${x(end) - 9} ${own - 9}) scale(1.13)` }, shape(GRADES[0]))
      : svg('circle', { class: ranked ? 'own' : 'own out', cx: x(end), cy: own, r: 6 }),
    text(beside, own + 5, `${total}${total === best ? ', equals best' : ''}`, { class: 'big' }),
  );
  if (best !== null && best !== total) {
    const close = Math.abs(own - y(best)) < 15;
    picture.append(text(close ? beside + (total === 100 ? 36 : 28) : beside, close ? own + 5 : y(best) + 4, `${total > best && ranked ? 'Before' : 'Best'} ${best}`));
  }
  picture.append(text(8, HEIGHT - 2, past[0].day));
  // Dates have a length of their own in each language, about 7 to a letter.
  if (day !== past[0].day && x(end) - day.length * 3.5 > 16 + past[0].day.length * 7) picture.append(text(x(end), HEIGHT - 2, day, { 'text-anchor': 'middle' }));
  return [make('h2', heading), picture];
}
