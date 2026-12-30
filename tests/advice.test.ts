import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { routeFor, type RouteFile } from '../src/route-file';
import type { Advice } from '../src/sim/advice';
import { ADVICE, SAFETY } from '../src/sim/config';
import { Route } from '../src/sim/route';
import { Safety } from '../src/sim/safety';
import { Signals } from '../src/sim/signals';
import { DT, Train } from '../src/sim/train';
import { MPH } from '../src/sim/units';
import { CONSIST, setSpeed, straightRoute } from './helpers';

/**
 * Coast towards a lower limit at `mph`, and do as the advice says: `late` is the share of the
 * countdown let go by first, and `full` brakes fully instead of by the amount asked for.
 */
function obey(route: Route, start: number, end: number, mph: number, { late = 0, full = false, rail = 'dry' as Train['rail'], stop = '' } = {}) {
  const train = new Train(route, CONSIST, start);
  train.rail = rail;
  setSpeed(train, mph);
  train.controls.brake = 0;
  const signals = new Signals(route);
  if (stop) signals.held.add(stop);
  signals.update([]);
  const safety = new Safety(train, signals);
  let first = null as Advice | null;
  let asked = 0;
  let begun = false;
  for (let i = 0; train.front < end && train.speed > 0.05 && train.time < 300; i++) {
    if (i % 24 === 0) {
      safety.step(24 * DT);
      if (!safety.penalty) safety.acknowledge();
      const { advice } = safety;
      if (safety.penalty) return { penalty: safety.penalty, first, speed: train.speed / MPH, front: train.front };
      if (advice && !advice.enough) {
        first ??= { ...advice };
        begun ||= (advice.left ?? 0) <= first.left! * (1 - late);
        asked = Math.max(asked, advice.brake);
      }
      const c = train.controls;
      // The lever takes time to move, as it does on the keyboard.
      if (begun) { c.throttle = 0; c.brake = Math.min(c.brake + 24 * DT * 0.5, full ? 1 : asked); }
      else c.throttle = train.speed < mph * MPH ? 0.3 : 0;
    }
    train.step();
  }
  return { penalty: null, first, speed: train.speed / MPH, front: train.front };
}
/** Clear signals beyond the end, so that only the limits matter */
const CLEAR = [30_000, 31_000, 32_000, 33_000].map((s) => ({ s, name: '', kind: 'block' as const }));
const limits = (from: number, to: number) => new Route({ ...straightRoute().data, signals: CLEAR, speedLimits: [{ s: 0, mph: from }, { s: 8000, mph: to }] });

describe('braking for a lower limit', () => {
  const drops = [[125, 110], [125, 50], [79, 40], [79, 15], [40, 15], [45, 30]];
  it.each(drops)('%i to %i mph: the brake asked for is enough, and there is time to use it', (from, to) => {
    const { penalty, first, speed } = obey(limits(from, to), 3500, 8000, from);
    expect(penalty).toBeNull();
    expect(speed).toBeLessThan(to + 3);
    expect(first!.mph).toBe(to);
    expect(first!.left).toBeGreaterThan(4);
    expect(first!.brake).toBeLessThanOrEqual(0.5);
  });
  it.each(drops)('%i to %i mph: full braking still works near the end of the countdown', (from, to) => {
    expect(obey(limits(from, to), 3500, 8000, from, { late: 0.9, full: true }).penalty).toBeNull();
  });
  it('allows for wet rail', () => {
    expect(obey(limits(79, 40), 3500, 8000, 79, { rail: 'wet' }).penalty).toBeNull();
  });
});

it('stops the train short of a signal at stop', () => {
  const route = new Route({ ...straightRoute().data, signals: [{ s: 8000, name: 'Home', kind: 'home' }] });
  for (const mph of [20, 40, 80]) {
    const { penalty, front, first } = obey(route, 6500, 8000, mph, { stop: 'Home' });
    expect(penalty).toBeNull();
    expect(front).toBeLessThan(8000);
    // Faster trains meet the signal's own limit first.
    expect(first).toMatchObject(mph > 30 ? { cause: 'signal', mph: 30 } : { cause: 'stop', mph: 0 });
  }
});

