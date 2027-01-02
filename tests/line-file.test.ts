import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { readLine } from '../src/render/world-file';
import { folderOf } from './route-files';

const bytes = (o: object) => new TextEncoder().encode(JSON.stringify(o));
const twice = (list: number[]) => { let [sum, by] = [0, 0]; return list.map((v) => { const whole = Math.round(v * 1000), next = whole - sum, out = next - by; [sum, by] = [whole, next]; return out; }); };

it('reads points and supports back from differences', () => {
  const line = readLine(bytes({ sides: [{ x: [1500, 3500, 0, 1], y: [0, 0, 0, 0], z: [-7, 7, 7, 7], stop: [1, 0] }], supports: [[100000, -20000], [5, -4]], hung: [[1, 2]], steps: 1000 }));
  expect(line).toEqual({ sides: [{ x: [1.5, 6.5, 11.5, 16.501], y: [0, 0, 0, 0], z: [-0.007, -0.007, 0, 0.014], stop: [1, 0] }], supports: [[100, 0.005], [180, 0.006]], hung: [[1, 2]] });
  expect(readLine(bytes({ sides: [], supports: [], steps: 1000 }))).toEqual({ sides: [], supports: [] });
});

const PYTHON = 'tools/route/.venv/bin/python';
it.skipIf(!existsSync(PYTHON))('is written by the build as it is read here, and not at all if that would change a number', () => {
  const line = { sides: [{ x: [-12.345, 0.1, 5000.001], y: [1, 1, 1], z: [0.007, -0.3, 2], stop: [0, 2] }], supports: [[1.5, -2.25, 3], [4.125, 0, 3]] };
  const write = (o: object) => spawnSync(PYTHON, ['-c', 'import json, sys; sys.path.insert(0, "tools/route"); import pack; sys.stdout.write(pack.line(json.loads(sys.argv[1])))', JSON.stringify(o)], { encoding: 'utf8' });
  const { stdout } = write(line);
  expect(JSON.parse(stdout).steps).toBe(1000);
  expect(readLine(new TextEncoder().encode(stdout))).toEqual(line);
  expect(write({ ...line, supports: [[1.5, 2, 0.1234]] }).status).not.toBe(0);
});

describe.each(REGIONS.map((r) => r.id))('line.json of %s', (id) => {
  it('gives the very numbers that the build rounded, whichever way they are stored', () => {
    const line = readLine(readFileSync(`${folderOf(id)}/line.json`));
    const lists = [...line.sides.flatMap(({ x, y, z }) => [x, y, z]), ...line.supports];
    expect(lists.length).toBeGreaterThan(300);
    // As the same number would be read from its decimals
    expect(lists.every((l) => l.every((v) => v === Number(v.toFixed(3))))).toBe(true);
    const stored = { ...line, steps: 1000, sides: line.sides.map((t) => ({ ...t, x: twice(t.x), y: twice(t.y), z: twice(t.z) })), supports: line.supports[0].map((_, k) => twice(line.supports.map((m) => m[k]))) };
    const plus = (_: string, v: unknown) => (v === 0 ? 0 : v); // JSON has -0.0, which whole numbers do not
    expect(JSON.stringify(readLine(bytes(stored)), plus) === JSON.stringify(line, plus)).toBe(true);
  });
});
