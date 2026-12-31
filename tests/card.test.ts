import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Card } from '../src/render/card';
import { keepOnCard } from '../src/render/free';

/** A thing of so many megabytes, which the graphics card has once it is `sent` */
function thing(megabytes: number) {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(megabytes * 250_000), 3));
  g.boundingSphere = new THREE.Sphere();
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
  keepOnCard(mesh);
  return mesh;
}
const sent = (m: THREE.Mesh) => (m.geometry.getAttribute('position') as THREE.BufferAttribute).onUploadCallback();

it('draws what is out of view once, a little in each frame', () => {
  const world = new THREE.Group();
  const card = new Card();
  const things = [1, 1.5, 1, 5, 1, 1].map(thing);
  const [always, gone, seen] = [thing(1), thing(1), thing(1)];
  always.frustumCulled = false;
  for (const m of [always, gone, seen, ...things]) { world.add(m); card.add(m); }
  gone.removeFromParent();
  sent(seen);
  const frames: number[][] = [];
  for (let i = 0; i < 5; i++) {
    card.next(false);
    frames.push(things.flatMap((m, k) => (m.frustumCulled ? [] : [k])));
    expect([gone.frustumCulled, seen.frustumCulled, always.frustumCulled]).toEqual([true, true, false]);
  }
  expect(frames).toEqual([[0, 1], [2, 3], [4, 5], [], []]);
});

it('hurries while the loading page hides the picture', () => {
  const world = new THREE.Group();
  const card = new Card();
  const things = [4, 4, 4, 4, 4].map(thing);
  for (const m of things) { world.add(m); card.add(m); }
  card.next(true);
  expect(things.map((m) => m.frustumCulled)).toEqual([false, false, false, false, true]);
});
