import { describe, expect, it } from 'vitest';
import { gentleBrake } from '../src/sim/advice';
import { Score } from '../src/sim/score';
import { DT, Train } from '../src/sim/train';
import { RideNotes } from '../src/ui/ride-notes';
import { CONSIST, setSpeed, straightRoute } from './helpers';

/** Brakes from a speed down to a stand, easing to `last` for the final metres, and says what was told and what it cost */
function brake(mph: number, to: number, last = to, more = {}) {
  const train = new Train(straightRoute(), CONSIST, 1000);
  setSpeed(train, mph);
  const score = new Score(train, [{ station: 'a', mark: 50_000, arrive: 0 }]);
  Object.assign(score, { speed: train.speed });
  const notes = new RideNotes();
  const c = train.controls;
  c.brake = 0;
  const sim = { train, score, safety: { penalty: null, alarm: null }, autopilot: null, arrived: false, lastCall: true, calls: [{}], ...more } as unknown as Parameters<RideNotes['next']>[0];
  const said: string[] = [];
  for (let i = 0, stood = 0; stood < 2; i++) {
    const want = train.speed < 3 ? last : to;
    c.brake += Math.sign(want - c.brake) * Math.min(Math.abs(want - c.brake), 0.5 * DT);
    train.step();
    if (i % 24 === 0) score.step(DT * 24, train.time, false);
    if (i % 8 === 0) { const says = notes.next(sim); if (says) said.push(says); }
    stood = Math.abs(train.speed) < 1e-3 ? stood + DT : 0;
  }
  return { said, lost: score.lost, train };
}

describe('what is said about a rough ride', () => {
  it('names the brake that is gentle enough, which really is', () => {
    const { train, said, lost } = brake(80, 0.6, 0.1);
    expect(gentleBrake(train)).toBe(0.6);
    expect(lost).toBeLessThan(0.5);
    expect(said).toEqual([]);
    expect(brake(80, 0.8, 0.1).lost).toBeGreaterThan(3);
  });
  it('tells of hard braking while it goes on, once', () => {
    expect(brake(80, 1, 0.1).said).toEqual(['Braking above 60% is rough and costs points. Next time, brake earlier']);
  });
  it('tells of the jolt at the end, and what it cost', () => {
    const { said, lost } = brake(40, 0.6);
    expect(said).toEqual([`That jolt cost ${Math.round(lost)} points. Next time, ease the brake to 10% at the end`]);
    expect(brake(40, 0.6, 0.6, { calls: Array(14).fill({}) }).said[0]).toContain('That jolt cost points.');
    expect(brake(40, 0.6, 0.1).said).toEqual([]);
  });
  it('is silent for the autopilot, under an alarm, in open mode and when the trip is over', () => {
    for (const more of [{ autopilot: {} }, { safety: { penalty: null, alarm: 'curve' } }, { safety: { penalty: 'curve', alarm: null } }, { score: null }, { arrived: true }]) {
      expect(brake(40, 0.6, 0.6, more).said).toEqual([]);
    }
  });
});
