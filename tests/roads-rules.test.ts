import { expect, it } from 'vitest';
import { carries } from '../tools/roads/check';

it('tells the street that a ramp carries from one that runs into it', () => {
  // 8 m wide, along x
  const ramp = { a: [0, 4, 0, -4, 3], b: [30, 4, 30, -4, 0] } as Parameters<typeof carries>[0];
  expect(carries(ramp, 15, 0, 1, 0)).toBe(true);
  expect(carries(ramp, 25, 1, -1, 0)).toBe(true);
  // Across it, and one beside its middle
  expect(carries(ramp, 15, 0, 0, 1)).toBe(false);
  expect(carries(ramp, 15, 3.5, 1, 0)).toBe(false);
});
