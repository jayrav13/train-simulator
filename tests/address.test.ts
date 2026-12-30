import { expect, it } from 'vitest';
import { readAddress, writeAddress } from '../src/address';
import { journeys } from '../src/network';
import { REGIONS } from '../src/regions';

const read = (search: string) => readAddress(search, REGIONS);

it('reads back every trip it writes', () => {
  for (const j of REGIONS.flatMap(journeys)) for (const auto of [false, true]) expect(read(writeAddress(j, auto))).toEqual({ journey: j, auto, problem: null });
});

it('still understands old addresses, as express trips', () => {
  expect(read('?from=Hamilton&to=Trenton').journey).toEqual({ region: 'new-jersey', from: 'hamilton', to: 'trenton', pattern: 'express' });
  expect(read('?from=San+Jose+Diridon&to=Mountain%20View').journey).toEqual({ region: 'bay-area', from: 'san-jose-diridon', to: 'mountain-view', pattern: 'express' });
  expect(read('?from=Mountain View').journey).toMatchObject({ region: 'bay-area', from: 'mountain-view', to: 'san-jose-diridon' });
  expect(read('?to=Trenton').journey).toMatchObject({ from: 'princeton-junction', to: 'trenton' });
  expect(read('?auto')).toMatchObject({ auto: true, journey: { region: 'new-jersey', from: 'trenton' } });
  expect(read('?region=caltrain-sj-mv').journey).toMatchObject({ region: 'bay-area' });
});

it('explains addresses that lead nowhere', () => {
  expect(read('')).toEqual({ journey: null, auto: false, problem: null });
  expect(read('?utm=x').problem).toBeNull();
  for (const bad of ['?region=mars', '?region=bay-area&from=trenton', '?from=Trenton&to=Santa+Clara', '?region=bay-area&from=santa-clara&to=santa-clara']) {
    expect(read(bad).journey, bad).toBeNull();
    expect(read(bad).problem, bad).toBeTruthy();
  }
});
