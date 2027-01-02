import { describe, expect, it } from 'vitest';
import { Route, type SignalSite } from '../src/sim/route';
import { SAFETY } from '../src/sim/config';
import { patienceAt, Safety } from '../src/sim/safety';
import { CAB, Signals } from '../src/sim/signals';
import { DT, Train } from '../src/sim/train';
import { alarmText } from '../src/ui/hud';
import { explain } from '../src/ui/signal-panel';
import { MPH } from '../src/sim/units';
import { CONSIST, setSpeed, straightRoute } from './helpers';

/** Signals every 1500 m from 3000 m; the one at `home` is dispatcher-controlled. */
function line(home = 0, limits = [{ s: 0, mph: 125 }]) {
  const sites: SignalSite[] = Array.from({ length: 20 }, (_, i) => {
    const s = 3000 + i * 1500;
    return { s, name: s === home ? 'Home' : '', kind: s === home ? 'home' : 'block' };
  });
  return new Route({ ...straightRoute().data, signals: sites, speedLimits: limits });
}
function setup(front: number, mph: number, route = line()) {
  const train = new Train(route, CONSIST, front);
  setSpeed(train, mph);
  train.controls.brake = 0;
  const signals = new Signals(route);
  signals.update([]);
  return { train, signals, safety: new Safety(train, signals) };
}
type Setup = ReturnType<typeof setup>;
function run({ train, safety }: Setup, seconds: number, each: () => void = () => {}) {
  for (let i = 0; i < seconds / DT; i++) {
    if (i % 24 === 0) { safety.step(24 * DT); each(); }
    train.step();
  }
}

describe('cab signals', () => {
  it.each([
    [2900, CAB.restricting], // just ahead, same block as the player at 2000
    [3500, CAB.approach],
    [5000, CAB.approachLimited],
    [6500, CAB.cab80],
    [8000, CAB.clear],
  ])('with a train at %i m', (at, expected) => {
    const { signals } = setup(2000, 0);
    signals.update([{ front: at + 50, rear: at }]);
    expect(signals.cab(2000)).toBe(expected);
  });

  it('protects both blocks when a train straddles a signal', () => {
    const { signals } = setup(2000, 0);
    signals.update([{ front: 4600, rear: 4400 }]);
    expect([0, 1, 2].map((i) => signals.lamp(i))).toEqual(['red', 'red', 'green']);
  });

  it('shows a held home signal as stop until it clears', () => {
    const { signals } = setup(2000, 0, line(3000));
    signals.held.add('Home');
    expect(signals.cab(2000)).toBe(CAB.approach);
    signals.held.clear();
    expect(signals.cab(2000)).toBe(CAB.clear);
  });
});

describe('outlook', () => {
  it.each([
    [2900, 'green', 'train', /before this signal: 20 mph/],
    [3500, 'red', 'train', /beyond it: 30 mph/],
    [5000, 'yellow', 'train', /one signal after this: 45 mph/],
    [6500, 'yellow-green', 'train', /2 signals after this: 80 mph/],
    [8000, 'green', null, /Clear ahead/],
  ])('explains a train at %i m', (at, lamp, cause, text) => {
    const { signals } = setup(2000, 0);
    signals.update([{ front: at + 50, rear: at }]);
    const o = signals.outlook(2000);
    expect(o).toMatchObject({ lamp, cause });
    expect(o.site?.s).toBe(3000);
    expect(explain(o)).toMatch(text);
  });

  it('tells a held signal from a train', () => {
    const { signals } = setup(2000, 0, line(3000));
    signals.held.add('Home');
    expect(explain(signals.outlook(2000))).toMatch(/Held at stop/);
  });
});

