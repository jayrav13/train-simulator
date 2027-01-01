/** Names of stations beside their dots, never one over another. */
import { clamp } from '../../sim/units';
import type { Kind } from './stops';

export const FONT = 'system-ui, sans-serif';

/** Width of a text in a font, px */
export type Measure = (text: string, font: string) => number;

/** Without the words that are not needed to tell stations apart, for where there is little room */
export const brief = (name: string) => name.replace(' Station', '').replace(' Liberty', '').replace(' Junction', ' Jct').replace('San Jose ', '');

/** Where the train goes, as short as the title of the map needs it */
export const title = (name: string) => brief(name).replace('South San ', 'S San ').replace(' Avenue', ' Ave');

export interface Lines { lines: string[]; wide: number }

/** A text on one line, or on two of about the same length if it is wider than this. */
export function wrap(measure: Measure, text: string, most: number, font: string): Lines {
  const one = { lines: [text], wide: measure(text, font) };
  const words = text.split(' ');
  if (one.wide <= most || words.length < 2) return one;
  return words.slice(1).map((_, i) => {
    const lines = [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')];
    return { lines, wide: Math.max(...lines.map((t) => measure(t, font))) };
  }).reduce((a, b) => (b.wide < a.wide ? b : a));
}

export interface Dot { name: string; x: number; y: number; kind: Kind; note: string; rank: number }
export interface Name {
  dot: Dot;
  lines: string[];
  note: string;
  font: string;
  /** Height of a line */
  line: number;
  /** Where the text begins, or ends if it stands on the left */
  x: number;
  right: boolean;
  top: number;
  bottom: number;
  wide: number;
}

/** Where names may stand, and where the train is */
export interface Room { width: number; top: number; bottom: number; train: [x: number, y: number] }

/** Whether a dot at this height gets a name. The next stop is named at the upper edge instead where this says no, so both must ask here. */
export const named = (y: number, height: number) => y > 4 && y < height;

/** This and the next stop */
export const isMain = (kind: Kind) => kind === 'here' || kind === 'next';
export const NOTE = { font: `500 12px ${FONT}`, line: 15 };

/** Kept free between a name and the edge of the map, px */
export const EDGE = 6;

/** How far a name may be moved from the middle of its dot, best first */
const both = (...all: number[]) => all.flatMap((d) => (d ? [d, -d] : [0]));
const CLOSE = both(0, 3, 6, 9, 12, 16, 20);
const FAR = both(25, 30, 36);
const ALONE = both(0, 5, 10, 15, 20, 26, 33);

/**
 * Places the most important names first. One that finds no room is left out, and its dot stays. The next stop has the
 * highest rank, so it always finds room. With `tight`, every name is short and on one line. A name beside the train
 * begins to the side of it. Names stand on the right, or on the left where there is no room for them, and never leave
 * the map: where neither side has room, as at a dot near the edge, they begin at the edge instead.
 */
export function placeNames(measure: Measure, dots: Dot[], { width, top, bottom, train: [tx, ty] }: Room, tight: boolean): Name[] {
  const placed: Name[] = [];
  for (const dot of [...dots].sort((a, b) => b.rank - a.rank)) {
    const main = isMain(dot.kind);
    const font = main ? `700 15px ${FONT}` : `600 13px ${FONT}`;
    const line = main ? 17 : 15;
    const gap = main ? 14 : 11;
    const below = dot.note ? measure(dot.note, NOTE.font) : 0;
    const fit = (right: boolean, aside = 0) => {
      const room = (right ? width - dot.x : dot.x) - gap - EDGE - aside;
      let text = tight ? wrap(measure, brief(dot.name), Infinity, font) : wrap(measure, dot.name, room, font);
      if (text.wide > room) text = wrap(measure, brief(dot.name), room, font);
      const wide = Math.max(text.wide, below);
      return { right, text, wide, spare: room - wide };
    };
    // Without the train in it, as the side would change while that goes by.
    const [first, other] = [fit(dot.x < width * 0.58), fit(dot.x >= width * 0.58)];
    const { right, ...wish } = first.spare >= 0 || first.spare >= other.spare ? first : other;
    const beyond = Math.abs(ty - dot.y) < 16 ? clamp((tx - dot.x) * (right ? 1 : -1), 0, 14) : 0;
    const off = gap + beyond;
    // In two lines rather than below the train
    const { text, wide } = beyond > wish.spare ? fit(right, beyond) : wish;
    const x = right ? clamp(dot.x + off, EDGE, Math.max(width - EDGE - wide, EDGE)) : clamp(dot.x - off, Math.min(EDGE + wide, width - EDGE), width - EDGE);
    // The main ones go further from their dot, and in the end without what is said below them.
    const tries: [string, number[]][] = [[dot.note, CLOSE]];
    if (main) tries.push([dot.note, FAR], ['', ALONE]);
    search: for (const [note, moves] of tries) for (const move of moves) {
      const high = text.lines.length * line + (note ? NOTE.line : 0);
      const t = clamp(dot.y - high / 2 + move, top, Math.max(top, bottom - high));
      if (Math.abs(t + high / 2 - dot.y) > high / 2 + (main ? 26 : 14)) continue;
      // In the same order as their dots
      const free = placed.every((p) => (dot.y <= p.dot.y && t + high + 2 <= p.top) || (dot.y >= p.dot.y && t >= p.bottom + 2));
      if (!free) continue;
      placed.push({ dot, lines: text.lines, note, font, line, x, right, top: t, bottom: t + high, wide: note ? wide : text.wide });
      break search;
    }
  }
  return placed;
}
