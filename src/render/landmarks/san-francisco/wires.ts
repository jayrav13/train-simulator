import type * as THREE from 'three';
import type { Making } from '../../geometry';
import type { WorldData } from '../../load';
import { CONTACT } from '../../catenary';
import { Wires } from '../../wires';
import { Kit, meshes } from './kit';
import { HUE, type Look } from './look';
import { EDGE, HOUSE, ROOF, TOP, WIRES } from './plan';
import { uv } from './sheet';
import type { Site } from './site';

/** Where the supports of the route stand along the station, by `u` */
const supports = (site: Site, line: WorldData['line']) => line.supports.map(([s, x, y], n) => ({ s, u: site.where(x, y)[0], stagger: n % 2 ? 0.2 : -0.2 })).filter(({ u }) => u > -400 && u < 20);

/**
 * To which side the wire is held at each support and beam, by `u`: all tracks alike, as the route does it (`stagger` in `catenary.ts`),
 * so that its wire and the station's meet. The station's own beams go on in turn from the one before.
 */
export function staggers(site: Site, line: WorldData['line']) {
  const all = supports(site, line);
  const out = new Map(all.map(({ u, stagger }) => [u, stagger]));
  let before = all.at(-1)?.stagger ?? -0.2;
  for (const u of beams(site, line)) before = out.get(u) ?? out.set(u, -before).get(u)!;
  return out;
}

/** The part of the line where the station hangs the wires and no pole is made by rule: chainages, if a support stands there */
export function hung(site: Site, { file, line }: Pick<WorldData, 'file' | 'line'>): [number, number][] {
  const inside = supports(site, line).filter(({ u }) => u > WIRES.from);
  return inside.length ? [[inside[0].s - 1, (file.tracks[file.main].x.length - 1) * file.step + 100]] : [];
}

/** Where beams cross the platforms: at the supports of the route that the station takes over, and at its own */
export const beams = (site: Site, line: WorldData['line']) => [...supports(site, line).map(({ u }) => u).filter((u) => u > WIRES.from), ...WIRES.own].sort((a, b) => a - b);

/** From where to where a beam reaches across */
export const bar = (site: Site, u: number): [number, number] => [site.across(12, u) - 0.8, site.across(1, u) + 0.8];

/** Where the pole of platform `k` stands at a beam: in the middle, or beside the roof where there is one */
export const pole = (site: Site, k: number, u: number) => {
  const [m, half] = site.platform(k, u);
  return u > ROOF.from[k] - 1 ? m - Math.min(ROOF.half + 0.3, half - EDGE - 0.35) : m;
};

/** Behind the buffers a pole stands in each bed, where the wires of its tracks end: across, and which tracks */
export function ends(site: Site) {
  const out: { v: number; tracks: number[] }[] = [{ v: site.across(1, 0) + 2.3, tracks: [1] }];
  for (let n = 2; n < 12; n += 2) out.push({ v: (site.across(n, 0) + site.across(n + 1, 0)) / 2, tracks: [n, n + 1] });
  out.push({ v: site.across(12, 0) - 2.3, tracks: [12] });
  return out;
}

/** Where the station's wires begin */
function reach(site: Site, line: WorldData['line']) {
  const all = supports(site, line);
  /** The last support made by rule before the station's own, where the wires of the other tracks begin */
  const portal = Math.max(...all.filter(({ u }) => u <= WIRES.from).map(({ u }) => u), -176);
  /** And the last of all, up to which the two main tracks have a wire already */
  const last = Math.max(...all.map(({ u }) => u), portal);
  return { portal, last };
}

/** The wires of a track, from where the route leaves it to the pole behind its buffer. `contact` is the one that trains touch, and `drops` hold it. */
export function over(site: Site, line: WorldData['line'], n: number) {
  const [at, held, { portal, last }] = [beams(site, line), staggers(site, line), reach(site, line)];
  const under = HOUSE.front - HOUSE.over;
  const track = site.tracks[n - 1];
  const from = track.main ? last : portal;
  const anchor = ends(site).find((a) => a.tracks.includes(n))!;
  const stops = [from, ...at.filter((u) => u > from + 1), Math.min(track.end, under) - 7];
  const [contact, messenger] = [[], []] as ReturnType<Site['at']>[][];
  const drops: [THREE.Vector3, THREE.Vector3][] = [];
  for (let i = 1; i < stops.length; i++) {
    const [a, b] = [stops[i - 1], stops[i]];
    const pieces = Math.max(Math.round((b - a) / 6), 2);
    const side = (k: number) => held.get(stops[k]) ?? 0;
    for (let j = i === 1 ? 0 : 1; j <= pieces; j++) {
      const t = j / pieces;
      const u = a + (b - a) * t;
      const o = site.across(n, u) + side(i - 1) + (side(i) - side(i - 1)) * t;
      const high = lifted(site, n, a, last) + (lifted(site, n, b, last) - lifted(site, n, a, last)) * t;
      contact.push(site.at(u, o, CONTACT));
      messenger.push(site.at(u, o, CONTACT + Math.max(high - 2.2 * t * (1 - t), 0.3)));
      if (j % 2 && j < pieces) drops.push([messenger.at(-1)!, contact.at(-1)!]);
    }
  }
  // Both rise to the pole, over the buffer.
  contact.push(site.at(WIRES.end, anchor.v, WIRES.high - 0.9));
  messenger.push(site.at(WIRES.end, anchor.v, WIRES.high));
  return { contact, messenger, drops };
}

