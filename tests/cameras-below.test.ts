import { describe, expect, it } from 'vitest';
import { make } from '../src/render/landmarks/new-york-penn';
import { Sight, type Place } from '../src/render/sight';
import { REGIONS } from '../src/regions';
import { routeFor, type Direction } from '../src/route-file';
import { HALF, ride } from './ride';
import { readRegion } from './world';

/** A tunnel is this wide at most, from its middle to its wall, m */
const WALL = 6;

describe.each(REGIONS)('chase camera below ground in $name', ({ id }) => {
  const { file, line, squares } = readRegion(id);
  const york = id === 'new-jersey' ? make({ file, line } as Parameters<typeof make>[0]) : null;
  const sight = new Sight();
  for (const s of squares) sight.add(s, york?.ceiling);
  if (york) sight.add(york.sight!);

  it.each((['north', 'south'] as Direction[]).flatMap((way) => [[0.35, 0.22, 38], [-0.35, 0.22, 38], [1.4, 0.1, 38], [0.35, 0.05, 60]].map(([yaw, pitch, distance]) => ({ way, yaw, pitch, distance }))))(
    'stays in the tunnel or hall with the train going $way, from $yaw, $pitch and $distance', ({ way, ...view }) => {
      const route = routeFor(file, way);
      const below = (s: number) => { const { x, y, z } = route.position(s - HALF); return sight.ceiling([x, y, z]) !== null || sight.bore([x, y, z]) !== null; };
      // Where the train has been below ground for a while, and will be. Of long stretches both ends are ridden.
      const deep: [number, number][] = [];
      for (let s = 250; s < route.length - 10; s += 10) {
        if (![-90, -60, -30, 0, 30, 60].every((d) => s + d > route.length || below(s + d))) continue;
        if (deep.length && deep.at(-1)![1] === s - 10) deep.at(-1)![1] = s; else deep.push([s, s]);
      }
      const rides = deep.flatMap(([a, b]): [number, number][] => (b - a > 1600 ? [[a, a + 800], [b - 800, b]] : [[a, b]]));
      const out: string[] = [];
      for (const [from, to] of rides) {
        for (const { front, eye, focus } of ride(route, sight, from, to, 15, view)) {
          const roof = sight.ceiling([...eye] as Place);
          const mouth = sight.ceiling([...focus] as Place) === null;
          const near = Math.min(...[0, 10, 20, 30, 40, 50, 60].map((d) => { const p = route.position(Math.max(front - HALF - d, 0)); return Math.hypot(p.x - eye[0], p.y - eye[1]); }));
          if (roof === null ? !(mouth || sight.bore([...eye] as Place)) || near > WALL + 5 : eye[2] > roof) out.push(`${Math.round(front)}: ${near.toFixed(1)}`);
        }
      }
      expect(out.length, out.filter((_, i) => i % 60 === 0).slice(0, 12).join(', ')).toBe(0);
    });
});
