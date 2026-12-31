import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { Ground } from '../src/render/ground';
import { Still } from '../src/render/still';
import { World } from '../src/render/world';
import { readRegion } from './world';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const FRAME = 1000 / 60;

describe('while the trip stands still', () => {
  /** Runs frames one after another, and counts those that are drawn. */
  const setUp = () => {
    const still = new Still();
    const camera = new THREE.PerspectiveCamera(50, 1.5, 0.5, 12_000);
    let now = 5000;
    const run = (frames: number, moving = false, each = () => {}) => {
      let drawn = 0;
      for (let i = 0; i < frames; i++) {
        each();
        if (still.needs(moving, camera, now += FRAME)) drawn++;
      }
      return drawn;
    };
    return { still, camera, run };
  };

  it('draws every frame of a running trip, and hardly any of a paused one', () => {
    const { run } = setUp();
    expect(run(600, true)).toBe(600);
    run(20); // the last ones
    expect(run(600)).toBeLessThanOrEqual(10);
    expect(run(1, true)).toBe(1);
  });

  it('draws at once when told of a change, and a few more', () => {
    const { still, run } = setUp();
    run(40);
    still.wake();
    expect(run(1)).toBe(1);
    expect(run(5)).toBe(5);
    expect(run(30)).toBeLessThan(15);
  });

  it.each<[string, (c: THREE.PerspectiveCamera) => void]>([
    ['moves', (c) => { c.position.x += 0.001; }],
    ['turns', (c) => { c.rotateY(0.0001); }],
    ['zooms', (c) => { c.fov -= 0.01; c.updateProjectionMatrix(); }],
    ['gets another shape', (c) => { c.aspect += 0.01; c.updateProjectionMatrix(); }],
  ])('draws every frame while the camera %s', (_, change) => {
    const { camera, run } = setUp();
    run(40);
    expect(run(100, false, () => { change(camera); })).toBe(100);
  });

  it('follows a camera that moves too slowly to be noticed from one frame to the next', () => {
    const { camera, run } = setUp();
    run(40);
    expect(run(600, false, () => { camera.position.x += 0.00002; })).toBeGreaterThan(300);
  });
});

it('hears of photos that arrive or go, and of scenery that comes or goes', async () => {
  const { id } = REGIONS.find((r) => r.id === 'new-jersey')!;
  const { file, line, squares } = readRegion(id);
  const { nx, ny } = file.terrain.far;
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ close() {} }));
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(new Uint8Array(1))));
  const Made = Ground as unknown as new (d: object, coarse: THREE.Texture, anisotropy: number) => Ground;
  const ground = new Made({ region: id, file, line, far: new Float32Array(nx * ny) }, new THREE.Texture(), 1);
  const world = Object.assign(Object.create(World.prototype) as object, {
    group: new THREE.Group(), detail: new Set(), kinds: new Set(), materials: new Set(), shapes: new Set(), settling: false, special: [], ground,
    sections: { plan() {}, work() {} }, trees: { update() {} }, card: { add() {}, next: () => false }, compile: () => Promise.resolve(), changed: false,
  }) as unknown as World;
  const inner = world as unknown as { part(reach: number, distance: () => number, making: () => ReturnType<Ground['make']>): { make(): Generator; leave(): void } };
  const { x, y } = Object.values(file.tracks)[0];
  const eye = new THREE.Vector3(x[0], 0, -y[0]);
  /** What is told in each of some frames */
  const frames = async (n: number) => {
    let told = 0;
    for (let i = 0; i < n; i++) {
      if (world.update(eye, 0, false)) told++;
      await new Promise((r) => { setTimeout(r); });
    }
    return told;
  };
  expect(await frames(200)).toBeGreaterThan(10);
  expect(await frames(20)).toBe(0);
  const square = squares.find((s) => s.ground.length)!;
  const part = inner.part(1, () => 0, () => ground.make({ ...square, streets: [] }, [0, 0]));
  for (const making = part.make(); !making.next().done;);
  expect(await frames(1)).toBe(1);
  expect(await frames(3)).toBe(0);
  part.leave();
  expect(await frames(1)).toBe(1);
  expect(await frames(3)).toBe(0);
  // Away from here, its photos go.
  eye.x += 20_000;
  expect(await frames(1)).toBe(1);
});
