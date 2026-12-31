import * as THREE from 'three';
import { expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { keepOnCard } from '../src/render/free';
import { Ground } from '../src/render/ground';
import { readRegion } from './world';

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
    while (!making.next().done);
  }
  expect(drawn()).toBeLessThan(all);
  for (const square of some) ground.leave(square);
  expect(drawn()).toBe(all);
}, 30_000);
