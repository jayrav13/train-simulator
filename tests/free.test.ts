import * as THREE from 'three';
import { expect, it } from 'vitest';
import { keepOnCard } from '../src/render/free';

it('forgets shapes once the graphics card has them, but not those that change later', () => {
  const made = () => new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
  const [still, moving] = [made(), made()];
  moving.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (const m of [still, moving]) {
    keepOnCard(m);
    m.instanceMatrix.onUploadCallback();
  }
  expect(still.instanceMatrix.array.length).toBe(0);
  // Drawing stops for good if a shape is changed after it was forgotten, like the clocks of Secaucus once did.
  expect(moving.instanceMatrix.array.length).toBe(32);
});
