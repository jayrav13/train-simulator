import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { REGIONS } from '../src/regions';

it('has uploaded the route data this commit was tested with (if not: npm run route:upload)', () => {
  const ids = REGIONS.map((r) => r.id);
  const script = `import { version } from './tools/publish/routes.mjs';
    console.log(JSON.stringify(Object.fromEntries(${JSON.stringify(ids)}.map((r) => [r, version(r)]))))`;
  const here: unknown = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }));
  expect(JSON.parse(readFileSync('data/published.json', 'utf8'))).toEqual(here);
});
