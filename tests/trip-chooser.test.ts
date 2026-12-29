import { expect, it } from 'vitest';
import { choose, nextTrip } from '../src/ui/trip-chooser';

const names = ['Trenton', 'Hamilton', 'Princeton Junction'];

it('swaps the ends rather than allowing a trip to where it starts', () => {
  const now = { from: 'Trenton', to: 'Hamilton' };
  expect(choose(now, 'from', 'Hamilton')).toEqual({ from: 'Hamilton', to: 'Trenton' });
  expect(choose(now, 'to', 'Trenton')).toEqual({ from: 'Hamilton', to: 'Trenton' });
  expect(choose(now, 'to', 'Princeton Junction')).toEqual({ from: 'Trenton', to: 'Princeton Junction' });
});

it('offers to go on after a middle station and back after the last', () => {
  expect(nextTrip(names, { from: 'Trenton', to: 'Hamilton' })).toEqual({ from: 'Hamilton', to: 'Princeton Junction' });
  expect(nextTrip(names, { from: 'Princeton Junction', to: 'Hamilton' })).toEqual({ from: 'Hamilton', to: 'Trenton' });
  expect(nextTrip(names, { from: 'Hamilton', to: 'Princeton Junction' })).toEqual({ from: 'Princeton Junction', to: 'Hamilton' });
  expect(nextTrip(names, { from: 'Princeton Junction', to: 'Trenton' })).toEqual({ from: 'Trenton', to: 'Princeton Junction' });
});
