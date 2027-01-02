import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Building } from '../src/route-file';
import { buildings } from '../src/render/buildings';
import type { Ground } from '../src/render/ground';
import type { Square } from '../src/render/world-file';

// Pictures need a page, and are not looked at here.
vi.mock('../src/render/textures', async (real) => ({ ...await real<object>(), ...Object.fromEntries(['concrete', 'depot', 'facade', 'factory'].map((name) => [name, () => new THREE.Texture()])) }));

/** Runs Python that prints JSON, with the map build's own modules at hand */
function python(code: string, program = 'python3') {
  const { stdout, stderr } = spawnSync(program, ['-c', `import json, sys\nsys.path.insert(0, "tools/route")\nfrom courtyards import *\n${code}`], { encoding: 'utf8' });
  expect(stderr).toBe('');
  return JSON.parse(stdout);
}

// The build has its own Python, with the library for shapes. The checks on GitHub only have the plain one.
const SHAPES = 'tools/route/.venv/bin/python';

/** A relation as Overpass gives it, of ways with points on a grid, and what is made of it: how many corners each outline has, and each courtyard in it */
const made = (ways: [role: string, points: [number, number][]][], buildings: number[] = [], type = 'multipolygon') => python(`
e = {"tags": {"type": "${type}", "building": "yes"}, "members": [{"type": "way", "ref": n + 1, "role": role, "geometry": [{"lat": a, "lon": b} for a, b in points]}
     for n, (role, points) in enumerate(json.loads('${JSON.stringify(ways)}'))]}
print(json.dumps([[sorted(set(o)), [sorted(set(i)) for i in inner]] for o, inner in pieces(e, {*json.loads('${JSON.stringify(buildings)}')})]))`) as [[number, number][], [number, number][][]][];
const box = (x: number, y: number, side: number): [number, number][] => [[x, y], [x + side, y], [x + side, y + side], [x, y + side], [x, y]];
const corners = (p: [number, number][]) => p.slice(0, -1).sort(([a, b], [c, d]) => a - c || b - d);

describe('buildings that the map draws as relations', () => {
  it('have their courtyard', () => {
    expect(made([['outer', box(0, 0, 10)], ['inner', box(3, 3, 4)]])).toEqual([[corners(box(0, 0, 10)), [corners(box(3, 3, 4))]]]);
  });

  it('may be two, and the courtyard goes to the one around it', () => {
    expect(made([['outer', box(0, 0, 10)], ['outer', box(20, 0, 10)], ['inner', box(23, 3, 4)]])).toEqual([[corners(box(0, 0, 10)), []], [corners(box(20, 0, 10)), [corners(box(23, 3, 4))]]]);
  });

  it('are put together from ways in any order, drawn in either direction', () => {
    const [a, b, c] = [[[0, 0], [10, 0], [10, 5]], [[0, 0], [0, 10]], [[10, 5], [10, 10], [0, 10]]] as [number, number][][];
    const whole = [[corners([...box(0, 0, 10).slice(0, 2), [10, 5], ...box(0, 0, 10).slice(2)]), []]];
    for (const ways of [[a, b, c], [b, a, c], [c, b, a], [a.toReversed(), c, b], [b, c.toReversed(), a]]) expect(made(ways.map((w) => ['outer', w]))).toEqual(whole);
    // One is missing: no outline is better than a wrong one.
    expect(made([['outer', a], ['outer', c]])).toEqual([]);
  });

  it('are not there twice, where an outline is a building of its own or the relation only names a group', () => {
    expect(made([['outer', box(0, 0, 10)], ['outer', box(20, 0, 10)]], [1])).toEqual([[corners(box(20, 0, 10)), []]]);
    expect(made([['', box(0, 0, 10)]], [], 'site')).toEqual([]);
  });

  it.skipIf(!existsSync(SHAPES))('leave out what is there as another building, and make way for a street that passes through', () => {
    const areas = (others: string, roads = '') => python(`
from shapely import LineString, box
print(json.dumps([round(p.area) for p in apart(box(0, 0, 40, 40).difference(box(15, 15, 25, 25)), [${others}], [${roads}])]))`, SHAPES);
    expect(areas('')).toEqual([1500]);
    // A neighbour that only touches it, a part with its own way, and the same building drawn again
    expect(areas('box(40, 0, 60, 40)')).toEqual([1500]);
    expect(areas('box(0, 0, 10, 40)')).toEqual([1100]);
    expect(areas('box(0, 0, 40, 40)')).toEqual([]);
    // A street across, 6 m wide with 0.5 m beside it, and one that only leads in
    expect(areas('', '(LineString([(-9, 5), (50, 5)]), 6)')).toHaveLength(2);
    expect(areas('', '(LineString([(-9, 5), (8, 5)]), 6)')).toEqual([1500]);
  });
});

describe('a building with a courtyard, as drawn', () => {
  const draw = (b: Partial<Building>) => {
    const roofs: THREE.Vector3[] = [];
    const ground = { roofs: (r: THREE.Vector3[]) => { roofs.push(...r); return []; } } as unknown as Ground;
    const square = { buildings: [{ p: box(0, 0, 40), courts: [box(10, 10, 20)], z: 0, top: 10, kind: 'commercial', ...b }] } as unknown as Square;
    const meshes = [...buildings(ground)(square)].filter((o) => o) as THREE.Mesh[];
    return { roofs, meshes };
  };
  const area = (p: THREE.Vector3[]) => { let sum = 0; for (let i = 0; i < p.length; i += 3) sum += new THREE.Triangle(p[i], p[i + 1], p[i + 2]).getArea(); return sum; };

  it.each(['commercial', 'industrial', 'roof'] as const)('has no roof over it: %s', (kind) => {
    expect(area(draw({ kind }).roofs)).toBeCloseTo(40 * 40 - 20 * 20);
  });

  it('has walls that face into it', () => {
    const at = draw({}).meshes[0].geometry;
    const [p, n] = [at.getAttribute('position'), at.getAttribute('normal')];
    let inner = 0;
    for (let i = 0; i < p.count; i++) {
      const [x, y] = [p.getX(i) - 20, -p.getZ(i) - 20];
      const out = x * n.getX(i) - y * n.getZ(i);
      if (Math.max(Math.abs(x), Math.abs(y)) > 15) expect(out).toBeGreaterThan(0); else { inner++; expect(out).toBeLessThan(0); }
    }
    expect(inner).toBeGreaterThan(0);
  });
});
