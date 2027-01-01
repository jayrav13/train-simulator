import { describe, expect, it } from 'vitest';
import { check, KINDS, type Kind, type Raw } from '../tools/roads/check';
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
