import { readFileSync } from 'node:fs';
import { readRoute } from '../src/render/world-file';

/** Where the files of a region are: as built, or from a trial build (tools/route/trial.py) for those that TRIAL names, as `npm run route:try` does */
export const folderOf = (region: string) => ((process.env.TRIAL ?? '').split(',').includes(region) ? `.cache/trial/${region}` : `public/route/${region}`);

/** What is known about a region's line, as built */
export const routeFile = (region: string) => readRoute(readFileSync(`${folderOf(region)}/route.bin`));