describe('enforcement', () => {
  const downgrade = (s: Setup) => s.signals.update([{ front: 6600, rear: 6500 }]);

  it('applies the penalty brake if a downgrade is ignored, and needs a full stop to reset', () => {
    const s = setup(2000, 60);
    downgrade(s);
    run(s, SAFETY.acknowledge - 1);
    expect(s.safety.alarm).toBe('signal');
    expect(s.train.penalty).toBe(false);
    run(s, 2);
    expect(s.safety.penalty).toBe('signal');
    s.safety.acknowledge();
    expect(s.train.penalty).toBe(true);
    run(s, 60);
    expect(s.train.speed).toBe(0);
    s.safety.acknowledge();
    expect(s.train.penalty).toBe(false);
    expect(s.train.controls.brake).toBe(1);
  });

  it('counts down to the penalty brake until acknowledged', () => {
    const s = setup(2000, 60);
    run(s, 1);
    expect(s.safety.pending).toBeNull();
    downgrade(s);
    run(s, 3);
    expect(s.safety.pending?.left).toBeCloseTo(SAFETY.acknowledge - 3, 1);
    s.safety.acknowledge();
    expect(s.safety.pending).toBeNull();
    run(s, 1);
    expect(s.safety.pending).toBeNull();
  });

  it('takes moving the brake up as an answer, but nothing else', () => {
    const answered = (before: object, after: object) => {
      const s = setup(2000, 60);
      Object.assign(s.train.controls, before);
      run(s, 1);
      downgrade(s);
      run(s, 1);
      expect(s.safety.pending).not.toBeNull();
      Object.assign(s.train.controls, after);
      run(s, 0.2);
      return s.safety.pending === null;
    };
    expect(answered({}, { brake: 0.1 })).toBe(true);
    expect(answered({ brake: 0.3 }, { brake: 0.5 })).toBe(true);
    expect(answered({}, { emergency: true })).toBe(true);
    expect(answered({ brake: 0.3 }, {})).toBe(false);
    expect(answered({ brake: 0.3 }, { brake: 0.1 })).toBe(false);
    expect(answered({}, { throttle: 0.5 })).toBe(false);
  });

  it('leaves a penalty brake on when the brake is moved', () => {
    const s = setup(2000, 60);
    downgrade(s);
    run(s, SAFETY.acknowledge + 1);
    expect(s.safety.penalty).toBe('signal');
    run(s, 60);
    s.train.controls.brake = 0.5;
    run(s, 1);
    expect(s.train.penalty).toBe(true);
  });

  it('still asks for acknowledgement when a stop alarm is showing', () => {
    const s = setup(3850, 60, line(4500));
    s.signals.held.add('Home');
    run(s, 0.5);
    expect(s.safety.alarm).toBe('stop');
    expect(s.safety.pending).not.toBeNull();
  });

  it('warns about the track limit even while a signal waits to be acknowledged', () => {
    const t = setup(2000, 40 + SAFETY.alarmOver + 1, line(-1, [{ s: 0, mph: 40 }]));
    t.signals.update([{ front: 6550, rear: 6500 }]);
    t.safety.step(24 * DT);
    expect(t.safety).toMatchObject({ alarm: 'track-speed', penalty: null });
    expect(t.safety.pending).not.toBeNull();
  });

  it('holds the countdown while stationary', () => {
    const s = setup(2000, 0);
    s.train.controls.brake = 1;
    downgrade(s);
    run(s, 10);
    expect(s.safety.pending?.left).toBe(SAFETY.acknowledge);
    setSpeed(s.train, 10);
    run(s, 2);
    expect(s.train.penalty).toBe(false);
    expect(s.safety.pending?.left).toBeCloseTo(SAFETY.acknowledge - 2, 1);
  });

  it('names the track limit when that is the one broken', () => {
    const s = setup(2000, 84, line(0, [{ s: 0, mph: 80 }]));
    run(s, 0.1);
    expect(s.safety).toMatchObject({ alarm: 'track-speed', limitedBy: 'track', limit: 80, slowing: null });
    expect(alarmText('track-speed', s.safety)).toMatch(/80 mph track limit.*above 85 mph/);
    setSpeed(s.train, 86);
    run(s, SAFETY.notice - 1);
    expect(s.safety.penalty).toBeNull();
    expect(s.safety.advice).toMatchObject({ cause: 'track' });
    s.train.controls.throttle = 0.3;
    run(s, 1.2);
    expect(s.safety.penalty).toBe('track-speed');
  });

  it('counts down while over the signal limit, and stops counting under firm braking', () => {
    const s = setup(2000, 84.5, line(0, [{ s: 0, mph: 110 }]));
    s.signals.update([{ front: 6600, rear: 6500 }]);
    s.train.controls.throttle = 0.3;
    run(s, 2, () => s.safety.acknowledge());
    expect(s.safety).toMatchObject({ alarm: 'cab-speed', limitedBy: 'signal', limit: 80, track: 110 });
    expect(alarmText('cab-speed', s.safety)).toContain('80 mph signal limit');
    expect(s.safety.slowing?.left).toBeCloseTo(SAFETY.brakeWithin - 2, 1);
    Object.assign(s.train.controls, { throttle: 0, brake: 0.5 });
    run(s, 0.1);
    expect(s.safety.slowing).toBeNull();
  });

  it('accepts an acknowledged downgrade when the driver brakes', () => {
    const s = setup(2000, 110);
    downgrade(s);
    s.train.controls.brake = 0.6;
    run(s, 10, () => s.safety.acknowledge());
    expect(s.safety.penalty).toBeNull();
  });

  it('brakes a train that acknowledges but keeps speeding', () => {
    const s = setup(2000, 110);
    downgrade(s);
    s.train.controls.throttle = 1;
    run(s, SAFETY.brakeWithin + 1, () => s.safety.acknowledge());
    expect(s.safety.penalty).toBe('cab-speed');
  });

  it.each([5, 15, 30, 60, 90, 124])('stops short of a home signal at stop from %i mph under full power', (mph) => {
    for (const rail of ['dry', 'wet'] as const) {
      const s = setup(4400 - mph * 25, mph, line(4500));
      s.signals.held.add('Home');
      s.train.rail = rail;
      s.train.controls.throttle = 1;
      // Keep acknowledging, so only speed and stop enforcement can act.
      run(s, 200, () => { if (!s.train.penalty) s.safety.acknowledge(); });
      expect(s.train.speed).toBe(0);
      expect(s.train.front).toBeLessThan(4500);
      expect(s.train.front).toBeGreaterThan(1200);
    }
  });

  it('slows a train for a lower civil limit', () => {
    const s = setup(2000, 100, line(0, [{ s: 0, mph: 125 }, { s: 5000, mph: 50 }]));
    s.train.controls.throttle = 1;
    while (s.train.front < 5000 && s.train.time < 200 && !(s.train.penalty && s.train.speed === 0)) {
      run(s, 0.05, () => { if (!s.train.penalty) s.safety.acknowledge(); });
    }
    expect(s.safety.penalty).toBe('curve');
    expect(s.train.front < 5000 || s.train.speed / MPH < 53).toBe(true);
  });

  it('trips the alerter when nothing is touched', () => {
    const s = setup(2000, 60);
    run(s, 45);
    expect(s.safety.alarm).toBe('alerter');
    // A little more than 5 s, as the train loses speed and the alerter waits longer for a slow one.
    expect(s.safety.pending?.left).toBeGreaterThan(4.9);
    expect(s.safety.pending?.left).toBeLessThan(7);
    run(s, 8);
    expect(s.safety.penalty).toBe('alerter');
  });

  it('gives a slow train more time before the alerter, and none back once it sounds', () => {
    expect([125, 60, 40, 20, 3].map(patienceAt)).toEqual([40, 40, 60, 120, 120]);
    const s = setup(2000, 30);
    s.train.controls.brake = 0.1;
    run(s, 42);
    expect(s.safety.alarm).toBeNull();
    const fast = setup(2000, 60);
    run(fast, 43);
    expect(fast.safety.pending?.alarm).toBe('alerter');
    for (const u of fast.train.vehicles) { u.v /= 3; u.rim.fill(u.v); }
    run(fast, 1);
    expect(fast.safety.pending?.alarm).toBe('alerter');
  });
});
