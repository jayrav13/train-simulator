import type * as THREE from 'three';
import type { Building, SquareFile, Tunnel } from '../../route-file';
import type { Simulation } from '../../sim/simulation';
import type { Stretch } from '../geometry';
import type { WorldData } from '../load';
import type { Sight } from '../sight';

/** A station made by hand. It may look different from everything else, and takes the place of what the rules would put there. */
export interface Landmark {
  /** Which of the platforms and buildings made by rule it takes the place of */
  replaces?: {
    platform?: (p: SquareFile['platforms'][number]) => boolean;
    building?: (b: Building) => boolean;
    /** Pieces of tunnel, such as the hall of a station below ground that it lines and lights itself */
    tunnel?: (t: Tunnel) => boolean;
    /** Buffers at the end of a track, by where that end is, east and north: it stands its own there */
    buffer?: (x: number, y: number) => boolean;
  };
  /** The height of the picture in pixels has changed: for wires it hangs itself, whose material must know (`wireMaterial`) */
  resize?: (height: number) => void;
  /** Where its ceiling is lower than a tunnel's: how high above the rails the lowest thing over a piece of tunnel hangs, m. The chase camera stays below it. */
  ceiling?: (t: Tunnel) => number | undefined;
  /** How much of the light of the sky a place in it has lost, from 0 to 1 as deep in a tunnel. Nothing elsewhere. */
  depth?: (eye: THREE.Vector3) => number | undefined;
  /** Its pieces, each there while the camera is within `reach` metres. Small things only need a short reach. */
  parts: (Stretch & { reach: number })[];
  /** Where its roof is over the line, from and to as northbound chainages: no poles stand there, and it hangs the wires itself */
  roofs?: [number, number][];
  /** What stands in the way of a camera, as a square of the world says it: walls and other buildings that differ from the map, and a roof over the line as a deck, to go under with the train (`roof` if it is a building, which is not passed over from high up). What is slim and stands close beside a track, such as columns and girders, goes in `close`: camera 1 then takes the other side of the train */
  sight?: Parameters<Sight['add']>[0];
  /** Called in every frame, for things that move. Says when one of them looks different: while the trip is paused, nothing is drawn otherwise. Must cost next to nothing while the camera is far away. `sim` is the trip being driven, if any. */
  update?: (eye: THREE.Vector3, sim?: Simulation) => boolean | void;
}

/** By region, and fetched only with it. */
const LANDMARKS: Record<string, (() => Promise<{ make: (data: WorldData) => Landmark }>)[] | undefined> = {
  'new-jersey': [() => import('./new-brunswick'), () => import('./secaucus'), () => import('./newark-penn'), () => import('./new-york-penn')],
  'bay-area': [() => import('./san-francisco')],
};

export const landmarks = async (data: WorldData): Promise<Landmark[]> =>
  Promise.all((LANDMARKS[data.region] ?? []).map(async (load) => (await load()).make(data)));
