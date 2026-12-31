import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { prepare } from '../src/regions';
import { Simulation } from '../src/sim/simulation';
import { Log } from '../src/ui/log';

const file = JSON.parse(readFileSync('public/route/maryland/route.json', 'utf8'));
const { route, trip } = prepare(file, { region: 'maryland', from: 'new-carrollton', to: 'odenton', pattern: 'express' });

function setup(full = false) {
  const store = new Map<string, string>();
  const storage = () => ({
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { if (full) throw new Error('full'); store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  const sim = new Simulation(route, trip);
  const log = new Log(() => 'about', storage);
  log.begin(sim);
  const at = (time: number, message: string, real = 0.016) => { sim.time = time; log.watch({ message }, real); };
  return { store, storage, sim, log, at };
}

it('writes nothing until it is switched on', () => {
  const { log, at, store } = setup();
  at(1, 'Hello');
  log.note('key down: Z');
  expect(log.text).toBe('');
  expect(store.size).toBe(0);
});

it('tells of faults from before it was switched on, once and with the time they had', () => {
  const { log, sim } = setup();
  sim.time = 61;
  log.fault('drawing failed');
  expect(log.text).toBe('');
  sim.time = 90;
  log.toggle();
  expect(log.text).toMatch(/^before \| 1:01\.0 \| .* \| drawing failed$/m);
  log.toggle();
  log.toggle();
  log.fault('again');
  expect(log.text.match(/drawing failed/g)).toHaveLength(1);
  expect(log.text).toMatch(/^1:30\.0 \| .* \| again$/m);
});

it('tells of a fault that comes in every frame only now and then, and afresh in a new trip', () => {
  const { log, sim } = setup();
  log.toggle();
  const told = Array.from({ length: 5000 }, () => log.fault('error: x')).filter(Boolean);
  expect(told).toHaveLength(4);
  expect([...log.text.matchAll(/error: x(.*)/g)].map((m) => m[1])).toEqual(['', ' (10 times)', ' (100 times)', ' (1000 times)']);
  log.begin(sim);
  expect(log.fault('error: x')).toBe(true);
});

it('says when each message came, where, and how long it stayed', () => {
  const { log, at } = setup();
  log.toggle();
  at(61, 'Brake to 40% to reach 95 mph');
  at(62, 'Brake to 47% to reach 95 mph');
  at(63.5, 'Brake to 47% to reach 105 mph');
  at(64, '');
  const lines = log.text.trim().split('\n');
  expect(lines[0]).toMatch(/^== Log on \d{4}-.*Z\. about/);
  expect(lines[1]).toContain('New Carrollton to Odenton');
  const messages = lines.filter((l) => l.includes('message'));
  expect(messages).toHaveLength(3);
  expect(messages[0]).toMatch(/^1:01\.0 \| 13\.\d\d mi \| 0\.0 mph \| T\d+ S\d+ \| P0 B\d+ L\d+ \| message: Brake to 40%/);
  expect(messages[1]).toContain('(after 2.5 s of: Brake to 40% to reach 95 mph)');
  expect(messages[2]).toContain('message gone (after 0.5 s)');
});

it('notes a change of the speed of the trip', () => {
  const { log } = setup();
  log.toggle();
  for (const speed of ['1x', '1x', '2x', '2x', '1.5x', '1x']) log.watch({ 'trip speed': speed }, 0.016);
  expect([...log.text.matchAll(/trip speed: (\S+)/g)].map((m) => m[1])).toEqual(['1x', '2x', '1.5x', '1x']);
});

it('takes a changing distance for the same message, also from miles to metres', () => {
  const { log, at } = setup();
  log.toggle();
  for (const [i, d] of ['1.1 mi', '1.0 mi', '995 m', '5 m'].entries()) at(i, `95 mph in ${d}`);
  expect(log.text.match(/95 mph in/g)).toHaveLength(1);
});

it('notices stutters, and says where the train is when nothing happens', () => {
  const { log, at } = setup();
  log.toggle();
  at(1, '', 0.6);
  for (let t = 2; t < 32; t++) at(t, '');
  expect(log.text).toContain('stutter: a frame took 0.60 s');
  expect(log.text.match(/\| \.$/gm)).toHaveLength(3);
});

it('is still there and still on after a reload, and stays when switched off', () => {
  const { log, at, storage, store } = setup();
  log.toggle();
  at(5, 'Hello');
  const again = new Log(() => 'about', storage);
  expect(again.on).toBe(true);
  expect(again.text).toContain('Hello');
  expect(again.text).toContain('Page opened');
  again.toggle();
  expect(new Log(() => 'about', storage).on).toBe(false);
  expect(store.get('train-simulator.log.v1')).toContain('Hello');
});

it('forgets what is older than 30 days when the page opens, also when it is off', () => {
  const { storage, sim, store } = setup();
  const day = 86400e3;
  const start = Date.UTC(2027, 0, 1);
  let now = start;
  const open = () => new Log(() => 'about', storage, () => now);
  const first = open();
  first.toggle();
  first.begin(sim);
  first.note('old');
  now += 20 * day;
  first.begin(sim); // the same page, left open
  first.note('newer');
  first.toggle();
  now = start + 29 * day;
  expect(open().text).toContain('| old');
  now = start + 31 * day;
  const left = open().text;
  expect(left).not.toContain('| old');
  expect(left).toContain('| newer');
  expect(store.get('train-simulator.log.v1')).toBe(left);
  now = start + 51 * day;
  expect(open().text).toBe('');
  expect(store.size).toBe(0);
});

it('drops the oldest lines, and works without storage', () => {
  const { log, at } = setup(true);
  log.toggle();
  for (let t = 0; t < 4000; t++) at(t, `Message ${t}`);
  expect(log.size).toBe(3000);
  expect(log.text).toContain('Message 3999');
  expect(log.text).not.toContain('Message 10 ');
  expect(log.refused).toBe(true);
});
