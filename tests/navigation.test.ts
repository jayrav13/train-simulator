import { expect, it } from 'vitest';
import { Train } from '../src/sim/train';
import { SCORE } from '../src/sim/config';
import { heading, needsReverse, reverserLock, waitsAt } from '../src/ui/navigation';
import { CONSIST, setSpeed, straightRoute } from './helpers';

const next = { id: 'hamilton', name: 'Hamilton', s: 5000, mark: 5000, platform: [4700, 5020] as [number, number] };
const at = (front: number, mph = 0) => {
  const train = new Train(straightRoute(), CONSIST, front);
  if (mph) setSpeed(train, mph);
  return train;
};

it('shows the distance to the destination, finely when standing near it', () => {
  expect(heading({ trip: { open: false }, next, lastCall: true, doors: null, train: at(1000, 60), canFinish: false })).toEqual({ away: '2.5 mi', place: 'to Hamilton', hint: '' });
  expect(heading({ trip: { open: false }, next, lastCall: true, doors: null, train: at(4996.4), canFinish: false })).toMatchObject({ away: '3.6 m', place: 'to Hamilton', hint: '' });
});

it('says how to get back after running past', () => {
  expect(heading({ trip: { open: false }, next, lastCall: true, doors: null, train: at(5300, 40), canFinish: false })).toMatchObject({ away: '300 m', place: 'past Hamilton', hint: 'Stop, then reverse to the mark' });
  const train = at(5300);
  expect(heading({ trip: { open: false }, next, lastCall: true, doors: null, train, canFinish: false }).hint).toContain('Press R');
  train.controls.reverser = -1;
  expect(heading({ trip: { open: false }, next, lastCall: true, doors: null, train, canFinish: false }).hint).toContain('In reverse');
});

it('says how to finish when near enough', () => {
  expect(heading({ trip: { open: false }, next, lastCall: true, doors: null, train: at(4960), canFinish: true }).hint).toBe('Full brake to finish here');
  const train = at(5030);
  expect(heading({ trip: { open: false }, next, lastCall: true, doors: null, train, canFinish: true }).hint).toContain('R to reverse');
  train.controls.reverser = -1;
  expect(heading({ trip: { open: false }, next, lastCall: true, doors: null, train, canFinish: true }).hint).toBe('Back up to the mark, or full brake to finish here');
});

it('says why the direction cannot be changed', () => {
  expect(reverserLock(at(1000))).toBeNull();
  expect(reverserLock(at(1000, 20))).toContain('Stop');
  const train = at(1000);
  train.controls.throttle = 0.2;
  expect(reverserLock(train)).toContain('power');
});

it('suggests reversing only when too far past the mark for points', () => {
  const past = (m: number, mph: number, canFinish = false) => heading({ trip: { open: false }, next, lastCall: true, doors: null, train: at(5000 + m, mph), canFinish }).hint;
  expect(past(SCORE.stopNone - 0.5, 5)).toBe('Brake to a stop');
  expect(past(SCORE.stopNone + 0.5, 5)).toBe('Stop, then reverse to the mark');
  expect(past(SCORE.stopNone - 0.5, 0, true)).toBe('Full brake to finish here');
  expect(past(SCORE.stopNone + 0.5, 0, true)).toContain('R to reverse');
});

it('no longer asks for a stop of a train that is all but standing', () => {
  for (const off of [-3, 3]) {
    const train = at(5000 + off);
    for (const u of train.vehicles) u.v = 0.2;
    expect(heading({ trip: { open: false }, next, lastCall: true, doors: null, train, canFinish: false }).hint).toBe('Full brake to finish here');
  }
});

it('names the doors at a stop on the way, and counts down to leaving', () => {
  const stop = { trip: { open: false }, next, lastCall: false, train: at(5000) };
  expect(heading({ ...stop, doors: null, canFinish: true }).hint).toBe('Full brake to open the doors');
  expect(heading({ ...stop, doors: 23.2, canFinish: true })).toMatchObject({ away: '0:24', place: 'at Hamilton' });
});

it('never asks for a stop in open mode, but helps if you slow down for one', () => {
  const open = { trip: { open: true }, next, lastCall: false, doors: null, canFinish: false };
  expect(heading({ ...open, train: at(4000, 60) })).toMatchObject({ place: 'to Hamilton', hint: '' });
  expect(heading({ ...open, train: at(5030, 60) }).hint).toBe('');
  expect(heading({ ...open, train: at(5030, 3) }).hint).toBe('Stop, then reverse to the mark');
  expect(heading({ ...open, train: at(4990), canFinish: true }).hint).toBe('Full brake to open the doors');
});

it('offers the direction only once a stop is overshot, or while in reverse', () => {
  const offered = (m: number, more = {}) => needsReverse({ trip: { open: false }, next, doors: null, score: { result: null }, train: at(5000 + m), ...more });
  expect(offered(-500)).toBe(false);
  expect(offered(SCORE.stopNone - 0.5)).toBe(false);
  expect(offered(SCORE.stopNone + 0.5)).toBe(true);
  expect(offered(30, { doors: 12 })).toBe(false);
  expect(offered(30, { score: { result: {} } })).toBe(false);
  // Running through is fine in open mode.
  expect(offered(30, { trip: { open: true }, score: null, train: at(5030, 60) })).toBe(false);
  expect(offered(30, { trip: { open: true }, score: null })).toBe(true);
  const train = at(1000);
  train.controls.reverser = -1;
  expect(offered(0, { train })).toBe(true);
});

it('says when a stop is too far short, and how far off it was once the doors are open', () => {
  const stand = (open: boolean, off: number, doors: number | null = null) =>
    heading({ trip: { open }, next, lastCall: false, doors, train: at(5000 + off), canFinish: Math.abs(off) <= (open ? 10 : 50) }).hint;
  expect(stand(true, -30)).toBe('Too far to open the doors: move up to the mark');
  expect(stand(false, -30)).toBe('Full brake to open the doors');
  // In Career the coach says how to go on.
  expect(stand(false, -60)).toBe('');
  expect(stand(false, -400)).toBe('');
  expect(stand(true, 30)).toBe('Press R, then back up to the mark');
  expect(stand(true, 3.5, 20)).toBe('Doors open, 3.5 m past. The brakes are held until they close');
  expect(stand(true, 0, 20)).toContain('Doors open, on the mark.');
});

it('waits at a signal at stop close ahead, unless the mark comes first, and always at the end of the line', () => {
  const end = { id: 'end', name: 'the end of the line', s: 5000, mark: 5000, platform: [5000, 5000] as [number, number] };
  const waits = (open: boolean, to: typeof next, front: number, s: number) => waitsAt({ trip: { open }, next: to, train: at(front), signals: { nextStop: () => ({ s }) as never } }) !== null;
  expect(waits(false, next, 4000, 4020)).toBe(true);
  expect(waits(false, next, 3900, 4020)).toBe(false);
  expect(waits(false, next, 4945, 5002)).toBe(false);
  expect(waits(false, next, 5000, 5020)).toBe(true);
  expect(waits(true, end, 4960, 5000)).toBe(true);
  // No doors can open there.
  const hint = (to: typeof next) => heading({ trip: { open: true }, next: to, lastCall: false, doors: null, train: at(4960), canFinish: false, signals: { nextStop: () => ({ s: 5000 + (to === end ? 0 : 30) }) as never } }).hint;
  expect(hint(end)).toBe('');
  expect(hint(next)).toContain('Too far to open the doors');
});
