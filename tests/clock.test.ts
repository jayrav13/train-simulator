import { describe, expect, it } from 'vitest';
import { Clock, RATES, STALL, type Rate } from '../src/sim/clock';
import { Route } from '../src/sim/route';
import { Simulation } from '../src/sim/simulation';
import { DT } from '../src/sim/train';
import { straightRoute } from './helpers';

const station = (name: string, mark: number) => ({ id: name, name, s: mark, mark, platform: [mark - 280, mark + 20] as [number, number] });
const signals = Array.from({ length: 12 }, (_, i) => ({ s: 1500 + i * 1500, name: '', kind: i === 11 ? 'end' as const : 'block' as const }));
const route = new Route({ ...straightRoute(20_000).data, signals, speedLimits: [{ s: 0, mph: 80 }], stations: [station('A', 1000), station('B', 4000)] });

/** Drive by hand for some seconds of the trip, moving the same levers at the same steps, with pictures of uneven length. */
function drive(rate: Rate, seconds: number) {
  const sim = new Simulation(route, { open: false, from: 'A', calls: [{ station: 'B', arrive: 200, depart: 240 }], coaches: 3, held: [], traffic: null });
  const { controls } = sim.train;
  const last = Math.round(seconds / DT);
  let steps = 0;
  const clock = new Clock(() => {
    if (steps >= last) return;
    const t = steps++ * DT;
    Object.assign(controls, { throttle: t > 5 && t < 60 ? 0.8 : 0, brake: t < 3 || t > 75 ? 0.4 : 0 });
    if (steps % 4800 === 0) sim.safety.acknowledge();
    sim.step();
  });
  clock.rate = rate;
  let real = 0;
  for (let i = 0; steps < last; i++) {
    const picture = [0.016, 0.017, 0.033, 0.008][i % 4];
    clock.pass(picture);
    real += picture;
  }
  const { train, safety, score, time } = sim;
  return {
    real,
    trip: { time, front: train.front, speed: train.speed, pipe: [...train.brakes.pipe], energy: train.energyUsed, cab: safety.cab.mph, alarm: safety.alarm, points: score!.points },
  };
}

describe('a faster trip', () => {
  const plain = drive(1, 120);

  it('has gone somewhere', () => {
    expect(plain.trip.front).toBeGreaterThan(1500);
    expect(plain.real).toBeCloseTo(120, 0);
  });

  it.each(RATES)('goes exactly the same at %sx, in less time', (rate) => {
    const { real, trip } = drive(rate, 120);
    expect(trip).toEqual(plain.trip);
    expect(real * rate).toBeCloseTo(120, 0);
  });
});

it('can change speed at any moment', () => {
  let steps = 0;
  const clock = new Clock(() => { steps++; });
  for (const rate of RATES) {
    clock.rate = rate;
    for (let i = 0; i < 100; i++) clock.pass(0.01);
  }
  expect(steps * DT).toBeCloseTo(1 + 1.5 + 2, 1);
});

it('counts a stall in real time, whatever the speed', () => {
  for (const rate of RATES) {
    let steps = 0;
    const clock = new Clock(() => { steps++; });
    clock.rate = rate;
    clock.pass(5);
    expect(steps * DT).toBeCloseTo(STALL * rate, 2);
  }
});
