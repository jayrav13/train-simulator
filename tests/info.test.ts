import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { directionOf, routeFor } from '../src/route-file';
import { Simulation } from '../src/sim/simulation';
import { infoHtml, SECTIONS } from '../src/ui/info';

const page = readFileSync('index.html', 'utf8');

const trips = REGIONS.flatMap(({ id, trips }) => trips.map((trip) => ({ id, ...trip })));
it.each(trips)('fills in every figure and section from $from to $to', ({ id, ...trip }) => {
  const file = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
  const html = infoHtml(new Simulation(routeFor(file, directionOf(file, trip)), trip));
  expect(html).not.toMatch(/undefined|NaN|Infinity|\[object/);
  for (const id of SECTIONS) {
    expect(html).toContain(`<section id="${id}">`);
    expect(page).toContain(`href="#${id}"`);
  }
});

it('lists every key the simulator handles in Help', () => {
  const code = ['src/input/keyboard.ts', 'src/main.ts'].map((f) => readFileSync(f, 'utf8')).join();
  const keys = new Set([...code.matchAll(/\b(?:Key([A-Z])|Digit(\d)|(Space))\b/g)].map((m) => m[1] ?? m[2] ?? m[3]));
  expect(keys.size).toBeGreaterThan(10);
  for (const k of keys) expect(page).toContain(`<kbd>${k}</kbd>`);
});