describe('on the real lines', () => {
  const places = REGIONS.flatMap(({ id }) => {
    const file: RouteFile = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
    return (['north', 'south'] as const).flatMap((way) => {
      const route = routeFor(file, way);
      const { speedLimits } = route.data;
      // Nothing runs at speed on a short stretch where the modelled line begins.
      return speedLimits.flatMap((l, i) => (i && l.mph < speedLimits[i - 1].mph && (i > 1 || l.s >= 700)
        ? [{
          id, way, s: l.s, from: speedLimits[i - 1].mph, to: l.mph, begin: speedLimits[i - 1].s,
          // On a short stretch a train is still about as fast as the one before it allowed.
          mph: l.s - speedLimits[i - 1].s < 700 && i > 1 ? Math.min(speedLimits[i - 1].mph, speedLimits[i - 2].mph) : speedLimits[i - 1].mph,
        }] : []));
    });
  });
  it.each(places)('$id $way: $from to $to mph at $s m', ({ id, way, s, mph, begin }) => {
    const file: RouteFile = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
    const start = Math.max(begin + 250, s - 3500);
    if (s - start < 100) return;
    const route = new Route({ ...routeFor(file, way).data, signals: CLEAR });
    expect(obey(route, start, s, mph).penalty).toBeNull();
  });
});

/** Drive on at full power or a steady speed whatever the warnings say: seconds from the first of them to the automatic stop. */
function ignore(route: Route, start: number, mph: number, power: boolean, held = '') {
  const train = new Train(route, CONSIST, start);
  setSpeed(train, mph);
  train.controls.brake = 0;
  const signals = new Signals(route);
  if (held) signals.held.add(held);
  signals.update([]);
  const safety = new Safety(train, signals);
  let first = NaN;
  for (let i = 0; train.time < 200; i++) {
    if (i % 24 === 0) {
      safety.step(24 * DT);
      if (safety.penalty) return { time: train.time - first, why: safety.penalty };
      safety.acknowledge();
      train.controls.throttle = power ? 1 : train.speed < mph * MPH ? 0.4 : 0;
      const { alarm, advice } = safety;
      if (Number.isNaN(first) && (advice || (alarm && alarm !== 'signal'))) first = train.time;
    }
    train.step();
  }
  return null;
}

describe('at least 5 seconds between the first warning and an automatic stop', () => {
  it.each([15, 40, 79, 110])('at full power over a limit of %i mph', (mph) => {
    const result = ignore(limits(mph, mph), 3000, mph - 5, true)!;
    expect(result.why).toBe('track-speed');
    expect(result.time).toBeGreaterThan(SAFETY.notice - 0.01);
    expect(result.time).toBeLessThan(SAFETY.notice + 2);
  });
  it.each([20, 28])('from %i mph at full power towards a stop signal', (mph) => {
    const route = new Route({ ...straightRoute().data, signals: [{ s: 8000, name: 'Home', kind: 'home' }] });
    for (const start of [7300, 7500, 7700]) {
      const result = ignore(route, start, mph, true, 'Home');
      if (result?.why === 'stop') expect(result.time).toBeGreaterThan(SAFETY.notice - 0.01);
    }
  });
  describe.each(REGIONS.flatMap(({ id }) => (['north', 'south'] as const).map((way) => ({ id, way }))))('$id $way', ({ id, way }) => {
    const file: RouteFile = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
    const route = new Route({ ...routeFor(file, way).data, signals: [140, 141, 142, 143].map((k) => ({ s: k * 1000, name: '', kind: 'block' as const })) });
    const { speedLimits } = route.data;
    it.each([true, false])('before every lower limit, at full power: %s', (power) => {
      speedLimits.forEach((l, i) => {
        const before = speedLimits[i - 1];
        if (!before || l.mph >= before.mph || l.s - before.s < 700) return;
        const start = Math.max(before.s + 260, l.s - (power ? 900 : 2500));
        const result = ignore(route, start, power ? Math.max(before.mph - 25, 5) : before.mph, power);
        // Where the start itself is already too close, the first warning comes at once.
        if (result) expect(result.time, `${before.mph} to ${l.mph} mph at ${l.s} m, ${result.why}`).toBeGreaterThan(SAFETY.notice - 0.01);
      });
    });
  });
});

it('takes firm braking in time as an answer', () => {
  const train = new Train(limits(79, 70), CONSIST, 7900);
  setSpeed(train, 82);
  const signals = new Signals(train.route);
  signals.update([]);
  const safety = new Safety(train, signals);
  train.controls.brake = 0;
  for (let i = 0; train.time < 25; i++) {
    if (i % 24 === 0) { safety.step(24 * DT); if (train.time > 4) train.controls.brake = SAFETY.suppression; }
    expect(safety.penalty).toBeNull();
    train.step();
  }
});

it('says nothing on an open line, or when already braking enough', () => {
  expect(obey(limits(80, 80), 3000, 7000, 80).first).toBeNull();
  expect(ADVICE.from).toBeGreaterThan(0.2);
});
