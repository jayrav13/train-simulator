import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import { Lost } from '../tools/agents/browser.mjs';
import { addressOf, again, isShort, loaded, mayShare, sheetOf, shots } from '../tools/agents/camera.mjs';
import { pick } from '../tools/agents/games.mjs';
import { folderOf, read } from '../tools/agents/health.mjs';
import { published, verdict } from '../tools/agents/merge.mjs';
import { level, partsOf, pointOf, within } from '../tools/agents/pick.mjs';
import { CAMERA, chainage, every, listed, MILE, MOST, say, STOPS, stretch, trips } from '../tools/agents/places.mjs';
import { longest, order, SOONER, ticketOf } from '../tools/agents/queue.mjs';
import { lines, reviewOf } from '../tools/agents/review.mjs';
import { spot, spotPlan, stand } from '../tools/agents/spots.mjs';
import { Heard, keyOf, miles, reading, steps } from '../tools/agents/steps.mjs';

const stations = [
  { id: 'south-end', name: 'South End', mark: 100 }, { id: 'middle', name: 'Middle', mark: 10_000 },
  { id: 'middle-park', name: 'Middle Park', mark: 20_000 }, { id: 'san-jose', name: 'San José', mark: 40_000 },
];

it('finds places as they are written in the lists of roads', () => {
  expect(chainage('Middle', stations)).toBe(10_000);
  expect(chainage('san jose', stations)).toBe(40_000);
  expect(chainage('0.5 mi before Middle Park', stations)).toBeCloseTo(20_000 - MILE / 2);
  expect(chainage('0.5 mi before Middle Park north, left', stations)).toBeCloseTo(20_000 - MILE / 2);
  expect(chainage('north 2 mi after middle', stations)).toBeCloseTo(10_000 + 2 * MILE);
  expect(chainage('s=12345', stations)).toBe(12_345);
  expect(() => chainage('Nowhere', stations)).toThrow('no station');
  expect(() => chainage('Mid', stations)).toThrow('more than one');
});

it('finds every station of every region, whatever its name begins with', () => {
  const regions = readdirSync('data', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => JSON.parse(readFileSync(`data/${d.name}/network.json`, 'utf8')));
  expect(regions.flatMap((r) => r.stations).map((t) => t.name)).toEqual(expect.arrayContaining(['North Elizabeth', 'South San Francisco']));
  for (const { stations: real } of regions) {
    const all = real.map((t, i) => ({ id: t.id, name: t.name, mark: (i + 1) * 5000 }));
    for (const { id, name, mark } of all) for (const way of ['north', 'south']) {
      for (const text of [name, id, name.toUpperCase(), `${name} ${way}`, `${name} ${way}, left`, `${name}, right`]) expect([text, chainage(text, all)]).toEqual([text, mark]);
      for (const text of [`1 mi before ${name}`, `1 mi before ${name} ${way}, left`, `${way} 1 mi before ${name}, right`]) expect([text, chainage(text, all)]).toEqual([text, mark - MILE]);
    }
  }
});

it('takes pictures every so many metres, with both ends', () => {
  expect(every(0, 1000, 400).map(Math.round)).toEqual([0, 333, 667, 1000]);
  expect(every(1000, 0, 500)).toEqual([0, 500, 1000]);
  expect(every(700, 700, 500)).toEqual([700]);
  expect(() => every(0, 1000, 0)).toThrow();
});

it('says where the train is as the game does', () => {
  expect(say(20_000 - MILE, stations)).toBe('1.00 mi before Middle Park');
  // A train that stopped a little past the mark is still at the station.
  expect(say(20_010, stations)).toBe('0.00 mi before Middle Park');
  expect(say(40_000 + MILE, stations)).toBe('1.00 mi after San José');
});

