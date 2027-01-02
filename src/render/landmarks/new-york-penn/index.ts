import type * as THREE from 'three';
import type { Landmark } from '..';
import { stepwise, toScene, type Making } from '../../geometry';
import type { WorldData } from '../../load';
import { columns, lights, platforms } from './furniture';
import { depthAt, kit, type Kit } from './kit';
import { Layout, room } from './layout';
import { EAST, FAN, H, LOW, PLATFORMS } from './plan';
import { box, hall, yard } from './shell';
import { Site, toRoute, toStation } from './site';
import { names, ways } from './ways';

/** The low ceiling is this high above the rails for the cameras: the underside of its beams, less the lamps that hang from them */
const CAMERA = 4.75;
/** From how far its parts are there, m */
const REACH = 2800;

/**
 * New York Penn Station (#144): the level of the tracks as it was in 2026, from where the two tunnels under the
 * Hudson end to the wall below Seventh Avenue. It takes the place of the plain hall and its platforms.
 */
export function make({ file, line }: WorldData): Landmark {
  const site = new Site(file, line);
  const layout = new Layout(site);
  const ready = stepwise(() => kit(site, layout));
  const part = (u: number, making: (kit: Kit) => Making) => ({
    centre: toScene(...site.place([u, 8, 0])), reach: REACH, *make(): Making { yield* making(yield* ready()); },
  });
  /** Whether a piece of tunnel lies under the low ceiling, east of Ninth Avenue */
  const low = ([[lx, ly, rx, ry]]: [number, number, number, number, number][]) => toStation((lx + rx) / 2, (ly + ry) / 2)[0] > LOW - 20;
  return {
    replaces: { platform: (p) => !!p.hall, tunnel: (t) => !!t.hall },
    ceiling: (t) => (t.hall && low(t.sections) ? CAMERA : undefined),
    depth: (eye: THREE.Vector3) => {
      const [u, v] = toStation(eye.x, -eye.z);
      if (u < site.start - 45 || u > EAST + 20) return undefined;
      const [south, north] = room(site, u);
      const h = eye.y - site.level(u);
      return v > south - 3 && v < north + 3 && h > -2 && h < H.deck + 1 ? depthAt(site, u) : undefined;
    },
    sight: { buildings: [], decks: [], blocks: [], close: layout.close() },
    // At Amtrak's platforms, as its coaches are all we have: ours use tracks 10 and 12. Under the low ceiling there are no wires over the others.
    parked: {
      stands: PLATFORMS.flatMap((p, platform) => (p.owner === 'amtrak' ? ([0, 1] as const) : []).flatMap((side) => {
        const at = layout.beside(p, side);
        return at ? [{ track: p.tracks[side], platform, from: toRoute(...at.from), to: toRoute(...at.to) }] : [];
      })),
      trains: [3, 5], coaches: [6, 8], ends: false, below: true,
    },
    parts: [
      part((site.start + FAN) / 2, box), part((FAN + LOW) / 2, yard), part(-250, hall),
      part(-250, platforms), part(-250, columns), part(-300, lights), part(-200, ways), part(-200, names),
    ],
  };
}