/** A pole of galvanised steel with two flanges, on a bolted foot. */
function post(kit: Kit, look: Look, u: number, v: number, from: number, to: number) {
  for (const s of [-0.125, 0.125]) kit.box(look.plain, [u - 0.14, u + 0.14], [v + s - 0.015, v + s + 0.015], [from, to], HUE.zinc);
  kit.box(look.plain, [u - 0.012, u + 0.012], [v - 0.11, v + 0.11], [from, to], HUE.zinc);
  kit.box(look.plain, [u - 0.28, u + 0.28], [v - 0.28, v + 0.28], [from, from + 0.05], HUE.zinc);
}

/**
 * The wires of 2024: poles in the middle of the platforms, a beam across all of them, arms to every track, and behind
 * the buffers the poles where the wires end. The route hangs wires only over the two tracks that trains of the game
 * use, and only as far as its last support; the station hangs the rest.
 */
export function* wires(site: Site, look: Look, line: WorldData['line'], material: THREE.ShaderMaterial): Making {
  const kit = new Kit(site.at);
  const w = new Wires(site.at(-60, 0, 0).round());
  const at = beams(site, line);
  const held = staggers(site, line);
  const { last } = reach(site, line);

  at.forEach((u, i) => {
    const poles = Array.from({ length: 6 }, (_, k) => pole(site, k, u));
    poles.forEach((v, k) => {
      post(kit, look, u, v, TOP, WIRES.pole);
      // New concrete around the foot, paler than the old, and a number.
      kit.quad(look.paving, [u - 0.75, v - 0.6, TOP + 0.02], [u + 0.75, v - 0.6, TOP + 0.02], [u + 0.75, v + 0.6, TOP + 0.02], [u - 0.75, v + 0.6, TOP + 0.02], 0xffffff, [0.1, 0.1, 0.3, 0.3]);
      if ((k + i) % 2 === 0) kit.cross(look.sheet, u - 0.145, [v - 0.06, v + 0.06], [1.7, 2.18], -1, undefined, uv('plate'));
    });
    kit.box(look.plain, [u - 0.11, u + 0.11], bar(site, u), [WIRES.beam - 0.13, WIRES.beam + 0.13], HUE.zinc);
    for (let n = 1; n <= 12; n++) {
      const [o, p] = [site.across(n, u), poles[Math.floor((n - 1) / 2)]];
      const stagger = held.get(u)!;
      const lift = lifted(site, n, u, last);
      // A drop from the beam over the track, a tube to the pole, and the arm that holds the wire to one side.
      w.segment(site.at(u, o, WIRES.beam - 0.13), site.at(u, o, CONTACT + lift), 0.022);
      w.segment(site.at(u, p, CONTACT + lift + 0.5), site.at(u, o, CONTACT + lift), 0.03);
      w.segment(site.at(u, p, CONTACT + 0.3), site.at(u, o + stagger * 3, CONTACT + 0.22), 0.03);
      w.segment(site.at(u, o + stagger * 3, CONTACT + 0.22), site.at(u, o + stagger, CONTACT + 0.02), 0.018);
    }
  });
  yield;

  const anchors = ends(site);
  for (const { v } of anchors) {
    kit.box(look.plain, [WIRES.end - 0.45, WIRES.end + 0.45], [v - 0.45, v + 0.45], [TOP, TOP + 0.5], HUE.pale);
    post(kit, look, WIRES.end, v, TOP + 0.5, WIRES.high + 0.3);
  }
  for (let n = 1; n <= 12; n++) {
    const { contact, messenger, drops } = over(site, line, n);
    for (const [a, b] of drops) w.segment(a, b, 0.005);
    w.path(contact, 0.011);
    w.path(messenger, 0.013);
    if (n % 3 === 0) yield;
  }
  yield* meshes(kit, 'San Francisco wire poles', [look.paving, look.sheet]);
  const mesh = w.mesh(material);
  mesh.name = 'San Francisco wires';
  yield mesh;
}

/** How far above the contact wire the other one is held at a support. Where the route's own wire arrives, as low as the route hangs it under a station. */
const lifted = (site: Site, n: number, u: number, last: number) => (site.tracks[n - 1].main && Math.abs(u - last) < 1 ? 0.5 : 1.1);
