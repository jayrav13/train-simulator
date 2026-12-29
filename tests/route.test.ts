import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { directionOf, routeFor, type Direction, type RouteFile } from '../src/route-file';
import { Driver } from '../src/sim/driver';
import { Simulation } from '../src/sim/simulation';
import trips from '../data/nec-trenton-pj/trips.json';
import { DT, Train } from '../src/sim/train';
import { MPH } from '../src/sim/units';
import { CONSIST } from './helpers';

const path = 'public/route/route.json';
if (!existsSync(path)) throw new Error('Route data is missing: run `npm run route` first.');
const file: RouteFile = JSON.parse(readFileSync(path, 'utf8'));
const routes = { north: routeFor(file, 'north'), south: routeFor(file, 'south') };
const both = ['north', 'south'] as Direction[];

describe('route data', () => {
  it.each(Object.entries(file.tracks))('track %s is continuous, gentle and level enough', (_, t) => {
    for (let i = 1; i < t.x.length; i++) {
      expect(Math.abs(Math.hypot(t.x[i] - t.x[i - 1], t.y[i] - t.y[i - 1]) - file.step)).toBeLessThan(0.05);
      expect(Math.abs(t.z[i] - t.z[i - 1])).toBeLessThan(0.025 * file.step + 0.03);
    }
    expect(Math.max(...t.grade.map(Math.abs))).toBeLessThan(0.025);
    expect(Math.max(...t.curvature.map(Math.abs))).toBeLessThan(1 / 250);
  });

  it.each(both)('agrees with the mileposts going %s', (way) => {
    const { mileposts } = routes[way].data;
    const [a, b] = [mileposts[0], mileposts.at(-1)!];
    const metresPerMile = (b.s - a.s) / Math.abs(a.mile - b.mile);
    expect(Math.abs(metresPerMile / 1609.34 - 1)).toBeLessThan(0.005);
  });

  it.each(both)('has platforms long enough for the train going %s', (way) => {
    const route = routes[way];
    expect(route.data.stations.length).toBe(3);
    for (const st of route.data.stations) {
      const { length } = new Train(route, CONSIST, st.mark);
      expect(st.mark - length).toBeGreaterThan(st.platform[0]);
      expect(st.mark).toBeLessThan(st.platform[1]);
    }
  });

  it.each(both)('has grades, curves and limits that fit the direction going %s', (way) => {
    const { data } = routes[way];
    const { step } = data;
    for (let i = 20; i < data.x.length - 20; i += 7) {
      expect((data.z[i + 1] - data.z[i - 1]) / (2 * step)).toBeCloseTo(data.grade[i], 2);
      const heading = (j: number) => Math.atan2(data.y[j + 4] - data.y[j - 4], data.x[j + 4] - data.x[j - 4]);
      expect(Math.abs((heading(i + 4) - heading(i - 4)) / (8 * step) - data.curvature[i])).toBeLessThan(2e-4);
    }
    expect(data.speedLimits[0].s).toBe(0);
    for (const list of [data.speedLimits, data.stations, data.signals]) {
      for (let i = 1; i < list.length; i++) expect(list[i].s).toBeGreaterThan(list[i - 1].s);
    }
  });

  it('has the same speed limits both ways at Trenton and Hamilton', () => {
    for (const name of ['Trenton', 'Hamilton']) {
      const [a, b] = both.map((w) => routes[w].limitAt(routes[w].data.stations.find((s) => s.name === name)!.s));
      expect(a).toBe(b);
    }
  });
});

describe('trips', () => {
  const names = routes.north.data.stations.map((s) => s.name);
  it('cover every pair of stations once', () => {
    const pairs = trips.map((t) => `${t.from}>${t.to}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(pairs.length).toBe(names.length * (names.length - 1));
  });

  it.each(trips)('$from to $to: starts at the platform and arrives on the mark without a penalty', (trip) => {
    const route = routes[directionOf(file, trip)];
    const sim = new Simulation(route, trip);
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
    // It gets below each new cab speed promptly.
    expect(longest).toBeLessThan(40);
    // The train ahead is there to make the signals matter.
    expect(seen.size).toBeGreaterThanOrEqual(3);
  }, 30_000);
});

describe('scripted run on a clear line', () => {
  it.each(both)('goes %s end to end, with and without the middle stop, within limits', (way) => {
    const route = routes[way];
    const [first, middle, last] = route.data.stations;
    for (const stops of [[last], [middle, last]]) {
      const t = new Train(route, CONSIST, first.mark);
      for (const stop of stops) {
        const d = new Driver(t, stop);
        const start = t.time;
        let moved = false;
        let top = 0;
        for (let i = 0; !(moved && t.speed < 1e-4); i++) {
          d.update();
          t.step(DT);
          moved ||= t.speed > 1;
          top = Math.max(top, t.speed / MPH);
          if (i % 480 === 0) expect(t.speed / MPH).toBeLessThan(route.limitOver(t.rear, t.front) + 1);
          if (t.time - start > 1500) throw new Error(`stuck at ${t.front} m`);
        }
        expect(Math.abs(t.front - stop.mark)).toBeLessThan(3);
        expect(top).toBeGreaterThan(90);
      }
      expect(t.time).toBeLessThan(900);
    }
  }, 30_000);
});
