import { CREEP, PLAN, SCORE, zoneOf } from '../sim/config';
import type { Score } from '../sim/score';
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

/** The signal at stop that the train stands waiting at, if any. One behind a mark that it has yet to reach holds nobody up; at the end of the line the mark is that signal. */
export function waitsAt({ trip: { open }, next, train, signals }: Pick<Simulation, 'next' | 'train'> & { trip: { open: boolean }; signals: Pick<Simulation['signals'], 'nextStop'> }) {
  const held = Math.abs(train.speed) < 0.05 ? signals.nextStop(train.front) : undefined;
  if (!held || held.s - train.front >= 60) return null;
  return next.mark - train.front > zoneOf(open) && held.s > next.mark ? null : held;
}

/** Moving up to the mark is worth speaking of from this many points for that stop */
const WORTH = 3;

/** `hint` is null for the moment in which the train has come to a stand and the score has not looked at it yet: what it said before stays. */
export interface Heading { away: string; place: string; hint: string | null }
type Seen = Pick<Simulation, 'next' | 'lastCall' | 'doors' | 'train' | 'canFinish'> & {
  trip: { open: boolean };
  /** None in open mode */
  score?: Pick<Score, 'near' | 'gain' | 'worth'> | null;
  signals?: Pick<Simulation['signals'], 'nextStop'>;
  safety?: Pick<Simulation['safety'], 'penalty'>;
};

/** What moving up to the mark would bring, for a train that stands short of it and is free to move */
function rollUp({ next: { mark }, train, score, signals, safety }: Seen): string {
  if (!score || score.worth < WORTH) return '';
  if (train.controls.reverser === -1 || safety?.penalty || (signals?.nextStop(train.front)?.s ?? Infinity) < mark) return '';
  // Each of many stops is worth a share of its points, which can be too little to show in the score of the trip.
  const more = score.gain ? `up to ${score.gain} more point${score.gain === 1 ? '' : 's'}` : 'a better stop';
  return `${(mark - train.front).toFixed(0)} m short: roll up for ${more}`;
}

/** Where the next stop is, and what to do if the train is standing near it or has passed it. */
export function heading(sim: Seen): Heading {
  const { trip: { open }, next, lastCall, doors, train, canFinish, score } = sim;
  const left = next.mark - train.front;
  if (doors !== null) return { away: duration(Math.ceil(doors)), place: `at ${next.name}`, hint: `Doors open, ${offMark(left).replace('On', 'on')}. The brakes are held until they close` };
  const far = Math.abs(left);
  const stopped = far < 1000 && Math.abs(train.speed) < 0.01;
  const away = stopped && far < 100 ? `${far.toFixed(1)} m` : far < 100 ? `${far.toFixed(0)} m` : distance(far);
  // Creeping at the mark looks the same as standing there.
  const there = canFinish || (far <= zoneOf(open) && !stopped && Math.abs(train.speed) < CREEP);
  const unseen = there && score?.near === false;
  const finish = lastCall ? 'Full brake to finish here' : 'Full brake to open the doors';
  // Further away than this, it probably stands there to look around. In Career `Coach` says how to go on, at any distance.
  const short = open && stopped && far > zoneOf(open) && far < 200 && (sim.signals?.nextStop(train.front)?.s ?? Infinity) > next.mark ? 'Too far to open the doors: move up to the mark' : '';
  if (left >= 0) {
    const more = there ? rollUp(sim) : '';
    return { away, place: `to ${next.name}`, hint: unseen ? null : more ? `${more}, or ${finish.toLowerCase()}` : there ? finish : short };
  }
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
  return { away, place: `past ${next.name}`, hint: unseen ? null : hint() };
}
