import { expect, it } from 'vitest';
import { journeys } from '../src/network';
import { prepare, REGIONS } from '../src/regions';
import { curveSpeed } from '../src/sim/advice';
import { routeFile } from './route-files';

it('has sound ids, and lines and signals that exist', () => {
  const ids = REGIONS.flatMap((r) => [r.id, ...r.formerly]);
  expect(new Set(ids).size).toBe(ids.length);
  for (const region of REGIONS) {
    const stations = region.stations.map((s) => s.id);
    expect(new Set(stations).size).toBe(stations.length);
    for (const id of [region.id, ...stations, ...region.lines.map((l) => l.id)]) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    const file = routeFile(region.id);
    for (const l of region.lines) for (const stop of l.stops) expect(stations).toContain(stop);
    for (const s of region.stations) {
      expect(['regular', 'limited', 'closed']).toContain(s.service);
      for (const way of ['north', 'south'] as const) {
        const { stations: there, signals } = file.directions[way];
        const at = there.findIndex((x) => x.id === s.id);
        // Wherever a trip can leave that way, the signal at the end of the platform is held.
        if (!s.holds || at === there.length - 1) continue;
        const first = signals.find((x) => x.s > there[at].mark)!;
        expect(first.name, `${s.name}, ${way}`).toBe(typeof s.holds.signal === 'string' ? s.holds.signal : s.holds.signal[way]);
      }
    }
    for (const j of journeys(region)) expect(prepare(file, j).trip.calls.at(-1)!.station).toBe(j.to);
  }
});

it('names the track that a trip runs on, and both only where it changes', () => {
  const [nj, maryland, bay] = ['new-jersey', 'maryland', 'bay-area'].map((id) => routeFile(id));
  const on = (file: typeof nj, region: string, from: string, to: string) => prepare(file, { region, from, to, pattern: 'express' }).route.data.track;
  expect(on(nj, 'new-jersey', 'trenton', 'hamilton')).toBe('1');
  expect(on(nj, 'new-jersey', 'hamilton', 'trenton')).toBe('4');
  expect(on(nj, 'new-jersey', 'trenton', 'new-york-penn')).toBe('1, then 2');
  expect(on(nj, 'new-jersey', 'secaucus', 'new-york-penn')).toBe('2');
  expect(on(nj, 'new-jersey', 'new-york-penn', 'trenton')).toBe('3, then 4');
  expect(on(maryland, 'maryland', 'new-carrollton', 'odenton')).toBe('2, then 1');
  expect(on(maryland, 'maryland', 'seabrook', 'odenton')).toBe('1');
  expect(on(maryland, 'maryland', 'odenton', 'new-carrollton')).toBe('3');
  expect(on(bay, 'bay-area', 'lawrence', 'sunnyvale')).toBe('1');
  expect(on(bay, 'bay-area', 'tamien', 'lawrence')).toBe('2, then 1');
});

it('has Info text in every field', () => {
  // `invented` is empty where nothing differs from the real railway.
  for (const region of REGIONS) {
    for (const [field, text] of Object.entries(region.about)) if (field !== 'invented') expect(text.trim(), `${region.id} ${field}`).not.toBe('');
  }
});

it('never asks a train to go slower than the lower limit ahead', () => {
  for (const distance of [0, 5, 20, 100]) expect(curveSpeed(6.7, distance, 8)).toBeGreaterThanOrEqual(6.7);
  expect(curveSpeed(6.7, 1000, 8)).toBeGreaterThan(20);
});
