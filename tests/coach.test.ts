import { describe, expect, it } from 'vitest';
import { stationBrake } from '../src/sim/advice';
import { CAB } from '../src/sim/signals';
import { DT } from '../src/sim/train';
import { Train } from '../src/sim/train';
import { Coach } from '../src/ui/coach';
import { CONSIST, setSpeed, straightRoute } from './helpers';

const next = { id: 'hamilton', name: 'Hamilton', s: 5000, mark: 5000, platform: [4700, 5020] as [number, number] };
const sim = (train: Train, more = {}) => ({ train, trip: { open: false }, next, doors: null, score: null, safety: { penalty: null, advice: null, limit: 125, cab: CAB.clear }, signals: { nextStop: () => null }, autopilot: null, ...more }) as unknown as Parameters<Coach['next']>[0];
const at = (front: number, mph = 0) => {
  const train = new Train(straightRoute(), CONSIST, front);
  setSpeed(train, mph);
  train.controls.brake = 0;
  return train;
};

describe('the coach', () => {
  it('says how to start, and then is quiet', () => {
    const coach = new Coach();
    const train = at(1000);
    train.controls.brake = 1;
    expect(coach.next(sim(train), true)).toBe('');
    expect(coach.next(sim(train), false)).toBe('Hold A to release the brake, then W');
    train.controls.brake = 0;
    expect(coach.next(sim(train), false)).toBe('Hold W for power');
    train.controls.reverser = -1;
    expect(coach.next(sim(train), false)).toBe('Press R to go forward');
    train.controls.reverser = 1;
    train.controls.throttle = 0.3;
    expect(coach.next(sim(train), false)).toBe('');
    setSpeed(train, 10);
    coach.next(sim(train), false);
    setSpeed(train, 0);
    train.controls.throttle = 0;
    expect(coach.next(sim(train), false)).toBe('');
  });

  it('says how to leave emergency', () => {
    const coach = new Coach();
    const train = at(1000, 40);
    train.controls.emergency = true;
    expect(coach.next(sim(train), false)).toContain('wait for the train to stop');
    setSpeed(train, 0);
    expect(coach.next(sim(train), false)).toContain('press Space');
  });

  it('says nothing about stations to the autopilot, or in open mode', () => {
    const train = at(4300, 80);
    expect(new Coach().next(sim(train), false)).toContain('for Hamilton');
    expect(new Coach().next(sim(train, { autopilot: {} }), false)).toBe('');
    expect(new Coach().next(sim(train, { trip: { open: true } }), false)).toBe('');
  });

  it.each([40, 79, 110])('gives enough warning to stop at the mark from %i mph', (mph) => {
    const coach = new Coach();
    const train = at(500, mph);
    let told = Infinity;
    let brake = 0;
    let from = 0;
    for (let t = 0; t < 400 && (t < 1 || train.speed > 0.05); t += DT) {
      const says = coach.next(sim(train), false);
      if (says && told === Infinity) [told, brake, from] = [t, stationBrake(train, 5000 - train.front), train.front];
      // A driver who takes 1.5 s, and then leaves the lever there.
      if (t > told + 1.5) train.controls.brake = brake;
      train.step(DT);
    }
    expect(told).toBeLessThan(Infinity);
    expect(brake).toBeLessThanOrEqual(0.5);
    expect(train.front).toBeLessThan(5010);
    // It is given in tenths, so holding it stops the train early rather than late.
    expect(train.front - from).toBeGreaterThan((5000 - from) * 0.6);
  });
});
