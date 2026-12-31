import { describe, expect, it } from 'vitest';
import { clearOrbit, orbitPlace, Sight, trackside, type Place } from '../src/render/sight';
import { REGIONS } from '../src/regions';
import { Tracks } from '../src/render/signal-place';
import { routeFor, type Building, type Direction } from '../src/route-file';
import { readRegion } from './world';

const box: Building = { p: [[0, 0], [10, 0], [10, 10], [0, 10]], z: 5, top: 10, kind: 'commercial' };

it('sees over, under and past a building, but not through it', () => {
  const sight = new Sight();
  const square = { buildings: [box], decks: [], blocks: [] };
  sight.add(square);
  expect(sight.clear([-5, 5, 7], [15, 5, 7])).toBe(false);
  expect(sight.clear([-5, 5, 2], [15, 5, 2])).toBe(true);
  expect(sight.clear([-5, 5, 12], [15, 5, 12])).toBe(true);
  expect(sight.clear([-5, 12, 7], [15, 12, 7])).toBe(true);
  expect(sight.clear([5, 5, 7], [5, 5, 20])).toBe(false);
  expect(sight.clear([5, 5, 2], [5, 5, 20])).toBe(false);
  sight.remove(square);
  expect(sight.clear([-5, 5, 7], [15, 5, 7])).toBe(true);
});

it('keeps the chase view off walls, and moves away before one gets in the way', () => {
  const sight = new Sight();
  // A long wall beside the track from 0 to 100 m; the train runs east along y = 0.
  sight.add({ buildings: [{ ...box, p: [[0, 10], [100, 10], [100, 30], [0, 30]], z: 0, top: 20 }], decks: [], blocks: [] });
  const wanted = { yaw: -0.5, pitch: 0.2, distance: 40 };
  const behind: [number, number] = [-1, 0];
  const see = (x: number, ahead = 0) => clearOrbit(sight, [x, 0, 3], behind, wanted, false, ahead);
  expect(see(-60)).toBe(wanted);
  expect(see(-60, 100)).not.toBe(wanted);
  for (const x of [20, 60, 100]) {
    const [, y] = orbitPlace([x, 0, 3], behind, see(x));
    expect(y).toBeLessThan(8);
  }
});

describe.each(REGIONS)('chase view in $name', ({ id }) => {
  const { file, line, squares, buried } = readRegion(id);
  const sight = new Sight();
  for (const s of squares) sight.add(s);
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
    if (id === 'new-jersey' && way === 'south') expect(moved).toBeGreaterThan(0);
  });

  it.each(['north', 'south'] as Direction[])('has a trackside view of the train all along the line, going %s', (way) => {
    const route = routeFor(file, way);
    const masts = route.locate(line.supports.map(([, x, y]) => [x, y]));
    const tracks = new Tracks([...Object.values(file.tracks), ...line.sides]);
    for (let s = 300; s < route.length - 700; s += 400) {
      const spot = trackside(sight, route, s, masts, (x, y) => tracks.away(x, y));
      // Also just outside a tunnel, where part of the train is still in it.
      const inside = [-100, -50, 0, 50].some((d) => buried(route.position(s + d).x, route.position(s + d).y));
      expect(spot.seen, `${s}`).toBeGreaterThan(inside ? 0.7 : 0.75);
      expect(tracks.away(spot.place[0], spot.place[1]), `${s}`).toBeGreaterThan(inside ? (line.hall ? 1 : 2.2) : 4);
    }
  }, 60_000);
});
