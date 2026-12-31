import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { REGIONS, regionOf } from '../src/regions';
import type { MapFile } from '../src/ui/map/data';
import { edgesOf, Frame, Track } from '../src/ui/map/frame';
import { corners, HIGH, nameStations, placeLabels, type Box } from '../src/ui/map/labels';
import { place } from '../src/ui/map/view';

const tracks = Object.fromEntries(REGIONS.map((r) => [r.id, new Track(JSON.parse(readFileSync(`data/${r.id}/map.json`, 'utf8')) as MapFile)]));
/** The map in windows of 900 × 600, 1200 × 650 and 1440 × 800 */
const SIZES = [{ width: 484, height: 444 }, { width: 619, height: 489 }, { width: 619, height: 624 }];

function layout(id: string, size: { width: number; height: number }, marks: number, picked: string | null, letter: number) {
  const track = tracks[id];
  const frame = new Frame(track.stations.values());
  frame.fit(size, edgesOf(size.width));
  const { view } = frame;
  const stops = regionOf(id).lines[0].stops;
  const seen = stops.map((stop) => {
    const p = track.stations.get(stop)!;
    const [x, y] = place(view, p.x, p.y);
    return { id: stop, name: regionOf(id).stations.find((s) => s.id === stop)!.name, x, y, marks };
  });
  const line: number[] = [];
  for (let s = 0; s < 1e5; s += 5 * view.m) line.push(...place(view, ...track.position(s)));
  return { seen, labels: nameStations((text) => text.length * letter, seen, [stops[0], stops[stops.length - 1]], picked, line, corners(size), size) };
}

it.each(REGIONS.flatMap((r) => SIZES.flatMap((size) => [0, 1, 2].map((marks) => [r.id, size, marks] as const))))('has room for every name of %s on %o with %i marks, whichever is picked', (id, size, marks) => {
  // Letters about as wide as the real ones, and a little less or more
  for (const letter of [6.8, 7.2, 7.5]) {
    const first = layout(id, size, marks, null, letter);
    for (const picked of [null, ...(letter === 7.2 ? regionOf(id).lines[0].stops : [])]) {
      const { seen, labels } = picked === null ? first : layout(id, size, marks, picked, letter);
      expect(labels.filter((l) => !l.at), `${picked}, ${letter}`).toEqual([]);
      // Names stay where they were.
      expect(labels).toEqual(first.labels);
      if (picked !== null) continue;
      const boxes = labels.map(({ at, wide }): Box => [at!.left, at!.top, at!.left + wide, at!.top + HIGH]);
      boxes.forEach((a, i) => {
        expect(a[0] >= 0 && a[1] >= 0 && a[2] <= size.width && a[3] <= size.height).toBe(true);
        for (const b of [...corners(size), ...boxes.slice(i + 1)]) expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false);
        for (const { x, y } of seen) expect(x > a[0] && x < a[2] && y > a[1] && y < a[3]).toBe(false);
      });
    }
  }
  // Each is placed many times over, beside other tests.
}, 20_000);

it('names the picked station where there is not room for all', () => {
  const seen = [0, 1, 2, 3].map((i) => ({ id: `${i}`, name: 'Somewhere', x: 60 + i, y: 20, marks: 0 }));
  for (const { id } of seen) {
    const labels = nameStations((t) => t.length * 7, seen, ['0', '3'], id, [], [], { width: 170, height: 50 });
    expect(labels.some((l) => !l.at)).toBe(true);
    expect(labels[Number(id)].at).not.toBeNull();
  }
});

it('says where no room is left', () => {
  const spots = [0, 1, 2].map((i) => ({ x: 60 + i, y: 20, wide: 100, rank: i }));
  const labels = placeLabels(spots, [], [], 120, 44);
  expect(labels.filter(Boolean).length).toBeLessThan(3);
  expect(placeLabels([], [], [], 100, 100)).toEqual([]);
});

it('knows how far apart stations are along the line', () => {
  for (const r of REGIONS) {
    const all = r.lines[0].stops.map((id) => tracks[r.id].stations.get(id)!.s);
    expect(all).toEqual([...all].sort((a, b) => a - b));
  }
  const track = new Track({ line: '0 0 100 0 0 100', stations: { a: [50, 1], b: [100, 50] } });
  expect(track.stations.get('b')!.s - track.stations.get('a')!.s).toBe(100);
  expect(track.part(50, 150)).toEqual([50, 0, 100, 0, 100, 50]);
  expect(track.position(-5)).toEqual([0, 0]);
  expect(track.position(500)).toEqual([100, 100]);
});

it('zooms around a place, and keeps the line on the map', () => {
  const size = { width: 600, height: 500 };
  const frame = new Frame([{ x: 0, y: 0 }, { x: 20_000, y: 40_000 }]);
  frame.fit(size, edgesOf(600));
  const seen = () => [[0, 0], [20_000, 40_000]].every(([x, y]) => frame.sees({ x, y }));
  expect(seen()).toBe(true);
  frame.move(300, 300);
  expect(place(frame.view, 10_000, 20_000)).toEqual([303, 260]);
  const { matrix: [a, , , d, e, f] } = frame.view;
  const under = [(200 - e) / a, (300 - f) / d];
  frame.scale(4, [200, 300]);
  expect(place(frame.view, under[0], under[1]).map(Math.round)).toEqual([200, 300]);
  expect(seen()).toBe(false);
  frame.show({ x: 0, y: 0 });
  expect(frame.sees({ x: 0, y: 0 })).toBe(true);
  frame.move(5000, -5000);
  expect(frame.sees({ x: 0, y: 0 })).toBe(true);
  frame.scale(1e6);
  expect(frame.view.m * size.height).toBeCloseTo(500);
  frame.scale(1e-6);
  expect(frame.zoom).toBe(1);
  expect(seen()).toBe(true);
});
