import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { keepOnCard } from '../src/render/free';
import { Ground } from '../src/render/ground';
import type { Part } from '../src/render/sections';
import { World } from '../src/render/world';
import { readRegion } from './world';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(REGIONS)('$name: draws every square of land, also once the graphics card has the first', ({ id }) => {
  const { file, line, squares } = readRegion(id);
  // The land out to the horizon does not matter here.
  const far = { ...file.terrain.far, nx: 2, ny: 2 };
  const data = { region: id, file: { ...file, terrain: { ...file.terrain, far } }, line, far: new Float32Array(4) };
  const Made = Ground as unknown as new (d: typeof data, coarse: THREE.Texture, anisotropy: number) => Ground;
  const ground = new Made(data, new THREE.Texture(), 1);
  const bare: string[] = [];
  for (const square of squares.filter((s) => s.ground.length)) {
    let i = 0;
    for (const mesh of ground.make({ ...square, streets: [] }, [0, 0])) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const { key, heights } = square.ground[i++];
      const n = Math.sqrt(heights.length);
      // Only the step at the mouth of a tunnel may be missing. Cut squares have pieces instead.
      if (mesh.geometry.getIndex()!.count < 0.95 * (n - 1) ** 2 * 6) bare.push(key);
      // A cut chunk shares nothing with the others, so all of it must be there.
      if (square.cuts?.some(([x, y]) => `${x}_${y}` === key)) {
        const { position, normal, uv } = mesh.geometry.attributes;
        expect([normal.array.length, uv.array.length]).toEqual([position.count * 3, position.count * 2]);
      }
      keepOnCard(mesh);
      for (const a of [...Object.values(mesh.geometry.attributes), mesh.geometry.getIndex()!]) (a as THREE.BufferAttribute).onUploadCallback();
    }
  }
  expect(bare).toEqual([]);
}, 30_000);

it.each(REGIONS)('$name: the land out to the horizon has no holes, whatever has come and gone', ({ id }) => {
  const { file, line, squares } = readRegion(id);
  const { nx, ny } = file.terrain.far;
  const data = { region: id, file, line, far: new Float32Array(nx * ny) };
  const Made = Ground as unknown as new (d: typeof data, coarse: THREE.Texture, anisotropy: number) => Ground;
  const ground = new Made(data, new THREE.Texture(), 1);
  const [still, gaps] = [ground.far, ground.far.children[0] as THREE.Mesh].map((m) => m.geometry.getIndex()!.array);
  /** Every triangle that is drawn, by its first corner and which half of its square it is, as many times as it is drawn */
  const drawn = () => {
    const seen = new Uint8Array(nx * ny * 2);
    for (const list of [still, gaps]) for (let i = 0; i < list.length; i += 3) if (list[i] !== list[i + 1]) seen[list[i] * 2 + (list[i + 2] === list[i] + nx ? 0 : 1)]++;
    return seen.reduce((n, k) => { if (k > 1) throw new Error('drawn twice'); return n + k; }, 0);
  };
  const all = (nx - 1) * (ny - 1) * 2;
  expect(still.length + gaps.length).toBe(all * 3);
  // The list that is sent again with each change is the small one.
  expect(gaps.length).toBeLessThan(still.length / 4);
  expect(drawn()).toBe(all);
  const some = squares.filter((s) => s.ground.length).slice(0, 40);
  for (const square of some) {
    const making = ground.make({ ...square, streets: [] }, [0, 0]);
    const scene = new THREE.Group();
    for (const mesh of making) if (mesh) scene.add(mesh);
  }
  expect(drawn()).toBeLessThan(all);
  for (const square of some) ground.leave(square);
  expect(drawn()).toBe(all);
}, 30_000);

it('takes the coarse land away in the very step in which a chunk is in the scene, however long that waits for its programs', async () => {
  const { file, line, squares } = readRegion('new-jersey');
  const { nx, ny } = file.terrain.far;
  const data = { region: 'new-jersey', file, line, far: new Float32Array(nx * ny) };
  const Made = Ground as unknown as new (d: typeof data, coarse: THREE.Texture, anisotropy: number) => Ground;
  const ground = new Made(data, new THREE.Texture(), 1);
  const index = (ground.far.children[0] as THREE.Mesh).geometry.getIndex()!.array;
  const { stopgaps } = ground as unknown as { stopgaps: Map<string, { at: number; index: number[] }> };
  const square = squares.find((s) => s.ground.filter(({ key }) => stopgaps.has(key)).length > 1)!;
  const stopgap = square.ground.flatMap(({ key }) => stopgaps.get(key) ?? []);
  /** The chunks where the coarse land is drawn */
  const coarse = () => stopgap.filter((s) => s.index.some((v, i) => index[s.at + i] === v && v > 0)).length;

  // A world with nothing but this square of land, and a graphics card that takes its time
  const ready: (() => void)[] = [];
  const world = Object.assign(Object.create(World.prototype) as object, {
    group: new THREE.Group(), detail: new Set(), kinds: new Set(), materials: new Set(), shapes: new Set(), settling: false,
    card: { add: () => {} }, compile: () => new Promise<void>((done) => { ready.push(done); }),
  }) as unknown as { group: THREE.Group; part(reach: number, distance: () => number, making: () => ReturnType<Ground['make']>): Part };
  const part = world.part(1, () => 0, () => ground.make({ ...square, streets: [] }, [0, 0]));
  const chunks = () => world.group.children[0]?.children.length ?? 0;
  const whole = () => { expect(coarse() + chunks()).toBe(stopgap.length); };
  expect(stopgap.length).toBe(square.ground.length);
  whole();

  let steps = 0;
  const making = part.make();
  for (; !making.next().done; steps++) {
    whole();
    // The first is ready after a while, the others only when patience ends.
    if (steps === 5) { ready[0](); await Promise.resolve(); }
  }
  expect(steps).toBeGreaterThan(30);
  expect([chunks(), coarse()]).toEqual([stopgap.length, 0]);
  part.leave();
  ground.leave(square);
  whole();

  // Gone again while the first one waits
  (world as unknown as { kinds: Set<string> }).kinds.clear();
  part.make().next();
  whole();
  part.leave();
  ground.leave(square);
  whole();
  expect(coarse()).toBe(stopgap.length);
});