it('plans trips that pass every place, and says which cannot be reached', () => {
  const plan = (places, cameras = ['chase']) => trips(places.map((s) => ({ s, cameras })), stations);
  const at = (trip) => trip.places.map((p) => p.s);
  const { trips: all, beyond } = plan([15_000, 50, 10_100, 41_000]);
  // Too close behind Middle to begin there
  expect(all.map((t) => [t.from, t.to, at(t)])).toEqual([['south-end', 'middle-park', [10_100, 15_000]]]);
  expect(beyond).toEqual([50, 41_000]);
  expect(plan([19_000]).trips[0]).toMatchObject({ from: 'middle', to: 'san-jose' });
  expect(plan([40_000]).trips[0]).toMatchObject({ from: 'middle-park', to: 'san-jose' });
  const many = Array.from({ length: 30 }, (_, i) => 11_000 + i * 100);
  const split = plan(many, ['chase', 'left', 'nose']).trips;
  expect(split.every((t) => t.places.length * 3 <= MOST)).toBe(true);
  expect(split.flatMap(at)).toEqual(many);
  // Asked for twice, it is passed once, with all the cameras.
  expect(trips([{ s: 15_000, cameras: ['chase'] }, { s: 15_000, cameras: ['chase', 'nose'] }], stations).trips[0].places).toEqual([{ s: 15_000, cameras: ['chase', 'nose'] }]);
});

it('stops at stations in trips of their own, also at the first and the last', () => {
  const all = (text) => listed(text).flatMap((w) => w.places(stations).map((s) => ({ s, cameras: w.cameras, stop: w.stop })));
  const found = trips(all('north | stop at Middle | chase\nnorth | Middle | nose\nnorth | stop at San José'), stations).trips;
  expect(found.map((t) => [!!t.stop, t.from, t.to, t.places.map((p) => p.cameras.join())])).toEqual([[false, 'south-end', 'middle-park', ['nose']], [true, 'south-end', 'san-jose', ['chase', 'chase']]]);
  // Where the line begins, the train stands from the start.
  expect(trips(all('north | stop at South End'), stations).trips).toMatchObject([{ from: 'south-end', to: 'middle', stop: true }]);
  const many = Array.from({ length: STOPS + 2 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, mark: i * 1000 }));
  expect(trips(many.slice(1).map(({ mark }) => ({ s: mark, cameras: ['chase'], stop: true })), many).trips.map((t) => [t.from, t.to, t.places.length])).toEqual([['t0', `t${STOPS}`, STOPS], [`t${STOPS}`, `t${STOPS + 1}`, 1]]);
  expect(() => listed('north | stop at 0.5 mi before Middle')[0].places(stations)).toThrow('no station');
});

it('reads a list of places, each with its directions and cameras', () => {
  const [a, b, c] = listed('# first look\n\nboth | Middle to Middle Park every 5000 | chase, left\nsouth|0.5 mi before Middle|nose\nnorth | s=12345\n');
  expect([a.ways, a.cameras, a.places(stations)]).toEqual([['north', 'south'], ['chase', 'left'], [10_000, 15_000, 20_000]]);
  expect([b.ways, b.cameras, b.places(stations)]).toEqual([['south'], ['nose'], [10_000 - MILE / 2]]);
  expect([c.ways, c.cameras, c.places(stations)]).toEqual([['north'], ['chase'], [12_345]]);
  expect(() => listed('north | Middle\nwest | Middle')).toThrow('line 2');
  expect(() => listed('north | Middle | roof')).toThrow('Cameras are');
  // Names and distances are only looked at when the stations are known.
  expect(() => listed('# one\nnorth | Nowhere')[0].places(stations)).toThrow('line 2 of the list, "north | Nowhere": "Nowhere" is no station');
  expect(() => listed('north | Middle to Middle Park every 0')[0].places(stations)).toThrow('line 1');
  expect(() => listed('# nothing\n\n')).toThrow('no places');
});

it('takes a stretch from where trains of either direction stop', () => {
  // 50 km long; southbound they stop 200 m further south.
  const line = { stations: { north: stations, south: stations.map((t) => ({ ...t, mark: 50_000 - (t.mark - 200) })) }, south: Array.from({ length: 501 }, (_, i) => 50_000 - i * 100) };
  expect(stretch('Middle', 'Middle Park', line)).toEqual([9800, 20_000]);
  expect(stretch('Middle Park', 'Middle', line)).toEqual([9800, 20_000]);
  expect(stretch('s=12000', 's=13000', line)).toEqual([12_000, 13_000]);
});

