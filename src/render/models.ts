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

export async function loadModels(): Promise<TrainModels> {
  const [loco, coach] = await Promise.all([load('acs64'), load('amfleet')]);
  return { loco, coach };
}
