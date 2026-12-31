/** What part of the world the map shows, how it is turned, and how far it is zoomed. All of it is arithmetic, without a browser. */
import type { Route } from '../../sim/route';
import { clamp } from '../../sim/units';

/** Metres from the lower to the upper edge: the least there can be, while standing at a station, and the least while running */
export const SPAN = { least: 500, standing: 1500, running: 1300 };

/** Share of the map that lies ahead of the train, and of that how far up the next stop is kept */
const AHEAD = 0.7;
const STOP_AT = 0.55;

/** Kept free beyond the first and the last station, px */
const FOOT = 44;
const HEAD = 30;

export interface Size { width: number; height: number }

const at = (route: Route, s: number) => route.position(clamp(s, 0, route.length));

/** Marks of the first and last station, or the train if it is beyond them */
const ends = ({ data: { stations } }: Route, front: number) =>
  [Math.min(stations[0].mark, front), Math.max(stations[stations.length - 1].mark, front)] as const;

/** Span with the whole line on it, and room for the names at both ends. */
export function widest(route: Route, height: number): number {
  const { stations } = route.data;
  const [a, b] = [at(route, stations[0].mark), at(route, stations[stations.length - 1].mark)];
  const tall = Math.max(height, 200);
  return Math.max((Math.hypot(a.x - b.x, a.y - b.y) * tall) / (tall - HEAD - FOOT), SPAN.standing);
}

/** Span that keeps the next stop in sight and comes closer as the train does. `left` is the way to it, below zero once it was passed. */
export function wish(standing: boolean, left: number | null, most: number): number {
  if (standing || left === null) return SPAN.standing;
  return clamp(left < 0 ? (60 - left) / (1 - AHEAD) : (left + 260) / STOP_AT, SPAN.running, most);
}

/** Direction from one place to another: 0 is north, and it grows clockwise. */
const heading = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.atan2(b.x - a.x, b.y - a.y);

/** The same turn, between -π and π */
export const around = (turn: number) => turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI));

export interface View {
  /** Metres in a pixel */
  m: number;
  /** The direction that is up, clockwise from north */
  up: number;
  /** Turns metres into pixels: x = a·x + c·y + e and y = b·x + d·y + f, as a canvas does */
  matrix: [a: number, b: number, c: number, d: number, e: number, f: number];
  /** The way the front of the train points on the map, clockwise from up */
  nose: number;
}

export const place = ({ matrix: [a, b, c, d, e, f] }: View, x: number, y: number): [number, number] => [a * x + c * y + e, b * x + d * y + f];

/** The view for a train at `front`: the way of travel is up, and the line keeps to the left, as names stand on its right. */
export function look(route: Route, front: number, span: number, { width, height }: Size): View {
  const m = span / height;
  const [first, last] = ends(route, front);
  // Up is the direction of the stretch in sight, so that small bends do not shake the map; for the whole line, that from end to end.
  const near = heading(at(route, front - span * (1 - AHEAD)), at(route, front + span * AHEAD));
  const whole = clamp((span / widest(route, height) - 0.35) / 0.5, 0, 1);
  const up = near + around(heading(at(route, first), at(route, last)) - near) * whole;
  const [sin, cos] = [Math.sin(up), Math.cos(up)];
  const own = at(route, front);
  const along = (p: { x: number; y: number }) => (p.x - own.x) * sin + (p.y - own.y) * cos;
  const across = (p: { x: number; y: number }) => (p.x - own.x) * cos - (p.y - own.y) * sin;

  // How far the upper edge is ahead of the train; there is no need to see beyond the ends of the line.
  const top = along(at(route, last)) + HEAD * m;
  const bottom = along(at(route, first)) - FOOT * m;
  let ahead = Math.max(Math.min(span * AHEAD, top), bottom + span);
  if (span > top - bottom) ahead = (top + bottom + span) / 2;

  let [left, right] = [Infinity, -Infinity];
  for (let i = 0; i <= 40; i++) {
    const x = across(at(route, front + ahead - span + (span * i) / 40));
    left = Math.min(left, x);
    right = Math.max(right, x);
  }
  const least = 20 - left / m;
  const x = clamp(width * 0.27 - (left + right) / 2 / m, least, Math.max(least, width * 0.6));
  const y = ahead / m;
  return {
    m, up,
    matrix: [cos / m, -sin / m, -sin / m, -cos / m, x - (own.x * cos - own.y * sin) / m, y + (own.x * sin + own.y * cos) / m],
    nose: around(heading(at(route, front - 20), at(route, front + 20)) - up),
  };
}

/** How strongly to draw each size of street: the small ones fade as the map shows more. */
export const strength = (m: number): [number, number, number] => [
  clamp(1.05 - Math.log2(m / 8) * 0.12, 0.42, 0.85),
  clamp(1 - Math.log2(m / 12) / 4, 0, 1) * 0.62,
  clamp(1 - Math.log2(m / 8) / 3, 0, 1) * 0.46,
];

const MILE = 1609.344;
/** A round distance for the scale, not longer than so many pixels if there is one, and its name */
export function scaleOf(m: number, most: number): [metres: number, text: string] {
  const all: [number, string][] = [...[100, 200, 500].map((d): [number, string] => [d, `${d} m`]), ...[1, 2, 5, 10, 20].map((d): [number, string] => [d * MILE, `${d} mi`])];
  return all.findLast(([d]) => d / m <= most) ?? all[0];
}
