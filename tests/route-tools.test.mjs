import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { differ, sizes, table } from '../tools/route/compare.mjs';
import { atEdge, rises, worthSeeing } from '../tools/route/places.mjs';

it('names the kinds of which there are more spots than are known', () => {
  expect(rises({ torn: 5, hump: 3, mast: 1 }, { torn: 5, hump: 2, jagged: 9 })).toEqual([{ kind: 'hump', known: 2, now: 3 }, { kind: 'mast', known: 0, now: 1 }]);
  expect(rises({ torn: 4 }, { torn: 5 })).toEqual([]);
});

it('knows a gap that is only where a trial meets the older build', () => {
  const gap = (a, b) => `between ${a} and ${b} at 1, 2: 0.31 m`;
  // Square 0, 0 has the chunks 0_0 to 1_1.
  expect(atEdge(gap('1_0', '2_0'), [[0, 0]])).toBe(true);
  expect(atEdge(gap('-1_0', '0_0'), [[0, 0]])).toBe(true);
  expect(atEdge(`${gap('1_0', '2_0')} ${gap('0_0', '1_0')}`, [[0, 0]])).toBe(false);
  expect(atEdge(gap('1_0', '2_0'), [[0, 0], [1, 0]])).toBe(false);
  expect(atEdge(`${gap('1_0', '2_0')} …(3)`, [[0, 0]])).toBe(false);
  expect(atEdge('another failure', [[0, 0]])).toBe(false);
});

it('takes pictures of what was named and of what got worse first, each place once', () => {
  const at = (x) => ({ x, y: 0 });
  expect(worthSeeing([['Trenton', 0, 0]], [at(1000), at(30)], [at(2000), at(2010)])).toEqual(['Trenton', '2000,0', '1000,0']);
  expect(worthSeeing([], [1, 2, 3, 4].map((n) => at(n * 100)), [], 2)).toEqual(['100,0', '200,0']);
});

it('adds up what a build changes for somebody who has the one before', () => {
  const files = (list) => new Map(Object.entries(list).map(([name, [size, hash]]) => [name, { size, hash }]));
  const before = files({ 'world/0_0.bin': [500_000, 'a'], 'world/-1_0.bin': [700_000, 'b'], 'world/9_9.bin': [1000, 'x'], 'route.bin': [900, 'r'] });
  const after = files({ 'world/0_0.bin': [500_000, 'a'], 'world/-1_0.bin': [800_000, 'c'], 'world/1_0.bin': [200_000, 'd'], 'route.bin': [900, 's'] });
  expect(differ(before, after).map((f) => f.name)).toEqual(['route.bin', 'world/-1_0.bin', 'world/1_0.bin', 'world/9_9.bin']);
  expect(differ(before, before)).toEqual([]);
  const { row, anew } = sizes(before, after, () => 100_000);
  expect(anew).toHaveLength(2);
  expect(row).toEqual(['1.20 MB', '1.50 MB', '700 kB', '800 kB (-1_0)', '2 of 3 squares, 1.0 MB', '0.2 MB']);
  expect(table(['a', 'b'], [[1, 2]])).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |');
});

it('finds every stage that the probe takes from the build', () => {
  const text = readFileSync('tools/route/probe.py', 'utf8'), build = readFileSync('tools/route/build.py', 'utf8');
  const names = [/^FIRST = (.*?) +#/m.exec(text)[1], /^AGAIN = \((.*)\)/m.exec(text)[1]].flatMap((s) => [...s.matchAll(/"(.*?)"/g)].map((m) => m[1]));
  expect(names).toHaveLength(7);
  // Each once, at the first level of `main`, or the probe cannot take the lines before it apart
  for (const name of names) expect([name, build.split(`\n    stage("${name}")`).length - 1]).toEqual([name, 1]);
});

// The checks on GitHub only have the built data.
const PYTHON = 'tools/route/.venv/bin/python';
it.skipIf(!existsSync(PYTHON))('reads heights back as they were packed', () => {
  const code = `
import sys; sys.path.insert(0, "tools/route")
import numpy as np, pack
made = {(0, 0): np.add.outer(np.arange(5) * 0.7, np.sin(np.arange(5)) * 9) - 3, (1, 0): np.full((3, 3), 12.0)}
packed = {k: pack.grid(z) for k, z in made.items()}
file = pack.bundle({"ground": [[*k, first] for k, (first, _) in packed.items()]}, [d for _, d in packed.values()])
back = pack.read_ground(file, {k: len(z) for k, z in made.items()})
print(max(abs(back[k] - z).max() for k, z in made.items()) <= pack.HEIGHT / 2 + 1e-9)`;
  const { stdout, stderr } = spawnSync(PYTHON, ['-c', code], { encoding: 'utf8' });
  expect(stderr).toBe('');
  expect(stdout.trim()).toBe('True');
});