it('tells a lost browser from a game that fails, also while it loads', async () => {
  await expect(loaded(async () => { throw new Lost('Chrome ended'); })).rejects.toBeInstanceOf(Lost);
  const out = mkdtempSync(join(tmpdir(), 'shots-'));
  try {
    const all = { plan: { strict: true, after: 'after', shots: ['a', 'b', 'c'].map((name) => ({ name, js: name, wait: 0 })) }, out, say: () => {}, taken: [], failed: new Set(), signal: new AbortController().signal };
    const browser = (answers) => ({ run: async (js) => { const v = answers[js]; if (v instanceof Error) throw v; return v; }, picture: async () => Buffer.from('x') });
    await expect(shots(browser({ a: new Error('NOT REACHED'), b: 'there', after: 7, c: new Lost('Chrome ended') }), all)).rejects.toBeInstanceOf(Lost);
    expect([all.taken.map((t) => t.name), [...all.failed]]).toEqual([['b'], ['a']]);
    expect(JSON.parse(readFileSync(join(out, 'b.json'), 'utf8'))).toEqual({ size: [1200, 750], after: 7 });
    // No camera of an earlier picture stays beside a new one.
    await shots(browser({ b: 'there', [CAMERA]: null }), { ...all, plan: { shots: [{ name: 'b', js: 'b', wait: 0 }] }, taken: [], failed: new Set() });
    expect(readdirSync(out)).toEqual(['b.jpg']);
    // The second time only what is missing. An error of `after` costs no picture.
    all.failed.clear();
    await shots(browser({ b: new Error('not again'), after: new Error('no camera') }), all);
    expect([all.taken.map((t) => t.name), [...all.failed]]).toEqual([['b', 'a', 'c'], ['a', 'c']]);
    expect(readFileSync(join(out, 'c.jpg'), 'utf8')).toBe('x');
  } finally { rmSync(out, { recursive: true }); }
});

it('begins again once when the browser is lost, and only then', async () => {
  const tries = async (...results) => {
    const said = [];
    let n = 0;
    const end = await again(async () => { const r = results[n++]; if (r instanceof Error) throw r; return r; }, (t) => said.push(t)).catch((e) => e.message);
    return { n, end, said: said.join() };
  };
  expect(await tries('done')).toEqual({ n: 1, end: 'done', said: '' });
  expect(await tries(new Error('the game did not load'))).toEqual({ n: 1, end: 'the game did not load', said: '' });
  expect(await tries(new Lost('Chrome ended'), 'done')).toMatchObject({ n: 2, end: 'done', said: expect.stringContaining('BROWSER WAS LOST') });
  expect(await tries(new Lost('Chrome ended'), new Lost('Chrome ended'))).toMatchObject({ n: 2, end: expect.stringContaining('lost twice') });
});

it('finds points of a picture with the camera saved beside it', () => {
  // 10 m above the rails at 100, 200, and looking north with an angle of 90 degrees from top to bottom
  const camera = new PerspectiveCamera(90, 2, 1, 1000);
  camera.position.set(100, 15, -200);
  camera.updateMatrixWorld();
  const shot = { size: [1000, 500], rail: 5, eye: [100, 200, 15], back: camera.matrixWorld.clone().multiply(camera.projectionMatrixInverse).elements };
  const near = (point, high) => level(shot, point, high)?.map((v) => +v.toFixed(3));
  // Halfway down the lower half it looks down by 1 in 2.
  expect(near([500, 375])).toEqual([100, 220, 5]);
  expect(near([750, 375])).toEqual([120, 220, 5]);
  expect(near([500, 375], 5)).toEqual([100, 210, 10]);
  expect(near([500, 100])).toBeUndefined();
  expect(pointOf('640,400,6')).toEqual([640, 400, 6]);
  expect(() => pointOf('640')).toThrow('a point is');
  expect(() => within([1100, 400], [1000, 600])).toThrow('outside the picture');
  expect(partsOf(['a.jpg', '1,2', '3,4,200', 'b.png', '5,6'])).toEqual([{ picture: 'a.jpg', x: 1, y: 2, wide: 350 }, { picture: 'a.jpg', x: 3, y: 4, wide: 200 }, { picture: 'b.png', x: 5, y: 6, wide: 350 }]);
  expect(() => partsOf(['1,2', 'a.jpg'])).toThrow('Say a picture');
});

