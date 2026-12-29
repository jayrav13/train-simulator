import type { RouteFile, SceneryFile } from '../route-file';

async function get(path: string): Promise<Response> {
  const r = await fetch(`/route/${path}`);
  const type = r.headers.get('content-type') ?? '';
  // Vite answers unknown paths with index.html, so a missing file looks like HTML.
  if (!r.ok || type.includes('text/html')) throw new Error(`Missing route data (${path}). Run: npm run route`);
  return r;
}

export const loadRouteFile = () => get('route.json').then((r) => r.json() as Promise<RouteFile>);

export async function loadWorld() {
  const [file, scenery, near, far, trees] = await Promise.all([
    loadRouteFile(),
    get('scenery.json').then((r) => r.json() as Promise<SceneryFile>),
    get('terrain.bin').then((r) => r.arrayBuffer()),
    get('far.bin').then((r) => r.arrayBuffer()),
    get('trees.bin').then((r) => r.arrayBuffer()),
  ]);
  return { file, scenery, near: new Float32Array(near), far: new Float32Array(far), trees: new Float32Array(trees) };
}
export type WorldData = Awaited<ReturnType<typeof loadWorld>>;
