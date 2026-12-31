import { expect, it } from 'vitest';
import { readAddress, writeAddress } from '../src/address';
import { choices, journeys, openRuns } from '../src/network';
import { REGIONS, regionOf } from '../src/regions';

const read = (search: string) => readAddress(search, REGIONS);

it('reads back every trip it writes', () => {
  for (const j of REGIONS.flatMap((r) => [...journeys(r), ...openRuns(r)])) for (const auto of [false, true]) expect(read(writeAddress(j, auto))).toEqual({ journey: j, auto, problem: null });
});

it('still understands old addresses, as express trips', () => {
  expect(read('?from=Hamilton&to=Trenton').journey).toEqual({ region: 'new-jersey', from: 'hamilton', to: 'trenton', pattern: 'express' });
  expect(read('?from=San+Jose+Diridon&to=Mountain%20View').journey).toEqual({ region: 'bay-area', from: 'san-jose-diridon', to: 'mountain-view', pattern: 'express' });
  expect(read('?from=Mountain View').journey).toMatchObject({ region: 'bay-area', from: 'mountain-view' });
  expect(read('?to=Trenton').journey).toMatchObject({ from: 'new-york-penn', to: 'trenton' });
  // Newark to New York was a region of its own for a day.
  expect(read('?region=newark&from=secaucus&to=newark-penn').journey).toMatchObject({ region: 'new-jersey', from: 'secaucus', to: 'newark-penn' });
  expect(read('?auto')).toMatchObject({ auto: true, journey: { region: 'new-jersey', from: 'trenton' } });
  expect(read('?region=caltrain-sj-mv').journey).toMatchObject({ region: 'bay-area' });
});

it('takes any destination in open mode as the end of the line that way', () => {
  expect(read('?region=bay-area&from=san-jose-diridon&to=santa-clara&pattern=open').journey).toMatchObject({ to: choices(regionOf('bay-area')).at(-1)!.id, pattern: 'open' });
  expect(read('?region=bay-area&from=mountain-view&to=santa-clara&pattern=open').journey).toMatchObject({ to: 'tamien' });
  expect(read('?region=bay-area&from=mountain-view&pattern=open').journey).toMatchObject({ from: 'mountain-view', pattern: 'open' });
});

it('explains addresses that lead nowhere', () => {
  expect(read('')).toEqual({ journey: null, auto: false, problem: null });
  expect(read('?utm=x').problem).toBeNull();
  for (const bad of ['?region=mars', '?region=bay-area&from=trenton', '?from=Trenton&to=Santa+Clara', '?region=bay-area&from=santa-clara&to=santa-clara']) {
    expect(read(bad).journey, bad).toBeNull();
    expect(read(bad).problem, bad).toBeTruthy();
  }
});
