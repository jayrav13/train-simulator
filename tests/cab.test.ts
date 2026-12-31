import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepare, regionOf } from '../src/regions';
import { shapes } from '../src/render/cab/build';
import { clear, edge, EYE, LEVERS, SIGHT } from '../src/render/cab/plan';
import { readings } from '../src/render/cab/readings';
import { Driver } from '../src/sim/driver';
import { Simulation } from '../src/sim/simulation';

/** Nothing closer than this is drawn, m, as `near` of the camera in main.ts says */
const NEAR = Number(/PerspectiveCamera\(50, 1, ([\d.]+)/.exec(readFileSync('src/main.ts', 'utf8'))![1]);

/** Whether the driver sees a place: metres to the right of the track, above the rails, and ahead of the nose */
const seen = (right: number, up: number, ahead: number) => {
  const away = 10.16 + ahead - EYE[2];
  return clear((right - EYE[0]) / away, (up - EYE[1]) / away);
};

describe('what the cab leaves in sight', () => {
  it('shows the track from close ahead of the nose', () => {
    for (let ahead = 8; ahead < 2000; ahead *= 1.3) for (const rail of [-0.72, 0.72]) expect(seen(rail, 0, ahead), `rail ${rail} at ${ahead}`).toBe(true);
  });

  it('shows signals beside and above the track, until the train stands close before them', () => {
    for (let ahead = 15; ahead < 1000; ahead *= 1.2) for (const [right, up] of [[2.8, 3.5], [3.5, 5], [-2.8, 5], [0, 6.5]]) expect(seen(right, up, ahead), `${right}, ${up} at ${ahead}`).toBe(true);
  });

  it('shows the platform and the walls of light at the stop', () => {
    for (let ahead = 9; ahead < 60; ahead += 3) for (const side of [-1.66, 1.66]) expect(seen(side, 1.3, ahead), `${side} at ${ahead}`).toBe(true);
  });

  it('hides what is behind the post and below the desk', () => {
    expect(clear(-EYE[0] / 0.9, 0)).toBe(false);
    expect(clear(0, -0.5)).toBe(false);
  });
});

it('keeps every lever far enough from the eye to be drawn whole, wherever it stands', () => {
  for (const [name, { at, long, from, to }] of Object.entries(LEVERS)) {
    for (let share = 0; share <= 1; share += 0.1) {
      const a = from + (to - from) * share;
      const up = at[1] + long * Math.cos(a) - EYE[1];
      const ahead = at[2] + long * Math.sin(a) - EYE[2];
      expect(ahead * Math.cos(SIGHT) - up * Math.sin(SIGHT) - 0.03, `${name} at ${share}`).toBeGreaterThan(NEAR);
      // And it does not stand in the view of the track.
      expect(up + EYE[1]).toBeLessThan(edge(at[0])[1] + 0.1);
    }
  }
});

it('builds shapes without a hole in the numbers', () => {
  const work = shapes();
  let step = work.next();
  while (!step.done) step = work.next();
  for (const g of [step.value.still, ...Object.values(step.value.levers)]) {
    for (const [name, { array }] of Object.entries(g.attributes)) expect(Array.from(array).every(Number.isFinite), name).toBe(true);
    expect(Math.max(...Array.from(g.index!.array))).toBeLessThan(g.attributes.position.count);
  }
});

it('shows on its screens what the simulation says', () => {
  const file = JSON.parse(readFileSync('public/route/new-jersey/route.json', 'utf8'));
  const region = regionOf('new-jersey');
  const { route, trip } = prepare(file, { region: region.id, from: 'hamilton', to: 'trenton', pattern: 'express' });
  const sim = new Simulation(route, trip);
  expect(readings(sim)).toMatchObject({ mph: 0, warning: '', aspect: sim.safety.cab.name.toUpperCase(), pipe: sim.train.brakes.pipe[0] });
  sim.autopilot = new Driver(sim.train, sim.next);
  for (let i = 0; i < 480 * 60; i++) sim.step();
  const r = readings(sim);
  expect(r.mph).toBeCloseTo(sim.train.speed / 0.44704, 3);
  expect(r.mph).toBeGreaterThan(20);
  expect([r.signal, r.track]).toEqual([sim.safety.cab.mph, sim.safety.track]);
  sim.train.controls.emergency = true;
  expect(readings(sim).warning).toBe('EMERGENCY');
});
