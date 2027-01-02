import { expect, it } from 'vitest';
import { possible } from '../src/network';
import { REGIONS } from '../src/regions';
import { Career } from '../src/ui/career';
import { Newcomer } from '../src/ui/newcomer';
import { endToEnd, firstTrip, Picked } from '../src/ui/trip-chooser';

const store = (kept: Record<string, string> = {}) => ({ kept, getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } });
const visit = (s: ReturnType<typeof store>) => new Newcomer(new Career(REGIONS, () => s), () => s);
const [nj] = REGIONS;
const SAVED = 'train-simulator.career.v2';

it('offers one stop in every region, and the whole line as before', () => {
  expect(firstTrip(nj)).toEqual({ region: 'new-jersey', from: 'trenton', to: 'hamilton', pattern: 'express' });
  expect(endToEnd(nj)).toEqual({ region: 'new-jersey', from: 'trenton', to: 'new-york-penn', pattern: 'express' });
  for (const n of REGIONS) expect(possible(n, firstTrip(n))).toBe(true);
});

it('knows who has never driven, until they pick a trip of their own', () => {
  const s = store();
  const first = visit(s);
  expect(first.here).toBe(true);
  first.starts(nj, firstTrip(nj));
  expect(first.here).toBe(true);
  first.starts(nj, endToEnd(nj));
  expect(first.here).toBe(false);
  expect(visit(s).here).toBe(false);
});

it('still offers the short trip after a look at open mode or another region, until the player picks something', () => {
  let here = true;
  const picked = new Picked(nj, () => here);
  expect(picked.mode(nj, 'open')).toEqual({ region: 'new-jersey', from: 'trenton', to: 'new-york-penn', pattern: 'open' });
  expect(picked.mode(nj, 'express')).toEqual(firstTrip(nj));
  picked.offer(REGIONS[1]);
  expect(picked.offer(nj)).toEqual(firstTrip(nj));
  here = false;
  expect(picked.renew(nj, 'express')).toEqual(endToEnd(nj));
  here = true;
  const own = { ...endToEnd(nj), from: 'edison' };
  picked.take(own);
  expect(picked.mode(nj, 'open')).toEqual({ ...own, pattern: 'open' });
  expect(picked.renew(nj, 'open')).toEqual({ ...own, pattern: 'open' });
});

it('takes nobody with saved trips for a newcomer, and leaves those as they are', () => {
  // Even one that this version cannot show
  for (const runs of ['[{"id":"x"}]', '[{"id":"a","region":"gone"},{"id":"b"}]']) {
    const text = `{"version":2,"runs":${runs}}`;
    const s = store({ [SAVED]: text });
    expect(visit(s).here).toBe(false);
    visit(s).starts(nj, endToEnd(nj));
    expect(s.kept[SAVED]).toBe(text);
  }
});

it('sees scores that were just imported, and works without storage', () => {
  const s = store();
  const open = visit(s);
  s.setItem(SAVED, '{"version":2,"runs":[{"id":"x"}]}');
  expect(open.here).toBe(false);
  const none = () => { throw new Error('no storage'); };
  const closed = new Newcomer(new Career(REGIONS, none), none);
  expect(closed.here).toBe(true);
  closed.starts(nj, endToEnd(nj));
  expect(closed.here).toBe(false);
});
