import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Cameras } from '../src/render/cameras';
import { screenedAt, sees, Sight, trackside, walledAt, type Place } from '../src/render/sight';
import { landmarks, without } from '../src/render/landmarks';
import { Tracks } from '../src/render/signal-place';
import { at, type TrainView } from '../src/render/train-view';
import { routeFor, type Building, type Direction } from '../src/route-file';
import type { Route } from '../src/sim/route';
import type { Train } from '../src/sim/train';
import { HALF } from './ride';
import { readRegion } from './world';

afterEach(() => { vi.unstubAllGlobals(); });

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
    expect(sight.screened([2040, -11, 3], [2040, 0, 2.5])).toBe(true);
    expect(sight.screened([2040, 11, 3], [2040, 0, 2.5])).toBe(false);
  });

  it('keeps the wall rather than see less of the train', () => {
    // On the other side a house hides part of the way.
    expect(look([...close, wall(1900, 1980, 4, 9), wall(2100, 2180, 4, 9)]).place[1]).toBeCloseTo(-11);
  });

  it('takes the other side also where no place shows the train all the way', () => {
    // Things over the track, which hide part of the way from everywhere
    const { place, seen } = look([...close, ...Array.from({ length: 12 }, (_, i) => wall(1600 + i * 80, 1625 + i * 80, -2, 2))]);
    expect(seen).toBeLessThan(0.95);
    expect(place[1]).toBeCloseTo(11);
  });

  it('does not mind what hides track that a standing train has behind it', () => {
    // From the other side at 2040 it hides a little of the way, but not from the next place.
    const hut = wall(1868, 1881, 0.5, 3);
    expect(look([...close, hut]).s).toBe(2120);
    expect(look([...close, hut], undefined, 1900).s).toBe(2040);
  });

  it('takes the place before if that has no wall, unless the train is nearly there', () => {
    const both = (from: number) => [wall(from, 2400, -30, -12.5), wall(from, 2400, 12.5, 30)];
    expect(look(both(2000)).s).toBe(1960);
    const sight = new Sight();
    sight.add({ buildings: both(2000), decks: [], blocks: [] });
    // The train is at 1890 here, 70 m before that place.
    expect(trackside(sight, route, 2070, masts, (_, y) => Math.abs(y)).s).toBe(2040);
  });

  it('takes the other side if something hides the train where it is now, unless that hides more of its way', () => {
    // The train is at 1820, and a house hides it from the right only there.
    const house = wall(1850, 1860, -3, -1.6);
    const at = (...more: Building[]) => { const { sight, place } = look([house, ...more]); return [place[1], sees(sight, route, place, 1820)]; };
    expect(at()).toEqual([expect.closeTo(11), true]);
    expect(at(wall(2000, 2010, 4, 9))).toEqual([expect.closeTo(-11), false]);
  });

  it('stands on the platform, ahead of a train that a row of columns hides from beside the line', () => {
    const sight = new Sight();
    const row = (y: number) => Array.from({ length: 400 }, (_, i) => ({ from: [1600 + i * 2, y] as [number, number], to: [1600 + i * 2, y] as [number, number], half: 0.6, z: -1, top: 8 }));
    sight.add({ buildings: [], decks: [], blocks: [], close: [...row(8), ...row(-8)] });
    const away = (_: number, y: number) => Math.abs(y);
    const { s, place } = trackside(sight, route, 2080, masts, away, 1900);
    expect(s).toBeGreaterThan(1930);
    expect(s).toBeLessThan(2001);
    expect(Math.abs(place[1])).toBeLessThan(4.1);
    expect(screenedAt(sight, route, place, 1900)).toBe(0);
    // Not for a train on its way, which would rush by so close
    expect(Math.abs(trackside(sight, route, 2080, masts, away).place[1])).toBeCloseTo(11);
  });

  it.each([['new-jersey', 'Newark Penn Station'], ['bay-area', '22nd Street']])('sees the locomotive free of walls and columns in %s at %s', async (id, name) => {
    const { file, line, squares } = readRegion(id);
    const own = await landmarks({ region: id, file, line } as unknown as Parameters<typeof landmarks>[0]);
    const sight = new Sight();
    for (const s of squares) sight.add(without(s, own));
    for (const { sight: more } of own) if (more) sight.add(more);
    const tracks = new Tracks([...Object.values(file.tracks), ...line.sides]);
    for (const way of ['north', 'south'] as Direction[]) {
      const along = routeFor(file, way);
      const { mark } = along.data.stations.find((s) => s.name === name)!;
      const { place } = trackside(sight, along, mark + 180, along.locate(line.supports.map(([, x, y]) => [x, y])), (x, y) => tracks.away(x, y), mark);
      expect(sees(sight, along, place, mark)).toBe(true);
      expect(screenedAt(sight, along, place, mark)).toBe(0);
      expect(walledAt(sight, along, place, mark)).toBeLessThanOrEqual(0.1);
    }
  });

  it('has none beside it at a stop in the Bay Area, chosen there or on the way in, if another place shows the train as well', () => {
    const { file, line, squares } = readRegion('bay-area');
    const sight = new Sight();
    for (const s of squares) sight.add(s);
    const tracks = new Tracks([...Object.values(file.tracks), ...line.sides]);
    vi.stubGlobal('performance', { now: () => 1000 });
    const faults: string[] = [];
    for (const way of ['north', 'south'] as Direction[]) {
      const own = routeFor(file, way);
      const posts = own.locate(line.supports.map(([, x, y]) => [x, y]));
      for (const { id, name, mark } of own.data.stations) {
        // Made by hand: what the map has there is not what stands there.
        if (['san-francisco', '22nd-street', 'san-jose-diridon'].includes(id)) continue;
        for (const back of [0, 300]) {
          const cameras = new Cameras(new THREE.PerspectiveCamera(), { addEventListener() { /* no player */ } } as unknown as HTMLElement);
          cameras.begin(posts, sight, (x, y) => tracks.away(x, y), []);
          cameras.mode = 'trackside';
          const step = (front: number, speed: number) => cameras.update({ front, speed, length: 200, route: own } as unknown as Train, {
            loco: new THREE.Object3D(), nose: () => ({ position: at(own, front), ahead: at(own, front + 30) }), centre: (v: THREE.Vector3) => v.copy(at(own, front - HALF)),
          } as unknown as TrainView, 0);
          for (let s = mark - back; s < mark; s += 20) step(s, 20);
          step(mark, 0);
          const { x, y, z } = cameras.camera.position;
          // At Millbrae, going south, the hall of the station took 40% of it (#309), and at San Mateo, going north, a house if chosen on the way.
          const share = walledAt(sight, own, [x, -z, y], mark);
          if (share > 0.15) faults.push(`${name} ${way}, from ${back} m before: ${(share * 100).toFixed(0)}%`);
        }
      }
    }
    expect(faults).toEqual([]);
  });
});
