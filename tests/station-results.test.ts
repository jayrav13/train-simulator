import { expect, it } from 'vitest';
import { callsOf, journeys, type Network, type Pattern } from '../src/network';
import { REGIONS, regionOf } from '../src/regions';
import { SCORE } from '../src/sim/config';
import type { Stop } from '../src/sim/score';
import { Career, type Run } from '../src/ui/career';
import { stationResults, type StationResult } from '../src/ui/station-results';

const bay = regionOf('bay-area');
const jersey = regionOf('new-jersey');
const line = bay.lines[0].stops;

let made = 0;
/** A trip as saved, stopping 2 m short everywhere unless `stops` says otherwise */
const run = (n: Network, from: string, to: string, pattern: Pattern = 'local', more: Partial<Run> = {}, stops?: Stop[]): Run => ({
  id: `r${++made}`, region: n.id, from, to, pattern, at: '2026-12-28T12:00:00.000Z', train: 't', rail: 'dry', rules: SCORE.rules,
  result: {
    total: 80, time: 40, smooth: 20, stop: 20, seconds: 900, late: 3, off: 2,
    stops: stops ?? callsOf(n, { region: n.id, from, to, pattern }).map((station) => ({ station, late: 3, off: 2 })),
  },
  ...more,
});
const at = (results: StationResult[], station: string) => results.find((r) => r.station === station)!;
/** One express from Trenton to Hamilton, stopping `off` from the mark */
const hop = (off: number | null, day: number, more: Partial<Run> = {}) =>
  run(jersey, 'trenton', 'hamilton', 'express', { at: `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`, ...more }, [{ station: 'hamilton', late: 0, off }]);
const hamilton = (runs: Run[]) => at(stationResults(runs, jersey), 'hamilton').north;

it('lists every station of every region in line order, called at or not', () => {
  for (const n of REGIONS) {
    const results = stationResults([], n);
    expect(results.map((r) => r.station)).toEqual(n.lines[0].stops);
    for (const r of results) for (const a of [r.north, r.south]) expect(a).toEqual({ visits: [], best: null });
  }
});

it('keeps the two directions apart, and does not count the start or stations run past', () => {
  const north = run(bay, 'santa-clara', 'mountain-view');
  const south = run(bay, 'mountain-view', 'santa-clara', 'express');
  const results = stationResults([north, south], bay);
  const count = (id: string) => [at(results, id).north.visits.length, at(results, id).south.visits.length];
  expect(count('santa-clara')).toEqual([0, 1]);
  expect(count('lawrence')).toEqual([1, 0]);
  expect(count('sunnyvale')).toEqual([1, 0]);
  expect(count('mountain-view')).toEqual([1, 0]);
  expect(at(results, 'mountain-view').north.visits[0]).toEqual({ run: north, stop: north.result.stops[2] });
});

it('covers a local down the whole line', () => {
  const [south, north] = ['tamien', 'san-francisco'];
  const results = stationResults([run(bay, north, south)], bay);
  const called = results.filter((r) => r.south.visits.length).map((r) => r.station);
  // Broadway is passed by locals, and the trip starts at San Francisco.
  expect(called).toEqual(line.filter((id) => id !== north && id !== 'broadway'));
  expect(results.every((r) => !r.north.visits.length)).toBe(true);
});

it('takes the best stop from the distance to the mark, either side, the earliest of equals', () => {
  const runs = [hop(4, 10), hop(-0.5, 11), hop(0.5, 12), hop(3, 13)];
  expect(hamilton(runs).best!.run).toBe(runs[1]);
  expect(hamilton(runs).visits).toHaveLength(4);
});

it('lists trips under other rules, but does not let them set the best', () => {
  const old = hop(0, 10, { rules: SCORE.rules - 1 });
  const later = hop(0, 11, { rules: SCORE.rules + 1 });
  expect(hamilton([old, later])).toMatchObject({ best: null, visits: [{ run: old }, { run: later }] });
  const now = hop(6, 12);
  expect(hamilton([old, later, now]).best!.run).toBe(now);
});

it('keeps every stop of every real trip', () => {
  for (const n of REGIONS) for (const j of journeys(n)) {
    const results = stationResults([run(n, j.from, j.to, j.pattern as Pattern)], n);
    expect(results.flatMap((r) => [...r.north.visits, ...r.south.visits]).map((v) => v.stop.station).sort(), JSON.stringify(j)).toEqual(callsOf(n, j).sort());
  }
  // From before Hamilton was a station
  const older = run(jersey, 'trenton', 'new-brunswick', 'local', {}, [{ station: 'princeton-junction', late: 0, off: 2 }, { station: 'new-brunswick', late: 0, off: 1 }]);
  const results = stationResults([older], jersey);
  expect(at(results, 'princeton-junction').north.best!.run).toBe(older);
  expect(at(results, 'new-brunswick').north.best!.run).toBe(older);
});

