import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** One vehicle, prepared by tools/models/build.py: metres, origin on the rail, front towards +Z. */
export interface VehicleModel {
  body: THREE.Object3D;
  /** Front truck first; each carries two axles */
  trucks: THREE.Object3D[];
}
export interface TrainModels { loco: VehicleModel; coach: VehicleModel }

async function load(name: string): Promise<VehicleModel> {
  const { scene } = await new GLTFLoader().loadAsync(`/models/${name}.glb`);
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

/** Metal looks black without surroundings to reflect, so give the trains a plain sky and ground. */
export function addReflections({ loco, coach }: TrainModels, renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const dome = new THREE.SphereGeometry(10, 32, 24);
  const position = dome.getAttribute('position');
  const colors: number[] = [];
  const [ground, horizon, zenith] = [0x5c6148, 0xdfeaf2, 0x5f93c4].map((c) => new THREE.Color(c));
  const c = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const h = position.getY(i) / 10;
    c.copy(h < 0 ? ground : horizon).lerp(h < 0 ? ground : zenith, Math.sqrt(Math.max(h, 0)));
    colors.push(c.r, c.g, c.b);
  }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  dome.dispose();
  for (const o of [loco, coach].flatMap((m) => [m.body, ...m.trucks])) {
    o.traverse((x) => {
      if (x instanceof THREE.Mesh) Object.assign(x.material as THREE.MeshStandardMaterial, { envMap, envMapIntensity: 0.7 });
    });
  }
}
