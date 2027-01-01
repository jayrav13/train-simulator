import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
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
      if (piers.some(({ along }) => along.some(([px, py]) => {
        const [u, v] = [(px - x) * dx + (py - y) * dy, (py - y) * dx - (px - x) * dy];
        return Math.abs(u) < 0.5 && v > right && v < left;
      }))) through.push(s);
    }
    expect(through).toEqual([]);
  });
});
