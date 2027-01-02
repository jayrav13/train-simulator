import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { within } from '../src/render/cab/look';
import { Cameras, EYES, level, NEAR, NOSE, OPEN } from '../src/render/cameras';
import type { TrainView } from '../src/render/train-view';
import type { Train } from '../src/sim/train';
import { panel } from './panel';

const WINDOWS = [[900, 600], [1200, 650], [1440, 800], [1920, 950], [2560, 940], [3840, 1080], [5120, 1080]];
const SLOPE = Math.tan(Math.PI / 6);
/** The nose ahead of the middle of the locomotive, m */
const COUPLER = 10.16;
/** The share of the height above the panel of the game */
const free = (width: number, height: number) => 1 - panel(width) / height;

/** Every corner of the locomotive's shapes: to the left, up and ahead of its middle, m */
function corners(): THREE.Vector3[] {
  const file = readFileSync('public/models/acs64.glb');
  const length = file.readUInt32LE(12);
  const { nodes, meshes, accessors, bufferViews, scenes } = JSON.parse(file.subarray(20, 20 + length).toString());
  const data = file.subarray(28 + length);
  const found: THREE.Vector3[] = [];
  const walk = (i: number, above: THREE.Matrix4) => {
    const { translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1], mesh, children = [] } = nodes[i];
    const m = above.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...translation), new THREE.Quaternion(...rotation), new THREE.Vector3(...scale)));
    for (const { attributes } of mesh === undefined ? [] : meshes[mesh].primitives) {
      const { bufferView, byteOffset = 0, count } = accessors[attributes.POSITION];
      const view = bufferViews[bufferView];
      for (let k = 0; k < count; k++) {
        const at = (view.byteOffset ?? 0) + byteOffset + k * (view.byteStride ?? 12);
        found.push(new THREE.Vector3(...[0, 4, 8].map((o) => data.readFloatLE(at + o))).applyMatrix4(m));
      }
    }
    for (const c of children) walk(c, m);
  };
  for (const i of scenes[0].nodes) walk(i, new THREE.Matrix4());
  return found;
}

describe('camera 4, at the front of the train', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** The camera with the nose of the train at 0, ahead being +z and left +x */
  const ahead = (width: number, height: number) => {
    const cameras = new Cameras(new THREE.PerspectiveCamera(50, width / height), { addEventListener: () => {} } as unknown as HTMLElement);
    cameras.mode = 'nose';
    cameras.free = free(width, height);
    cameras.update({ speed: 0 } as Train, { nose: () => ({ position: new THREE.Vector3(), ahead: new THREE.Vector3(0, 0, 30) }) } as unknown as TrainView, 0);
    cameras.camera.updateMatrixWorld();
    return cameras.camera;
  };

  it.each(WINDOWS)('shows track, signals, platform and stop above the panel at %i x %i', (width, height) => {
    const camera = ahead(width, height);
    const seen = (right: number, up: number, far: number) => {
      const { x, y } = new THREE.Vector3(-right, up, far).project(camera);
      return Math.abs(x) < 1 && y < 1 && (1 - y) / 2 < free(width, height);
    };
    for (let far = 8.01; far < 2000; far *= 1.3) for (const rail of [-0.72, 0.72]) expect(seen(rail, 0, far), `rail ${rail} at ${far}`).toBe(true);
    for (let far = 15; far < 1000; far *= 1.2) for (const [right, up] of [[2.8, 3.5], [3.5, 5], [-2.8, 5], [0, 6.5]]) expect(seen(right, up, far), `${right}, ${up} at ${far}`).toBe(true);
    for (let far = 9; far < 60; far += 3) for (const side of [-1.66, 1.66]) expect(seen(side, 1.3, far), `${side} at ${far}`).toBe(true);
  });

  it('looks almost level where there is room, and lower the more the panel takes', () => {
    expect(level(free(1920, 1080), SLOPE)).toBe(-0.01);
    expect(level(free(900, 600), SLOPE)).toBeLessThan(-0.03);
    expect(level(0.5, SLOPE)).toBeLessThan(level(0.7, SLOPE));
  });

  it('draws a platform whole, even in the corner of a wide window', () => {
    for (const [width, height] of WINDOWS) expect(NEAR * Math.hypot(1, SLOPE, (SLOPE * width) / height), `${width} x ${height}`).toBeLessThan(1.66);
    expect(ahead(900, 600).near).toBe(NEAR);
  });

  const train = corners();
  it.each(WINDOWS)('never shows the locomotive, as far as it turns, at %i x %i', (width, height) => {
    expect(Math.max(...train.map((p) => p.z))).toBeGreaterThan(COUPLER - 0.5);
    const wide = (SLOPE * width) / height;
    const tilt = level(free(width, height), SLOPE);
    const camera = new THREE.PerspectiveCamera(60, width / height, 0.01, 100);
    const near: THREE.Vector3[] = train.filter((p) => p.z > 5);
    const wrong: string[] = [];
    // On a curve the locomotive does not point quite along the track.
    for (const skew of [-0.1, 0, 0.1]) {
      const spots = near.map((p) => p.clone().sub(new THREE.Vector3(0, EYES, COUPLER + NOSE)).applyAxisAngle(new THREE.Vector3(0, 1, 0), skew));
      for (const side of [-3, 0, 3]) for (let up = -1; up <= 1; up += 0.25) {
        const [yaw, pitch] = within(side, up, tilt, SLOPE, wide, OPEN);
        if (side) expect(yaw * side, 'turns').toBeGreaterThan(0.5);
        camera.rotation.set(0, 0, 0);
        camera.rotateY(Math.PI + yaw);
        camera.rotateX(tilt + pitch);
        camera.updateMatrixWorld();
        const way = camera.getWorldDirection(new THREE.Vector3());
        const q = new THREE.Vector3();
        if (spots.some((p) => p.dot(way) > 0 && Math.abs(q.copy(p).project(camera).x) < 1 && Math.abs(q.y) < 1)) wrong.push(`turned ${yaw.toFixed(2)}, ${pitch.toFixed(2)}, skew ${skew}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
