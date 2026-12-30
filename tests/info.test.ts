import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { openRuns } from '../src/network';
import { prepare, regionOf, REGIONS } from '../src/regions';
import { Simulation } from '../src/sim/simulation';
import { versionHtml } from '../src/version';
import { infoHtml, SECTIONS } from '../src/ui/info';
import { tripsToDrive } from './sample';

const page = readFileSync('index.html', 'utf8');

it.each(REGIONS.flatMap((r) => [...tripsToDrive(r), ...openRuns(r)]))('fills in every figure and section from $from to $to, $pattern', (journey) => {
  const file = JSON.parse(readFileSync(`public/route/${journey.region}/route.json`, 'utf8'));
  const { route, trip } = prepare(file, journey);
  const html = infoHtml(new Simulation(route, trip), regionOf(journey.region));
  expect(html).not.toMatch(/undefined|NaN|Infinity|\[object/);
  for (const id of SECTIONS) {
    expect(html).toContain(`<section id="${id}">`);
    expect(page).toContain(`href="#${id}"`);
  }
});

it('names the version and links to the source', () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(versionHtml()).toContain(`Version ${version} (`);
  expect(versionHtml()).toContain('https://github.com/jayrav13/train-simulator');
  expect(page).toContain('data-version');
});

it('lists every key the simulator handles in Help', () => {
  const code = ['src/input/keyboard.ts', 'src/main.ts'].map((f) => readFileSync(f, 'utf8')).join();
  const keys = new Set([...code.matchAll(/\b(?:Key([A-Z])|Digit(\d)|(Space))\b/g)].map((m) => m[1] ?? m[2] ?? m[3]));
  expect(keys.size).toBeGreaterThan(10);
  for (const k of keys) expect(page).toContain(`<kbd>${k}</kbd>`);
});
