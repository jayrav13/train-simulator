import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { REGIONS, regionOf } from '../src/regions';
import type { MapFile } from '../src/ui/map/data';
import { edgesOf, Frame, Track } from '../src/ui/map/frame';
import { HIGH, placeLabels, type Box } from '../src/ui/map/labels';
import { brief } from '../src/ui/map/names';
import { place } from '../src/ui/map/view';

const tracks = Object.fromEntries(REGIONS.map((r) => [r.id, new Track(JSON.parse(readFileSync(`data/${r.id}/map.json`, 'utf8')) as MapFile)]));
/** The map in windows of 900 × 600, 1200 × 650 and 1440 × 800 */
const SIZES = [{ width: 484, height: 444 }, { width: 619, height: 489 }, { width: 619, height: 624 }];

function layout(id: string, size: { width: number; height: number }, marks: number) {
  const { width, height } = size;
  const track = tracks[id];
  const frame = new Frame(track.stations.values());
  frame.fit(size, edgesOf(width));
  const { view } = frame;
  const spots = regionOf(id).lines[0].stops.map((stop) => {
    const p = track.stations.get(stop)!;
    const [x, y] = place(view, p.x, p.y);
    // About as wide as the real letters
    return { x, y, wide: Math.ceil(brief(regionOf(id).stations.find((s) => s.id === stop)!.name).length * 7.2) + 12 + 26 * marks, rank: 0 };
  });
  const line: number[] = [];
  for (let s = 0; s < 1e5; s += 5 * view.m) line.push(...place(view, ...track.position(s)));
  const corners: Box[] = [[0, 0, 186, 48], [width - 112, height - 34, width, height], [width - 34, 0, width, 38]];
  return { spots, corners, labels: placeLabels(spots, line, corners, width, height) };
}

it.each(REGIONS.flatMap((r) => SIZES.flatMap((size) => [0, 1, 2].map((marks) => [r.id, size, marks] as const))))('has room for every name of %s on %o with %i marks', (id, size, marks) => {
  const { spots, corners, labels } = layout(id, size, marks);
  expect(labels.filter((l) => !l)).toEqual([]);
  const boxes = labels.map((l, i): Box => [l!.left, l!.top, l!.left + spots[i].wide, l!.top + HIGH]);
  boxes.forEach((a, i) => {
    expect(a[0] >= 0 && a[1] >= 0 && a[2] <= size.width && a[3] <= size.height, spots[i].toString()).toBe(true);
    for (const b of [...corners, ...boxes.slice(i + 1)]) expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false);
    for (const { x, y } of spots) expect(x > a[0] && x < a[2] && y > a[1] && y < a[3]).toBe(false);
  });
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
