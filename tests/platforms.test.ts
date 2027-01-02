import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { girder } from '../src/render/bridges';
import { without, type Landmark } from '../src/render/landmarks';
import { platforms } from '../src/render/platforms';
import { clearOrbit, Sight, type Place } from '../src/render/sight';
import type { Square } from '../src/render/world-file';
import type { Platform, RouteFile } from '../src/route-file';

// Drawn on a canvas, which Node does not have
vi.mock('../src/render/textures', () => ({ concrete: () => null }));

const file = { look: { platformHeight: 1.2 } } as RouteFile;
const platform = {
  name: 'Somewhere', p: [], top: [], strip: [], wall: [], rails: [[[0, 0, 1], [20, 0, 1]]], benches: [[5, 1, 0, 1]],
  roofs: [{ s: [[0, 6, 0, 2, 4.5], [60, 6, 60, 2, 4.5]], form: 0, rows: 1, posts: [[10, 4, 0, 1.2, 4.5]] }],
} as unknown as Platform;
const square = { platforms: [platform] } as unknown as Square;

describe('platforms made by rule', () => {
  it('draws railings and benches again in the next region', () => {
    const bars = () => [...platforms(file)(square)].filter((o) => o instanceof THREE.InstancedMesh);
    const points = (o: THREE.InstancedMesh) => o.geometry.getAttribute('position').array.length;
    const first = bars();
    expect(first.length).toBeGreaterThan(0);
    // What `keepOnCard` does once the card has a shape
    for (const o of first) { for (const a of Object.values(o.geometry.attributes)) (a as THREE.BufferAttribute).array = new Float32Array(0); o.geometry.dispose(); }
    for (const o of bars()) expect(points(o)).toBeGreaterThan(0);
  });

  it('roofs stand between a camera above and the train beside them, and leave the other side free', () => {
    const sight = new Sight();
    const train: Place = [30, 0, 2.5];
    sight.add({ buildings: [], decks: [], blocks: [], platforms: [platform] });
    expect(sight.clear(train, [30, 12, 9])).toBe(false);
    expect(sight.clear(train, [30, -12, 9])).toBe(true);
    const wanted = { yaw: -0.35, pitch: 0.22, distance: 38 };
    // Behind the train to the west, where a turn to the right is the side of the roof
    expect(clearOrbit(sight, train, [-1, 0], wanted, false, 0)).toEqual({ ...wanted, yaw: 0.35 });
    // One that passes leaves the view alone.
    expect(clearOrbit(sight, train, [-1, 0], wanted, false, 0, undefined, false)).toBe(wanted);
  });
});

it('a station made by hand takes away what its own masts do not stand on', () => {
  const blocks = [[0, 0, 0, 1, 1, 0, 1], [0, 0, 0, 1, 1, 0, 1, 0, 500], [0, 0, 0, 1, 1, 0, 1, 0, 900]] as Square['blocks'];
  const s = { platforms: [], buildings: [], tunnels: [], decks: [], blocks } as unknown as Square;
  expect(without(s, [{ parts: [], roofs: [[400, 600]] } as unknown as Landmark]).blocks).toEqual([blocks[0], blocks[2]]);
});

it('a girder ends where a platform begins, and goes on behind it', () => {
  // Along x, 4 m wide, with its left edge at y = 2
  const bridge = { sections: [[0, 2, 0, -2, 5], [10, 2, 10, -2, 5]] } as Parameters<typeof girder>[0];
  const beside = (x0: number, x1: number, y = 1.7, rail = 5.85) => ({ p: [[x0, y], [x1, y], [x1, 6], [x0, 6]] as [number, number][], wall: Array.from({ length: 4 }, (): [number, number] => [rail, 0]) });
  const left = (k: number, ...platforms: ReturnType<typeof beside>[]) => girder(bridge, 1, k, 0.35, 1.15, platforms, 0.2).map((p) => p.map((v) => +v.toFixed(6)));
  expect(left(0, beside(2, 6))).toEqual([[0, 0.2], [0.6, 1]]);
  expect(left(0, beside(-5, 15))).toEqual([]);
  // The other side of the bridge, a platform that stands clear of it, and those far above and below
  expect(left(1, beside(2, 6))).toEqual([[0, 1]]);
  for (const p of [beside(2, 6, 2.1), beside(2, 6, 1.7, 12), beside(2, 6, 1.7, 0)]) expect(left(0, p)).toEqual([[0, 1]]);
});
