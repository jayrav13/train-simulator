import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { findTrip, REGIONS } from '../src/regions';
import { directionOf } from '../src/route-file';
import { curveSpeed } from '../src/sim/safety';

it('finds the region of every trip from its stations alone', () => {
  for (const region of REGIONS) {
    const file = JSON.parse(readFileSync(`public/route/${region.id}/route.json`, 'utf8'));
    for (const trip of region.trips) {
      expect(findTrip(trip)).toEqual({ region, trip });
      expect(['north', 'south']).toContain(directionOf(file, trip));
    }
  }
  expect(() => findTrip({ from: 'Trenton', to: 'Santa Clara' })).toThrow('No trip');
});

it('never asks a train to go slower than the lower limit ahead', () => {
  for (const distance of [0, 5, 20, 100]) expect(curveSpeed(6.7, distance, 8)).toBeGreaterThanOrEqual(6.7);
  expect(curveSpeed(6.7, 1000, 8)).toBeGreaterThan(20);
});
