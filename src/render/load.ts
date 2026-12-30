import type { RouteFile, SceneryFile } from '../route-file';

async function get(region: string, path: string): Promise<Response> {
  const r = await fetch(`${import.meta.env.BASE_URL}route/${region}/${path}`);
  const type = r.headers.get('content-type') ?? '';
  // Vite answers unknown paths with index.html, so a missing file looks like HTML.
  if (!r.ok || type.includes('text/html')) throw new Error(`Missing route data (${region}/${path}). Run: npm run route`);
  return r;
}

/** Small enough to fetch before a region is chosen. */
export const loadRouteFile = (region: string) => get(region, 'route.json').then((r) => r.json() as Promise<RouteFile>);

/** The large files of one region. `progress` is told the share downloaded, 0 to 1. */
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
  const [scenery, near, far, trees, photo] = await Promise.all([
    load('scenery.json'), load('terrain.bin'), load('far.bin'), load('trees.bin'), load('photo/far.jpg'),
  ]);
  return {
    region, file, scenery: JSON.parse(new TextDecoder().decode(scenery)) as SceneryFile,
    near: new Float32Array(near.buffer), far: new Float32Array(far.buffer), trees: new Float32Array(trees.buffer),
    photo: new Blob([photo], { type: 'image/jpeg' }),
  };
}
export type WorldData = Awaited<ReturnType<typeof loadWorld>>;
