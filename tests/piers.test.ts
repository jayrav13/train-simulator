import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { polesOf } from '../src/route-file';
import { surface } from '../src/render/streets';
import { readRegion } from './world';

describe.each(REGIONS)('$name', ({ id }) => {
  const { file, line, squares } = readRegion(id);
  const S = file.world.square;
  const at = new Map(file.world.squares.map(([kx, ky], n) => [`${kx}_${ky}`, surface(squares[n], [kx, ky], file)]));
  /** Height of the drawn ground, or nothing where it is not drawn in detail */
  const ground = (x: number, y: number) => {
    const [kx, ky] = [Math.floor(x / S), Math.floor(y / S)];
    return at.get(`${kx}_${ky}`)?.(x - kx * S, y - ky * S) ?? null;
  };
  /** Places along the middle of each pier of a road or foot bridge, from one end to the other */
  const piers = squares.flatMap((s) => s.blocks).filter((b) => b[7]).map((b) => {
    const [x, y, angle, , across] = b;
    return { b, along: [-0.5, -0.25, 0, 0.25, 0.5].map((w) => [x - Math.sin(angle) * across * w, y + Math.cos(angle) * across * w]) };
  });

  // The survey is wrong where it sees only the bridge, and a wide pier on a slope is higher at one end (#210).
  it('piers of bridges reach down into the ground', () => {
    const hang: string[] = [];
    for (const { b, along } of piers) {
      for (const [x, y] of along) {
        const g = ground(x, y);
        if (g !== null && b[5] > g + 0.05) hang.push(`${x.toFixed(0)}, ${y.toFixed(0)}: ${(b[5] - g).toFixed(2)} m`);
      }
    }
    expect(piers.length).toBeGreaterThan(50);
    expect(hang).toEqual([]);
  });

  it('wires hang beside the track, and not from a beam through the piers of a bridge', () => {
    const hung = new Set(line.hung.map(([s]) => s));
    const through: number[] = [];
    for (const [s, x, y, dx, dy, , right, left] of line.supports) {
      if (hung.has(Math.round(s * 10) / 10)) continue; // these have no poles
      const second = line.apart?.find(([a]) => a === s);
      if (piers.some(({ along }) => along.some(([px, py]) => {
        const [u, v] = [(px - x) * dx + (py - y) * dy, (py - y) * dx - (px - x) * dy];
        return Math.abs(u) < 0.5 && ((v > right && v < left) || (second && v > second[2] && v < second[3]));
      }))) through.push(s);
    }
    expect(through).toEqual([]);
  });
  // On a steep bank the drawn ground is lower than the survey, and lower still on one side of a foundation (#212).
  it('poles of the wires stand on the ground, or on what carries them', () => {
    const [SOLE, FOUNDATION] = [0.45, 1.7];
    const blocks = squares.flatMap((s) => s.blocks);
    const middles = new Map(line.supports.map(([s, x, y, dx, dy, , right, left]) => [s, [x - (dy * (right + left)) / 2, y + (dx * (right + left)) / 2, left - right + 1.2]]));
    const stands = new Map<string, typeof blocks>();
    for (const b of blocks) stands.set(`${Math.floor(b[0] / 10)}_${Math.floor(b[1] / 10)}`, [...(stands.get(`${Math.floor(b[0] / 10)}_${Math.floor(b[1] / 10)}`) ?? []), b]);
    const near = (x: number, y: number) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => stands.get(`${Math.floor(x / 10) + i}_${Math.floor(y / 10) + j}`) ?? []));
    const hang: string[] = [];
    for (const { s, x, y, z } of polesOf(line)) {
      const low = Math.min(...[[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => ground(x + a * SOLE, y + b * SOLE) ?? Infinity));
      if (z - FOUNDATION - low < 0.11) continue;
      // A pier below it, or a bracket out from a platform or a bridge, which carries the number of its support
      const own = near(x, y).filter((b) => b[8] !== undefined && Math.abs(b[8] - s) < 0.1 && Math.hypot(b[0] - x, b[1] - y) < 2.5);
      if (own.some((b) => b[5] < low || b[4] > 1.15)) continue;
      // On a long bridge, a beam below its deck from one pole to the other
      const [mx, my, wide] = middles.get(s)!;
      if (near(mx, my).some((b) => Math.hypot(b[0] - mx, b[1] - my) < 0.1 && Math.abs(b[4] - wide) < 0.1)) continue;
      hang.push(`${s} at ${x.toFixed(0)}, ${y.toFixed(0)}: ${(z - FOUNDATION - low).toFixed(2)} m`);
    }
    expect(hang).toEqual([]);
  });
});
