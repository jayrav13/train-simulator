import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { colorOf } from '../src/render/trees';
import { TREE_FIELDS } from '../src/render/world-file';
import { readRegion } from './world';

const c = new THREE.Color();
const light = ({ r, g, b }: THREE.Color) => r + g + b;

describe('the tint of a tree', () => {
  it.each([['blue', 0x141a3c], ['purple', 0x30183a], ['almost black', 0x0f001f], ['black', 0], ['teal', 0x0095a7]])('is that of leaves where the photo is %s', (_, photo) => {
    const { r, g, b } = colorOf(photo, c);
    expect(b).toBeLessThan(g * 0.63);
    expect(r).toBeLessThan(g * 1.3);
    expect(light(c)).toBeGreaterThan(0.3);
  });

  it('stays what it was for green, dry and brown leaves, so that trees differ', () => {
    for (const photo of [0x3c4a33, 0x6b7a4a, 0x8a7a4a, 0x70583a]) {
      const raw = new THREE.Color().setHex(photo, THREE.SRGBColorSpace);
      colorOf(photo, c);
      expect(c.r / c.g).toBeCloseTo((raw.r * 0.95) / (raw.g * 1.12));
      expect(c.b / c.g).toBeCloseTo((raw.b * 0.62) / (raw.g * 1.12));
    }
  });

  it.each(REGIONS)('is never blue or purple in $name', ({ id }) => {
    const odd = new Set<string>();
    for (const { trees } of readRegion(id).squares) {
      for (let i = 4; i < trees.length; i += TREE_FIELDS) {
        colorOf(trees[i], c);
        // Written so that NaN is odd as well
        if (!(c.b < c.g * 0.63 && c.r < c.g * 1.51 && c.r > c.g * 0.49)) odd.add(trees[i].toString(16));
      }
    }
    expect([...odd]).toEqual([]);
  });
});
