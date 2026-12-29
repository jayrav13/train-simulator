import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import trips from '../data/nec-trenton-pj/trips.json';
import { directionOf, routeFor, type Direction, type RouteFile } from '../src/route-file';
import { Driver } from '../src/sim/driver';
import { Simulation } from '../src/sim/simulation';
import { DT } from '../src/sim/train';
import { MPH } from '../src/sim/units';

const file: RouteFile = JSON.parse(readFileSync('public/route/nec-trenton-pj/route.json', 'utf8'));

/** Slow, so each direction has its own test file and they run side by side. */
export function driveTrips(way: Direction) {
  it.each(trips.filter((t) => directionOf(file, t) === way))('$from to $to: starts at the platform and arrives on the mark without a penalty', (trip) => {
    const sim = new Simulation(routeFor(file, way), trip);
    const { origin, destination, train } = sim;
    expect([origin.name, destination.name]).toEqual([trip.from, trip.to]);
    expect(train.front).toBeCloseTo(origin.mark, 3);
    expect(sim.arrived).toBe(false);
    sim.autopilot = new Driver(train, destination);
    const seen = new Set<string>();
    let overFor = 0;
    let longest = 0;
    while (!(sim.arrived && train.speed < 1e-4)) {
      sim.step();
      const { cab } = sim.safety;
      seen.add(cab.name);
      overFor = train.speed / MPH > cab.mph + 2 ? overFor + DT : 0;
      longest = Math.max(longest, overFor);
      if (train.penalty) throw new Error(`penalty: ${sim.safety.penalty} at ${train.front}`);
      if (sim.traffic && train.front > sim.traffic.rear) throw new Error('collision');
      if (sim.time > 1500) throw new Error(`stuck at ${train.front}`);
    }
    expect(Math.abs(train.front - destination.mark)).toBeLessThan(1);
    expect(sim.time).toBeLessThan(900);
    // The timetable leaves a little room, but not so much that time does not matter.
    expect(trip.schedule - sim.time).toBeGreaterThan(15);
    expect(trip.schedule / sim.time).toBeLessThan(1.15);
    // It gets below each new cab speed promptly.
    expect(longest).toBeLessThan(40);
    // The train ahead is there to make the signals matter.
    expect(seen.size).toBeGreaterThanOrEqual(3);
  }, 30_000);
}
