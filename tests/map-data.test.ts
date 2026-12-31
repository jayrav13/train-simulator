import { readFileSync, statSync } from 'node:fs';
import { expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { routeFor, type RouteFile } from '../src/route-file';
import { decode, patches, type MapFile } from '../src/ui/map/data';
import { Track } from '../src/ui/map/frame';

const nearest = (route: ReturnType<typeof routeFor>, [x, y]: number[]) => {
  const [s] = route.locate([[x, y]]);
  const p = route.position(s);
  return Math.hypot(p.x - x, p.y - y);
};

it.each(REGIONS.map((r) => r.id))('has a map of %s that fits its line (if not: npm run route:map)', (id) => {
  const path = `data/${id}/map.json`;
  const map: MapFile = JSON.parse(readFileSync(path, 'utf8'));
  const route = routeFor(JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8')) as RouteFile, 'north');
  expect(map.length).toBe(Math.round(route.length));
  expect(Object.keys(map.stations)).toEqual(route.data.stations.map((s) => s.id));
  for (const { id: station, mark } of route.data.stations) {
    const p = route.position(mark);
    expect(Math.hypot(p.x - map.stations[station][0], p.y - map.stations[station][1]), station).toBeLessThan(1);
  }

  // Career draws the line from the map, as it can show a region that is not loaded.
  const [line, ...more] = decode(map.line);
  expect(more).toEqual([]);
  for (let i = 0; i < line.length; i += 2) expect(nearest(route, line.slice(i, i + 2))).toBeLessThan(2);
  const track = new Track(map);
  for (const [station, { s, ...p }] of track.stations) {
    const [x, y] = track.position(s);
    expect(Math.hypot(p.x - x, p.y - y), station).toBeLessThan(4);
  }

  // It is fetched while the train already runs.
  expect(statSync(path).size).toBeLessThan(100_000);
  expect(map.streets).toHaveLength(3);
  for (const text of [...map.streets, map.sides, map.water]) for (const way of decode(text)) {
    expect(way.length % 2).toBe(0);
    expect(way.length).toBeGreaterThanOrEqual(4);
    expect(way.every(Number.isInteger)).toBe(true);
  }
  // Streets are known along the line, and side tracks lie beside it.
  for (const way of decode(map.sides)) expect(nearest(route, way)).toBeLessThan(400);
  const near = decode(map.streets[2]).filter((way) => nearest(route, way) < 2000);
  expect(near.length).toBeGreaterThan(50);
});

it('reads ways, and keeps those close together in one patch', () => {
  const ways = decode('10-20 5 5-15 0,9000 1 1 1');
  expect(ways).toEqual([[10, -20, 15, -15, 0, -15], [9000, 1, 9001, 2]]);
  expect(decode('')).toEqual([]);
  expect(patches([...ways, [30, -40, 40, -30]])).toEqual([
    { x0: 0, y0: -40, x1: 40, y1: -15, ways: [ways[0], [30, -40, 40, -30]] },
    { x0: 9000, y0: 1, x1: 9001, y1: 2, ways: [ways[1]] },
  ]);
});
