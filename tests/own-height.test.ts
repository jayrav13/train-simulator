import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { polesOf, type Rails } from '../src/route-file';
import { CONTACT } from '../src/render/catenary';
import { readRegion } from './world';

/** The point of a track nearest to a place, and how far away it is. Looked for only around point `by`, if it is given. */
function nearest(t: Rails, x: number, y: number, by?: number) {
  let [far, i] = [Infinity, 0];
  for (let k = Math.max((by ?? 0) - 40, 0); k < Math.min(by === undefined ? Infinity : by + 40, t.x.length); k++) {
    const d = Math.hypot(t.x[k] - x, t.y[k] - y);
    if (d < far) [far, i] = [d, k];
  }
  return { far, i };
}

/** Each track has the height of the nearest point of the main one, up to half a step further along the slope, m */
const SAME = 0.03;

// `ownHeight` in region.json: main tracks that do not lie at the height of the others, such as on a flyover, and paths where they run on another track that does not.
describe.each(REGIONS)('tracks with a height of their own in $name', ({ id }) => {
  const named = Object.keys((JSON.parse(readFileSync(`data/${id}/region.json`, 'utf8')) as { ownHeight?: object }).ownHeight ?? {});
  const { file, line } = readRegion(id);
  const main = file.tracks[file.main];
  /** How far each point of a track is above the main one beside it */
  const above = (t: Rails) => {
    let by: number | undefined;
    return t.x.map((x, i) => t.z[i] - main.z[by = nearest(main, x, t.y[i], by).i]);
  };

  it('are only those named for it', () => {
    for (const [k, t] of Object.entries(file.tracks)) if (!named.includes(k)) expect(Math.max(...above(t).map(Math.abs)), `track ${k}`).toBeLessThan(SAME);
    for (const [k, p] of Object.entries(file.paths ?? {})) if (!named.includes(k)) above(p).forEach((u, i) => {
      if (Math.abs(u) > SAME) expect(named.some((n) => file.tracks[n] && nearest(file.tracks[n], p.x[i], p.y[i]).far < 0.5), `path ${k} at ${i * file.step}`).toBe(true);
    });
  });

  it.runIf(named.length).each(named)('%s leaves the others and comes back to them gently', (k) => {
    const t = file.tracks[k] ?? file.paths![k as 'north' | 'south'];
    const up = above(t);
    const own = up.flatMap((u, i) => (Math.abs(u) > SAME ? [i] : []));
    expect(Math.max(...up.map(Math.abs))).toBeGreaterThan(5);
    const [first, last] = [own[0], own.at(-1)!];
    for (let i = first - 1; i <= last + 1; i++) {
      expect(Math.abs(t.grade[i]), `grade at ${i * file.step}`).toBeLessThan(0.015);
      // The line has changes of up to 0.087% in 5 m elsewhere.
      expect(Math.abs(t.grade[i + 1] - t.grade[i]), `bend at ${i * file.step}`).toBeLessThan(0.0007);
      expect((t.z[i + 1] - t.z[i - 1]) / (2 * file.step)).toBeCloseTo(t.grade[i], 2);
    }
    // No platform is beside that stretch.
    const south = k === 'south';
    const place = (i: number) => (south ? t.x.length - 1 - i : nearest(main, t.x[i], t.y[i]).i) * file.step;
    const [from, to] = south ? [place(last), place(first)] : [place(first), place(last)];
    for (const s of file.directions[south ? 'south' : 'north'].stations) expect(s.platform[0] > to || s.platform[1] < from, s.name).toBe(true);
    // Trains on it ride on its rails.
    for (const path of Object.values(file.paths ?? {})) path.x.forEach((x, i) => {
      if (Math.abs(x - t.x[first]) > 5000 && Math.abs(x - t.x[last]) > 5000) return;
      const at = nearest(t, x, path.y[i]);
      if (at.far < 0.5 && at.i >= first && at.i <= last) expect(Math.abs(path.z[i] - t.z[at.i])).toBeLessThan(0.05);
    });
    // What passes below has room.
    for (const side of line.sides) side.x.forEach((x, i) => {
      if (Math.abs(x - t.x[first]) > 5000 && Math.abs(x - t.x[last]) > 5000) return;
      const at = nearest(t, x, side.y[i]);
      if (at.i > first && at.i < last && at.far < 2 && t.z[at.i] - side.z[i] > 1) expect(t.z[at.i] - side.z[i]).toBeGreaterThan(6.5);
    });
  });

  it.runIf(named.length)('have their wires between poles at their own height', () => {
    const tracks = [...Object.values(file.tracks), ...Object.values(file.paths ?? {})];
    const poles = polesOf(line);
    let seen = 0;
    for (const [s, x, y, dx, dy, z, right, left, ...offsets] of line.supports) {
      const none = line.bare.find(([at]) => at === s)?.slice(1) ?? [];
      const slope = line.tilted?.find(([at]) => at === s);
      const second = line.apart?.find(([at]) => at === s);
      if (!slope && !second) continue;
      seen++;
      expect(poles.filter((p) => p.s === s)).toHaveLength(second ? 4 : 2);
      offsets.forEach((o, k) => {
        if (none.includes(k)) return;
        const t = tracks[k];
        const rails = t.z[nearest(t, x - dy * o, y + dx * o).i];
        const own = second?.slice(4).includes(k);
        const [a, b, level] = own ? [second![2], second![3], second![1]] : [right, left, z];
        expect(o - a, `right of track ${k} at ${s}`).toBeGreaterThan(2.5);
        expect(b - o, `left of track ${k} at ${s}`).toBeGreaterThan(2.5);
        // One whose wires slope is not so much higher than its neighbours that they would hang into the trains beside it.
        expect(Math.abs(rails - level), `track ${k} at ${s}`).toBeLessThan(slope ? CONTACT / 2 : 0.1);
      });
    }
    expect(seen).toBeGreaterThan(0);
  });
});
