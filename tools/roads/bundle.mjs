import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rolldown } from 'rolldown';

/** The game's own code is TypeScript for a browser, so it is made into one file for Node first. It is gone when this process ends. */
export async function bundled(input) {
  mkdirSync('node_modules/.cache', { recursive: true });
  const dir = mkdtempSync(resolve('node_modules/.cache/roads-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  const bundle = await rolldown({ input, platform: 'node', external: [/^three/] });
  await bundle.write({ dir, format: 'esm', entryFileNames: 'one.mjs' });
  await bundle.close();
  return { dir, file: join(dir, 'one.mjs') };
}
