import { expect, it } from 'vitest';
import { regionOf } from '../src/regions';
import { SCORE } from '../src/sim/config';
import type { Run } from '../src/ui/career';
import { drivenOf, kindOf, wayTo } from '../src/ui/career-side';
import type { Visit } from '../src/ui/station-results';
import { bestOff, GRADES, gradeOf } from '../src/ui/stop-marks';

const bay = regionOf('bay-area');
const jersey = regionOf('new-jersey');

it('names stops by their distance from the mark, on either side of it', () => {
  const named = (...all: (number | null)[]) => all.map((off) => gradeOf(off).name);
  expect(named(0, SCORE.stopFull, -SCORE.stopFull)).toEqual(['Perfect', 'Perfect', 'Perfect']);
  expect(named(1.1, -3, 3.1, SCORE.stopNone, -10.1, 45, null)).toEqual(['Great', 'Great', 'Good', 'Good', 'Wide', 'Wide', 'Missed']);
  // Told apart without colours
  expect(new Set(GRADES.map((g) => `${g.path} ${g.filled}`)).size).toBe(GRADES.length);
});

it('shows a missed stop only while there is no better one, and nothing where there is none', () => {
  const visit = (off: number | null) => ({ stop: { station: 'x', late: 0, off } }) as Visit;
  expect(bestOff({ visits: [], best: null })).toBeUndefined();
  expect(bestOff({ visits: [visit(null)], best: null })).toBeNull();
  expect(bestOff({ visits: [visit(null), visit(-4)], best: visit(-4) })).toBe(-4);
  // Driven under other rules
  expect(bestOff({ visits: [visit(null), visit(2)], best: null })).toBeUndefined();
});

it('drives to a station from the regular one before it', () => {
  const from = (id: string, way: 'north' | 'south') => wayTo(bay, id, way)?.from ?? null;
  expect(from('tamien', 'north')).toBeNull();
  expect(from('san-francisco', 'south')).toBeNull();
  expect(from('san-jose-diridon', 'north')).toBe('tamien');
  expect(from('broadway', 'north')).toBe('burlingame');
  // Trains run past Broadway
  expect(from('millbrae', 'north')).toBe('burlingame');
  expect(from('burlingame', 'south')).toBe('millbrae');
  expect(kindOf(bay, wayTo(bay, 'millbrae', 'north')!)).toBe('');
});

it('knows which stretches were driven, either way', () => {
  const run = (from: string, to: string) => ({ from, to }) as Run;
  expect([...drivenOf(jersey, [])]).toEqual([]);
  expect([...drivenOf(jersey, [run('princeton-junction', 'trenton'), run('hamilton', 'princeton-junction'), run('gone', 'trenton')])]).toEqual(['trenton', 'hamilton']);
});
