import type * as THREE from 'three';
import type { Building, Deck, SquareFile, Tunnel } from '../../route-file';
import type { Simulation } from '../../sim/simulation';
import type { Making, Stretch } from '../geometry';
import type { WorldData } from '../load';
import type { Parked } from '../parked';
import type { Beam, Sight } from '../sight';
import { TREE_FIELDS, type Square } from '../world-file';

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
    /** Pieces of a road or foot bridge, each from one of its sections to the next: what is left is drawn on, so its own must begin where a piece ends */
    span?: (from: Deck['sections'][number], to: Deck['sections'][number], deck: Deck) => boolean;
    /** Piers and abutments of bridges */
    pier?: (block: SquareFile['blocks'][number]) => boolean;
    /** Trees, by where they stand, east and north */
    tree?: (x: number, y: number) => boolean;
  };
  /** The height of the picture in pixels has changed: for wires it hangs itself, whose material must know (`wireMaterial`) */
  resize?: (height: number) => void;
  /** Where its ceiling is lower than a tunnel's: how high above the rails the lowest thing over a piece of tunnel hangs, m. The chase camera stays below it. */
  ceiling?: (t: Tunnel) => number | undefined;
  /** How much of the light of the sky a place in it has lost, from 0 to 1 as deep in a tunnel. Nothing elsewhere. */
  depth?: (eye: THREE.Vector3) => number | undefined;
  /** Its pieces, each there while the camera is within `reach` metres. Small things only need a short reach. */
  parts: (Stretch & { reach: number })[];
  /** What stands on the drawn ground, such as plants: made with each square of the world, whose ground is known only then (`surface`). Asked for every square, so it must look at the distance first */
  ground?: (square: Square, at: [number, number]) => Making;
  /** Where its roof is over the line, from and to as northbound chainages: no poles stand there, and it hangs the wires itself */
  roofs?: [number, number][];
  /** The poles it stands itself, east and north: camera 1 turns aside at a stop for one that is in front of the locomotive */
  poles?: [number, number][];
  /** Poles and beams across the tracks that it hangs wires from, as bars: camera 1 moves a little at a stop where they take up much of its picture */
  bars?: Beam[];
  /** What stands in the way of a camera, as a square of the world says it: walls and other buildings that differ from the map, and a roof over the line as a deck, to go under with the train (`roof` if it is a building, which is not passed over from high up). What is slim and stands close beside a track, such as columns and girders, goes in `close`: camera 1 then takes the other side of the train */
  sight?: Parameters<Sight['add']>[0];
  /** Tracks beside its platforms where trains stand that take no part in the trip, a few of them each time (`src/render/parked.ts`) */
  parked?: Parked;
  /** Called in every frame, for things that move. Says when one of them looks different: while the trip is paused, nothing is drawn otherwise. Must cost next to nothing while the camera is far away. `sim` is the trip being driven, if any. */
  update?: (eye: THREE.Vector3, sim?: Simulation) => boolean | void;
}

/** By region, and fetched only with it. */
const LANDMARKS: Record<string, (() => Promise<{ make: (data: WorldData) => Landmark }>)[] | undefined> = {
  'new-jersey': [() => import('./new-brunswick'), () => import('./secaucus'), () => import('./newark-penn'), () => import('./metropark'), () => import('./new-york-penn')],
  'bay-area': [() => import('./san-francisco'), () => import('./22nd-street'), () => import('./san-jose-diridon')],
};

export const landmarks = async (data: WorldData): Promise<Landmark[]> =>
  Promise.all((LANDMARKS[data.region] ?? []).map(async (load) => (await load()).make(data)));

/** The parts of a bridge that are left when some of its pieces are taken out */
function left(deck: Deck, gone: (i: number) => boolean): Deck[] {
  const parts: Deck[] = [];
  let from = 0;
  for (let i = 1; i <= deck.sections.length; i++) {
    if (i < deck.sections.length && !gone(i)) continue;
    if (i - from > 1) parts.push({ ...deck, sections: deck.sections.slice(from, i), ...(deck.open && { open: deck.open.slice(from, i - 1) }) });
    from = i;
  }
  return parts;
}

/** A square without what stations made by hand take the place of */
export function without(s: Square, special: Landmark[]): Square {
  const own = special.flatMap((l) => l.replaces ?? []);
  const rest = <T>(all: T[], asked: (((t: T) => boolean) | undefined)[]) => {
    const some = asked.filter((f) => f !== undefined);
    return some.length ? all.filter((t) => !some.some((f) => f(t))) : all;
  };
  const spans = own.flatMap((r) => r.span ?? []);
  const masts = special.flatMap((l) => l.roofs ?? []);
  const plain: Square = {
    ...s,
    platforms: rest(s.platforms, own.map((r) => r.platform)),
    buildings: rest(s.buildings, own.map((r) => r.building)),
    tunnels: rest(s.tunnels, own.map((r) => r.tunnel)),
    decks: !spans.length ? s.decks : s.decks.flatMap((d) => {
      const gone = d.sections.map((b, i) => i > 0 && spans.some((f) => f(d.sections[i - 1], b, d)));
      return gone.includes(true) ? left(d, (i) => gone[i]) : d;
    }),
    // What a mast of the map stands on goes with it.
    blocks: rest(s.blocks, [...own.map((r) => r.pier), ({ 8: mast }) => mast !== undefined && masts.some(([from, to]) => mast >= from && mast <= to)]),
  };
  const felled = own.flatMap((r) => r.tree ?? []);
  if (!felled.length) return plain;
  const keep: number[] = [];
  const woods: number[] = [];
  let tree = 0;
  for (const count of s.woods) {
    const before = keep.length;
    for (const end = tree + count; tree < end; tree++) {
      const at = tree * TREE_FIELDS;
      if (!felled.some((f) => f(s.trees[at], s.trees[at + 1]))) keep.push(at);
    }
    woods.push(keep.length - before);
  }
  if (keep.length === tree) return plain;
  const trees = new Float32Array(keep.length * TREE_FIELDS);
  keep.forEach((at, i) => trees.set(s.trees.subarray(at, at + TREE_FIELDS), i * TREE_FIELDS));
  return { ...plain, trees, woods };
}
