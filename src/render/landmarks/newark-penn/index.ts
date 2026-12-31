import * as THREE from 'three';
import type { Landmark } from '..';
import type { Making } from '../../geometry';
import type { WorldData } from '../../load';
import { fittings } from './fittings';
import { FRAMES, Frame, NORTH, SOUTH } from './frame';
import { house, portals, setClock } from './house';
import { Look } from './look';
import { close, EAST, H, WEST } from './plan';
import { platforms } from './platforms';
import { shell } from './shell';
import { steel } from './steel';

/** How much of the light of the sky is lost deep in the hall, as a tunnel loses all of it */
const DIM = 0.3;

/** Newark Penn Station (#143): the hall over the tracks, Platform H on top of it, and the station house of 1935. */
export function make(data: WorldData): Landmark {
  const f = new Frame(data);
  const look = new Look();
  const centre = f.at(-60, 0, 0);
  const hands: THREE.Object3D[] = [];
  let minute = -1;
  const part = (reach: number, ...makers: (() => Making)[]) => ({
    centre, reach,
    *make(): Making { for (const m of makers) yield* m(); },
  });

  const cuts = [SOUTH, ...FRAMES, NORTH];
  const edge = (line: (s: number) => number, by: number) => [...cuts.map((s) => f.route(s, line(s), 0)), ...cuts.toReversed().map((s) => f.route(s, line(s) + by, 0))].map(([x, y]): [number, number] => [x, y]);
  const rail = f.route(0, 0, 0)[2];

  return {
    replaces: { platform: (p) => p.name === 'Newark Penn Station' },
    parts: [
      part(3500, () => look.ahead(
        'bayInside', 'bayOutside', 'brick', 'stone', 'slab', 'soffit', 'tar', 'glassAbove', 'glassBelow', 'girder', 'paint', 'facade', 'archClock', 'archSun', 'frieze', 'portal',
      ), () => shell(f, look), function* () { hands.length = 0; minute = -1; yield* house(f, look, hands); }, () => portals(f, look)),
      part(1500, () => look.ahead('signs', 'pool'), () => steel(f, look), () => platforms(f, look), () => fittings(f, look)),
    ],
    update: (eye) => {
      if (hands.length < 2 || Math.abs(eye.x - centre.x) > 900 || Math.abs(eye.z - centre.z) > 900) return;
      // The clock in the south gable shows the time of day where the player is.
      const now = new Date();
      if (now.getMinutes() === minute) return;
      minute = now.getMinutes();
      setClock(hands, now.getHours(), minute);
    },
    roofs: [[f.chainage(SOUTH), f.chainage(NORTH)]],
    sight: {
      // The chase view goes under the roof with the train, as under a bridge.
      decks: [{ kind: 'road', depth: H.deck - H.beam, sections: cuts.map((s) => [...f.route(s, WEST(s), 0).slice(0, 2), ...f.route(s, EAST(s), 0).slice(0, 2), f.route(s, 0, H.deck)[2]] as [number, number, number, number, number]) }],
      // And no view is taken from behind the long walls.
      buildings: [{ p: edge(WEST, 0.6), z: rail - 6, top: rail + H.parapet }, { p: edge(EAST, -0.6), z: rail - 6, top: rail + H.parapet }],
      blocks: [],
      close: close(f),
    },
    depth: (eye) => {
      if (Math.abs(eye.x - centre.x) > 260 || Math.abs(eye.z - centre.z) > 260 || eye.y > centre.y + H.roof) return undefined;
      const [s, o] = f.where(eye.x, -eye.z);
      if (s < SOUTH || s > NORTH || o < EAST(s) || o > WEST(s)) return undefined;
      return DIM * THREE.MathUtils.smoothstep(Math.min(s - SOUTH, NORTH - s), 0, 30);
    },
  };
}
