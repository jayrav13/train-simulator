import type * as THREE from 'three';
import { CONTACT } from '../../catenary';
import type { Making } from '../../geometry';
import type { WorldData } from '../../load';
import { early, Wires } from '../../wires';
import { Kit, meshes, round, type P } from '../san-francisco/kit';
import { HUE, type Look } from './look';
import { HELD, POLE, POLES, TOP } from './plan';
import type { Site } from './site';

/** Supports of the route near the station: chainage, where, and to which side they hold the wires */
const supports = (site: Site, line: WorldData['line']) => line.supports.flatMap(([s, x, y], n) => (Math.abs(x) + Math.abs(y) < 500 ? [{ s, u: site.where(x, y)[0], stagger: n % 2 ? 0.2 : -0.2 }] : []));

/** Where the station holds the wires instead of the rule, as northbound chainages */
export function hung(site: Site, line: WorldData['line']): [number, number][] {
  const own = supports(site, line).filter(({ u }) => u > HELD[0] && u < HELD[1]);
  return own.length ? [[own[0].s - 1, own.at(-1)!.s + 1]] : [];
}

/** Where a pole stands across: in the middle between its tracks, or beside its only one */
export const pole = (site: Site, { u, tracks, out }: (typeof POLES)[number]) => out !== undefined ? site.across(tracks[0], u) + out : (site.across(tracks[0], u) + site.across(tracks[1], u)) / 2;

/** How far above the lower wire the upper one is held: low on the two tracks whose wires are the route's own */
const LIFT = 1;
const low = (n: number) => n === 2 || n === 3;

/** To which side an arm of the station's own holds the wire */
const pull = (u: number) => ([-243, -89.1, 70.8].includes(u) ? 0.2 : -0.2);

/** The wires of a side track: from the pole where they end, past those that hold them, to the other end. `contact` is the one that trains touch, and `drops` hold it. */
export function side(site: Site, n: number) {
  const own = POLES.filter((p) => p.tracks.includes(n)).sort((a, b) => a.u - b.u);
  const [contact, messenger]: THREE.Vector3[][] = [[], []];
  const drops: [THREE.Vector3, THREE.Vector3][] = [];
  own.slice(1).forEach((b, i) => {
    const a = own[i];
    const pieces = Math.max(Math.round((b.u - a.u) / 6), 3);
    for (let j = i ? 1 : 0; j <= pieces; j++) {
      const t = j / pieces;
      const u = a.u + (b.u - a.u) * t;
      // Towards an end both rise and lean over to the pole, after running level above the train for most of the way.
      const gone = a.end ? Math.max(1 - t * 1.25, 0) : b.end ? Math.max(t * 1.25 - 0.25, 0) : 0;
      const to = a.end ? a : b;
      const base = site.across(n, u) + pull(a.u) * (1 - t) + pull(b.u) * t;
      const v = base + (pole(site, to) - site.across(n, to.u)) * gone ** 2;
      const sag = LIFT - 2.6 * t * (1 - t);
      contact.push(site.at(u, v, CONTACT + 1.7 * gone ** 2));
      messenger.push(site.at(u, v, CONTACT + sag + (2.5 - LIFT) * gone ** 2));
      if (j % 2 && j < pieces) drops.push([messenger.at(-1)!, contact.at(-1)!]);
    }
  });
  return { contact, messenger, drops };
}

/** Black single poles with an arm to each side. The wires of tracks 2 and 3 are the route's; the station hangs those of all others. */
export function* wires(site: Site, look: Look, line: WorldData['line'], material: THREE.ShaderMaterial): Making {
  const kit = new Kit(site.at);
  const w = new Wires(site.at(0, 60, 0).round());
  const held = supports(site, line);
  /** To which side the route's wire is pulled at a place */
  const pulled = (u: number) => {
    const i = Math.max(held.findIndex((a, k) => k > 0 && a.u >= u), 1);
    const [a, b] = [held[i - 1], held[i]];
    return a.stagger + ((b.stagger - a.stagger) * (u - a.u)) / (b.u - a.u);
  };
  const stagger = (n: number, u: number) => (low(n) ? pulled(u) : pull(u));
  const disc = (a: P, b: P, of = look.plain) => { for (const t of [0, 0.36, 0.72]) round(kit, of, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], [a[0] + (b[0] - a[0]) * (t + 0.2), a[1] + (b[1] - a[1]) * (t + 0.2), a[2] + (b[2] - a[2]) * (t + 0.2)], 0.07, HUE.insulator, 7); };

  for (const p of POLES) {
    const { u, tracks, end } = p;
    const v = pole(site, p);
    const { half, high } = POLE;
    // An H of steel: two flanges and a web.
    for (const s of [-1, 1]) kit.box(look.plain, [u - half, u + half], [v + s * half - 0.014, v + s * half + 0.014], [-1, high], HUE.black);
    kit.box(look.plain, [u - 0.014, u + 0.014], [v - half, v + half], [-1, high], HUE.black);
    kit.box(look.plain, [u - 0.24, u + 0.24], [v - 0.24, v + 0.24], [-0.9, TOP + 0.06], HUE.dark);
    for (const n of tracks) {
      const o = site.across(n, u);
      const way = Math.sign(o - v);
      const reach = Math.abs(o - v);
      const at = (away: number, h: number) => site.at(u, v + way * away, h);
      if (end) continue;
      const lift = low(n) ? 0.5 : LIFT;
      const aside = stagger(n, u) * way;
      w.segment(at(half, CONTACT + 0.12), at(reach, CONTACT + lift), 0.03);
      w.segment(at(half, CONTACT + lift + 0.75), at(reach, CONTACT + lift), 0.022);
      w.segment(at(Math.min(half + 0.55, reach * 0.4), CONTACT + 0.2), at(reach + aside, CONTACT + 0.03), 0.018);
      // Between two tracks close together there is no room for it at the height of the trains' own gear.
      if (reach > 2.25) disc([u, v + way * (half + 0.06), CONTACT + 0.14], [u, v + way * (half + 0.44), CONTACT + 0.14 + (lift - 0.12) * (0.4 / reach)]);
      disc([u, v + way * (half + 0.06), CONTACT + lift + 0.73], [u, v + way * (half + 0.44), CONTACT + lift + 0.75 - 0.75 * (0.44 / reach)]);
    }
  }
  yield;

  for (const n of [1, 4, 5, 6, 7, 8, 9]) {
    const { contact, messenger, drops } = side(site, n);
    for (const [a, b] of drops) w.segment(a, b, 0.005);
    w.path(contact, 0.011);
    w.path(messenger, 0.013);
    if (n % 3 === 0) yield;
  }
  // A thin wire from pole to pole across the yard, held off by long insulators.
  for (const u of [-168.8, -89.1, -9.2, 70.8]) {
    const row = POLES.filter((p) => p.u === u).map((p) => pole(site, p)).sort((a, b) => a - b);
    row.slice(1).forEach((b, i) => {
      w.hanging(site.at(u, row[i], POLE.high - 0.5), site.at(u, b, POLE.high - 0.5), 0.12, 0.009, 4);
      disc([u, row[i] + 0.5, POLE.high - 0.52], [u, row[i] + 1, POLE.high - 0.54], look.glaze); disc([u, b - 1, POLE.high - 0.54], [u, b - 0.5, POLE.high - 0.52], look.glaze);
    });
  }
  yield* early(meshes(kit, 'San Jose wire poles'), look.glaze);
  const mesh = w.mesh(material);
  mesh.name = 'San Jose wires';
  yield mesh;
}
