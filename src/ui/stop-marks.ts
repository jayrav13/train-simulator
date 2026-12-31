/** How good a stop was, as a word and as a mark whose shape says it as well as its colour. */
import { SCORE } from '../sim/config';
import type { Arrivals } from './station-results';

export interface Grade { name: string; note: string; ink: string; path: string; filled: boolean }

/** Only a name on the Career page: points do not change here, m */
const GREAT_WITHIN = 3;

const PERFECT: Grade = { name: 'Perfect', note: `within ${SCORE.stopFull} m`, ink: '#8fe3b4', filled: true, path: 'M8 .6l2.2 4.8 5.2.6-3.9 3.5 1.1 5.2L8 12.1l-4.6 2.6 1.1-5.2L.6 6l5.2-.6z' };
const GREAT: Grade = { name: 'Great', note: `within ${GREAT_WITHIN} m`, ink: '#8fd0fb', filled: true, path: 'M2.4 8a5.6 5.6 0 1 0 11.2 0a5.6 5.6 0 1 0-11.2 0z' };
const GOOD: Grade = { name: 'Good', note: `within ${SCORE.stopNone} m`, ink: '#8fd0fb', filled: false, path: 'M3.3 8a4.7 4.7 0 1 0 9.4 0a4.7 4.7 0 1 0-9.4 0z' };
const WIDE: Grade = { name: 'Wide', note: `over ${SCORE.stopNone} m`, ink: '#ffb02e', filled: false, path: 'M8 1.8L14.6 13.6H1.4z' };
const MISSED: Grade = { name: 'Missed', note: 'ran past without stopping', ink: '#ff7d70', filled: false, path: 'M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6' };
/** Best first */
export const GRADES = [PERFECT, GREAT, GOOD, WIDE, MISSED];

/** `off` as saved: metres from the mark, or null for a missed stop */
export function gradeOf(off: number | null): Grade {
  if (off === null) return MISSED;
  const m = Math.abs(off);
  return m <= SCORE.stopFull ? PERFECT : m <= GREAT_WITHIN ? GREAT : m <= SCORE.stopNone ? GOOD : WIDE;
}

/** The best stop ever from one direction: metres, null if every one was missed, undefined if there is none to go by. */
export function bestOff({ best, visits }: Arrivals): number | null | undefined {
  if (best) return best.stop.off;
  return visits.length && visits.every((v) => v.stop.off === null) ? null : undefined;
}

export const WAYS = [{ way: 'north', title: 'Going north' }, { way: 'south', title: 'Going south' }] as const;

const SVG = 'http://www.w3.org/2000/svg';
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>, ...children: (Node | string)[]) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
  e.append(...children);
  return e;
}

export const shape = ({ ink, path, filled }: Grade) => svg('path', filled
  ? { d: path, fill: ink } : { d: path, fill: 'none', stroke: ink, 'stroke-width': 2.1, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });

/** With `title`, the mark is all there is to say so; without, words beside it do. */
export function mark(grade: Grade, title = '') {
  const e = svg('svg', { class: 'mark', viewBox: '0 0 16 16', ...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': 'true' }) }, shape(grade));
  if (title) e.prepend(svg('title', {}, title));
  return e;
}
