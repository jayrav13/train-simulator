import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { Sight } from '../src/render/sight';
import { railed, routeFor, type Direction } from '../src/route-file';
import type { Route } from '../src/sim/route';
import { ride } from './ride';
import { readRegion } from './world';

/** The most the speed of the camera beside the train may change from one picture to the next, as a share of its distance, per second */
const THROWN = 0.08;

describe.each(REGIONS)('chase camera from further out at the road and foot bridges of $name', ({ id }) => {
  const { file, squares } = readRegion(id);
  // Buildings, rail bridges, stairs and the roofs of tunnels beside the line turn the view in a way of their own, and are slow to search.
  const sight = new Sight();
  for (const s of squares) sight.add({ ...s, buildings: [], lids: [], platforms: s.platforms.map(({ roofs }) => ({ roofs })), decks: s.decks.filter((d) => !railed(d)) });

  /** What the camera goes down for, and the corners of what it is made of */
  const things = squares.flatMap((s) => [...s.decks.filter((d) => !railed(d)).flatMap((d) => d.sections), ...s.tunnels.flatMap((t) => t.sections)].flatMap(([a, b, c, d]) => [[a, b], [c, d]]).concat(s.blocks.map(([x, y]) => [x, y])));
  const CELL = 40;
  const cells = new Set(things.map(([x, y]) => `${Math.floor(x / CELL)} ${Math.floor(y / CELL)}`));
  /** Whether one is in the squares of `CELL` metres around a place */
  const spot = (x: number, y: number, reach: number) => {
    const n = Math.ceil(reach / CELL);
    for (let i = -n; i <= n; i++) for (let k = -n; k <= n; k++) if (cells.has(`${Math.floor(x / CELL) + i} ${Math.floor(y / CELL) + k}`)) return true;
    return false;
  };

  /** The parts of a route from which a view this far away can meet one, with the way down before it and up after it */
  function stretches(route: Route, distance: number, rate: number) {
    const some: { from: number; to: number; near: number }[] = [];
    const more = 100 + 45 * rate;
    for (let s = 60; s < route.length - 20; s += 20) {
      const { x, y } = route.position(s);
      if (!spot(x, y, distance + 20)) continue;
      const last = some[some.length - 1];
      if (last && s - more <= last.to) last.to = Math.min(s + more, route.length - 20); else some.push({ from: Math.max(s - more, 60), to: Math.min(s + more, route.length - 20), near: s });
    }
    return some;
  }

  // Both sides of the land in both directions, and the start of a trip. Faster than life, bridges come sooner.
  it.each((['north', 'south'] as Direction[]).flatMap((way) => [
    [way, 100, 1.4, 1], [way, 60, -1.4, 1], [way, 38, 0.35, 1.5], [way, 38, 0.35, 2], [way, 60, 1.4, 2],
  ] as const))('is never thrown about nor in a bridge, going %s, %s m away and turned by %s, at %sx', (way, distance, yaw, rate) => {
    const route = routeFor(file, way);
    const faults: string[] = [];
    const some = stretches(route, distance, rate);
    expect(some.length).toBeGreaterThan(5);
    for (const { from, to, near } of some) {
      let [last, step]: (number[] | null)[] = [null, null];
      // 45 m/s is 100 mph, more than the line allows in most places.
      const speed = Math.max(45, route.limitAt(near) * 0.44704);
      for (const { front, eye, focus } of ride(route, sight, from, to, speed, { distance, yaw }, undefined, undefined, rate)) {
        const beside = [0, 1, 2].map((i) => eye[i] - focus[i]);
        const now: number[] | null = last && beside.map((v, i) => v - last![i]);
        const jolt = now && step ? Math.hypot(...now.map((v, i) => v - step![i])) * 60 : 0;
        // A bridge that comes in all at once would set the camera going by a quarter of its way a second, from one picture to the next; before #179 by three times all of it. The first second gathers speed.
        if (jolt > distance * THROWN * rate ** 2 && front > from + speed * rate) faults.push(`${front.toFixed(0)}: ${jolt.toFixed(1)} m/s`);
        if (!sight.clear([...eye], [eye[0], eye[1], eye[2] + 0.001])) faults.push(`${front.toFixed(0)}: in a bridge`);
        [last, step] = [beside, now];
      }
    }
    expect(faults).toEqual([]);
  });
});
