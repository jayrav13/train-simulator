import { expect, it } from 'vitest';
import { Sections, WAIT, type Part } from '../src/render/sections';

/** Parts 1 km apart along a line, each made in three steps that take 1 ms. */
function line(count: number, reach = 2500) {
  let clock = 0;
  const log: string[] = [];
  const asked: { i: number; done: () => void; fail: () => void }[] = [];
  const there = new Set<number>();
  const parts = Array.from({ length: count }, (_, i): Part => ({
    reach,
    distance: (x) => Math.abs(x - i * 1000),
    load: () => new Promise((done, fail) => { asked.push({ i, done, fail: () => fail(new Error('lost')) }); }),
    *make() {
      for (let step = 0; step < 3; step++) { clock++; there.add(i); yield; }
      log.push(`made ${i}`);
    },
    leave: () => { there.delete(i); log.push(`left ${i}`); },
  }));
  const sections = new Sections(parts, () => clock);
  const answer = async (how: 'done' | 'fail' = 'done') => {
    asked.splice(0).forEach((a) => a[how]());
    await new Promise((r) => setTimeout(r));
  };
  return { sections, log, asked, there, answer, wait: (ms: number) => { clock += ms; } };
}

it('loads what is near, nearest first, and takes away what is left behind', async () => {
  const { sections, log, asked, there, answer } = line(20);
  sections.plan(5100, 0);
  expect(asked.map((a) => a.i)).toEqual([5, 6, 4, 7, 3]);
  expect(sections.share(5100, 0)).toBe(0);
  await answer();
  sections.work(100);
  expect(log).toEqual([5, 6, 4, 7, 3].map((i) => `made ${i}`));
  expect(sections.share(5100, 0)).toBe(1);
  // Stays a little beyond its reach, then goes.
  sections.plan(5900, 0);
  expect(there.has(3)).toBe(true);
  sections.plan(6200, 0);
  expect(there.has(3)).toBe(false);
  expect(there.has(4)).toBe(true);
});

it('keeps to its time in each frame and finishes what it began', async () => {
  const { sections, log, answer } = line(20);
  sections.plan(5100, 0);
  await answer();
  sections.work(2);
  expect(log).toEqual([]);
  sections.plan(6000, 0);
  sections.work(2);
  expect(log).toEqual(['made 5']);
});

it('takes away a part that is only half made', async () => {
  const { sections, there, answer } = line(20);
  sections.plan(5000, 0);
  await answer();
  sections.work(1);
  expect(there.has(5)).toBe(true);
  sections.plan(15_000, 0);
  expect(there.size).toBe(0);
  await answer();
  sections.work(100);
  expect([...there].sort((a, b) => a - b)).toEqual([13, 14, 15, 16, 17]);
});

it('drops what arrives after the train has gone, and asks again for what was lost', async () => {
  const { sections, asked, there, answer, wait } = line(20);
  sections.plan(0, 0);
  sections.plan(15_000, 0);
  await answer();
  sections.plan(15_000, 0);
  await answer('fail');
  expect(sections.failures).toBeGreaterThan(0);
  sections.plan(15_000, 0);
  expect(asked).toEqual([]);
  wait(5000);
  for (let i = 0; i < 3; i++) { sections.plan(15_000, 0); await answer(); }
  sections.work(100);
  expect([...there].sort((a, b) => a - b)).toEqual([13, 14, 15, 16, 17]);
  expect(sections.failures).toBe(0);
});

it('goes on in the next frame where a part waits for the graphics card', () => {
  let steps = 0;
  const waits: Part = {
    reach: 10, distance: () => 0, leave: () => {},
    *make() { for (; steps < 3; steps++) yield WAIT; },
  };
  const sections = new Sections([waits], () => 0);
  sections.plan(0, 0);
  for (let frame = 0; frame < 3; frame++) {
    sections.work(100);
    expect(steps).toBe(frame);
  }
  sections.work(100);
  expect(sections.share(0, 0)).toBe(1);
});
