import * as THREE from 'three';

/** Give back the graphics memory of everything under a node. Shared parts may be freed twice, which is harmless. */
export function free(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    (o.geometry as THREE.BufferGeometry).dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
    for (const m of [o.material, o.customDepthMaterial ?? []].flat() as THREE.Material[]) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
  });
}

function drop(this: THREE.BufferAttribute) {
  this.array = new (this.array.constructor as Float32ArrayConstructor)(0);
}

/** Forget shapes that never change once the graphics card has them, instead of keeping them twice. */
export function keepOnCard(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry as THREE.BufferGeometry;
    // Measured now, because it needs the points.
    if (!g.boundingSphere) g.computeBoundingSphere();
    const own = o instanceof THREE.InstancedMesh ? [o.instanceMatrix] : [];
    if (o instanceof THREE.InstancedMesh && !o.boundingSphere) o.computeBoundingSphere();
    for (const a of [...Object.values(g.attributes), g.index, ...own]) if (a instanceof THREE.BufferAttribute) a.onUpload(drop);
  });
}
