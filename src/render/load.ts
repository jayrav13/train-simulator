import published from '../../data/published.json';
import type { LineFile, RouteFile } from '../route-file';
import { readFar, readSquare } from './world-file';

/** The version is there so that browsers never mix files kept from an earlier build with new ones. */
export const addressOf = (region: string, path: string) =>
  `${import.meta.env.BASE_URL}route/${region}/${path}?v=${(published as Record<string, string | undefined>)[region] ?? ''}`;

async function get(region: string, path: string): Promise<Response> {
  const r = await fetch(addressOf(region, path));
  const type = r.headers.get('content-type') ?? '';
  // Vite answers unknown paths with index.html, so a missing file looks like HTML.
  if (!r.ok || type.includes('text/html')) throw new Error(`Missing route data (${region}/${path}). Run: npm run route`);
  return r;
}

/** Small enough to fetch before a region is chosen. */
export const loadRouteFile = (region: string) => get(region, 'route.json').then((r) => r.json() as Promise<RouteFile>);

/** What a region needs all the time. `progress` is told the share downloaded, 0 to 1. */
export async function loadWorld(region: string, file: RouteFile, progress: (share: number) => void) {
  const total = Object.values(file.files).reduce((a, b) => a + b, 0);
  let sum = 0;
  const load = async (name: keyof RouteFile['files']) => {
    // Sizes come from the build, since servers that compress do not say how much is coming.
    const bytes = new Uint8Array(file.files[name]);
    const reader = (await get(region, name)).body!.getReader();
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > bytes.length) { at = Infinity; break; }
      bytes.set(value, at);
      at += value.length;
      progress((sum += value.length) / total);
    }
    if (at !== bytes.length) throw new Error(`Route data does not match (${region}/${name}). Run: npm run route`);
    return bytes;
  };
  const [line, far, photo] = await Promise.all([load('line.json'), load('far.bin'), load('photo/far.webp')]);
  return {
    region, file, line: JSON.parse(new TextDecoder().decode(line)) as LineFile,
    far: readFar(file, far), photo: new Blob([photo], { type: 'image/webp' }),
  };
}
export type WorldData = Awaited<ReturnType<typeof loadWorld>>;

/** What stands in one square of the world. */
export async function loadSquare(region: string, file: RouteFile, [kx, ky, size]: RouteFile['world']['squares'][number]) {
  const bytes = new Uint8Array(await (await get(region, `world/${kx}_${ky}.bin`)).arrayBuffer());
  if (bytes.length !== size) throw new Error(`Route data does not match (${region}, square ${kx}_${ky}). Run: npm run route`);
  return readSquare(file, kx, ky, bytes);
}
