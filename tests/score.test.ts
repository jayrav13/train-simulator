import { describe, expect, it } from 'vitest';
import { SCORE } from '../src/sim/config';
import { Driver } from '../src/sim/driver';
import { timeTo } from '../src/sim/pace';
import { Score, stopPoints, timePoints } from '../src/sim/score';
import { DT, Train } from '../src/sim/train';
import { MPH } from '../src/sim/units';
import { CONSIST, straightRoute } from './helpers';

const TICK = 24;

/** Pull away to 60 mph and stop with one brake setting, easing off near the end if asked. */
function ride(brake: number, { ease = false, emergency = false } = {}) {
  const train = new Train(straightRoute(), CONSIST, 1000);
  const score = new Score(train, [{ station: 'a', mark: 1e6, arrive: 0 }]);
  const { controls: c } = train;
  let stopping = false;
  const step = (i: number) => {
    train.step();
    if (i % TICK === 0) score.step(DT * TICK, train.time, false);
  };
  for (let i = 0; !(stopping && train.speed < 1e-3); i++) {
    stopping ||= train.speed > 60 * MPH;
    if (stopping) c.throttle = 0;
    else c.throttle = Math.min(train.time / 2, 1);
    c.emergency = stopping && emergency;
    c.brake = !stopping ? 0 : ease && train.speed < 4 ? 0.12 : Math.min(brake, c.brake + 0.5 * DT);
    step(i);
    if (train.time > 600) throw new Error('did not stop');
  }
  for (let i = 0; i < 2 / DT; i++) step(i);
  return score.points.smooth;
}

describe('smoothness', () => {
  it('is nearly full for a gentle stop', () => expect(ride(0.4, { ease: true })).toBeGreaterThanOrEqual(SCORE.smooth - 1), 20_000);
  it('drops a little for a firm stop held to the end', () => {
    const points = ride(0.6);
    expect(points).toBeLessThan(SCORE.smooth - 1);
    expect(points).toBeGreaterThan(SCORE.smooth * 0.7);
  }, 20_000);
  it('drops a lot for full braking, and more for an emergency', () => {
    const full = ride(1);
    expect(full).toBeLessThan(SCORE.smooth * 0.7);
    expect(ride(0, { emergency: true })).toBeLessThan(full);
  }, 20_000);
});

describe('points', () => {
  it('for time: full until late, then one per few seconds, never below zero', () => {
    expect(timePoints(-500)).toBe(40);
    expect(timePoints(0)).toBe(40);
    expect(timePoints(SCORE.secondsPerPoint * 10)).toBe(30);
    expect(timePoints(9999)).toBe(0);
  });
  it('for the stop: the same either side of the mark', () => {
    expect(stopPoints(0.9)).toBe(30);
    expect(stopPoints(-0.9)).toBe(30);
    expect(stopPoints(5.5)).toBe(15);
    expect(stopPoints(-5.5)).toBe(15);
    expect(stopPoints(10)).toBe(0);
  });
});

it('estimates the time to a stop as the scripted driver takes it', () => {
  const train = new Train(straightRoute(), CONSIST, 1000);
  const mark = 9000;
  const driver = new Driver(train, { mark });
  const first = timeTo(train, mark);
  let halfway = 0;
  let moved = false;
  while (!(moved && train.speed < 1e-3)) {
    driver.update();
    train.step();
    moved ||= train.speed > 1;
    if (!halfway && train.front > 5000) halfway = train.time + timeTo(train, mark);
  }
  expect(first / train.time).toBeGreaterThan(0.85);
  expect(first / train.time).toBeLessThan(1.05);
  // The scripted driver creeps the last few metres, which the estimate leaves out.
  expect(Math.abs(halfway - train.time)).toBeLessThan(16);
  expect(train.speed / MPH).toBeLessThan(1);
});

