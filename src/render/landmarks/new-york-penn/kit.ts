import * as THREE from 'three';
import { Lamps, COLD, SODIUM, WARM, type RGB } from './lamps';
import { type Layout, room } from './layout';
import { bands, stone, type Band, type BandName } from './paint';
import { Painter } from './painter';
import { signs } from './signs';
import { BOX, FAN, H, LOW } from './plan';
import { Site, type P } from './site';

/** A single lamp on a wall or a column: where, and its colour */
export interface Bulb { at: P; colour: RGB; facing: [number, number] }

/** What every part of the station is made with: where things stand, the light, and the two pictures. */
export interface Kit {
  site: Site;
  layout: Layout;
  lamps: Lamps;
  bulbs: Bulb[];
  rough: THREE.Material;
  fine: THREE.Material;
  /** Signs, which are lit from inside */
  sign: THREE.Material;
  band: Record<BandName, Band>;
  /** A pair of painters, one for each picture */
  painters(): { rough: Painter; fine: Painter; sign: Painter };
}

export const tubeColour = (owner: string): RGB => (owner === 'lirr' ? WARM : COLD);

/** Made in steps, a picture or a kind of lamp at each. */
export function* kit(site: Site, layout: Layout): Generator<void, Kit> {
  const lamps = new Lamps();
  for (const r of layout.rows) lamps.row(r.from, r.to, r.h, tubeColour(r.platform?.owner ?? ''), 2.1);
  const bulbs: Bulb[] = [];
  const bulb = (at: P, facing: [number, number], colour: RGB, power: number, reach: number) => {
    bulbs.push({ at, colour, facing });
    lamps.spot([at[0] + facing[0] * 0.5, at[1] + facing[1] * 0.5, at[2]], colour, power * 1.8, reach * 1.3);
  };
  // The tunnel before the fan: lamps on both walls, as in the tubes under the river.
  for (let u = Math.ceil(site.start / 25) * 25 + 12; u < FAN - 5; u += 25) {
    const [lo, hi] = room(site, u);
    bulb([u, lo + 0.06, 3.6], [0, 1], [1.1, 0.9, 0.62], 1.5, 22);
    bulb([u, hi - 0.06, 3.6], [0, -1], [1.1, 0.9, 0.62], 1.5, 22);
  }
  // Sodium lamps along the walls of the yard, and on some of its columns.
  for (let u = FAN + 14; u < LOW - 8; u += 26) {
    const [lo, hi] = room(site, u);
    bulb([u, lo + 0.08, 4.6], [0, 1], SODIUM, 5, 34);
    bulb([u + 13, hi - 0.08, 4.6], [0, -1], SODIUM, 5, 34);
  }
  layout.columns.filter((c) => c.kind === 'yard').forEach((c, i) => {
    if (i % 5 === 2) bulb([c.u - 0.45, c.v, 5.2], [-1, 0], SODIUM, 3.2, 26);
  });
  // Light falls down every stairway from the concourses.
  for (const f of layout.placed) if (f.kind === 'stairs' || f.kind === 'escalator') lamps.spot([f.u + f.to * 1.2, f.v, 4.3], [1.05, 1, 0.9], 2.4, 11);
  yield;
  const { map, band } = yield* bands();
  const rough = new THREE.MeshBasicMaterial({ map: stone(), vertexColors: true });
  yield;
  const fine = new THREE.MeshBasicMaterial({ map, vertexColors: true });
  const sign = new THREE.MeshBasicMaterial({ map: signs(), vertexColors: true });
  return { site, layout, lamps, bulbs, rough, fine, sign, band, painters: () => ({ rough: new Painter(site, lamps), fine: new Painter(site, lamps), sign: new Painter(site, lamps) }) };
}

/** How dark it is for what the sky lights, such as the train: black in the tunnel, dim in the yard, and half bright at the platforms. */
export function depthAt(site: Site, u: number): number {
  const ramp = (from: number, to: number) => Math.min(Math.max((u - from) / (to - from), 0), 1);
  return 1 - 0.04 * ramp(site.start, site.start + 30) - 0.3 * ramp(FAN - 10, FAN + 40) - 0.33 * ramp(LOW - 90, LOW + 30);
}

export { BOX, H };
