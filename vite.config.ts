import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { contents } from './tools/publish/contents';
import { trials } from './tools/route/trials';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

export default defineConfig({
  // Relative, because the published site is in a folder of its domain.
  base: './',
  plugins: [contents(), trials()],
  define: { __VERSION__: JSON.stringify(version), __COMMIT__: JSON.stringify(commit) },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1000,
    rolldownOptions: { input: ['index.html', 'profile.html'] },
  },
});