it('leaves out stops where the trip never went, and a station it names twice', () => {
  const stop = (station: string, off: number) => ({ station, late: 0, off });
  const odd = run(jersey, 'hamilton', 'metuchen', 'local', {}, [stop('elizabeth', 0), stop('trenton', 0), stop('hamilton', 0), stop('edison', 4), stop('edison', 0), stop('metuchen', 1)]);
  const back = run(jersey, 'metuchen', 'hamilton', 'local', {}, [stop('elizabeth', 0), stop('metuchen', 0), stop('trenton', 0), stop('hamilton', 3)]);
  const visits = stationResults([odd, back], jersey).flatMap((r) => [...r.north.visits, ...r.south.visits]).map((v) => [v.stop.station, v.stop.off]);
  expect(visits).toEqual([['hamilton', 3], ['edison', 4], ['metuchen', 1]]);
});

it('counts a missed stop as a call, never as the best', () => {
  const missed = hop(null, 10);
  expect(hamilton([missed])).toMatchObject({ best: null, visits: [{ stop: { off: null } }] });
  const made = hop(9, 11);
  expect(hamilton([made, missed]).best!.run).toBe(made);
});

it('puts calls in the order they were driven, not saved', () => {
  const runs = [hop(1, 20), hop(2, 5), hop(3, 12)];
  expect(hamilton(runs).visits.map((v) => v.stop.off)).toEqual([2, 3, 1]);
  expect(runs.map((r) => r.result.stops[0].off)).toEqual([1, 2, 3]);
});

it('gives the details as saved, without filling in what older trips lack', () => {
  const older = hop(1, 10);
  const newer = hop(2, 11);
  newer.result.stops[0] = { station: 'hamilton', late: -4, off: 2, at: 250, smooth: 28, over: 0 };
  const [a, b] = hamilton([older, newer]).visits;
  expect(Object.keys(a.stop)).toEqual(['station', 'late', 'off']);
  expect(b.stop).toEqual({ station: 'hamilton', late: -4, off: 2, at: 250, smooth: 28, over: 0 });
});

it('takes trips converted from the first version', () => {
  const v1 = [{ from: 'Mountain View', to: 'Santa Clara', total: 91, time: 40, smooth: 25, stop: 26, seconds: 400, late: -20, off: 1.5, at: '2026-12-28T20:15:00.000Z' }];
  const store = new Map([['train-simulator.career.v1', JSON.stringify(v1)]]);
  const career = new Career(REGIONS, () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } }));
  const results = stationResults(career.runs, bay);
  expect(at(results, 'santa-clara').south.best!.stop).toEqual({ station: 'santa-clara', late: -20, off: 1.5 });
  // It was an express, so what it ran past has no call.
  expect(results.filter((r) => r.south.visits.length)).toHaveLength(1);
});

it('keeps a local driven before a station was added on the way', () => {
  const short = run(bay, 'santa-clara', 'sunnyvale', 'local', {}, [{ station: 'sunnyvale', late: 0, off: 0.3 }]);
  const results = stationResults([short], bay);
  expect(at(results, 'sunnyvale').north.best!.run).toBe(short);
  expect(at(results, 'lawrence').north.visits).toEqual([]);
});

it('takes trips saved under an old id of the region, and none of other regions', () => {
  const old = hop(1, 10, { region: jersey.formerly[0] });
  expect(hamilton([old, run(bay, 'santa-clara', 'lawrence')]).visits).toEqual([{ run: old, stop: old.result.stops[0] }]);
});

it('leaves out stations that are gone, and trips whose direction cannot be told', () => {
  const past = run(jersey, 'trenton', 'hamilton', 'local', {}, [{ station: 'atlantis', late: 0, off: 1 }, { station: 'hamilton', late: 0, off: 1 }]);
  expect(hamilton([past]).visits).toHaveLength(1);
  const gone = run(jersey, 'trenton', 'atlantis', 'express', {}, [{ station: 'hamilton', late: 0, off: 1 }, { station: 'atlantis', late: 0, off: 1 }]);
  expect(stationResults([gone], jersey)).toEqual(stationResults([], jersey));
});

it('keeps the calls made at a station that has since closed', () => {
  const closed: Network = { ...jersey, stations: jersey.stations.map((s) => (s.id === 'hamilton' ? { ...s, service: 'closed' } : s)) };
  expect(at(stationResults([hop(1, 10)], closed), 'hamilton').north.visits).toHaveLength(1);
});
