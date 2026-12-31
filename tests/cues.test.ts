import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Cues, type Cue, type Heard } from '../src/audio/cues';
import { groupOf, Sounds } from '../src/audio/sounds';
import { journeys } from '../src/network';
import { prepare, REGIONS } from '../src/regions';
import { Driver } from '../src/sim/driver';
import { CAB } from '../src/sim/signals';
import { Simulation } from '../src/sim/simulation';

const quiet = () => ({
  time: 0, autopilot: null,
  train: { rail: 'dry', controls: { throttle: 0, brake: 0, independent: 0, emergency: false, reverser: 1 } },
  safety: { cab: CAB.clear, alarm: null, penalty: null, pending: null, advice: null },
  score: { result: null }, doors: null,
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
/** The same, with a trip that runs faster: a picture then covers more of its time. */
const listenAt = (rate: number, sim: Heard, seconds: number, change: (t: number) => void) => {
  const cues = new Cues(sim);
  const out: Cue[] = [];
  for (let i = 1; i <= seconds * 60; i++) {
    sim.time = (i / 60) * rate;
    change(sim.time);
    out.push(...cues.next(rate));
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
  expect(out.slice(-2)).toEqual(['penalty', 'vent']);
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

it('keeps its pace when the trip runs faster', () => {
  const fast = quiet();
  // Reminders every 2 real seconds
  expect(count(listenAt(2, fast, 9, () => { fast.safety.alarm = 'track-speed'; }), 'over')).toBe(5);
  const waiting = quiet();
  // 8 seconds of the trip are 4 real ones, so 4 seconds of ticks, the last two faster.
  const out = listenAt(2, waiting, 3.9, (t) => { waiting.safety.pending = { left: 8 - t, total: 8 }; });
  expect(count(out, 'tick')).toBeLessThanOrEqual(3);
  expect(count(out, 'hurry')).toBe(3);
});

it('gives a soft notice to brake, then ticks only near the end', () => {
  const sim = quiet();
  const advice = { cause: 'limit', mph: 40, brake: 0.5, left: 12, total: 12, enough: false } as const;
  const out = listen(sim, 9, (t) => { if (t > 1) sim.safety.advice = t > 8 ? { ...advice, left: null, enough: true } : { ...advice, left: 13 - t }; });
  expect(out[0]).toBe('soon');
  expect(out.slice(1)).toEqual(['tick', 'tick', 'tick']);
});

it('does not chatter when the speed hovers at the limit', () => {
  const sim = quiet();
  const out = listen(sim, 10, (t) => { sim.safety.alarm = Math.floor(t * 60) % 2 ? 'track-speed' : null; });
  expect(out.length).toBeLessThanOrEqual(6);
});

it('still warns after arriving, for driving on', () => {
  const sim = quiet();
  expect(listen(sim, 5, (t) => { if (t > 1) sim.score!.result = {}; if (t > 3) sim.safety.cab = CAB.approach; })).toEqual(['arrive', 'drop']);
});

it('sounds the doors at a stop on the way', () => {
  const sim = quiet();
  expect(listen(sim, 5, (t) => { sim.doors = t > 1 && t < 4 ? 4 - t : null; })).toEqual(['open', 'close']);
});

describe('on a whole trip', () => {
  it.each(REGIONS)('is heard rarely in $name', (region) => {
    const [journey] = journeys(region);
    const file = JSON.parse(readFileSync(`public/route/${region.id}/route.json`, 'utf8'));
    const { route, trip } = prepare(file, journey);
    const sim = new Simulation(route, trip);
    sim.autopilot = new Driver(sim.train, sim.next);
    const cues = new Cues(sim);
    const out: Cue[] = [];
    while (!sim.score!.result && sim.time < 1500) {
      for (let i = 0; i < 8; i++) sim.step();
      out.push(...cues.next());
    }
    expect(out[0]).toBe('clear');
    expect(out.at(-1)).toBe('arrive');
    expect(out).not.toContain('penalty');
    expect(out.length, out.join()).toBeLessThan((sim.time / 60) * 6);
  }, 60_000);
});

describe('muting', () => {
  const memory = (kept: Record<string, string> = {}) => () => ({
    getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; },
  });
  const state = (s: Sounds) => [s.muted('system'), s.muted('train')];

  it('is separate for each group, and remembered', () => {
    const storage = memory();
    const first = new Sounds(storage);
    expect(state(first)).toEqual([false, false]);
    first.toggle('train');
    expect(state(first)).toEqual([false, true]);
    expect(state(new Sounds(storage))).toEqual([false, true]);
    first.toggle('train');
    first.toggle('system');
    expect(state(new Sounds(storage))).toEqual([true, false]);
  });

  it('keeps an earlier choice to mute everything, until changed', () => {
    const storage = memory({ 'train-simulator.sound.v1': 'off' });
    const sounds = new Sounds(storage);
    expect(state(sounds)).toEqual([true, true]);
    sounds.toggle('system');
    expect(state(new Sounds(storage))).toEqual([false, true]);
  });

  it('works without storage', () => {
    const sounds = new Sounds(() => { throw new Error('blocked'); });
    sounds.toggle('system');
    expect(state(sounds)).toEqual([true, false]);
  });

  it('puts warnings and the train apart', () => {
    expect((['drop', 'over', 'penalty', 'arrive'] as const).map(groupOf)).toEqual(Array(4).fill('system'));
    expect((['notch', 'emergency', 'vent'] as const).map(groupOf)).toEqual(Array(3).fill('train'));
  });
});