describe('leaves on the rail', () => {
  const due = [{ station: 'a', mark: 9000, arrive: 500 }, { station: 'b', mark: 17000, arrive: 1000 }];
  const fresh = (at = 1000, speed = 0) => {
    const train = new Train(straightRoute(), CONSIST, at);
    for (const u of train.vehicles) u.v = speed;
    return { train, score: new Score(train, due) };
  };
  it('adds time at every stop from there on, and none on wet rail', () => {
    const { train, score } = fresh();
    train.rail = 'wet';
    expect(score.arrivals).toEqual([500, 1000]);
    train.rail = 'leaves';
    const [a, b] = score.arrivals;
    expect(a).toBeGreaterThan(505);
    expect(b - 1000).toBeGreaterThan((a - 500) * 1.5);
    // Asking again adds nothing.
    expect(score.arrivals).toEqual([a, b]);
    // And the plan itself stays as it was.
    expect(due.map((d) => d.arrive)).toEqual([500, 1000]);
  });
  it('takes back what was not driven on them', () => {
    const { train, score } = fresh();
    for (const rail of ['leaves', 'dry', 'leaves', 'wet'] as const) { train.rail = rail; void score.arrivals; }
    score.arrivals.forEach((t, i) => expect(t).toBeCloseTo(due[i].arrive, 6));
  });
  it('gives next to nothing for a change just before a stop, and keeps what was earned before it', () => {
    const late = fresh(8950, 5);
    late.train.rail = 'leaves';
    expect(late.score.arrivals[0] - 500).toBeLessThan(3);

    const { train, score } = fresh();
    train.rail = 'leaves';
    const all = score.arrivals[0] - 500;
    for (const u of train.vehicles) { u.s += 7950; u.v = 5; }
    train.rail = 'dry';
    expect(score.arrivals[0] - 500).toBeGreaterThan(all - 3);
    // The next stretch is not driven on leaves.
    expect(score.arrivals[1] - 1000).toBeCloseTo(score.arrivals[0] - 500, 6);
  });
  it('leaves stops alone that were made before', () => {
    const { train, score } = fresh(8990);
    for (let i = 0; i < 100 && !score.stops.length; i++) score.step(0.05, 490 + i * 0.05, true);
    train.rail = 'leaves';
    const [a, b] = score.arrivals;
    expect(a).toBe(500);
    expect(b).toBeGreaterThan(1005);
  });
});

describe('several stops', () => {
  const due = [{ station: 'a', mark: 2000, arrive: 100 }, { station: 'b', mark: 9000, arrive: 5000 }];
  it('averages time and stops, and counts a missed one as nothing', () => {
    const train = new Train(straightRoute(), CONSIST, 1990);
    const score = new Score(train, due);
    // Stops 10 m short, 60 s late, then waits with the doors open.
    let made = 0;
    for (let i = 0; i < 100; i++) made += Number(score.step(0.05, 160 + i * 0.05, true, made ? 30 : null));
    expect(made).toBe(1);
    expect(score.stops[0]).toMatchObject({ station: 'a', off: 10 });
    expect(score.stops[0].late).toBeCloseTo(60, 0);
    expect(score.points.stop).toBe(SCORE.stop / 2);
    expect(score.points.time).toBe(Math.round((timePoints(60) + SCORE.time) / 2));

    const passed = new Score(train, due);
    passed.miss(130, 4);
    expect(passed.points).toMatchObject({ stop: SCORE.stop / 2, time: SCORE.time / 2 });
    expect(passed.stops).toEqual([{ station: 'a', late: 0, off: null, at: 130, smooth: SCORE.smooth, over: 4 }]);
  });
  it('keeps when each was reached, and how smooth and fast the way there was', () => {
    const train = new Train(straightRoute(), CONSIST, 1990);
    const score = new Score(train, due);
    const shake = (from: number) => { for (let i = 0; i < 40; i++) { for (const u of train.vehicles) u.v = i % 2 ? 1 : 0; score.step(0.05, from + i * 0.05, false, null, 7); } };
    const stand = (from: number, over: number) => { for (const u of train.vehicles) u.v = 0; for (let i = 0; i < 100; i++) if (score.step(0.05, from + i * 0.05, true, null, over)) return; };
    shake(10);
    stand(160, 7);
    for (let i = 0; i < 100; i++) score.step(0.05, 200 + i * 0.05, false, null, 7);
    stand(400, 9.5);
    const [a, b] = score.stops;
    expect(a.at).toBeCloseTo(160, 0);
    expect(b.at).toBeCloseTo(400, 0);
    expect([a.over, b.over]).toEqual([7, 2.5]);
    expect(a.smooth).toBeLessThan(b.smooth!);
  });
});
