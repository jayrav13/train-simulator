import { describe, expect, it } from 'vitest';
import { SCORE } from '../src/sim/config';
import { MPH } from '../src/sim/units';
import { all, good, limited, obey, texts } from './obey';

const NAMED = '$station going $way, from $mph mph';
describe('a driver who is not exact', () => {
  it.each(all)(`stands close to the mark with the lever a little beside every number: ${NAMED}`, (stop) => {
    for (const miss of [-0.05, -0.03, 0.03, 0.05]) expect(good({ ...stop, miss }, 2.5, 10).flicker).toBe(0);
  }, 120_000);

  it.each(all)(`is led on from a brake they put on early: ${NAMED}`, (stop) => {
    const v = stop.mph * MPH;
    for (const held of [0.3, 0.5]) expect(good({ ...stop, held, from: (v * v) / 0.6 + v * 14 }, 5, 14).flicker).toBe(0);
  }, 120_000);

  it.each(all)(`is told more when they begin late: ${NAMED}`, (stop) => {
    good({ ...stop, deaf: stop.mph < 40 ? 5 : 10 }, 2.5, 10);
  }, 120_000);

  it.each(limited)(`is not told to ease off before a lower limit: ${NAMED}`, (stop) => {
    for (const more of [{}, { miss: 0.05 }, { miss: -0.05 }, { held: 0.3 }]) {
      const r = good({ ...stop, ...more }, 5, 20);
      expect(r.penalty).toBeNull();
      expect(r.early, texts(r)).toBe(0);
    }
  }, 120_000);
});

describe('a driver who will run past with the whole brake', () => {
  const run = (from: number, lastCall = true) => obey({ region: 'new-jersey', way: 'north', station: 'hamilton', mph: 80, held: 1, from, lastCall });
  it('hears once what to do then, and never that it is enough', () => {
    for (const [r, says] of [[run(400), 'Too late for Hamilton. Brake to a stop, then back up to the mark'], [run(300, false), 'Too late to stop at Hamilton. You may drive on to the next stop']] as const) {
      expect(r.off).toBeLessThan(-SCORE.stopNone);
      expect(r.notes.map((n) => n.says)).toEqual([says, '']);
    }
  });
  it('hears that a few metres past is no harm', () => {
    for (const from of [755, 759]) {
      const r = run(from);
      expect(r.off).toBeLessThan(-3);
      expect(r.notes.map((n) => n.says).filter((n) => !n.startsWith('Enough')), texts(r)).toEqual(['You stop a little past the mark at Hamilton. Hold the brake', '']);
      expect(r.notes.length).toBeLessThanOrEqual(3);
    }
  });
});
