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

describe('time in hand at the end of a stop', () => {
  const PLAN = 120;
  /** Stands `off` metres before the mark, having braked from 20 mph, and puts the brake fully on a few seconds later */
  it.each([0.3, 5, 9.2, 20, -5.3])('agrees with the result, %s m from the mark', (off) => {
    const train = new Train(straightRoute(), CONSIST, 1000);
    const mark = 1500;
    const score = new Score(train, [{ station: 'a', mark, arrive: PLAN }]);
    const driver = new Driver(train, { mark: mark - off });
    const said: number[] = [];
    let stood = 0;
    for (let i = 0; !score.result; i++) {
      const still = train.time > 20 && train.speed < 1e-3;
      stood = still ? stood + DT : 0;
      driver.update();
      train.step();
      if (i % TICK === 0) score.step(DT * TICK, train.time, still && stood > 4);
      if (stood > 0.6 && !score.result) said.push(train.time - (score.late + PLAN));
      // From a walking pace on, and while it comes to rest, nothing jumps by more than a few seconds.
      if (train.time > 20 && mark - train.front < 30 && train.speed < 2 && !stood) expect(Math.abs(score.late + PLAN - train.time)).toBeLessThan(15);
    }
    // Standing, it says what finishing now would give: the time that it is, to half a second.
    expect(Math.max(...said.map(Math.abs))).toBeLessThan(2.6);
    expect(score.result.late).toBe(score.late);
  });
  it('needs seconds for the last metres, not half a minute', () => {
    const train = new Train(straightRoute(), CONSIST, 1000);
    expect(timeTo(train, 1009.2)).toBeGreaterThan(5);
    expect(timeTo(train, 1009.2)).toBeLessThan(12);
    // No jump where it begins to look closer.
    expect(Math.abs(timeTo(train, 1049.9) - timeTo(train, 1050.1))).toBeLessThan(1);
  });
});

describe('leaves on the rail', () => {
  const due = [{ station: 'a', mark: 9000, arrive: 500 }, { station: 'b', mark: 17000, arrive: 1000 }];
  const fresh = () => {
    const train = new Train(straightRoute(), CONSIST, 1000);
    return { train, score: new Score(train, due) };
  };
  /** The autopilot drives to the first stop, or to where it is told to stop before, with `rail` chosen on the way */
  const drive = ({ train, score }: ReturnType<typeof fresh>, rail: (train: Train) => Train['rail'], until = 9000) => {
    const driver = new Driver(train, { mark: until });
    for (let i = 0; !(train.time > 30 && train.speed < 1e-3); i++) {
      train.rail = rail(train);
      driver.update();
      train.step();
      if (i % TICK === 0) score.step(DT * TICK, train.time, false);
    }
    return score.arrivals;
  };
  it('says ahead what they will cost at every stop, and nothing on wet rail', () => {
    const { train, score } = fresh();
    train.rail = 'wet';
    expect(score.arrivals).toEqual([500, 1000]);
    train.rail = 'leaves';
    const [a, b] = score.arrivals;
    expect(a).toBeGreaterThan(505);
    expect(b - 1000).toBeGreaterThan((a - 500) * 1.5);
    train.rail = 'dry';
    expect(score.arrivals).toEqual([500, 1000]);
  });
  it('gives what was lost when the whole way is driven on them', () => {
    const trip = fresh();
    trip.train.rail = 'leaves';
    const [said] = trip.score.arrivals;
    const [a] = drive(trip, () => 'leaves');
    expect(a).toBeLessThanOrEqual(said + 1e-6);
    expect(a - 500).toBeGreaterThan((said - 500) * 0.8);
  }, 60_000);
  it('gives next to nothing for changing to them only to brake, as a train that brakes as on dry rail loses nothing', () => {
    // A driver who does not know of the leaves
    const trip = fresh();
    const driver = new Driver(trip.train, { mark: 9000 });
    for (let i = 0; !(trip.train.time > 30 && trip.train.speed < 1e-3); i++) {
      trip.train.rail = 'dry';
      driver.update();
      trip.train.rail = trip.train.front > 7500 ? 'leaves' : 'dry';
      trip.train.step();
      if (i % TICK === 0) trip.score.step(DT * TICK, trip.train.time, false);
    }
    trip.train.rail = 'dry';
    expect(trip.score.arrivals[0] - 500).toBeLessThan(3);
  }, 60_000);
  it('never makes a stop due earlier than on dry rail', () => {
    const trip = fresh();
    // They begin at speed, and end at a stand between the stations, as at a red signal.
    drive(trip, (t) => (t.front > 3000 ? 'leaves' : 'dry'), 5000);
    trip.train.rail = 'dry';
    const [a, b] = trip.score.arrivals;
    expect(a).toBeGreaterThanOrEqual(500);
    expect(b).toBeGreaterThanOrEqual(1000);
  }, 60_000);
  it('leaves stops alone that were made before', () => {
    const train = new Train(straightRoute(), CONSIST, 8990);
    const score = new Score(train, due);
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