it('lets the oldest living one use the browser', () => {
  const living = (pid) => pid !== 7;
  expect(order(['300-5', '100-7', '200-9'], living)).toEqual({ next: '200-9', dead: ['100-7'] });
  // A ticket of 0 goes first.
  expect(order(['300-5', '0-11', '200-9'], living).next).toBe('0-11');
  expect(order(['.DS_Store'], living)).toEqual({ next: undefined, dead: [] });
});

it('lets a short run go before rides, but never for long', () => {
  const next = (...tickets) => order(tickets, () => true).next;
  const ride = ticketOf(100 * 60_000, 1);
  // It came after the ride, and goes first
  expect(next(ride, ticketOf(105 * 60_000, 2, { short: true }))).toMatch(/-2$/);
  // However many short ones come, none that comes later than `SOONER` passes it
  expect(next(ride, ...[1, 2, 3].map((n) => ticketOf(100 * 60_000 + SOONER + n, n + 1, { short: true })))).toBe(ride);
  expect(next(ticketOf(8e12, 3, { short: true }), ticketOf(9e12, 4, { first: true }))).toMatch(/-4$/);
  // Checkouts with an older queue read the same names
  expect(ticketOf(9e12, 5, { short: true })).toMatch(/^\d+-5$/);
});

it('knows a short run by its pictures and by how long it waits', () => {
  const shots = (n, wait) => ({ shots: Array.from({ length: n }, () => ({ name: 'a', wait })) });
  expect(isShort(shots(12, 500))).toBe(true);
  expect(isShort(shots(13, 0))).toBe(false);
  expect(isShort(shots(2, 40_000))).toBe(false);
});

it('keeps a plan that measures something away from a game', () => {
  const plan = (js, more) => ({ shots: [{ name: 'a', js }], ...more });
  expect(mayShare(plan('sim.skip(60)'))).toBe(true);
  expect(mayShare(plan('sim.skip(60)', { alone: true }))).toBe(false);
  for (const js of ['return sim.measure()', 'await sim.reload()', 'const t = performance.now()']) expect(mayShare(plan(js))).toBe(false);
});

