import { globSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { rolldown } from 'rolldown';
import { configDefaults, defineConfig, mergeConfig, type Plugin } from 'vitest/config';
import base from './vite.config';

/**
 * Vitest wraps every import, which makes the simulation eight times slower. So it is compiled to plain
 * modules first, and every test and source file gets those. Not while watching, as they would be stale.
 */
function plainModules(): Plugin {
  const files = [...globSync('src/sim/*.ts'), 'src/network.ts', 'src/regions.ts', 'src/route-file.ts'].map((f) => resolve(f));
  let dir = '';
  return {
    name: 'plain-modules',
    enforce: 'pre',
    async configResolved() {
      if (dir) return;
      // Inside node_modules, Vitest leaves modules as they are.
      mkdirSync('node_modules/.cache', { recursive: true });
      dir = mkdtempSync(resolve('node_modules/.cache/sim-'));
      process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
      const bundle = await rolldown({ input: Object.fromEntries(files.map((f) => [name(f), f])), platform: 'node' });
      await bundle.write({ dir, format: 'esm', entryFileNames: '[name].mjs', chunkFileNames: 'shared-[hash].mjs', sourcemap: true });
      await bundle.close();
    },
    resolveId(id, from) {
      if (!from || !id.startsWith('.')) return null;
      const path = `${resolve(from, '..', id).replace(/\.ts$/, '')}.ts`;
      return files.includes(path) ? join(dir, `${name(path)}.mjs`) : null;
    },
  };
}
const name = (f: string) => relative('src', f).replace(/\.ts$/, '').replaceAll('/', '-');

// Other checkouts of this project, where agents work, have tests of their own.
export default mergeConfig(base, defineConfig({
  // GitHub's computers can be several times slower than usual, and a test that is only slow must not stop a publish.
  test: {
    exclude: [...configDefaults.exclude, '.claude/**'], testTimeout: 30_000,
    // On a trial build of the map every place that fails counts, not how many there are.
    chaiConfig: process.env.TRIAL ? { truncateThreshold: 4000 } : {},
  },
  plugins: process.argv.includes('run') ? [plainModules()] : [],
}));
