import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { DISTANCE, DRAWN } from '../src/render/cameras';
import { readFar } from '../src/render/world-file';
import { routeFile } from './route-files';

const horizon = readFileSync('tools/route/horizon.py', 'utf8');
/** From where on the far photo is softer than it was taken, and the far land coarser, m from the line */
const softer = Number(/SOFTER = \[\(([\d.]+),/.exec(horizon)![1]) * 1000;
const rough = Number(/ROUGH = ([\d_]+)/.exec(horizon)![1].replace('_', ''));

it('leaves the far photo as it is wherever a camera can look straight at it', () => {
  // Further off something can only show towards the sides of a wide window, and through most of the haze.
  expect(softer).toBeGreaterThanOrEqual(DRAWN + DISTANCE[1]);
  expect(rough).toBeGreaterThanOrEqual(1.4 * DRAWN + DISTANCE[1]);
});

describe.each(REGIONS.map((r) => r.id))('the far land of %s', (id) => {
  const file = routeFile(id);
  const { far } = file.terrain;
  const heights = readFar(file, readFileSync(`public/route/${id}/far.bin`));

  it('meets the rails where the line lies on the land', () => {
    const t = file.tracks[file.main];
    const off = t.x.map((x, i) => Math.abs(heights[Math.round((t.y[i] - far.y0) / far.cell) * far.nx + Math.round((x - far.x0) / far.cell)] - t.z[i])).sort((a, b) => a - b);
    expect(off[off.length >> 1]).toBeLessThan(4);
  });

  it('comes in steps of 10 cm', () => {
    expect(heights.every((h) => Math.abs(h * 10 - Math.round(h * 10)) < 0.002)).toBe(true);
  });
});