it('puts the camera where a place can be seen, from the track or from above', () => {
  // One track that runs north along x = 0, a point every 5 m, from 0 to 50 km
  const n = 10_001;
  const track = { x: new Float64Array(n), y: Float64Array.from({ length: n }, (_, i) => i * 5), z: new Float64Array(n).fill(3) };
  const south = stations.map((t) => ({ ...t, s: 50_000 - t.mark, mark: 50_100 - t.mark }));
  // A train stops 100 m past the station's own point, from which lists of roads and trials count.
  const north = stations.map((t) => ({ ...t, s: t.mark, mark: t.mark + 100 }));
  const file = { step: 5, tracks: { 1: track }, directions: { north: { track: 1, stations: north, reversed: false }, south: { track: 1, stations: south, reversed: true } } };
  expect(spot('-21144.2, 10731', file)).toEqual([-21144.2, 10731]);
  expect(spot('Middle', file)).toEqual([0, 10_000]);
  expect(spot('Middle south, left', file)).toEqual([0, 10_000]);
  expect(spot('s=10000', file)).toEqual([0, 10_000]);
  expect(spot('south 1 mi before Middle', file)).toEqual([0, 11_610]);
  // The name begins with a direction, and no direction is meant
  expect(spot('South End', file)).toEqual([0, 100]);
  expect(() => spot('s=60000', file)).toThrow('past the end');
  // As far back as the place is beside the track, at least 25 m and at most 80
  expect(stand([40, 10_000], 'north', file)).toEqual({ eye: [0, 9960, 7], to: [40, 10_000, 3] });
  expect(stand([40, 10_000], 'south', file).eye).toEqual([0, 10_040, 7]);
  expect(stand([-5, 10_000], 'north', file).eye[1]).toBe(9975);
  expect(stand([300, 10_000], 'north', file).eye[1]).toBe(9920);
  expect(stand([40, 10_000], 'north', file, undefined, 18).eye).toEqual([0, 9960, 21]);
  expect(() => spotPlan('new-jersey', file, ['Middle'], ['north'], { eye: NaN })).toThrow('--eye');
  expect(stand([40, 10_000], 'above', file, 50)).toEqual({ eye: [40, 9999, 53], to: [40, 10_000, 3] });
  expect(spotPlan('new-jersey', file, ['Middle', '40,10000']).shots.map((s) => s.name)).toEqual(['1-north', '1-south', '1-above', '2-north', '2-south', '2-above']);
  expect(() => spotPlan('new-jersey', file, ['Middle'], ['below'])).toThrow('--from');
  expect(() => spotPlan('new-jersey', file, Array(13).fill('Middle'), ['above'])).toThrow('12');
  expect(isShort(spotPlan('new-jersey', file, Array(4).fill('Middle')))).toBe(true);
  // A place that is known goes by where it is, whatever it was called
  const known = spotPlan('new-jersey', file, [{ text: '40.2, -74.7', x: 40, y: 10_000 }], ['above'], { from: 7 }).shots[0];
  expect([known.name, known.label, known.js.includes('[40,9999,93]')]).toEqual(['7-above', '40.2, -74.7, from above', true]);
  expect(() => spotPlan('new-jersey', file, ['40.2, -74.7'])).toThrow('latitude');
  for (const high of [NaN, 0, -5]) expect(() => spotPlan('new-jersey', file, ['Middle'], ['above'], { high })).toThrow('--high');
});

it('knows the address of a port, and names pictures on a sheet safely', () => {
  expect(addressOf('5199')).toBe('http://localhost:5199/train-simulator/');
  // A development server has only the game in that folder.
  expect(addressOf('5199', 'profile.html')).toBe('http://localhost:5199/profile.html');
  expect(addressOf('https://example.com/')).toBe('https://example.com/');
  expect(addressOf('https://example.com/', 'profile.html')).toBe('https://example.com/profile.html');
  expect(sheetOf([{ name: 'a', said: '<b>', data: Buffer.from('x') }], 2)).toContain('a: &#60;b&#62;');
});

const [own, other] = ['a'.repeat(40), 'b'.repeat(40)];
const check = (conclusion, startedAt = '1', name = 'check') => ({ name, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion, startedAt });
const answer = (statusCheckRollup, headRefOid = own, state = 'OPEN') => ({ state, headRefOid, statusCheckRollup });

it('merges only when the checks of exactly this commit are green', () => {
  const does = (a, waited = 100) => verdict(a, own, waited).do;
  expect(does(answer([check('SUCCESS')]))).toBe('merge');
  expect(does(answer([check('SUCCESS'), check('SKIPPED', '1', 'other')]))).toBe('merge');
  expect(does(answer([check('')]))).toBe('wait');
  expect(does(answer([]))).toBe('wait');
  expect(does(null)).toBe('wait');
  expect(does(answer([check('SUCCESS'), check('FAILURE', '1', 'other')]))).toBe('stop');
  expect(does(answer([check('CANCELLED')]))).toBe('stop');
  // Repeated: the newest counts, in whichever order they are listed.
  expect(does(answer([check('SUCCESS', '2'), check('FAILURE', '1')]))).toBe('merge');
  expect(does(answer([check('SUCCESS', '1'), check('', '2')]))).toBe('wait');
  // Just after a push GitHub still names the commit before.
  expect(does(answer([check('SUCCESS')], other), 20)).toBe('wait');
  expect(does(answer([check('SUCCESS')], other), 90)).toBe('stop');
  expect(does(answer([check('SUCCESS')], own, 'CLOSED'))).toBe('stop');
  // Merged before, as by a run that was cut off: only the publish is left. Another commit is not ours to wait for.
  expect(does(answer([check('SUCCESS')], own, 'MERGED'))).toBe('merged');
  expect(does(answer([check('SUCCESS')], other, 'MERGED'))).toBe('stop');
});

