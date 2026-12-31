import { describe, expect, it } from 'vitest';
import { beside, CLEAR, placeSignal, Tracks } from '../src/render/signal-place';
import { REGIONS } from '../src/regions';
import { buriedIn } from '../src/render/tunnels';
import { routeFor, type Direction, type Rails } from '../src/route-file';
import { spread } from '../src/ui/signal-panel';
import { readRegion } from './world';

describe.each(REGIONS)('signals in $name', ({ id }) => {
  const { file, line, squares } = readRegion(id);
  const buried = buriedIn({ file, line });
  const decks = squares.flatMap((s) => s.decks);
  const rails = [...Object.values(file.tracks), ...line.sides];
  const tracks = new Tracks(rails);
  it.each(['north', 'south'] as Direction[])('stand clear of every track, going %s', (way) => {
    const route = routeFor(file, way);
    let hanging = 0;
    for (const { s } of route.data.signals) {
      if (s > route.length) continue; // behind buffers, where nothing is drawn
      const spot = route.position(s);
      const inside = buried(spot.x, spot.y);
      const place = placeSignal(route, tracks, s, inside);
      expect(place, `place at ${s}`).toEqual(placeSignal(route, { away: (x, y) => plainly(rails, x, y) }, s, inside));
      const { head, post, low } = place;
      // In a tunnel it stands closer, against the wall, but still clear of the trains.
      expect(tracks.away(...beside(route, s, post)), `post at ${s}`).toBeGreaterThanOrEqual(low ? 1.65 : inside ? 2.1 : CLEAR);
      // The longest reaches over the yard at South San Francisco.
      expect(post, `arm at ${s}`).toBeLessThan(15);
      if (head === post) continue;
      hanging++;
      // The arm is lower than a bridge might be.
      const p = route.position(s);
      for (const { sections } of decks) for (const [ax, ay, bx, by, top] of sections) {
        if (top < p.z + 3) continue; // carries the tracks
        expect(Math.hypot((ax + bx) / 2 - p.x, (ay + by) / 2 - p.y), `bridge at ${s}`).toBeGreaterThan(8);
      }
    }
    // Where the track is between others, there is no room for a post right beside it.
    expect(hanging > 0).toBe(id === 'bay-area' || id === 'new-jersey' || (id === 'maryland' && way === 'north'));
  });

  it('find the nearest track as a look at every piece of every track does', () => {
    const route = routeFor(file, 'north');
    // At the signals, where they hang and camera 3 stands, and out in the country
    const away = [-900, -40, -11, -2.4, 0, 2.1, 3.1, 7.3, 24];
    const places = route.data.signals.filter(({ s }) => s <= route.length).flatMap(({ s }, i) => [away[i % 9], away[(i + 4) % 9]].map((o) => beside(route, s, o)));
    expect(places.length).toBeGreaterThan(20);
    expect(places.map(([x, y]) => tracks.away(x, y))).toEqual(places.map(([x, y]) => plainly(rails, x, y)));
  });
});

/** The distance to the nearest track, from a look at every piece of every track */
function plainly(rails: Rails[], px: number, py: number) {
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

it('keeps signals apart on the strip', () => {
  expect(spread([20, 60, 200], 259)).toEqual([20, 60, 200]);
  expect(spread([20, 25, 30], 259)).toEqual([20, 39, 58]);
  expect(spread([100, 257, 262], 259)).toEqual([100, 240, 259]);
});
