import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { REGIONS } from '../src/regions';

type Line = { x: number[]; y: number[]; z: number[] };

/** Distance from a place to a line, m, and how much of the line there is before and after it, in points. */
function near(line: Line, x: number, y: number) {
  let best = { off: Infinity, before: 0, after: 0 };
  for (let i = 0; i < line.x.length - 1; i++) {
    const [dx, dy] = [line.x[i + 1] - line.x[i], line.y[i + 1] - line.y[i]];
    const u = Math.min(Math.max(((x - line.x[i]) * dx + (y - line.y[i]) * dy) / (dx * dx + dy * dy), 0), 1);
    const off = Math.hypot(line.x[i] + u * dx - x, line.y[i] + u * dy - y);
    if (off < best.off) best = { off, before: i, after: line.x.length - 2 - i };
  }
  return best;
}

describe.each(REGIONS.map((r) => r.id))('main tracks of %s', (id) => {
  const read = (name: string) => JSON.parse(readFileSync(`public/route/${id}/${name}`, 'utf8'));
  const { tracks } = read('route.json') as { tracks: Record<string, Line> };
  const { sides } = read('line.json') as { sides: Line[] };
  const ends = (t: Line) => [0, t.x.length - 1].map((i) => [t.x[i], t.y[i]]);

  it('run into the track they join instead of ending beside it', () => {
    for (const [name, track] of Object.entries(tracks)) {
      for (const [x, y] of ends(track)) {
        for (const other of Object.values(tracks)) {
          const { off, before, after } = near(other, x, y);
          if (other === track || off > 1.5 || Math.min(before, after) < 20) continue;
          // Another piece of track goes on from here and lies on the other one where it ends.
          const z = track.z[x === track.x[0] ? 0 : track.z.length - 1];
          const on = sides.some((s) => ends(s).some(([u, v]) => near(other, u, v).off < 0.05 && Math.hypot(u - x, v - y) < 80)
            && ends(s).some(([u, v], i) => Math.hypot(u - x, v - y) < 0.01 && Math.abs(s.z[i ? s.z.length - 1 : 0] - z) < 0.01));
          expect(on, `track ${name} ends at ${x}, ${y}, ${off.toFixed(2)} m beside another`).toBe(true);
        }
      }
    }
  });
});

describe('San Francisco', () => {
  const read = (name: string) => JSON.parse(readFileSync(`public/route/bay-area/${name}`, 'utf8'));
  const { tracks } = read('route.json') as { tracks: Record<string, Line> };
  const last = (t: Line) => ({ x: t.x.at(-1)!, y: t.y.at(-1)!, z: t.z.at(-1)! });
  const [a, b] = [tracks['1'], tracks['2']].map(last);

  it('has its two tracks end side by side, at the height of the whole yard', () => {
    const { x, y } = tracks['1'];
    const [dx, dy] = [a.x - x.at(-13)!, a.y - y.at(-13)!];
    const long = Math.hypot(dx, dy);
    expect(Math.abs(((b.x - a.x) * dx + (b.y - a.y) * dy) / long)).toBeLessThan(1.5);
    for (const t of [tracks['1'], tracks['2']]) for (const z of t.z.slice(-80)) expect(Math.abs(z - a.z)).toBeLessThan(0.05);
  });
});
