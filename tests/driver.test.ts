import { describe, expect, it } from 'vitest';
import { Driver } from '../src/sim/driver';
import { Train } from '../src/sim/train';
import { MPH } from '../src/sim/units';
import { CONSIST, setSpeed, straightRoute } from './helpers';

interface Start { left: number; speed: number; slope: number; rail: Train['rail']; held: number }

/** Comes to rest from `left` metres before a place, and says how far past it that is. Without a driver, the brake goes fully on at once. */
function stop({ left, speed, slope, rail, held }: Start, aim: 'mark' | 'signal' | null): number {
  const train = new Train(straightRoute(20_000, slope), CONSIST, 10_000);
  setSpeed(train, speed / MPH);
  train.rail = rail;
  Object.assign(train.controls, { throttle: 0, brake: held });
  // The brakes have been on for a while.
  if (held) for (let i = 0; i < 2000; i++) {
    train.step();
    for (const u of train.vehicles) { u.v = speed; u.rim.fill(speed); }
  }
  const place = train.front + left;
  const driver = aim && new Driver(train, { mark: aim === 'mark' ? place : Infinity });
  if (driver && aim === 'signal') driver.stopSignal = place;
  const { controls } = train;
  for (let i = 0, still = 0; still < 480; i++) {
    if (i > 480 * 240) throw new Error('never came to rest');
    if (driver) driver.update(); else controls.brake = 1;
    train.step();
    still = Math.abs(train.speed) < 0.005 && controls.brake === 1 ? still + 1 : 0;
  }
  return train.front - place;
}

describe.each(['mark', 'signal'] as const)('taking over close to a %s', (aim) => {
  it.each((['dry', 'wet'] as const).flatMap((rail) => [0, 0.006, -0.006, 0.015, -0.015].map((slope) => ({ rail, slope }))))('stops at it, or as soon as the brakes can, rail $rail, slope $slope', ({ rail, slope }) => {
    const wrong: string[] = [];
    for (const held of [0, 0.4]) for (const left of [0.4, 2, 5, 10, 20, 35, 60, 200]) for (const speed of [0.5, 1, 1.75, 2.5, 3, 5, 8]) {
      const start = { left, speed, slope, rail, held };
      const past = stop(start, aim);
      // Where it is too late to stop, no driver does better than with the brake fully on from the first moment.
      const best = past > 0.5 ? stop(start, null) : 0;
      if (past > Math.max(best, 0) + 0.5 || past < -1) wrong.push(`${speed} m/s, ${left} m before, brake ${held}: ${past.toFixed(1)} m past, at best ${best.toFixed(1)}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});
