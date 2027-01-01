import { readFileSync } from 'node:fs';
import { readRoute } from '../src/render/world-file';

/** What is known about a region's line, as built */
export const routeFile = (region: string) => readRoute(readFileSync(`public/route/${region}/route.bin`));
