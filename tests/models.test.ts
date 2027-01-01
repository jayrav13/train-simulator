import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { givePictures } from '../src/render/models';
import { ACS64, AMFLEET } from '../src/sim/config';

interface Node { name: string; mesh?: number; children?: number[]; translation?: number[]; extras?: { radius?: number } }
interface Gltf {
  nodes: Node[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min: number[]; max: number[] }[];
}

function read(name: string): Gltf {
  const b = readFileSync(`public/models/${name}.glb`);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Gltf;
}

afterEach(() => { vi.unstubAllGlobals(); });

it('lets go of the pictures of the train only once every texture that shares them is on the graphics card', () => {
  class Bitmap { open = true; close() { this.open = false; } }
  vi.stubGlobal('ImageBitmap', Bitmap);
  const [paint, rough] = [new Bitmap(), new Bitmap()];
  const of = (b: unknown) => new THREE.Texture(b as ImageBitmap);
  const first = new THREE.MeshStandardMaterial({ map: of(paint), roughnessMap: of(rough) });
  const second = new THREE.MeshStandardMaterial({ map: first.map!.clone(), emissiveMap: of({ width: 1 }) }); // as in older browsers
  const truck = new THREE.Group().add(new THREE.Mesh(new THREE.BufferGeometry(), second));
  const sent: THREE.Texture[] = [];
  givePictures([new THREE.Mesh(new THREE.BufferGeometry(), [first, second]), truck], (t) => {
    expect([paint.open, rough.open]).toEqual([true, true]);
    sent.push(t);
  });
  expect(new Set(sent)).toEqual(new Set([first.map, first.roughnessMap, second.map, second.emissiveMap]));
  expect(sent.length).toBe(4);
  expect([paint.open, rough.open]).toEqual([false, false]);
});

describe.each([['acs64', ACS64], ['amfleet', AMFLEET]] as const)('%s model', (name, spec) => {
  const gltf = read(name);
  const node = (n: string) => gltf.nodes.find((x) => x.name === n)!;

  it('has the length of the simulated vehicle', () => {
    const boxes = gltf.meshes[node('body').mesh!].primitives.map((p) => gltf.accessors[p.attributes.POSITION]);
    const length = Math.max(...boxes.map((a) => a.max[2])) - Math.min(...boxes.map((a) => a.min[2]));
    expect(Math.abs(length - spec.length)).toBeLessThan(0.25);
  });

  it('has its front truck ahead and wheels resting on the rail', () => {
    expect(node('truck0').translation![2]).toBeGreaterThan(4);
    expect(node('truck1').translation![2]).toBeLessThan(-4);
    for (let i = 0; i < 4; i++) {
      const axle = node(`axle${i}`);
      expect(node(`truck${i >> 1}`).children).toContain(gltf.nodes.indexOf(axle));
      expect(axle.translation![1]).toBeCloseTo(axle.extras!.radius!, 3);
    }
    expect(node('axle0').translation![2]).toBeGreaterThan(node('axle1').translation![2]);
  });
});
