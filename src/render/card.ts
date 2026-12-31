import * as THREE from 'three';

/** At most about this much goes to the graphics card in one frame, in bytes: while driving, and while the loading page hides the picture */
const [DRIVING, HIDDEN] = [2e6, 16e6];

/** What drawing this for the first time copies to the card, bytes. Shapes that are there already have been forgotten here (`keepOnCard`). */
function weight(mesh: THREE.Mesh) {
  const { attributes, index } = mesh.geometry as THREE.BufferGeometry;
  const own = mesh instanceof THREE.InstancedMesh ? [mesh.instanceMatrix] : [];
  let sum = 0;
  for (const a of [...Object.values(attributes), index, ...own]) if (a instanceof THREE.BufferAttribute && a.usage !== THREE.DynamicDrawUsage) sum += a.array.byteLength;
  return sum;
}

/**
 * Puts new shapes on the graphics card a few at a time. Three.js does so when a thing is first in view, so a first
 * look around would copy everything behind the camera in one frame. Here it is drawn once although it is out of view,
 * which costs next to nothing and shows nothing.
 */
export class Card {
  private waiting: THREE.Mesh[] = [];
  private drawn: THREE.Mesh[] = [];

  add(root: THREE.Object3D) {
    // What is always drawn needs no help, and what is hidden for now is small.
    root.traverseVisible((o) => { if (o instanceof THREE.Mesh && o.frustumCulled) this.waiting.push(o); });
  }

  /** Choose what goes with the next picture. Says whether anything does. */
  next(hidden: boolean): boolean {
    for (const m of this.drawn) m.frustumCulled = true;
    this.drawn = [];
    let sum = 0;
    let taken = 0;
    for (; taken < this.waiting.length && sum < (hidden ? HIDDEN : DRIVING); taken++) {
      const m = this.waiting[taken];
      const bytes = weight(m);
      // Taken away again in the meantime, or seen already
      if (!m.parent || !bytes) continue;
      sum += bytes;
      m.frustumCulled = false;
      this.drawn.push(m);
    }
    this.waiting.splice(0, taken);
    return this.drawn.length > 0;
  }
}
