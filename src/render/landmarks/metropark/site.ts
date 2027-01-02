import type { RouteFile } from '../../../route-file';
import { Site as Bent, type Space } from '../new-brunswick/site';
import { ANCHOR, FOUR, ONE, TWO, type Flat, type Side } from './plan';

/** The measure of the station, which bends and falls with track 1 as the one of New Brunswick does */
export class Site extends Bent {
  constructor(file: Pick<RouteFile, 'tracks' | 'step'>) { super(file, ANCHOR); }

  /** Route coordinates on the map alone */
  flat(u: number, o: number): Flat { const [x, y] = this.route(u, o, 0); return [x, y]; }

  /** The same measure, but straight and level as the rails are at one place: for what does not bend or fall with them */
  flatAt(u0: number): Space { const f = this.level(u0); return (u, o, h) => f(u - u0, o, h); }

  /** Height of the rails above the sea */
  rail(u: number) { return this.route(u, 0, 0)[2]; }
}

export const SIDES = { one: ONE, two: TWO };
export type Way = keyof typeof SIDES;

/** A place so far from the middle of a platform's own track, towards its back */
export const across = (way: Way, out: number) => (way === 'one' ? -out : FOUR + out);
/** Everything between two such places, whichever way round that platform has them */
export const span = (way: Way, a: number, b: number): Flat => { const [x, y] = [across(way, a), across(way, b)]; return x < y ? [x, y] : [y, x]; };
/** The way its track lies, seen from the platform: towards larger or smaller `o` */
export const facing = (way: Way): 1 | -1 => (way === 'one' ? 1 : -1);

/** Ends of pieces of at most about `every` metres between two places, with cuts at others */
export function cuts([from, to]: Flat, every: number, also: number[] = []): Flat[] {
  const at = [from, ...also.filter((u) => u > from + 0.05 && u < to - 0.05), to].sort((a, b) => a - b);
  return at.slice(1).flatMap((b, i) => {
    const a = at[i];
    const n = Math.max(Math.round((b - a) / every), 1);
    return Array.from({ length: n }, (_, k): Flat => [a + ((b - a) * k) / n, a + ((b - a) * (k + 1)) / n]);
  });
}

export const within = (list: Flat[], u: number) => list.findIndex(([a, b]) => u > a && u < b);

/** The pieces of a roof from column to column, and what each has behind it */
export function bays(side: Side) {
  const edges = [...side.rooms, ...side.doors, ...side.notches].flat();
  return cuts(side.roof, 6.1, edges).map(([a, b], i) => {
    const m = (a + b) / 2;
    return { i, u: [a, b] as Flat, m, room: within(side.rooms, m), door: within(side.doors, m) >= 0, notch: within(side.notches, m) >= 0 };
  });
}
export type Bay = ReturnType<typeof bays>[number];
