import { describe, expect, it } from 'vitest';
import { Sight, trackside, type Place } from '../src/render/sight';
import { Tracks } from '../src/render/signal-place';
import { routeFor, type Building, type Direction } from '../src/route-file';
import type { Route } from '../src/sim/route';
import { readRegion } from './world';

/** Camera 3 beside a straight track that runs east along y = 0, with a support every 80 m */
const route = { length: 4000, position: (s: number) => ({ x: s, y: 0, z: 0 }) } as unknown as Route;
const masts = Array.from({ length: 49 }, (_, i) => (i + 1) * 80);
const wall = (x0: number, x1: number, y0: number, y1: number): Building => ({ p: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z: -1, top: 12, kind: 'commercial' });
const look = (buildings: Building[], toTrack: (x: number, y: number) => number = (_, y) => Math.abs(y), nose?: number) => {
  const sight = new Sight();
  sight.add({ buildings, decks: [], blocks: [] });
  return { sight, ...trackside(sight, route, 2000, masts, toTrack, nose) };
};

describe('camera 3 and what stands close to it', () => {
  // The usual place is 11 m to the right of the track, at 2040.
  const close = [wall(1700, 2400, -30, -12.5)];

  it('stays where it is without a wall, or with one that is low or further off', () => {
    const usual = look([]).place;
    expect(usual[1]).toBeCloseTo(-11);
    expect(look([wall(1700, 2400, -60, -45)]).place).toEqual(usual);
    expect(look([{ ...close[0], top: 2 }]).place).toEqual(usual);
  });

  it('takes the other side if a wall beside it would fill much of the picture', () => {
    const { sight, place, s, seen } = look(close);
    expect(s).toBe(2040);
    expect(place[1]).toBeCloseTo(11);
    expect(seen).toBe(1);
    const looks: Place[] = [-160, -80, 0, 80, 160].map((d) => [s + d, 0, 2]);
    expect(sight.walled([s, -11, 3], looks)).toBeGreaterThan(0.1);
    expect(sight.walled(place, looks)).toBe(0);
    expect(look(close, undefined, 1900).place[1]).toBeCloseTo(11);
  });

  it('minds something slim as well', () => {
    const sight = new Sight();
    sight.add({ buildings: [], decks: [], blocks: [], close: [{ from: [2030, -10], to: [2050, -10], half: 0.3, z: -1, top: 8 }] });
    expect(sight.walled([2040, -11, 3], [[2040, 0, 2]])).toBeGreaterThan(0.9);
    expect(sight.walled([2040, 11, 3], [[2040, 0, 2]])).toBe(0);
  });

  it('keeps the wall rather than see less of the train', () => {
    // On the other side a house hides part of the way.
    expect(look([...close, wall(1900, 1980, 4, 9), wall(2100, 2180, 4, 9)]).place[1]).toBeCloseTo(-11);
  });

  it('has none beside it at a stop in the Bay Area if another place shows the train as well', () => {
    const { file, line, squares } = readRegion('bay-area');
    const sight = new Sight();
    for (const s of squares) sight.add(s);
    const tracks = new Tracks([...Object.values(file.tracks), ...line.sides]);
    const faults: string[] = [];
    for (const way of ['north', 'south'] as Direction[]) {
      const own = routeFor(file, way);
      const posts = own.locate(line.supports.map(([, x, y]) => [x, y]));
      for (const { id, name, mark } of own.data.stations) {
        // Made by hand: what the map has there is not what stands there.
        if (id === '22nd-street') continue;
        const { place } = trackside(sight, own, mark + 180, posts, (x, y) => tracks.away(x, y), mark);
        const t = own.position(mark - 10);
        const share = sight.walled(place, [[t.x, t.y, t.z + 2]]);
        // At Millbrae, going south, the hall of the station took 40% of it (#309).
        if (share > 0.15) faults.push(`${name} ${way}: ${(share * 100).toFixed(0)}%`);
      }
    }
    expect(faults).toEqual([]);
  });
});
