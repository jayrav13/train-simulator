import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Ground } from '../src/render/ground';
import { firstFiles } from '../src/render/world';
import { readRegion } from './world';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('asks again for photos that did not arrive: later each time, not for ever, and at once when the browser is online again', async () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  const listeners = new Set<() => void>();
  vi.stubGlobal('addEventListener', (type: string, f: () => void) => { if (type === 'online') listeners.add(f); });
  vi.stubGlobal('removeEventListener', (_: string, f: () => void) => { listeners.delete(f); });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let works = false;
  const asked = new Map<string, number[]>();
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ close() {} }));
  vi.stubGlobal('fetch', (url: string) => {
    asked.set(url, [...(asked.get(url) ?? []), performance.now() / 1000]);
    return works ? Promise.resolve(new Response(new Uint8Array(1))) : Promise.reject(new TypeError('Failed to fetch'));
  });
  const { file, line } = readRegion('new-jersey');
  const { nx, ny } = file.terrain.far;
  const Made = Ground as unknown as new (d: object, coarse: THREE.Texture, anisotropy: number) => Ground;
  const ground = new Made({ region: 'new-jersey', file, line, far: new Float32Array(nx * ny) }, new THREE.Texture({ close() {} } as ImageBitmap), 1);
  const { x, y } = Object.values(file.tracks)[0];
  const eye = new THREE.Vector3(x[0], 0, -y[0]);
  /** Four frames a second */
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds * 4; i++) {
      ground.update(eye);
      await new Promise((r) => { setImmediate(r); });
      vi.advanceTimersByTime(250);
    }
  };
  await pass(30);
  // The trip goes on without them.
  expect(ground.sharp).toBe(true);
  await pass(600);
  const photos = [...asked].filter(([url]) => !url.includes('.small.'));
  expect(photos.length).toBeGreaterThan(3);
  expect(asked.size).toBeGreaterThan(photos.length);
  for (const times of asked.values()) {
    const pauses = times.slice(1).map((t, i) => t - times[i]);
    expect(pauses.length).toBe(5);
    pauses.forEach((p, i) => { expect(p).toBeGreaterThanOrEqual([3, 10, 30, 90, 270][i]); });
  }
  const before = asked.size;
  await pass(300);
  expect([...asked.values()].every((t) => t.length === 6)).toBe(true);

  works = true;
  await pass(5);
  expect([...asked.values()].every((t) => t.length === 6)).toBe(true);
  for (const f of listeners) f();
  await pass(before);
  expect([...asked.values()].every((t) => t.length === 7)).toBe(true);
  type Chunk = { centre: THREE.Vector3; photo: THREE.Texture | null; material: THREE.MeshStandardMaterial };
  const near = (ground as unknown as { chunks: Chunk[] }).chunks.filter((c) => Math.hypot(c.centre.x - eye.x, c.centre.z - eye.z) < 1300);
  expect(near.length).toBe(photos.length);
  for (const c of near) expect(c.photo && c.material.map === c.photo).toBe(true);

  ground.dispose();
  expect(listeners.size).toBe(0);
});

it('asks for a lost photo again when the camera comes back', async () => {
  vi.useFakeTimers({ toFake: ['performance'] }); // no time goes by
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string) => { asked.push(url); return Promise.reject(new TypeError('Failed to fetch')); });
  const { file, line } = readRegion('new-jersey');
  const { nx, ny } = file.terrain.far;
  const Made = Ground as unknown as new (d: object, coarse: THREE.Texture, anisotropy: number) => Ground;
  const ground = new Made({ region: 'new-jersey', file, line, far: new Float32Array(nx * ny) }, new THREE.Texture(), 1);
  const { x, y } = Object.values(file.tracks)[0];
  const at = async (off: number) => {
    asked.length = 0;
    for (let i = 0; i < 80; i++) {
      ground.update(new THREE.Vector3(x[0] + off, 0, -y[0]));
      await new Promise((r) => { setImmediate(r); });
    }
    return new Set(asked);
  };
  const first = await at(0);
  expect((await at(0)).size).toBe(0);
  await at(1e6);
  expect(await at(0)).toEqual(first);
});

it('fetches early just what the first picture waits for, nearest first', async () => {
  const { file, line } = readRegion('new-jersey');
  const { x, y } = Object.values(file.tracks)[0];
  const at = Math.round(x.length / 3);
  const eye = new THREE.Vector3(x[at], 0, -y[at]);
  const [squares, photos] = firstFiles('new-jersey', file, eye).map((g) => g.paths);
  expect(squares.length).toBeGreaterThan(10);
  const { square: size } = file.world;
  expect(squares[0]).toBe(`route/new-jersey/world/${Math.floor(x[at] / size)}_${Math.floor(y[at] / size)}.bin`);

  const asked: string[] = [];
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ close() {} }));
  vi.stubGlobal('fetch', (url: string) => { asked.push(url.slice(1)); return Promise.resolve(new Response(new Uint8Array(1))); });
  const { nx, ny } = file.terrain.far;
  const Made = Ground as unknown as new (d: object, coarse: THREE.Texture, anisotropy: number) => Ground;
  const ground = new Made({ region: 'new-jersey', file, line, far: new Float32Array(nx * ny) }, new THREE.Texture(), 1);
  // While the world is made, small photos further away wait.
  for (let i = 0; i < 100; i++) {
    ground.update(eye, true);
    await new Promise((r) => { setImmediate(r); });
  }
  expect(asked).toEqual(photos);
  ground.update(eye);
  expect(asked.at(-1)).toContain('.small.');
});
