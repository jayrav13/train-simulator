import { ON_MARK, type Simulation } from '../sim/simulation';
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
export function heading({ destination, train }: Pick<Simulation, 'destination' | 'train'>): Heading {
  const left = destination.mark - train.front;
  const far = Math.abs(left);
  const stopped = far < 1000 && Math.abs(train.speed) < 0.01;
  const away = stopped && far < 100 ? `${far.toFixed(1)} m` : far < 100 ? `${far.toFixed(0)} m` : distance(far);
  if (left >= 0) return { away, place: `to ${destination.name}`, hint: '' };
  const back = train.controls.reverser === -1;
  return {
    away,
    place: `past ${destination.name}`,
    hint: far <= ON_MARK ? '' : back ? 'In reverse: back up to the mark' : stopped ? 'Press R, then back up to the mark' : 'Stop, then reverse to the mark',
  };
}
