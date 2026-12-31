import type { Rails } from '../route-file';
import type { Route } from '../sim/route';

/** Usual distance from the middle of the track to a signal beside it, m */
const BESIDE = 3.1;
/** From the middle of any track to a signal post, m: half a train's width and some room to spare */
export const CLEAR = 2.5;
/** From the middle of the track to a signal in a tunnel, against the wall, m */
const WALLED = 2.4;
/** Where a signal hangs when there is no room for its post: between the tracks, above the trains, m */
const HANGING = 2.1;

export interface SignalPlace {
  /** Metres to the right of the track, for the lights and for the post */
  head: number;
  post: number;
  /** Down beside the rails, where there is no room for a train and a post */
  low?: boolean;
}

/** Tracks are looked at this many pieces at a time. */
const STRETCH = 64;

/** Some tracks of a region, cut into stretches, so that only those near a place need a close look. */
export class Tracks {
  /** What rectangle each stretch fills */
  private readonly stretches: { x: number[]; y: number[]; from: number; to: number; west: number; east: number; south: number; north: number }[] = [];

  constructor(rails: Rails[]) {
    for (const { x, y } of rails) {
      for (let from = 0; from < x.length - 1; from += STRETCH) {
        const to = Math.min(from + STRETCH, x.length - 1);
        let [west, east, south, north] = [Infinity, -Infinity, Infinity, -Infinity];
        for (let i = from; i <= to; i++) {
          west = Math.min(west, x[i]); east = Math.max(east, x[i]);
          south = Math.min(south, y[i]); north = Math.max(north, y[i]);
        }
        this.stretches.push({ x, y, from, to, west, east, south, north });
      }
    }
  }

  /** Distance from a point to the nearest track, m. */
  away(px: number, py: number): number {
    // It is no further than the nearest first point of a stretch.
    let most = Infinity;
    for (const { x, y, from } of this.stretches) most = Math.min(most, (x[from] - px) ** 2 + (y[from] - py) ** 2);
    most += 0.01; // more than is lost by rounding
    let best = Infinity;
    for (const s of this.stretches) {
      const [ew, ns] = [Math.max(s.west - px, px - s.east, 0), Math.max(s.south - py, py - s.north, 0)];
      if (ew * ew + ns * ns > most) continue;
      const { x, y } = s;
      for (let i = s.from + 1; i <= s.to; i++) {
        const [ax, ay, dx, dy] = [x[i - 1], y[i - 1], x[i] - x[i - 1], y[i] - y[i - 1]];
        const u = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0), 1);
        best = Math.min(best, Math.hypot(ax + dx * u - px, ay + dy * u - py));
      }
    }
    return best;
  }
}

/** A point to the right of the track, in route coordinates. */
export function beside(route: Route, s: number, right: number): [number, number] {
  const [p, q] = [route.position(s), route.position(s + 5)];
  const l = Math.hypot(q.x - p.x, q.y - p.y);
  return [p.x + ((q.y - p.y) / l) * right, p.y - ((q.x - p.x) / l) * right];
}

/** Beside the track if there is room, otherwise on an arm from the nearest place that is clear of every track. In a tunnel, low on its wall. */
export function placeSignal(route: Route, tracks: Pick<Tracks, 'away'>, s: number, inside = false): SignalPlace {
  if (inside) {
    const room = (o: number) => tracks.away(...beside(route, s, o));
    if (room(WALLED) >= 2.1) return { head: WALLED, post: WALLED };
    // Between tracks that come together there is only room near the ground, on whichever side has more.
    const [best] = [1.8, 1.9, 2, 2.1, 2.2, 2.3].flatMap((o) => [o, -o]).sort((a, b) => room(b) - room(a));
    return { head: best, post: best, low: true };
  }
  for (let post = BESIDE; post < 30; post += 0.1) {
    if (tracks.away(...beside(route, s, post)) >= CLEAR) return { head: post === BESIDE ? BESIDE : HANGING, post };
  }
  throw new Error(`No room for the signal at ${s} m`);
}
