import * as THREE from 'three';
import type { Landmark } from '..';
import { stepwise, type Making } from '../../geometry';
import type { WorldData } from '../../load';
import { close, furniture } from './furniture';
import { greeter } from './greeting';
import { lookOf, type Look } from './look';
import { CLOCKS, shell, SOLIDS } from './shell';
import { at, place, toLocal, toRoute, tracksOf } from './site';
import { topOf, upper } from './upper';

/** The departure boards run, and the clocks are set, while the camera is within this distance, m */
const AWAKE = 700;

/**
 * Secaucus Junction (#142): the Frank R. Lautenberg station, where the Northeast Corridor crosses the lines
 * to Hoboken on a bridge and a building on stilts stands over both. What is measured and what is made up
 * is listed in Info and in the issue.
 */
export function make(data: WorldData): Landmark {
  const tracks = tracksOf(data);
  // Drawn only when a train first comes near, so that trips elsewhere on the line pay nothing.
  let made: Look | null = null;
  const look = stepwise(lookOf);
  const part = (reach: number, making: (look: Look) => Making) => ({
    centre, reach, *make(): Making { yield* making(made = yield* look()); },
  });
  const centre = at(150, 14, 12);
  const height = topOf(tracks);
  let greet: ReturnType<typeof greeter> | null = null;
  let hands: THREE.InstancedMesh | null = null;
  let minute = -1;

  /** The hands of the tower's four clocks. They tell the time where the player is. */
  function* clocks({ shapes, black }: Look): Making {
    hands = new THREE.InstancedMesh(shapes.hand, black, CLOCKS.length * 2);
    hands.frustumCulled = false;
    // They change, so the world must not forget them once the graphics card has them.
    hands.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    minute = -1;
    yield hands;
  }
  const setClocks = () => {
    const now = new Date();
    if (!hands?.parent || now.getMinutes() === minute) return;
    minute = now.getMinutes();
    const angles = [((now.getHours() % 12) + minute / 60) / 12, minute / 60].map((turns) => -turns * Math.PI * 2);
    CLOCKS.forEach((c, i) => angles.forEach((a, k) => {
      const m = place(c.u + c.facing.x * (0.05 + k * 0.03), c.v + c.facing.y * (0.05 + k * 0.03), c.z, c.turn)
        .multiply(new THREE.Matrix4().makeRotationZ(a)).multiply(new THREE.Matrix4().makeScale(k ? 0.1 : 0.16, k ? 1.45 : 1, 1));
      hands!.setMatrixAt(i * 2 + k, m);
    }));
    hands.instanceMatrix.needsUpdate = true;
  };

  return {
    replaces: {
      platform: (p) => p.name === 'Secaucus Junction',
      // The station itself and its stair houses, but not the long canopy of the bus plaza.
      building: (b) => {
        const [u, v] = toLocal(b.p.reduce((s, q) => s + q[0], 0) / b.p.length, b.p.reduce((s, q) => s + q[1], 0) / b.p.length);
        return u > -12 && u < 299 && v > -70 && v < 80 && !(b.kind === 'roof' && b.p.length > 20);
      },
    },
    sight: {
      buildings: SOLIDS.filter((b) => !b.roof).map(({ p, z, top }) => ({ p: p.map(([u, v]) => toRoute(u, v)), z, top })),
      // The chase view goes in below the building with the train, as under a bridge, and not to the other side for its walls.
      decks: SOLIDS.filter((b) => b.roof).map(({ p, z, top }) => {
        const [a, b, c, d] = p.map(([u, v]) => toRoute(u, v));
        return { kind: 'road', depth: top - z, sections: [[...a, ...d, top], [...b, ...c, top]], roof: true };
      }),
      blocks: [],
      close: close(tracks),
    },
    parts: [
      part(4000, (l) => shell(l, height(150))), part(3000, (l) => upper(l, tracks)), part(1500, (l) => furniture(l, tracks)), part(1500, clocks),
    ],
    update(eye, sim) {
      if (!made || Math.hypot(eye.x - centre.x, eye.z - centre.z) > AWAKE) return;
      setClocks();
      greet ??= greeter(made.flaps, tracks);
      return greet(performance.now() / 1000, sim);
    },
  };
}
