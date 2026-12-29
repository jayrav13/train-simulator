import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clearOrbit, orbitPlace, Sight, type Place } from '../src/render/sight';
import { REGIONS } from '../src/regions';
import { routeFor, type Building, type Direction, type RouteFile, type SceneryFile } from '../src/route-file';

const box: Building = { p: [[0, 0], [10, 0], [10, 10], [0, 10]], z: 5, top: 10, kind: 'commercial' };

it('sees over, under and past a building, but not through it', () => {
  const sight = new Sight([box]);
  expect(sight.clear([-5, 5, 7], [15, 5, 7])).toBe(false);
  expect(sight.clear([-5, 5, 2], [15, 5, 2])).toBe(true);
  expect(sight.clear([-5, 5, 12], [15, 5, 12])).toBe(true);
  expect(sight.clear([-5, 12, 7], [15, 12, 7])).toBe(true);
  expect(sight.clear([5, 5, 7], [5, 5, 20])).toBe(false);
  expect(sight.clear([5, 5, 2], [5, 5, 20])).toBe(false);
});

describe.each(REGIONS)('chase view in $name', ({ id }) => {
  const file: RouteFile = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
  const scenery: SceneryFile = JSON.parse(readFileSync(`public/route/${id}/scenery.json`, 'utf8'));
  const sight = new Sight(scenery.buildings, scenery.decks);
  const wanted = { yaw: 0.35, pitch: 0.22, distance: 38 };
  it.each(['north', 'south'] as Direction[])('shows the locomotive wherever a trip can end, going %s', (way) => {
    const route = routeFor(file, way);
    let moved = 0;
    for (const st of route.data.stations) {
      for (let off = -50; off <= 50; off += 5) {
        const s = st.mark + off - 10;
        const p = route.position(s);
        const back = route.position(s - 5);
        const focus: Place = [p.x, p.y, p.z + 4.5];
        const d = Math.hypot(back.x - p.x, back.y - p.y);
        const behind: [number, number] = [(back.x - p.x) / d, (back.y - p.y) / d];
        const o = clearOrbit(sight, focus, behind, wanted);
        if (o !== wanted) moved++;
        expect(sight.clear(focus, orbitPlace(focus, behind, o)), `${st.name} ${off}`).toBe(true);
      }
    }
    // The station building at Trenton is over the tracks there going south.
    if (id === 'nec-trenton-pj' && way === 'south') expect(moved).toBeGreaterThan(0);
  });
});
