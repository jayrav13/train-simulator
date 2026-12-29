import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Cues, type Cue, type Heard } from '../src/audio/cues';
import { Sounds } from '../src/audio/sounds';
import { REGIONS } from '../src/regions';
import { directionOf, routeFor } from '../src/route-file';
import { Driver } from '../src/sim/driver';
import { CAB } from '../src/sim/signals';
import { Simulation } from '../src/sim/simulation';

const quiet = () => ({
  time: 0, autopilot: null,
  train: { rail: 'dry', controls: { throttle: 0, brake: 0, independent: 0, emergency: false, reverser: 1 } },
  safety: { cab: CAB.clear, alarm: null, penalty: null, pending: null, slowing: null },
  score: { result: null },
}) as Heard;

/** Sounds over some seconds, while `change` sets the state for each picture. */
const listen = (sim: Heard, seconds: number, change: (t: number) => void) => {
  const cues = new Cues(sim);
  const out: Cue[] = [];
  for (let i = 1; i <= seconds * 60; i++) {
    sim.time = i / 60;
    change(sim.time);
    out.push(...cues.next());
  }
  return out;
};
const count = (cues: Cue[], cue: Cue) => cues.filter((c) => c === cue).length;

it('is silent when nothing happens', () => {
  expect(listen(quiet(), 60, () => {})).toEqual([]);
});

it('clicks as a lever moves, at both ends too', () => {
  const sim = quiet();
  const out = listen(sim, 3, (t) => { sim.train.controls.throttle = Math.min(t / 2, 1); });
  expect(out).toEqual([...Array(10).fill('notch'), 'end']);
  expect(listen(sim, 1, () => { sim.train.controls.throttle = 0; })).toEqual(['end']);
});

it('does not click for the scripted driver', () => {
  const sim = { ...quiet(), autopilot: {} };
  expect(listen(sim, 3, (t) => { sim.train.controls.throttle = Math.min(t / 2, 1); })).toEqual([]);
});

it('announces a dropped signal, ticks, hurries, and ends with the penalty brake', () => {
  const sim = quiet();
  const out = listen(sim, 12, (t) => {
    if (t < 1) return;
    const left = 9 - t;
    Object.assign(sim.safety, { cab: CAB.approach, alarm: 'signal', pending: left > 0 ? { left, total: 8 } : null, penalty: left > 0 ? null : 'signal' });
  });
  expect(out[0]).toBe('drop');
  expect(out.at(-1)).toBe('penalty');
  expect([count(out, 'tick'), count(out, 'hurry'), count(out, 'penalty'), count(out, 'answered')]).toEqual([6, 3, 1, 0]);
});

it('confirms an answered alarm', () => {
  const sim = quiet();
  sim.safety.pending = { left: 8, total: 8 };
  expect(listen(sim, 2, (t) => { if (t > 1) sim.safety.pending = null; })).toEqual(['answered']);
});

it('keeps reminding a driver who is too fast, until they brake', () => {
  const sim = quiet();
  sim.safety.alarm = null;
  const out = listen(sim, 20, (t) => { sim.safety.alarm = 'track-speed'; sim.train.controls.brake = t > 9 ? 0.6 : 0; });
  expect(count(out, 'over')).toBe(5);
});

it('does not chatter when the speed hovers at the limit', () => {
  const sim = quiet();
  const out = listen(sim, 10, (t) => { sim.safety.alarm = Math.floor(t * 60) % 2 ? 'track-speed' : null; });
  expect(out.length).toBeLessThanOrEqual(6);
});

describe('on a whole trip', () => {
  it.each(REGIONS)('is heard rarely in $name', ({ id, trips }) => {
    const [trip] = trips;
    const file = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
    const sim = new Simulation(routeFor(file, directionOf(file, trip)), trip);
    sim.autopilot = new Driver(sim.train, sim.destination);
    const cues = new Cues(sim);
    const out: Cue[] = [];
    while (!sim.score.result && sim.time < 1500) {
      for (let i = 0; i < 8; i++) sim.step();
      out.push(...cues.next());
    }
    expect(out[0]).toBe('clear');
    expect(out.at(-1)).toBe('arrive');
    expect(out).not.toContain('penalty');
    expect(out.length, out.join()).toBeLessThan((sim.time / 60) * 6);
  });
});

it('remembers being muted, and works without storage', () => {
  const kept = new Map<string, string>();
  const storage = () => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  const first = new Sounds(storage);
  expect(first.muted).toBe(false);
  first.muted = true;
  expect(new Sounds(storage).muted).toBe(true);
  const blocked = new Sounds(() => { throw new Error('blocked'); });
  blocked.muted = true;
  expect(blocked.muted).toBe(true);
});
