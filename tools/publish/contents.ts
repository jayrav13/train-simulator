/**
 * Works out what the published files hold, for the addresses that the page asks for them by (src/files.ts). Always from
 * the files themselves, at build time. The page itself knows only what it asks for first; the rest is in one list for
 * each region, `files.json`, which is fetched with its `route.json`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

/** Twelve characters. They only have to differ between the versions of one file. */
export const contentOf = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex').slice(0, 12);

/** The content of every file in a folder, by its path there */
export function contentsOf(folder: string): Record<string, string> {
  if (!existsSync(folder)) return {};
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.startsWith('.')).map((f) => join(f.parentPath, f.name)).sort();
  return Object.fromEntries(files.map((f) => [relative(folder, f).replaceAll('\\', '/'), contentOf(readFileSync(f))]));
}

/** What the page is built with, and the list of each region as a file */
export function survey(root: string) {
  const page: Record<string, string> = {};
  const lists: Record<string, string> = {};
  for (const [path, content] of Object.entries(contentsOf(join(root, 'models')))) page[`models/${path}`] = content;
  const routes = join(root, 'route');
  for (const { name } of existsSync(routes) ? readdirSync(routes, { withFileTypes: true }).filter((d) => d.isDirectory()) : []) {
    const { 'route.json': route, ...others } = contentsOf(join(routes, name));
    if (!route) throw new Error(`${name} has no route.json. Run: npm run route:download`);
    const list = `route/${name}/files.json`;
    lists[list] = JSON.stringify(others);
    page[`route/${name}/route.json`] = route;
    page[list] = contentOf(lists[list]);
  }
  return { page, lists };
}

export function contents(): Plugin {
  let lists: Record<string, string> = {};
  return {
    name: 'contents',
    config(_, { command }) {
      // A development server has files that change while it runs, and so do tests.
      if (command !== 'build') return { define: { __CONTENTS__: 'null' } };
      const all = survey('public');
      lists = all.lists;
      return { define: { __CONTENTS__: JSON.stringify(all.page) } };
    },
    generateBundle() { for (const [fileName, source] of Object.entries(lists)) this.emitFile({ type: 'asset', fileName, source }); },
  };
}
