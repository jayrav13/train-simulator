import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { playerRoute, type RouteFile } from '../src/route-file';
import { Driver } from '../src/sim/driver';
import { Simulation } from '../src/sim/simulation';
import scenario from '../data/nec-trenton-pj/scenario.json';
import { DT, Train } from '../src/sim/train';
import { MPH } from '../src/sim/units';
import { CONSIST } from './helpers';

const path = 'public/route/route.json';
if (!existsSync(path)) throw new Error('Route data is missing: run `npm run route` first.');
const file: RouteFile = JSON.parse(readFileSync(path, 'utf8'));
const route = playerRoute(file);
const [trenton, hamilton, princeton] = route.data.stations;

describe('route data', () => {
  it.each(Object.entries(file.tracks))('track %s is continuous, gentle and level enough', (_, t) => {
    for (let i = 1; i < t.x.length; i++) {
      expect(Math.abs(Math.hypot(t.x[i] - t.x[i - 1], t.y[i] - t.y[i - 1]) - file.step)).toBeLessThan(0.05);
      expect(Math.abs(t.z[i] - t.z[i - 1])).toBeLessThan(0.025 * file.step + 0.03);
    }
    expect(Math.max(...t.grade.map(Math.abs))).toBeLessThan(0.025);
    expect(Math.max(...t.curvature.map(Math.abs))).toBeLessThan(1 / 250);
  });

  it('agrees with the mileposts', () => {
    const [a, b] = [file.mileposts[0], file.mileposts.at(-1)!];
    const metresPerMile = (b.s - a.s) / (a.mile - b.mile);
    expect(Math.abs(metresPerMile / 1609.34 - 1)).toBeLessThan(0.005);
  });

  it('has platforms long enough for the train', () => {
    const length = new Train(route, CONSIST, trenton.mark).length;
    for (const st of route.data.stations) expect(st.mark - length).toBeGreaterThan(st.platform[0]);
  });
});

describe('full scenario', () => {
  it('follows the train ahead under signals and stops on the mark without a penalty', () => {
    const sim = new Simulation(route, scenario);
    sim.autopilot = new Driver(sim.train, princeton);
    const seen = new Set<string>();
    let moved = false;
    let overFor = 0;
    let longest = 0;
    while (!(moved && princeton.mark - sim.train.front < 1 && sim.train.speed < 1e-4)) {
      sim.step();
      moved ||= sim.train.speed > 1;
      seen.add(sim.safety.cab.name);
      const { cab } = sim.safety;
      overFor = sim.train.speed / MPH > cab.mph + 2 ? overFor + DT : 0;
      longest = Math.max(longest, overFor);
      if (sim.train.penalty) throw new Error(`penalty: ${sim.safety.penalty} at ${sim.train.front}`);
      if (sim.traffic && sim.train.front > sim.traffic.rear) throw new Error('collision');
      if (sim.time > 1500) throw new Error(`stuck at ${sim.train.front}`);
    }
    expect(Math.abs(sim.train.front - princeton.mark)).toBeLessThan(1);
    expect(sim.time).toBeLessThan(900);
    // It gets below each new cab speed promptly.
    expect(longest).toBeLessThan(40);
    // The scenario exists to make the signals matter.
    expect(seen.size).toBeGreaterThanOrEqual(4);
  }, 20_000);
});

describe('scripted run', () => {
  it.each([['non-stop', [princeton]], ['via Hamilton', [hamilton, princeton]]] as const)(
    'reaches Princeton Junction %s within limits and on the mark', (_, stops) => {
      const t = new Train(route, CONSIST, trenton.mark);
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
    }, 20_000);
});
