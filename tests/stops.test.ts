import { describe, expect, it } from 'vitest';
import { SCORE } from '../src/sim/config';
import { all, good, obey, STOPS, texts } from './obey';

const NAMED = '$station going $way, from $mph mph';

describe('a driver who does what the note says', () => {
  it.each(all)(`stands at the mark of ${NAMED}, at any speed of the trip`, (stop) => {
    for (const more of [{}, { rate: 2 }, { rail: 'leaves' as const }]) {
      const r = good({ ...stop, ...more }, 2.5, 10);
      expect(r.points).toBeGreaterThanOrEqual(SCORE.stop - 5);
      expect(r.lost).toBeLessThanOrEqual(3);
      // Never the whole brake.
      expect(texts(r)).not.toContain('fully');
      // Holding the brake as told does not set off the alerter.
      expect(r.drowsy).toBe(0);
      expect(r.flicker, texts(r)).toBe(0);
    }
  }, 120_000);

  it.each([0.7, 3])('is not far off when it takes them %s s to read', (reads) => {
    for (const [region, way, station, speeds] of STOPS) expect(Math.abs(obey({ region, way, station, mph: speeds[0], reads }).off), station).toBeLessThan(5);
  }, 120_000);

  it.each([[5, 8], [7, 15], [9, 25]])('is never told to brake hard in the last metres: %s mph, %s m before the mark', (mph, from) => {
    const r = obey({ region: 'new-jersey', way: 'north', station: 'hamilton', mph, from });
    expect(r.notes[0].says).toMatch(/^Brake to [2-5]0% for Hamilton$/);
    expect(texts(r)).not.toMatch(/fully|[6-9]0%/);
    expect(r.lost).toBeLessThanOrEqual(3);
  });
});