it('knows when a commit is published, also by a newer run', () => {
  const run = (headSha, createdAt, conclusion, status = conclusion ? 'completed' : 'in_progress') => ({ databaseId: Number(createdAt), headSha, createdAt, status, conclusion });
  const does = (...runs) => published(runs, own).do;
  expect(does(run(other, '1', 'success'))).toBe('wait');
  expect(does(run(own, '2', ''), run(other, '1', 'success'))).toBe('wait');
  expect(does(run(own, '2', 'success'))).toBe('live');
  expect(does(run(own, '2', 'failure'), run(other, '1', 'success'))).toBe('stop');
  // Dropped for a newer one, which has it too
  expect(does(run(other, '3', ''), run(own, '2', 'cancelled'))).toBe('wait');
  expect(does(run(other, '3', 'success'), run(own, '2', 'cancelled'))).toBe('live');
  expect(published(null, own).do).toBe('wait');
  // Pictures for issues start no publish.
  expect(published([run(other, '1', 'success')], own, 700).do).toBe('stop');
});

it('knows which lines a review may comment on', () => {
  const diff = ['diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -10,3 +10,4 @@ before', ' kept', '-gone', '+++ new, though it looks like a head', '+new', ' kept', '\\ No newline at end of file',
    'diff --git a/old.ts b/old.ts', '--- a/old.ts', '+++ /dev/null', '@@ -1 +0,0 @@', '-gone', 'diff --git a/b.ts b/b.ts', '--- a/b.ts', '+++ b/b.ts', '@@ -0,0 +1 @@', '+one', ''].join('\n');
  const allowed = lines(diff);
  expect([...allowed.keys()]).toEqual(['a.ts', 'b.ts']);
  expect([...allowed.get('a.ts')]).toEqual([10, 11, 12, 13]);
  expect([...allowed.get('b.ts')]).toEqual([1]);
  const review = reviewOf([['a.ts', 11, 'here'], ['a.ts', 99, 'there']], allowed, own, 'a tool');
  expect(review.event).toBe('COMMENT');
  expect(review.comments).toEqual([{ path: 'a.ts', line: 11, side: 'RIGHT', body: 'here' }]);
  expect(review.body).toContain('Findings: 2');
  expect(review.body).toContain('there');
  expect(reviewOf([], allowed, own, 'a tool').body).toContain('No important findings');
});

it('reads what an agent did last', () => {
  const note = (content) => JSON.stringify({ timestamp: '2030-01-01T10:20:30.000Z', message: { content } });
  const use = (name, input = {}) => note([{ type: 'tool_use', name, input }]);
  const notes = [note('Do this\nand that'), use('Bash', { command: 'ls' }), note([{ type: 'tool_result', content: 'Command running in background with ID: b12x. More' }]), '{"half'];
  expect(read(notes.join('\n'))).toEqual({ task: 'Do this and that', calls: [{ at: '10:20:30', tool: 'Bash', what: 'ls' }], background: ['b12x'], done: false });
  expect(read([...notes.slice(0, 3), use('SubagentHandback')].join('\n')).done).toBe(true);
  expect(folderOf('/home/me/my.project')).toBe('-home-me-my-project');
});

