import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { fetchBuild, version } from '../tools/publish/routes.mjs';
import { clear, differ, sizes, table } from '../tools/route/compare.mjs';
import { atEdge, builtTests, ownTests, rises, worthSeeing } from '../tools/route/places.mjs';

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

it('runs every test of the built land on a trial, also new ones', () => {
  const all = builtTests();
  for (const name of ['terrain', 'track-ends', 'cameras-wall', 'cameras-stops', 'station-clearance']) expect(all).toContain(`tests/${name}.test.ts`);
  for (const name of ['roads-maryland', 'map-data', 'far']) expect(all).not.toContain(`tests/${name}.test.ts`);
});

it('leaves the tests of other regions out of a trial, and none that names no region', () => {
  const networks = { 'bay-area': { name: 'Caltrain: Bay Area' }, 'new-jersey': { name: 'Trenton (to) New York' } };
  const runs = (name) => new RegExp(ownTests('bay-area', networks)).test(name);
  expect(['Caltrain: Bay Area has platforms', 'a wall', 'bay-area and new-jersey'].map(runs)).toEqual([true, true, true]);
  expect(['Trenton (to) New York has platforms', 'roads of new-jersey'].map(runs)).toEqual([false, false]);
});

it('takes pictures of what was named and of what got worse first, each place once', () => {
  const at = (x) => ({ x, y: 0 });
  expect(worthSeeing([['Trenton', 0, 0]], [at(1000), at(30)], [at(2000), at(2010)])).toEqual([{ text: 'Trenton', x: 0, y: 0 }, { text: '2000,0', x: 2000, y: 0 }, { text: '1000,0', x: 1000, y: 0 }]);
  expect(worthSeeing([], [1, 2, 3, 4].map((n) => at(n * 100)), [], 2).map((p) => p.text)).toEqual(['100,0', '200,0']);
  // None that was named is left out
  expect(worthSeeing([1, 2, 3].map((n) => [`${n}`, n * 1000, 0]), [at(9000)], [], 2).map((p) => p.text)).toEqual(['1', '2', '3']);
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

it.skipIf(!existsSync(PYTHON))('probes with a constant as if it stood in the file, and knows what is used before the land', () => {
  const code = `
import ast, json, sys; sys.path.insert(0, "tools/route")
import probe
space = {}
made = "A = 2\\nB = A * 3\\nC, D = 1, (4, 5)\\ndef f(x=A): return x"
exec(compile(probe.changed(ast.parse(made), {"A": "7", "D": "(8, 9)"}), "made", "exec"), space)
try: probe.changed(ast.parse(made), {"E": "1"}); refused = False
except SystemExit: refused = True
trees = lambda: {m: probe.source(m) for m in probe.RULES}
first = probe.early(trees())
def again(**sets):
    probe.SET.clear(); probe.SET.update({m: dict([s]) for m, s in sets.items()})
    return probe.early(trees()) != first
print(json.dumps([[space[k] for k in "BCD"], space["f"](), refused, again(build=("FINE_REACH", "150")), again(land=("BELOW", "1")), again(land=("SLOPE", "3"))]))`;
  const { stdout, stderr } = spawnSync(PYTHON, ['-c', code], { encoding: 'utf8' });
  expect(stderr).toBe('');
  expect(JSON.parse(stdout)).toEqual([[21, 1, [8, 9]], 7, true, true, true, false]);
});

it('fetches a build as a whole or not at all, and keeps the last two', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fetch-'));
  try {
    const put = (...path) => { mkdirSync(join(dir, ...path, '..'), { recursive: true }); writeFileSync(join(dir, ...path), path.at(-1)); };
    put('made', 'here', 'route.bin');
    put('made', 'here', 'world', '0_0.bin');
    const v = version('here', join(dir, 'made'));
    const get = (name, to) => execFileSync('tar', ['-cf', join(to, name), '-C', join(dir, 'made'), 'here']);
    const builds = join(dir, 'builds');
    mkdirSync(builds);
    expect(() => fetchBuild('here', '0123456789abcdef', join(builds, '0123456789abcdef'), get)).toThrow('does not hold');
    expect(readdirSync(builds)).toEqual([]);
    fetchBuild('here', v, join(builds, v), get);
    expect(readdirSync(builds)).toEqual([v]);
    expect(version('here', join(builds, v))).toBe(v);

    const old = ['1', '2', '3'].map((n) => n.repeat(16));
    old.forEach((name, i) => { put('builds', name, 'here', 'route.bin'); utimesSync(join(builds, name), 1000 + i, 1000 + i); });
    // Not put there by the tool
    put('builds', 'mine', 'here', 'route.bin');
    put('builds', '4'.repeat(16), 'other', 'route.bin');
    for (const pid of [1, 2]) put('builds', `${v}.part-${pid}`, 'here', 'route.bin');
    clear(builds, ['here'], (pid) => pid === 2);
    expect(readdirSync(builds).sort()).toEqual([old[2], '4'.repeat(16), 'mine', v, `${v}.part-2`].sort());
  } finally { rmSync(dir, { recursive: true }); }
});
