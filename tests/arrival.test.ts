import { describe, expect, it } from 'vitest';
import { journeys, type Pattern } from '../src/network';
import { REGIONS, regionOf } from '../src/regions';
import { SCORE } from '../src/sim/config';
import type { Result, Stop } from '../src/sim/score';
import { DRAWN, nth, standing, tipOf } from '../src/ui/arrival';
import { Career, type Run } from '../src/ui/career';
import { CASES, play } from './arrival-cases';

const said = (name: string) => play(name).read();

describe('the nine ways to arrive', () => {
  it('a perfect 100', () => {
    expect(said('perfect')).toMatchObject({ title: 'Hamilton to Metropark', total: 100, full: true, rank: '1st of 6', note: 'Your first 100', tip: 'Full points for time, ride and stop', best: 96, warning: '' });
    // Those it ran past are on the line too, without points.
    expect(said('perfect').places.map((p) => [p.name, p.passed, p.stop?.grade.name])).toEqual([
      ['Hamilton', false, undefined], ['Princeton Junction', true, undefined], ['New Brunswick', true, undefined], ['Edison', true, undefined], ['Metuchen', true, undefined], ['Metropark', false, 'Perfect'],
    ]);
  });
  it('a new top score', () => expect(said('top')).toMatchObject({ total: 94, full: false, rank: '1st of 9', note: 'New top score, up from 91', tip: 'The stop and the ride cost the most: 3 points each' }));
  it('second of nine', () => {
    const a = said('second');
    expect(a).toMatchObject({ total: 88, rank: '2nd of 9', note: '3 points below your top score', heading: 'Your scores by date', tip: 'Stops cost the most: 6 points. Furthest off at Newark Penn Station' });
    expect(a.about).toMatch(/^Local · 14\.5 mi · Northeast Corridor · /);
    expect(a.parts.map((p) => [p.name, p.got, p.note])).toEqual([['Time', 36, '24:15, 0:05 early'], ['Ride', 28, 'A gentle ride'], ['Stops', 24, 'Average of 6']]);
    expect(a.places.at(-1)!.stop).toMatchObject({ off: '6.1', time: { value: 40, low: false }, ride: { value: 27 }, stop: { value: 13, low: true } });
    expect(a.past).toHaveLength(8);
  });
  it('a tie', () => expect(said('tie')).toMatchObject({ total: 91, rank: 'Shared 1st of 7', note: 'Equals your top score' }));
  it('the first trip', () => expect(said('first')).toMatchObject({ rank: 'First trip', note: 'Your first score on this line', best: null, past: [] }));
  it('a poor trip with a missed stop', () => {
    const a = said('poor');
    expect(a).toMatchObject({ rank: '8th of 8', tip: 'Time cost the most: 27 points. Latest at Princeton Junction' });
    // Saved as on time, which it was not.
    expect(a.places[3]).toMatchObject({ name: 'New Brunswick', stop: { off: '–', grade: { name: 'Missed' }, time: { value: 0 }, stop: { value: 0 } } });
  });
  it('one the autopilot helped with', () => {
    const { career, read } = play('autopilot');
    expect(career.runs).toHaveLength(4);
    expect(read()).toMatchObject({ rank: 'Not ranked', note: 'Not saved: the autopilot drove part of this trip', ranked: false, full: false, best: 90 });
  });
  it('twenty stops, and more scores than there is room for', () => {
    const a = said('long');
    expect(a.places).toHaveLength(21);
    expect(a.past).toHaveLength(DRAWN);
    expect(a).toMatchObject({ heading: 'Last 12 of 34 scores', rank: expect.stringMatching(/of 34$/) });
  });
  it('a browser that will not save', () => {
    const { career, trip, read } = play('refused');
    expect(career.runs.at(-1)!.id).toBe(trip.id);
    expect(read()).toMatchObject({ rank: '2nd of 3', note: '11 points below your top score', warning: 'This browser refused to save, so this one lasts until you close the page' });
  });
  it('points that add up to the score', () => {
    for (const name of Object.keys(CASES)) {
      const a = said(name);
      expect(a.parts.reduce((sum, p) => sum + p.got, 0), name).toBe(a.total);
    }
  });
});

