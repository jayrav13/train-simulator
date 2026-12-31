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
