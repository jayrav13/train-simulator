import type * as THREE from 'three';
import type { Building, SquareFile } from '../../route-file';
import type { Stretch } from '../geometry';
import type { WorldData } from '../load';
import type { Sight } from '../sight';

/** A station made by hand. It may look different from everything else, and takes the place of what the rules would put there. */
export interface Landmark {
  /** Which of the platforms and buildings made by rule it takes the place of */
  replaces?: {
    platform?: (p: SquareFile['platforms'][number]) => boolean;
    building?: (b: Building) => boolean;
  };
  /** Its pieces, each there while the camera is within `reach` metres. Small things only need a short reach. */
  parts: (Stretch & { reach: number })[];
  /** Where its roof is over the line, from and to as northbound chainages: no poles stand there, and it hangs the wires itself */
  roofs?: [number, number][];
  /** What stands in the way of a camera, as a square of the world says it: its roof as a deck, to go under with the train */
  sight?: Parameters<Sight['add']>[0];
  /** How much of the light of the sky a place under its roof has lost, from 0 to 1 as deep in a tunnel */
  shade?: (eye: THREE.Vector3) => number;
  /** Called for every picture, for things that move. Must cost next to nothing while the camera is far away. */
  update?: (eye: THREE.Vector3) => void;
}

/** By region, and fetched only with it. */
const LANDMARKS: Record<string, (() => Promise<{ make: (data: WorldData) => Landmark }>)[] | undefined> = {
  'new-jersey': [() => import('./secaucus'), () => import('./newark-penn'), () => import('./new-york-penn')],
};

export const landmarks = async (data: WorldData): Promise<Landmark[]> =>
  Promise.all((LANDMARKS[data.region] ?? []).map(async (load) => (await load()).make(data)));
