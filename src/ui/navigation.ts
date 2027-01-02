import { PLAN, SCORE, zoneOf } from '../sim/config';
import type { Simulation } from '../sim/simulation';
import type { Train } from '../sim/train';
import { distance, duration, offMark } from './units';

/** Why the direction cannot be changed now, or null if it can. */
export function reverserLock(train: Train): string | null {
  if (Math.abs(train.speed) >= 0.01) return 'Stop the train to change direction';
  if (train.controls.throttle > 0) return 'Set power to 0% to change direction';
  return null;
}

/** Whether to offer the direction: while in reverse, or when a stop was overshot and backing up is worth it. */
export function needsReverse({ trip: { open }, next, doors, train, score }: Pick<Simulation, 'next' | 'doors' | 'train'> & { trip: { open: boolean }; score: { result: unknown } | null }): boolean {
  if (train.controls.reverser === -1) return true;
  if (doors !== null || score?.result || (open && train.speed > PLAN.through)) return false;
  return train.front - next.mark > SCORE.stopNone;
}

export interface Heading { away: string; place: string; hint: string }

/** Where the next stop is, and what to do if the train is standing near it or has passed it. */
export function heading({ trip: { open }, next, lastCall, doors, train, canFinish }: Pick<Simulation, 'next' | 'lastCall' | 'doors' | 'train' | 'canFinish'> & { trip: { open: boolean } }): Heading {
  const left = next.mark - train.front;
  if (doors !== null) return { away: duration(Math.ceil(doors)), place: `at ${next.name}`, hint: `Doors open, ${offMark(left).replace('On', 'on')}. The brakes are held until they close` };
  const far = Math.abs(left);
  const stopped = far < 1000 && Math.abs(train.speed) < 0.01;
  const away = stopped && far < 100 ? `${far.toFixed(1)} m` : far < 100 ? `${far.toFixed(0)} m` : distance(far);
  // Creeping at the mark looks the same as standing there.
  const there = canFinish || (far <= zoneOf(open) && !stopped && Math.abs(train.speed) < 0.25);
  const finish = lastCall ? 'Full brake to finish here' : 'Full brake to open the doors';
  // Further away than this, it is probably waiting at a signal.
  const short = stopped && far > zoneOf(open) && far < 200 ? `Too far to ${lastCall ? 'finish' : 'open the doors'}: move up to the mark` : '';
  if (left >= 0) return { away, place: `to ${next.name}`, hint: there ? finish : short };
  // Nobody has to stop in open mode.
  if (open && train.speed > PLAN.through) return { away, place: `past ${next.name}`, hint: '' };
  const back = train.controls.reverser === -1;
  // Reversing is worth it only where the stop would earn no points.
  const close = far <= SCORE.stopNone;
  const hint = () => {
    if (canFinish || (there && !back)) return back ? `Back up to the mark, or ${finish.toLowerCase()}` : close ? finish : `${finish}, or R to reverse`;
    if (back) return 'In reverse: back up to the mark';
    if (close) return 'Brake to a stop';
    return stopped ? 'Press R, then back up to the mark' : 'Stop, then reverse to the mark';
  };
  return { away, place: `past ${next.name}`, hint: hint() };
}
