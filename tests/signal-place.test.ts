import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beside, CLEAR, placeSignal, toTracks } from '../src/render/signal-place';
import { REGIONS } from '../src/regions';
import { routeFor, type Direction, type RouteFile, type SceneryFile } from '../src/route-file';
import { spread } from '../src/ui/signal-panel';

describe.each(REGIONS)('signals in $name', ({ id }) => {
  const file: RouteFile = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
  const scenery: SceneryFile = JSON.parse(readFileSync(`public/route/${id}/scenery.json`, 'utf8'));
  const rails = [...Object.values(file.tracks), ...scenery.sides];
  it.each(['north', 'south'] as Direction[])('stand clear of every track, going %s', (way) => {
    const route = routeFor(file, way);
    let hanging = 0;
    for (const { s } of route.data.signals) {
      const { head, post } = placeSignal(route, rails, s);
      expect(toTracks(rails, ...beside(route, s, post)), `post at ${s}`).toBeGreaterThanOrEqual(CLEAR);
      expect(post, `arm at ${s}`).toBeLessThan(12);
      if (head === post) continue;
      hanging++;
      // The arm is lower than a bridge might be.
      const p = route.position(s);
      for (const { sections } of scenery.decks) for (const [ax, ay, bx, by, top] of sections) {
        if (top < p.z + 3) continue; // carries the tracks
        expect(Math.hypot((ax + bx) / 2 - p.x, (ay + by) / 2 - p.y), `bridge at ${s}`).toBeGreaterThan(8);
      }
    }
    expect(hanging > 0).toBe(id === 'caltrain-sj-mv');
  });
});

it('keeps signals apart on the strip', () => {
  expect(spread([20, 60, 200], 259)).toEqual([20, 60, 200]);
  expect(spread([20, 25, 30], 259)).toEqual([20, 39, 58]);
  expect(spread([100, 257, 262], 259)).toEqual([100, 240, 259]);
});