const journey = { region: 'new-jersey', from: 'trenton', to: 'hamilton', pattern: 'express' as Pattern };
const result = (total: number): Result => ({ total, time: 40, smooth: 0, stop: 0, seconds: 300, late: 0, off: 1, stops: [{ station: 'hamilton', late: 0, off: 1 }] });
const run = (total: number, more: Partial<Run> = {}) => ({ ...journey, at: '2026-12-28T12:00:00.000Z', train: 't', rail: 'dry', rules: SCORE.rules, result: result(total), ...more });
const having = (...runs: ReturnType<typeof run>[]) => {
  const store = new Map<string, string>();
  const career = new Career(REGIONS, () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } }));
  return { career, ids: runs.map((r) => career.add(r)) };
};

describe('rank', () => {
  it('is the same whether the trip is in the list already or not', () => {
    const { career } = having(run(70), run(90), run(80));
    const before = standing(career.look(), journey, 80, null);
    const id = career.add(run(80));
    const after = standing(career.look(), journey, 80, id);
    expect(after).toEqual(before);
    expect(after).toMatchObject({ place: 2, shared: true, of: 4, best: 90 });
  });
  it('gives equal scores one place, and the next one the place after them all', () => {
    const { career } = having(run(90), run(90), run(80));
    expect(standing(career.look(), journey, 90, null)).toMatchObject({ place: 1, shared: true });
    expect(standing(career.look(), journey, 85, null)).toMatchObject({ place: 3, shared: false, of: 4 });
  });
  it('minds only trips of the same line that count now', () => {
    const { career } = having(
      run(99, { rules: SCORE.rules + 1 }), run(98, { from: 'hamilton', to: 'trenton', result: { ...result(98), stops: [{ station: 'trenton', late: 0, off: 1 }] } }),
      run(97, { to: 'metropark', result: { ...result(97), stops: [{ station: 'metropark', late: 0, off: 1 }] } }), run(60),
    );
    expect(standing(career.look(), journey, 70, null)).toMatchObject({ place: 1, of: 2, best: 60 });
  });
  it('says 1st, 2nd, 3rd, 11th and so on', () => expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(nth)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']));
});

describe('what cost the most', () => {
  const name = (id: string) => id;
  const tip = (time: number, smooth: number, stop: number, stops: Partial<Stop>[]) =>
    tipOf({ ...result(time + smooth + stop), time, smooth, stop, stops: stops.map((s, i) => ({ station: `S${i + 1}`, late: 0, off: 0, smooth: 30, ...s })) }, name);
  it('names no place where none stands out, and never a missed one as the latest', () => {
    expect(tip(30, 30, 30, [{ late: 30 }, { late: 30 }])).toBe('Time cost the most: 10 points');
    expect(tip(20, 30, 28, [{ late: 90 }, { late: 60 }, ...Array.from({ length: 17 }, () => ({ late: 59 })), { off: null }])).toBe('Time cost the most: 20 points. Latest at S1');
  });
  it('blames a missed stop only if nothing cost more', () => {
    expect(tip(27, 30, 20, [{}, { off: null }, {}])).toBe('The missed stop at S2 cost the most: about 23 points');
    expect(tip(20, 30, 20, [{ late: 30 }, { off: null }, { late: 60 }])).toBe('The missed stop at S2 cost the most: about 23 points');
  });
  it('counts all missed stops together', () => expect(tip(20, 30, 15, [{ off: null }, {}, { off: null }, {}])).toBe('2 missed stops cost the most: about 35 points'));
  it('says so when parts cost the same', () => {
    expect(tip(38, 28, 28, [{}])).toBe('Time, ride and stop cost 2 points each');
    expect(tip(39, 30, 30, [{ late: 3 }])).toBe('Time cost the most: 1 point');
  });
});

it('draws no score from the future, but counts it', () => {
  const { career, trip, read } = play('second');
  career.add({ ...trip.journey, pattern: 'local', at: '2999-01-01T00:00:00.000Z', train: 't', rail: 'dry', rules: SCORE.rules, result: { ...trip.result, total: 99 } });
  expect(read()).toMatchObject({ rank: '3rd of 10', best: 99 });
  expect(read().past).toHaveLength(8);
});

it('has every kind of trip in every region among the nine', () => {
  const kinds = Object.values(CASES).map((c) => c.journey);
  expect(new Set(kinds.map((k) => k[0]))).toEqual(new Set(REGIONS.map((r) => r.id)));
  for (const [region, from, to, pattern] of kinds) expect(journeys(regionOf(region))).toContainEqual({ region, from, to, pattern });
});
