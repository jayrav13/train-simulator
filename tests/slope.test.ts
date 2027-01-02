import { describe, expect, it } from 'vitest';
import { TINT, tint } from '../src/ui/slope';

describe('the colour of the grade', () => {
  it('stays white near level, so that it does not flicker between two colours', () => {
    for (const p of [0, 0.004, -0.004, TINT.FROM, -TINT.FROM]) expect(tint(p).strength).toBe(0);
  });

  it('tells up from down, as strongly either way', () => {
    expect(tint(0.6).way).toBe('up');
    expect(tint(-0.6).way).toBe('down');
    expect(tint(-0.6).strength).toBe(tint(0.6).strength);
  });

  it('grows with the grade up to its full strength, in few steps', () => {
    const all = Array.from({ length: 300 }, (_, i) => tint(i / 100).strength);
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect(tint(TINT.FULL).strength).toBe(1);
    expect(tint(3).strength).toBe(1);
    expect(tint(0.25).strength).toBeGreaterThan(0.3); // the middle of New Jersey can be seen
    expect(new Set(all).size).toBe(TINT.STEPS + 1);
  });
});
