import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { prepare, regionOf } from '../src/regions';
import { directionOf, type Direction, type RouteFile } from '../src/route-file';
import { PLAN, SCORE } from '../src/sim/config';
import { Driver } from '../src/sim/driver';
import { Simulation } from '../src/sim/simulation';
import { DT } from '../src/sim/train';
import { MPH } from '../src/sim/units';
import { tripsToDrive } from './sample';

/** Slow, so each direction in each region has its own test file and they run side by side. */
export function driveTrips(id: string, way: Direction) {
  const file: RouteFile = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
  /** For each trip, whether the cab signal changed */
  const met: boolean[] = [];
  it.each(tripsToDrive(regionOf(id)).filter((j) => directionOf(file, j) === way))('$from to $to, $pattern: starts at the platform and calls on the mark, gently and without a penalty', (journey) => {
    const { route, trip } = prepare(file, journey);
    const sim = new Simulation(route, trip);
    const { origin, destination, train } = sim;
    expect([origin.id, destination.id]).toEqual([journey.from, journey.to]);
    expect(train.front).toBeCloseTo(origin.mark, 3);
    expect(sim.arrived).toBe(false);
    sim.autopilot = new Driver(train, sim.next);
    const seen = new Set<string>();
    /** How often the brake goes on in the last 200 m before each stop */
    const applied = trip.calls.map(() => 0);
    let braking = true;
    let overFor = 0;
    let longest = 0;
    while (!sim.score!.result) {
      sim.step();
      const { cab } = sim.safety;
      seen.add(cab.name);
      const on = train.controls.brake > 0;
      if (on && !braking && sim.next.mark - train.front < 200) applied[sim.score!.stops.length]++;
      braking = on;
      overFor = train.speed / MPH > cab.mph + 2 ? overFor + DT : 0;
      longest = Math.max(longest, overFor);
      if (train.penalty) throw new Error(`penalty: ${sim.safety.penalty} at ${train.front}`);
      if (sim.traffic && train.front > sim.traffic.rear) throw new Error('collision');
      if (sim.time > trip.calls.at(-1)!.arrive + 600) throw new Error(`stuck at ${train.front}`);
    }
    expect(sim.score!.stops.map((x) => x.station)).toEqual(trip.calls.map((c) => c.station));
    for (const [i, { late, off }] of sim.score!.stops.entries()) {
      expect(Math.abs(off!)).toBeLessThan(1.5);
      // The timetable leaves a little room, but not so much that time does not matter.
      expect(late).toBeLessThan(-5);
      expect(-late).toBeLessThan(Math.max(0.17 * trip.calls[i].arrive, PLAN.start + PLAN.spare + 4 * PLAN.round));
    }
    // No passenger minds the ride, on any stretch.
    expect(sim.score!.stops.map((x) => x.smooth)).toEqual(trip.calls.map(() => SCORE.smooth));
    expect(sim.score!.result.smooth).toBe(SCORE.smooth);
    // The levers are seen to move in the cab: no flicking on and off.
    expect(Math.max(...applied)).toBeLessThanOrEqual(2);
    // It gets below each new cab speed promptly.
    expect(longest).toBeLessThan(40);
    met.push(seen.size > 1);
  }, 120_000);

  it('lets the train ahead make the signals matter on most trips', () => {
    expect(met.filter(Boolean).length / met.length).toBeGreaterThan(0.6);
  });
}
