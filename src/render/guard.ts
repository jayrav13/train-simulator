import * as THREE from 'three';

/** At most this many objects are left out in one frame, and in all before it gives up. */
const [AT_ONCE, IN_ALL] = [20, 200];
/** Once it has given up, it only tries every so many frames, without searching, as each failure costs three.js some memory. */
const REST = 60;

/** What to tell about something that cannot be drawn: `object` is null if no object is to blame. */
export type Fault = { error: unknown; object: THREE.Object3D | null; text: string };

/** The object in a line: its names from the outside in, what it is made of, and where it stands on the route. */
function describe(object: THREE.Object3D) {
  const names: string[] = [];
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (o.name) names.unshift(o.name);
  const { geometry, material } = object as THREE.Mesh;
  const materials = [material ?? []].flat().map((m) => m.name || m.type);
  const at = new THREE.Vector3().setFromMatrixPosition(object.matrixWorld);
  if (geometry?.boundingSphere) at.copy(geometry.boundingSphere.center).applyMatrix4(object.matrixWorld);
  return [names.join(' / '), object.type, ...materials, `at x ${at.x.toFixed()}, y ${(-at.z).toFixed()}, z ${at.y.toFixed()}`].filter(Boolean).join(', ');
}

/** The object that has these layers. */
function owner(scene: THREE.Scene, layers: THREE.Layers) {
  let found = null as THREE.Object3D | null;
  scene.traverse((o) => { if (o.layers === layers) found = o; });
  return found;
}

/**
 * Keeps one object that cannot be drawn from stopping the whole picture. Three.js stops at the first
 * error, on every frame again. Then this finds the object, leaves it out by taking it off all layers,
 * which nothing else here uses, and draws again. What hangs below it is still drawn.
 */
export class Guard {
  /** Left out since the picture stopped. They are told once it is back, and put back if it does not come back. */
  private away: { object: THREE.Object3D; mask: number; error: unknown }[] = [];
  private resting = 0;
  private givenUp = false;
  private readonly told = new Set<string>();

  /** `tell` hears of each object left out, and once of each error for which there is none. */
  constructor(private readonly tell: (fault: Fault) => void) {}

  /** Draw with `draw`, and say whether that worked in the end. A frame without errors costs nothing more. */
  run(scene: THREE.Scene, draw: () => void): boolean {
    if (this.resting > 0 && --this.resting > 0) return false;
    try {
      draw();
    } catch (error) {
      if (!this.givenUp) return this.search(scene, draw, error);
      this.resting = REST;
      return false;
    }
    this.givenUp = false;
    if (this.away.length) this.back();
    return true;
  }

  private search(scene: THREE.Scene, draw: () => void, error: unknown): boolean {
    // If it fails without any object too, none of them is to blame.
    if (this.watch(draw, true).failed) return this.giveUp(error);
    for (let n = 0; ; n++) {
      const { failed, last } = this.watch(draw);
      if (!failed) {
        if (this.away.length) this.back();
        else this.once(error, 'It went by itself');
        return true;
      }
      error = failed.error;
      const object = last && owner(scene, last);
      // The last one looked at is left out already: what fails comes after all of them, such as the lights.
      if (!object || object === scene || object.layers.mask === 0 || this.away.length >= IN_ALL) return this.giveUp(error);
      if (n === AT_ONCE) return false; // Go on in the next frame.
      this.away.push({ object, mask: object.layers.mask, error });
      object.layers.disableAll();
    }
  }

  private back() {
    for (const { object, error } of this.away) this.tell({ error, object, text: `drawing failed: ${String(error)}. Left out: ${describe(object)}` });
    this.away = [];
  }

  private giveUp(error: unknown) {
    for (const { object, mask } of this.away) object.layers.mask = mask;
    this.away = [];
    this.givenUp = true;
    this.resting = REST;
    this.once(error, 'Nothing found to leave out, so the picture stands still');
    return false;
  }

  private once(error: unknown, end: string) {
    const text = `drawing failed: ${String(error)}. ${end}`;
    if (this.told.has(text)) return;
    this.told.add(text);
    this.tell({ error, object: null, text });
  }

  /**
   * Draw once more, noting the layers three.js looks at: it does so for each object right before it
   * handles it. With `empty`, all objects are passed over.
   */
  private watch(draw: () => void, empty = false): { failed: { error: unknown } | null; last: THREE.Layers | null } {
    const kept = THREE.Layers.prototype.test;
    const seen = { last: null as THREE.Layers | null };
    THREE.Layers.prototype.test = function (this: THREE.Layers, other) {
      seen.last = this;
      return !empty && kept.call(this, other);
    };
    try {
      draw();
      return { failed: null, last: seen.last };
    } catch (error) {
      return { failed: { error }, last: seen.last };
    } finally {
      THREE.Layers.prototype.test = kept;
    }
  }
}