it('has the pictures of streets on the graphics card before they can be seen, and only those near', () => {
  const { file, line, squares } = readRegion('new-jersey');
  const { nx, ny } = file.terrain.far;
  const data = { region: 'new-jersey', file, line, far: new Float32Array(nx * ny) };
  const sent = new Set<THREE.Texture>();
  const Made = Ground as unknown as new (d: typeof data, coarse: THREE.Texture, anisotropy: number, send: (t: THREE.Texture) => void) => Ground;
  const ground = new Made(data, new THREE.Texture(), 1, (t) => { sent.add(t); });
  type Chunk = { key: string; centre: THREE.Vector3; painted: THREE.Texture | null; streets: { value: THREE.Texture } };
  const inner = ground as unknown as { chunks: Chunk[]; none: THREE.Texture; busy: number };
  inner.busy = 99; // no photos here
  // As if every chunk had streets, all along the line
  for (const c of inner.chunks) c.painted = new THREE.Texture();
  const half = file.terrain.chunk / 2;
  const away = (c: Chunk, eye: THREE.Vector3) => Math.hypot(...[c.centre.x - eye.x, c.centre.z - eye.z].map((d) => Math.max(Math.abs(d) - half, 0)));
  const { x, y } = Object.values(file.tracks)[0];
  const [a, b] = [0, Math.floor(x.length / 4)].map((i) => new THREE.Vector3(x[i], 0, -y[i]));
  const eye = a.clone();
  // The loading page waits until all of them are there.
  let frames = 0;
  do ground.update(eye); while (++frames < 100 && inner.chunks.some((c) => c.painted && away(c, eye) < 800));
  expect(frames).toBeLessThan(40);
  const step = b.clone().sub(a).setLength(125 * 0.44704 * 2 / 60);
  for (let n = Math.floor(a.distanceTo(b) / step.length()); n > 0; n--) {
    eye.add(step);
    ground.update(eye);
    for (const c of inner.chunks) if (away(c, eye) < 600 && c.painted) throw new Error(`${c.key} would pop in`);
  }
  const there = inner.chunks.filter((c) => c.streets.value !== inner.none);
  expect(there.length).toBeGreaterThan(10);
  expect(there.length).toBe(sent.size);
  expect(there.every((c) => sent.has(c.streets.value) && !c.painted)).toBe(true);
  expect(inner.chunks.filter((c) => c.painted).length).toBeGreaterThan(there.length);

  // What goes before the camera was near leaves nothing behind.
  const square = squares.find((s) => s.ground.some(({ key }) => inner.chunks.find((c) => c.key === key)?.painted))!;
  ground.leave(square);
  for (const { key } of square.ground) expect(inner.chunks.find((c) => c.key === key)).toMatchObject({ painted: null, streets: { value: inner.none } });
});

it('lets go of each photo only once the graphics card has it, and never asks for it to be sent again', async () => {
  const { file, line } = readRegion('new-jersey');
  const { nx, ny } = file.terrain.far;
  class Bitmap { open = true; close() { this.open = false; } }
  vi.stubGlobal('createImageBitmap', () => Promise.resolve(new Bitmap()));
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(new Uint8Array(1))));
  /** What three.js goes by: a picture is sent again if its source has a newer version than the one on the card. */
  const sent = new Map<THREE.Texture['source'], number>();
  const renderer = {
    capabilities: { getMaxAnisotropy: () => 1 },
    initTexture: ({ source }: THREE.Texture) => {
      expect(sent.has(source)).toBe(false);
      expect((source.data as Bitmap).open).toBe(true);
      sent.set(source, source.version);
    },
  } as unknown as THREE.WebGLRenderer;
  let arrive: (photo: Uint8Array<ArrayBuffer>) => void = () => {};
  const photo = new Promise<Uint8Array<ArrayBuffer>>((r) => { arrive = r; });
  // The land is there before its coarse photo, and that reaches the card before anything is drawn.
  const ground = Ground.create({ region: 'new-jersey', file, line, far: new Float32Array(nx * ny), photo }, renderer);
  expect([ground.materials.length > 0, sent.size]).toEqual([true, 0]);
  arrive(new Uint8Array(1));
  await ground.whole;
  expect(sent.size).toBe(1);
  const { x, y } = Object.values(file.tracks)[0];
  for (let i = 0; i < x.length / 8; i += 40) {
    ground.update(new THREE.Vector3(x[i], 0, -y[i]));
    await new Promise((r) => { setTimeout(r); });
  }
  expect(sent.size).toBeGreaterThan(20);
  const worn = ground.materials.map((m) => m.map!.source);
  expect(new Set(worn).size).toBeGreaterThan(5);
  for (const source of [...worn, (ground.far.material as THREE.MeshStandardMaterial).map!.source]) expect(sent.get(source)).toBe(source.version);
  for (const source of sent.keys()) expect((source.data as Bitmap).open).toBe(false);
  ground.dispose();
});
