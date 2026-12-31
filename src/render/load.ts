import { bytesOf, Early, jsonOf, learn, listed } from '../files';
import type { LineFile, RouteFile } from '../route-file';
import { readFar, readSquare } from './world-file';

const folder = (region: string) => `route/${region}`;
export const squareAt = (region: string, kx: number, ky: number) => `${folder(region)}/world/${kx}_${ky}.bin`;
export const photoAt = (region: string, key: string) => `${folder(region)}/photo/${key}.webp`;

/** Small enough to fetch before a region is chosen. With it comes the list of what the region's other files hold. */
export async function loadRouteFile(region: string): Promise<RouteFile> {
  const list = `${folder(region)}/files.json`;
  const [file] = await Promise.all([
    jsonOf<RouteFile>(`${folder(region)}/route.json`),
    listed(list) ? jsonOf<Record<string, string>>(list).then((l) => learn(folder(region), l)) : null,
  ]);
  return file;
}

/** What a region needs all the time. `progress` is told the share downloaded, 0 to 1. Then `next` begins to come, for when the world is made. */
export async function loadWorld(region: string, file: RouteFile, progress: (share: number) => void, next: () => ConstructorParameters<typeof Early>[0]) {
  const total = Object.values(file.files).reduce((a, b) => a + b, 0);
  let sum = 0;
  const load = (name: keyof RouteFile['files']) => bytesOf(`${folder(region)}/${name}`, file.files[name], (n) => progress((sum += n) / total));
  const coming = Promise.all([load('line.json'), load('far.bin'), load('photo/far.webp')]);
  // Worked out while those are on their way, as it takes a moment too.
  const then = next();
  const [line, far, photo] = await coming;
  return {
    region, file, line: JSON.parse(new TextDecoder().decode(line)) as LineFile,
    far: readFar(file, far), photo, early: new Early(then) as Early | undefined,
  };
}
export type WorldData = Omit<Awaited<ReturnType<typeof loadWorld>>, 'photo' | 'early'> & { photo?: Uint8Array<ArrayBuffer>; early?: Early };

/** What stands in one square of the world. */
export async function loadSquare({ region, file, early }: Pick<WorldData, 'region' | 'file' | 'early'>, [kx, ky, size]: RouteFile['world']['squares'][number]) {
  const path = squareAt(region, kx, ky);
  const bytes = await (early?.take(path, size) ?? bytesOf(path, size));
  if (bytes.length !== size) throw new Error(`Route data does not match (${region}, square ${kx}_${ky}). Run: npm run route`);
  return readSquare(file, kx, ky, bytes);
}
