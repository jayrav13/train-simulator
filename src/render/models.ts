import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bytesOf } from '../files';

/** One vehicle, prepared by tools/models/build.py: metres, origin on the rail, front towards +Z. */
export interface VehicleModel {
  body: THREE.Object3D;
  /** Front truck first; each carries two axles */
  trucks: THREE.Object3D[];
}
export interface TrainModels { loco: VehicleModel; coach: VehicleModel }

/**
 * Put the pictures of some things on the graphics card and let go of those in the page, as `give` in ground.ts does for
 * photos. Several textures can share one picture, and the card takes it once for each way in which they read it: so all
 * of them go first. None can be sent a second time: nothing may ask for that, as `needsUpdate`, `clone` and other filters do.
 */
export function givePictures(things: THREE.Object3D[], send: (t: THREE.Texture) => void) {
  const textures = new Set<THREE.Texture>();
  for (const thing of things) thing.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.Material[]) for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v);
  });
  textures.forEach(send);
  // Older browsers hand over another kind of picture, which cannot be closed.
  for (const picture of new Set([...textures].map((t) => t.image as unknown))) if (picture instanceof ImageBitmap) picture.close();
}

async function load(name: string): Promise<VehicleModel> {
  const { scene } = await new GLTFLoader().parseAsync((await bytesOf(`models/${name}.glb`)).buffer, '');
  scene.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
  const node = (n: string) => {
    const o = scene.getObjectByName(n);
    if (!o) throw new Error(`Model ${name} has no ${n}. Run: npm run models`);
    return o;
  };
  return { body: node('body'), trucks: [node('truck0'), node('truck1')] };
}

/** `send` puts a picture on the graphics card. The models stay for as long as the page does, whatever region is loaded. */
export async function loadModels(send: (t: THREE.Texture) => void): Promise<TrainModels> {
  const [loco, coach] = await Promise.all([load('acs64'), load('amfleet')]);
  givePictures([loco, coach].flatMap(({ body, trucks }) => [body, ...trucks]), send);
  return { loco, coach };
}
