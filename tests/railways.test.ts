import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { railed } from '../src/route-file';
import type { Square } from '../src/render/world-file';
import type { WorldData } from '../src/render/load';
import { readRegion } from './world';

describe('BART beside the line at Millbrae and before San Bruno', () => {
  const { file, line, squares } = readRegion('bay-area');
  const theirs = line.sides.filter((t) => t.gauge);
  const main = Object.values(file.tracks).flatMap((t) => t.x.map((x, i) => [x, t.y[i], t.z[i]]));
  const platforms = squares.flatMap((s) => s.platforms);
  /** How far a place is from the nearest of some points */
  const from = (x: number, y: number, p: readonly (readonly number[])[]) => p.reduce((least, [u, v]) => Math.min(least, Math.hypot(u - x, v - y)), Infinity);

  it('has wider tracks, with room between them and ours', () => {
    expect(theirs.length).toBeGreaterThan(10);
    for (const t of theirs) {
      expect(t.gauge).toBe(1.676);
      t.x.forEach((x, i) => { if (i % 2 === 0) expect(from(x, t.y[i], main)).toBeGreaterThan(5); });
    }
  });

  it('climbs no steeper than trains do', () => {
    for (const t of theirs) t.z.forEach((z, i) => { if (i) expect(Math.abs(z - t.z[i - 1]) / file.step).toBeLessThan(0.045); });
  });

  it('has its third rail on the side away from a platform', () => {
    let beside = 0;
    for (const t of theirs) for (const [a, b, side] of t.third ?? []) {
      expect(b).toBeGreaterThan(a);
      for (let i = Math.max(Math.round(a / file.step), 1); i < Math.min(b / file.step, t.x.length - 1); i++) {
        const [dx, dy] = [t.x[i + 1] - t.x[i - 1], t.y[i + 1] - t.y[i - 1]];
        const k = (side * 1.5) / Math.hypot(dx, dy);
        const edge = platforms.flatMap((p) => p.p).filter(([x, y]) => Math.hypot(x - t.x[i], y - t.y[i]) < 4);
        if (!edge.length) continue;
        beside++;
        expect(from(t.x[i] - dy * k, t.y[i] + dx * k, edge)).toBeGreaterThan(from(t.x[i], t.y[i], edge));
      }
    }
    expect(beside).toBeGreaterThan(40);
  });

  it('crosses itself on viaducts with room for a train below', () => {
    let crossings = 0;
    for (const d of squares.flatMap((s) => s.decks)) {
      if (d.kind !== 'viaduct') continue;
      expect(railed(d)).toBe(true);
      for (const [lx, ly, rx, ry, top] of d.sections) for (const t of theirs) t.x.forEach((x, i) => {
        if (Math.hypot((lx + rx) / 2 - x, (ly + ry) / 2 - t.y[i]) > 2 || t.z[i] > top - 2) return;
        crossings++;
        expect(top - d.depth - t.z[i]).toBeGreaterThan(4);
      });
    }
    expect(crossings).toBeGreaterThan(0);
  });
});

describe('roofs of tunnels, low walls and the third rail', () => {
  // Textures are drawn on a canvas, which there is none of here.
  let make: (square: Square) => Generator<THREE.Object3D | void | undefined>;
  let track: typeof import('../src/render/track').track;
  beforeAll(async () => {
    vi.doMock('../src/render/textures', () => ({ concrete: () => new THREE.Texture(), stones: () => ({}) }));
    track = (await import('../src/render/track')).track;
    make = (await import('../src/render/trackside')).trackside() as typeof make;
  });
  const built = (square: Partial<Square>) => [...make(square as Square)].filter((m): m is THREE.Mesh<THREE.BufferGeometry> => m instanceof THREE.Mesh);
  const hits = (meshes: THREE.Mesh[], eye: [number, number, number], way: [number, number, number]) => {
    for (const m of meshes) m.updateMatrixWorld(true);
    // One looks through the veils that make it dark inside.
    const firm = meshes.filter((m) => !(m.material as THREE.Material).transparent);
    return new THREE.Raycaster(new THREE.Vector3(...eye), new THREE.Vector3(...way)).intersectObjects(firm)[0];
  };
  // 10 m wide, 40 m long to the north, and 5 m high where it begins
  const lid = Array.from({ length: 9 }, (_, i): [number, number, number, number, number, number] => [-5, i * 5, 5, i * 5, 5 - i * 0.2, -1]);

  it('shut from above and from the sides, with a frame around the way in, and darker from metre to metre behind it', () => {
    const meshes = built({ lids: [lid] });
    expect(hits(meshes, [0, 30, -20], [0, -1, 0]).point.y).toBeCloseTo(4.2, 1);
    expect(hits(meshes, [30, 1, -20], [-1, 0, 0]).point.x).toBeCloseTo(5, 1);
    expect(hits(meshes, [-30, 1, -20], [1, 0, 0]).point.x).toBeCloseTo(-5, 1);
    // From before the mouth one looks 15 m in.
    expect(hits(meshes, [0, 2, 10], [0, 0, -1]).point.z).toBeCloseTo(-15, 1);
    for (const eye of [[0, 4.8, 10], [4.7, 2, 10], [-4.7, 2, 10]] as [number, number, number][]) expect(hits(meshes, eye, [0, 0, -1]).point.z).toBeCloseTo(0.3, 1);
    const veils = meshes.filter((m) => (m.material as THREE.Material).transparent);
    expect(veils).toHaveLength(1);
    veils[0].updateMatrixWorld(true);
    expect(new THREE.Raycaster(new THREE.Vector3(0, 2, 10), new THREE.Vector3(0, 0, -1)).intersectObjects(veils).length).toBeGreaterThan(10);
  });

  it('a wall is as high as the file says, on both sides', () => {
    const meshes = built({ barriers: [[[0, 0, -1, 1], [0, 20, -1, 1]]] });
    expect(hits(meshes, [-5, 0, -10], [1, 0, 0]).point.x).toBeCloseTo(-0.1, 2);
    expect(hits(meshes, [5, 0, -10], [-1, 0, 0]).point.x).toBeCloseTo(0.1, 2);
    expect(hits(meshes, [0, 9, -10], [0, -1, 0]).point.y).toBeCloseTo(1, 2);
  });

  it('the cover of a third rail is seen from above and behind, and the rail from the track, on either side', () => {
    // North along x = 0, with the rails at 0 m
    const north = (x: number) => ({ x: Array(21).fill(x), y: Array.from({ length: 21 }, (_, i) => i * 5), z: Array(21).fill(0) });
    for (const side of [1, -1] as const) {
      const data = { file: { step: 5, tracks: { 1: north(50) } }, line: { sides: [{ ...north(0), gauge: 1.676, third: [[0, 100, side]] }] } };
      const meshes = track(data as unknown as Pick<WorldData, 'file' | 'line'>).flatMap(({ make: parts }) => [...parts()]).filter((m): m is THREE.Mesh<THREE.BufferGeometry> => m instanceof THREE.Mesh && !(m instanceof THREE.InstancedMesh));
      const x = (v: number) => -side * v; // to the left is west
      expect(hits(meshes, [x(1.6), 3, -50], [0, -1, 0]).point.y).toBeCloseTo(0.25, 2);
      expect(hits(meshes, [x(5), 0.1, -50], [side, 0, 0]).point.x).toBeCloseTo(x(1.66), 2);
      expect(hits(meshes, [x(1), 0.1, -50], [-side, 0, 0]).point.x).toBeCloseTo(x(1.43), 2);
    }
  });
});
