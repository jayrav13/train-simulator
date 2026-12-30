import { describe, expect, it } from 'vitest';
import { between, callsOf, choices, journeys, openRuns, tidy, type Journey, type Network } from '../src/network';
import { choose, headFor, nextTrip } from '../src/ui/trip-chooser';

const station = (id: string, service = 'regular') => ({ id, name: id.toUpperCase(), at: [0, 0], service });
const net: Network = {
  id: 'r', name: 'R', formerly: [], coaches: 5,
  stations: [station('a'), station('b'), station('c', 'limited'), station('d', 'closed'), station('e')],
  lines: [{ id: 'l', name: 'L', stops: ['a', 'b', 'c', 'd', 'e'] }],
};
const j = (from: string, to: string, pattern: Journey['pattern'] = 'local'): Journey => ({ region: 'r', from, to, pattern });

it('stops locals at regular stations only, in order of travel', () => {
  expect(callsOf(net, j('a', 'e'))).toEqual(['b', 'e']);
  expect(callsOf(net, j('e', 'a'))).toEqual(['b', 'a']);
  expect(callsOf(net, j('a', 'e', 'express'))).toEqual(['e']);
  expect(between(net, 'b', 'e')).toEqual([]);
});

it('treats a trip with no station between as an express', () => {
  expect(tidy(net, j('a', 'b')).pattern).toBe('express');
  expect(tidy(net, j('a', 'e')).pattern).toBe('local');
});

it('offers every pair of open stations, both ways', () => {
  expect(choices(net).map((s) => s.id)).toEqual(['a', 'b', 'c', 'e']);
  // 12 pairs, of which a-c and a-e pass a regular station
  expect(journeys(net)).toHaveLength(12 + 4);
});

it('swaps the ends rather than allowing a trip to where it starts', () => {
  expect(choose(j('a', 'b'), 'from', 'b')).toEqual(j('b', 'a'));
  expect(choose(j('a', 'b'), 'to', 'a')).toEqual(j('b', 'a'));
  expect(choose(j('a', 'b'), 'to', 'e')).toEqual(j('a', 'e'));
});

it('offers to go on after a middle station and back after the last', () => {
  expect(nextTrip(net, j('a', 'b'))).toMatchObject({ from: 'b', to: 'c' });
  expect(nextTrip(net, j('e', 'b'))).toMatchObject({ from: 'b', to: 'a' });
  expect(nextTrip(net, j('a', 'e'))).toEqual(j('e', 'a'));
});

describe('open mode', () => {
  const open = (from: string, to: string): Journey => ({ region: 'r', from, to, pattern: 'open' });
  it('can stop at every open station up to the end, limited ones too', () => {
    expect(callsOf(net, open('a', 'e'))).toEqual(['b', 'c', 'e']);
    expect(callsOf(net, open('c', 'a'))).toEqual(['b', 'a']);
  });
  it('starts anywhere, towards either end but never the one it starts at', () => {
    expect(openRuns(net).map((x) => x.from + x.to)).toEqual(['ae', 'ba', 'be', 'ca', 'ce', 'ea']);
    for (const x of openRuns(net)) expect(tidy(net, x)).toEqual(x);
  });
  it('heads the other way when the start is moved to the end it was heading for', () => {
    expect(headFor(net, 'e', 'e')).toBe('a');
    expect(headFor(net, 'a', 'a')).toBe('e');
    expect(headFor(net, 'b', 'e')).toBe('e');
  });
  it('runs back from the end of the line', () => {
    expect(nextTrip(net, open('b', 'e'))).toEqual(open('e', 'a'));
    expect(nextTrip(net, open('b', 'a'))).toEqual(open('a', 'e'));
  });
});
