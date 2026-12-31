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

/** Distance from a point to the nearest of some tracks. */
export function toTracks(rails: Rails[], px: number, py: number): number {
  let best = Infinity;
  for (const { x, y } of rails) {
    for (let i = 1; i < x.length; i++) {
      const [ax, ay, dx, dy] = [x[i - 1], y[i - 1], x[i] - x[i - 1], y[i] - y[i - 1]];
      const u = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0), 1);
      best = Math.min(best, Math.hypot(ax + dx * u - px, ay + dy * u - py));
    }
  }
  return best;
}

/** A point to the right of the track, in route coordinates. */
export function beside(route: Route, s: number, right: number): [number, number] {
  const [p, q] = [route.position(s), route.position(s + 5)];
  const l = Math.hypot(q.x - p.x, q.y - p.y);
  return [p.x + ((q.y - p.y) / l) * right, p.y - ((q.x - p.x) / l) * right];
}

/** Beside the track if there is room, otherwise on an arm from the nearest place that is clear of every track. In a tunnel, low on its wall. */
export function placeSignal(route: Route, rails: Rails[], s: number, inside = false): SignalPlace {
  if (inside) {
    const room = (o: number) => toTracks(rails, ...beside(route, s, o));
    if (room(WALLED) >= 2.1) return { head: WALLED, post: WALLED };
    // Between tracks that come together there is only room near the ground, on whichever side has more.
    const [best] = [1.8, 1.9, 2, 2.1, 2.2, 2.3].flatMap((o) => [o, -o]).sort((a, b) => room(b) - room(a));
    return { head: best, post: best, low: true };
  }
  for (let post = BESIDE; post < 30; post += 0.1) {
    if (toTracks(rails, ...beside(route, s, post)) >= CLEAR) return { head: post === BESIDE ? BESIDE : HANGING, post };
  }
  throw new Error(`No room for the signal at ${s} m`);
}
