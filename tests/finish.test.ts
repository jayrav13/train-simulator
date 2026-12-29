import { expect, it } from 'vitest';
import { SCORE } from '../src/sim/config';
import { Route } from '../src/sim/route';
import { Simulation } from '../src/sim/simulation';
import { DT } from '../src/sim/train';
import { straightRoute } from './helpers';

const base = straightRoute().data;
const station = (name: string, mark: number) => ({ name, s: mark, mark, platform: [mark - 280, mark + 20] as [number, number] });
const route = new Route({ ...base, stations: [station('A', 1000), station('B', 5000)] });

/** Run a little, then stand `off` metres past the mark (negative: short) with a brake setting for a few seconds. */
function stand(off: number, brake: number, emergency = false) {
  const sim = new Simulation(route, { from: 'A', to: 'B', schedule: 300, coaches: 7, held: [], traffic: null });
  const { train } = sim;
  const run = (seconds: number) => { for (let i = 0; i < seconds / DT; i++) sim.step(); };
  Object.assign(train.controls, { brake: 0, throttle: 1 });
  run(25);
  expect(train.speed).toBeGreaterThan(1);
  Object.assign(train.controls, { brake: 1, throttle: 0 });
  run(25);
  const shift = sim.destination.mark + off - train.front;
  for (const u of train.vehicles) u.s += shift;
  Object.assign(train.controls, { brake, emergency });
  run(SCORE.settle + 0.5);
  return sim;
}

it.each([-49, 49])('ends the trip %d m from the mark with the brake fully on, without stop points', (off) => {
  expect(stand(off, 1).score.result).toMatchObject({ stop: 0 });
});
it('lets the driver move closer while the brake is not fully on', () => {
  const sim = stand(-40, 0.5);
  expect(sim.canFinish).toBe(true);
  expect(sim.score.result).toBeNull();
});
it('counts an emergency stop', () => expect(stand(-20, 0.5, true).score.result).not.toBeNull());
it.each([-51, 51])('does not end %d m away', (off) => expect(stand(off, 1).score.result).toBeNull());
