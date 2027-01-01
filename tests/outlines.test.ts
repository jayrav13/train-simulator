import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { readRegion } from './world';

const PYTHON = 'tools/route/.venv/bin/python';

/** Three platforms, one of them drawn as two edges that face each other and one as an area, in every order and begun at every point */
const SHUFFLED = `
import sys
sys.path.insert(0, "tools/route")
from itertools import permutations
import numpy as np
from shapely import LineString
from scenery import platform_areas
lines = [LineString([(0, y), (400, y)]) for y in (0, 12)]
area = [(200, 2), (300, 2), (300, 5), (200, 5)]
edges = [[(10, 2), (110, 2)], [(10, 10), (110, 10)], [(320, 14), (390, 14)]]
found = {str([np.round(a.exterior.coords, 6).tolist() for a in platform_areas([np.array(g, float) for g in some], lines)])
         for k in range(4) for some in permutations([[*area[k:], *area[:k + 1]], *edges])}
print(len(found))
`;

describe('outlines of platforms', () => {
  // The checks on GitHub only have the built data.
  it.skipIf(!existsSync(PYTHON))('do not depend on the order of the list, nor on where the map begins them', () => {
    const { stdout, stderr } = spawnSync(PYTHON, ['-c', SHUFFLED], { encoding: 'utf8' });
    expect(stdout.trim(), stderr).toBe('1');
  }, 30_000);

  it.each(REGIONS)('begin at their westernmost point in $name', ({ id }) => {
    for (const p of readRegion(id).squares.flatMap((s) => s.platforms)) expect(p.p[0][0] - Math.min(...p.p.map(([x]) => x)), p.name).toBeLessThan(0.02);
  }, 60_000);
});
