import { describe, expect, it } from 'vitest';
import { beside, CLEAR, placeSignal, toTracks } from '../src/render/signal-place';
import { REGIONS } from '../src/regions';
import { buriedIn } from '../src/render/tunnels';
import { routeFor, type Direction } from '../src/route-file';
import { spread } from '../src/ui/signal-panel';
import { readRegion } from './world';

describe.each(REGIONS)('signals in $name', ({ id }) => {
  const { file, line, squares } = readRegion(id);
  const buried = buriedIn({ file, line });
  const decks = squares.flatMap((s) => s.decks);
  const rails = [...Object.values(file.tracks), ...line.sides];
  it.each(['north', 'south'] as Direction[])('stand clear of every track, going %s', (way) => {
    const route = routeFor(file, way);
    let hanging = 0;
    for (const { s } of route.data.signals) {
      if (s > route.length) continue; // behind buffers, where nothing is drawn
      const spot = route.position(s);
      const inside = buried(spot.x, spot.y);
      const { head, post, low } = placeSignal(route, rails, s, inside);
      // In a tunnel it stands closer, against the wall, but still clear of the trains.
      expect(toTracks(rails, ...beside(route, s, post)), `post at ${s}`).toBeGreaterThanOrEqual(low ? 1.65 : inside ? 2.1 : CLEAR);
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
});

it('keeps signals apart on the strip', () => {
  expect(spread([20, 60, 200], 259)).toEqual([20, 60, 200]);
  expect(spread([20, 25, 30], 259)).toEqual([20, 39, 58]);
  expect(spread([100, 257, 262], 259)).toEqual([100, 240, 259]);
});
