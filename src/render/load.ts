import { bytesOf, Early, jsonOf, learn, listed, type Bytes } from '../files';
import type { LineFile, RouteFile } from '../route-file';
import { readFar, readRoute, readSquare } from './world-file';

const folder = (region: string) => `route/${region}`;
export const squareAt = (region: string, kx: number, ky: number) => `${folder(region)}/world/${kx}_${ky}.bin`;
export const photoAt = (region: string, key: string) => `${folder(region)}/photo/${key}.webp`;

/** Small enough to fetch before a region is chosen. With it comes the list of what the region's other files hold. */
export async function loadRouteFile(region: string): Promise<RouteFile> {
  const list = `${folder(region)}/files.json`;
  const [file] = await Promise.all([
    bytesOf(`${folder(region)}/route.bin`).then(readRoute),
    listed(list) ? jsonOf<Record<string, string>>(list).then((l) => learn(folder(region), l)) : null,
  ]);
  return file;
}

/** What a region needs all the time, on its way: it can begin while the player is still choosing. */
export class Base {
  readonly line: Promise<Bytes>;
  readonly far: Promise<Bytes>;
  readonly photo: Promise<Bytes>;
  readonly all: Promise<unknown>;
  private sum = 0;
  private readonly total: number;
  private tell: (share: number) => void = () => {};
  private readonly ending = new AbortController();

  constructor(readonly region: string, file: RouteFile) {
    this.total = Object.values(file.files).reduce((a, b) => a + b, 0);
    const load = (name: keyof RouteFile['files']) => bytesOf(`${folder(region)}/${name}`, file.files[name], (n) => { this.sum += n; this.tell(this.sum / this.total); }, this.ending.signal);
    [this.line, this.far, this.photo] = [load('line.json'), load('far.bin'), load('photo/far.webp')];
    this.all = Promise.all([this.line, this.far, this.photo]);
  }

  /** `progress` is told the share downloaded from now on, 0 to 1. */
  watch(progress: (share: number) => void) { this.tell = progress; }

  /** Nobody wants it any more, nor to hear how far it is. */
  stop() {
    this.tell = () => {};
    this.ending.abort();
  }
}

/** What the world is made from. The photo of the far land is by far the largest file and may still be on its way; once it is here, `next` begins to come. */
export async function loadWorld(file: RouteFile, base: Base, progress: (share: number) => void, next: () => ConstructorParameters<typeof Early>[0]) {
  const { region, photo } = base;
  base.watch(progress);
  // Whoever waits for the photo hears of an error, but that may be later.
  photo.catch(() => {});
  // Worked out while those are on their way, as it takes a moment too.
  const early = new Early(next(), base.all);
  const [line, far] = await Promise.all([base.line, base.far]);
  return { region, file, line: JSON.parse(new TextDecoder().decode(line)) as LineFile, far: readFar(file, far), photo, early: early as Early | undefined };
}
export type WorldData = Omit<Awaited<ReturnType<typeof loadWorld>>, 'photo' | 'early'> & { photo?: Promise<Bytes>; early?: Early };

/** What stands in one square of the world. */
export async function loadSquare({ region, file, early }: Pick<WorldData, 'region' | 'file' | 'early'>, [kx, ky, size]: RouteFile['world']['squares'][number]) {
  const path = squareAt(region, kx, ky);
  const bytes = await (early?.take(path, size) ?? bytesOf(path, size));
  if (bytes.length !== size) throw new Error(`Route data does not match (${region}, square ${kx}_${ky}). Run: npm run route`);
  return readSquare(file, kx, ky, bytes);
}
