import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

const TYPES: Record<string, string> = { json: 'application/json', webp: 'image/webp' };

/**
 * `TRIAL=bay-area npx vite` shows the trial build of a region (tools/route/trial.py) in the game, instead of what is in
 * public/route. Only on a development server: what is published always comes from a full build.
 */
export function trials(): Plugin {
  const named = (process.env.TRIAL ?? '').split(',').filter(Boolean);
  return {
    name: 'trials',
    apply: 'serve',
    configureServer(server) {
      for (const region of named) {
        const folder = resolve('.cache/trial', region);
        if (!existsSync(join(folder, 'route.bin'))) throw new Error(`There is no trial of ${region}. Run: npm run route -- ${region} --near <place>`);
        server.middlewares.use(`/route/${region}/`, (request, response, next) => {
          const file = resolve(folder, `.${new URL(request.url ?? '/', 'http://localhost').pathname}`);
          if (!file.startsWith(folder + sep)) return next();
          // A new trial may take the folder away at any moment. Never the file of the full build instead: the two do not go together.
          readFile(file).then((bytes) => {
            response.setHeader('Content-Type', TYPES[file.split('.').pop()!] ?? 'application/octet-stream');
            response.setHeader('Cache-Control', 'no-store');
            response.end(bytes);
          }, () => {
            response.statusCode = 404;
            response.end();
          });
        });
      }
    },
  };
}
