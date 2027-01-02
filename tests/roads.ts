import { describe, expect, it } from 'vitest';
import { check, KINDS, type Kind, type Raw } from '../tools/roads/check';
import { passed } from '../tools/roads/rank';
import { drawn, meets } from '../tools/roads/ray';
import { count } from '../tools/roads/known';
import { region } from '../tools/roads/region';
import known from './roads-known.json';

/** So that no test takes long, also on a slow computer */
const PARTS = 6;

/**
 * Roads may only get better. Each region has a file of its own, so that they run side by side. After a repair,
 * `npm run roads -- --known` writes the lower numbers.
 */
export function roads(id: keyof typeof known) {
  describe(`roads of ${id}`, () => {
    const r = region(id);
    const found: Raw[][] = [];
    it.each(Array.from({ length: PARTS }, (_, i) => i))('are looked at, part %i', (part) => {
      found[part] = check(r, part, PARTS);
    });

    /** A place beside the main track, so far to its left */
    const beside = (s: number, left: number, up = 0) => {
      const { x, y, z } = r.main;
      const i = Math.min(Math.max(Math.round(s / r.file.step), 0), x.length - 2);
      const long = Math.hypot(x[i + 1] - x[i], y[i + 1] - y[i]);
      return { x: x[i] - (y[i + 1] - y[i]) / long * left, y: y[i] + (x[i + 1] - x[i]) / long * left, z: z[i] + up };
    };

    it('know the side of the line also far from it', () => {
      const end = r.main.x.length * r.file.step;
      for (let s = 1000; s < end - 1000; s += end / 20) for (const o of [-500, 500]) { const p = beside(s, o); expect([s, o, r.along(p.x, p.y).left]).toEqual([s, o, o > 0]); }
    });

    it('call passed what a train at the last stop has in view', () => {
      expect(passed(r, beside(r.reach[0] + 500, 5, 3)).beyond).toBe(0);
      if (r.reach[0] < 600) return;
      expect(passed(r, beside(r.reach[0] - 15, 5, 3)).beyond).toBe(0);
      expect(Math.abs(passed(r, beside(r.reach[0] - 500, 5, 3)).beyond - 500)).toBeLessThan(10);
    });

    it('have buildings over the line that a line of sight does not pass through', () => {
      for (const b of r.over) {
        const [x, y] = [0, 1].map((k) => b.p.reduce((sum, c) => sum + c[k], 0) / b.p.length);
        const z = (b.z + b.top) / 2;
        const from = beside(r.along(x, y).s - 80, 0);
        const met = meets(r, [from.x, from.y, z], [x, y, z]);
        expect(met && met.far <= Math.hypot(from.x - x, from.y - y) + 1 && met.what).toContain('building');
      }
    });

    it('have railway bridges whose girders a line of sight meets', () => {
      const tall = r.decks.filter((d) => d.kind === 'rail' && d.walls?.[0]);
      const met = tall.map(({ sections: [a, b] }) => {
        // Halfway along the left girder and halfway up, seen from 15 m outside
        const [x, y, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[4] + b[4]) / 2 + 0.6];
        const wide = Math.hypot(a[0] - a[2], a[1] - a[3]);
        return meets(r, [x + (a[0] - a[2]) / wide * 15, y + (a[1] - a[3]) / wide * 15, z + 3], [x, y, z])?.what;
      });
      // A platform, tree or other track can stand between
      if (tall.length) expect(met).toContain('a girder of a railway bridge');
    });

    it('are looked at without the roofs that stations made by hand replace', async () => {
      const own = await drawn(id);
      const gone = r.roofed.filter(([x, y]) => !own.canopyAt(x, y));
      expect(gone.length > 0).toBe(id !== 'maryland');
      for (const [x, y, top] of gone) expect(meets(own, [x, y, top + 20], [x, y, top])?.what).not.toBe('a roof over a platform');
    });

    it('have no more faults than before (npm run roads lists them)', () => {
      // A part that was not looked at would pass for one without faults.
      expect(found.filter(Boolean)).toHaveLength(PARTS);
      const now = count(found.flat());
      const before: Partial<Record<string, number>> = known[id];
      const worse = (Object.keys(KINDS) as Kind[]).filter((k) => (now[k] ?? 0) > (before[k] ?? 0))
        .map((k) => `${k}: ${now[k]} spots, and ${before[k] ?? 0} before (${KINDS[k].says})`);
      expect(worse).toEqual([]);
    });
  });
}
