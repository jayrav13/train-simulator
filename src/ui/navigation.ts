import { SCORE } from '../sim/config';
import type { Simulation } from '../sim/simulation';
import type { Train } from '../sim/train';
import { distance } from './units';

/** Why the direction cannot be changed now, or null if it can. */
export function reverserLock(train: Train): string | null {
  if (Math.abs(train.speed) >= 0.01) return 'Stop the train to change direction';
  if (train.controls.throttle > 0) return 'Set power to 0% to change direction';
  return null;
}

export interface Heading { away: string; place: string; hint: string }

/** Where the destination is, and what to do if the train is standing near it or has passed it. */
export function heading({ destination, train, canFinish }: Pick<Simulation, 'destination' | 'train' | 'canFinish'>): Heading {
  const left = destination.mark - train.front;
  const far = Math.abs(left);
  const stopped = far < 1000 && Math.abs(train.speed) < 0.01;
  const away = stopped && far < 100 ? `${far.toFixed(1)} m` : far < 100 ? `${far.toFixed(0)} m` : distance(far);
  const finish = 'Full brake to finish here';
  if (left >= 0) return { away, place: `to ${destination.name}`, hint: canFinish ? finish : '' };
  const back = train.controls.reverser === -1;
  // Reversing is worth it only where the stop would earn no points.
  const close = far <= SCORE.stopNone;
  const hint = () => {
    if (canFinish) return back ? 'Back up to the mark, or full brake to finish' : close ? finish : `${finish}, or R to reverse`;
    if (back) return 'In reverse: back up to the mark';
    if (close) return 'Brake to a stop';
    return stopped ? 'Press R, then back up to the mark' : 'Stop, then reverse to the mark';
  };
  return { away, place: `past ${destination.name}`, hint: hint() };
}
