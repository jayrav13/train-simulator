import * as THREE from 'three';

/** Shapes, or parts of shapes, that several things use. They stay when one of those goes. */
const shared = new WeakSet<object>();
export function share<T extends THREE.BufferGeometry | THREE.BufferAttribute>(x: T): T {
  shared.add(x);
  return x;
}

export const isShared = (x: object) => shared.has(x);

const materials = (o: THREE.Mesh) => [o.material, o.customDepthMaterial ?? []].flat() as THREE.Material[];

/** Give back the graphics memory of everything under a node. Shared parts may be freed twice, which is harmless. */
export function free(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    (o.geometry as THREE.BufferGeometry).dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
    materials(o).forEach(freeMaterial);
  });
}

export function freeMaterial(m: THREE.Material) {
  for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
  m.dispose();
}

/** Give back only the shapes that nothing else uses. */
export function freeShapes(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o instanceof THREE.InstancedMesh) o.dispose();
    const g = o.geometry as THREE.BufferGeometry;
    if (shared.has(g)) return;
    // three.js frees every part a shape still has, so take the shared ones out first.
    for (const [name, a] of Object.entries(g.attributes)) if (shared.has(a)) g.deleteAttribute(name);
    if (g.index && shared.has(g.index)) g.setIndex(null);
    g.dispose();
  });
}

function drop(this: THREE.BufferAttribute) {
  this.array = new (this.array.constructor as Float32ArrayConstructor)(0);
}

/** Forget shapes once the graphics card has them, instead of keeping them twice. What changes later must say so with `setUsage(THREE.DynamicDrawUsage)`, and is kept. */
export function keepOnCard(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry as THREE.BufferGeometry;
    // Measured now, because it needs the points.
    if (!g.boundingSphere) g.computeBoundingSphere();
    const own = o instanceof THREE.InstancedMesh ? [o.instanceMatrix] : [];
    if (o instanceof THREE.InstancedMesh && !o.boundingSphere) o.computeBoundingSphere();
    for (const a of [...Object.values(g.attributes), g.index, ...own]) if (a instanceof THREE.BufferAttribute && a.usage !== THREE.DynamicDrawUsage) a.onUpload(drop);
  });
}
