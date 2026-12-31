import type * as THREE from 'three';
import type { Building, SquareFile } from '../../route-file';
import type { Simulation } from '../../sim/simulation';
import type { Stretch } from '../geometry';
import type { WorldData } from '../load';

/** A station made by hand. It may look different from everything else, and takes the place of what the rules would put there. */
export interface Landmark {
  /** Which of the platforms and buildings made by rule it takes the place of */
  replaces?: {
    platform?: (p: SquareFile['platforms'][number]) => boolean;
    building?: (b: Building) => boolean;
  };
  /** Its pieces, each there while the camera is within `reach` metres. Small things only need a short reach. */
  parts: (Stretch & { reach: number })[];
  /** What the cameras may not look through, where it differs from the map: outlines in route coordinates, from a height to a height */
  solids?: Pick<Building, 'p' | 'z' | 'top'>[];
  /** Called for every picture, for things that move. Must cost next to nothing while the camera is far away. `sim` is the trip being driven, if any. */
  update?: (eye: THREE.Vector3, sim?: Simulation) => void;
}

/** By region, and fetched only with it. */
const LANDMARKS: Record<string, (() => Promise<{ make: (data: WorldData) => Landmark }>)[] | undefined> = {
  'new-jersey': [() => import('./secaucus'), () => import('./newark-penn'), () => import('./new-york-penn')],
};

export const landmarks = async (data: WorldData): Promise<Landmark[]> =>
  Promise.all((LANDMARKS[data.region] ?? []).map(async (load) => (await load()).make(data)));