it('understands what a player does', () => {
  expect(steps('hold W 2.5; until speed > 60\nclick "Start; now"; look at-start').map((s) => s.do)).toEqual(['hold', 'until', 'click', 'look']);
  expect(steps('click "Start; now"')[0]).toMatchObject({ text: 'Start; now' });
  expect(steps('until no "Alerter"')[0]).toMatchObject({ text: 'Alerter', gone: true });
  expect(steps('until away<1.5')[0]).toMatchObject({ what: 'away', sign: '<', value: 1.5 });
  // Nothing is done if one of them is wrong.
  expect(() => steps('press W; jump')).toThrow('"jump" is not understood');
  expect(() => steps('until fuel > 3')).toThrow('only speed');
  expect(steps('from "Trenton"; to "Hamilton"')).toMatchObject([{ do: 'click', text: 'Start at Trenton', near: true }, { do: 'click', text: 'Go to Hamilton', near: true }]);
  expect(steps('answer alerter; sheet menu')).toMatchObject([{ do: 'answer' }, { do: 'sheet', name: 'menu', sizes: [[900, 600], [1200, 650], [1440, 800]] }]);
  expect(keyOf('w')).toMatchObject({ code: 'KeyW', key: 'w' });
  expect(keyOf('Esc')).toMatchObject({ code: 'Escape' });
  expect(() => keyOf('Hyper')).toThrow('no key');
  expect(miles('1.4 mi')).toBe(1.4);
  expect(miles('805 m')).toBeCloseTo(0.5, 2);
  expect(miles('20.2 m past')).toBeCloseTo(0.0126, 3);
});

it('reads the distance in miles or metres, and none while the doors are open', () => {
  const now = (away, place = 'to Hamilton') => ({ away, place, speed: '41' });
  expect(reading(now('10.4 m'), 'metres')).toBeCloseTo(10.4);
  expect(reading(now('1.0 mi'), 'metres')).toBeCloseTo(1609.3, 1);
  // So `until metres < 11` ends when the stop was missed.
  expect(reading(now('20 m', 'past Hamilton'), 'metres')).toBeCloseTo(-20);
  expect(reading(now('0:45', 'at Hamilton'), 'away')).toBeNaN();
  expect(reading(now('1.0 mi'), 'speed')).toBe(41);
});

it('says when and where the screen said something, and for how long', () => {
  const heard = new Heard();
  heard.note(['Brake to 40%'], 0.5, '0.8 mi to Hamilton');
  heard.note(['Brake to 70%'], 1, '0.7 mi to Hamilton');
  heard.note([], 1.5, '0.7 mi to Hamilton');
  // Gone for longer than a moment, it is said again.
  heard.note(['Brake to 80%'], 4, '');
  expect(heard.lines()).toEqual(['  0.5 s, 0.8 mi to Hamilton: Brake to 40% … Brake to 70% (for 0.5 s)', '  4.0 s: Brake to 80% (still there)']);
  // Nobody looked while a click was loading something, so it was there all the time.
  heard.note(['Brake to 80%'], 9, '');
  expect(heard.lines()).toHaveLength(2);
});

it('says how long the wait for the browser can be', () => {
  expect(longest([{ script: 'camera' }])).toBe(4);
  expect(longest([{ script: 'ride', had: 5 }, { script: 'camera' }])).toBe(13);
  // One that should be done is still there.
  expect(longest([{ script: 'camera', had: 9 }])).toBe(1);
  expect(longest([{ script: 'play' }, { script: 'ride' }])).toBe(40);
});

it('takes only a game of this checkout for its own', () => {
  const [mine, waits, theirs] = [{ pid: 5, folder: '/a', open: true }, { pid: 6, folder: '/a', open: false }, { pid: 7, folder: '/b', open: true }];
  expect(pick([theirs, mine], '/a')).toBe(mine);
  expect(() => pick([theirs], '/a')).toThrow('no game');
  expect(() => pick([theirs], '/a', undefined, 'the browser was lost')).toThrow('the browser was lost');
  expect(() => pick([mine, waits], '/a')).toThrow('--game: 5, 6');
  expect(pick([mine, waits], '/a', '6')).toBe(waits);
  expect(pick([theirs], '/a', '7')).toBe(theirs);
  expect(() => pick([mine], '/a', '8')).toThrow('no game 8');
  expect(() => pick([mine], '/a', '8', 'its browser was lost')).toThrow('its browser was lost');
});
