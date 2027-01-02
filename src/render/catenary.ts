import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { share } from './free';
import { along, toScene, type Making, type Stretch } from './geometry';
import type { WorldData } from './load';
import type { Beam, Place } from './sight';
import { CROWN } from './tunnels';
import { Wires, wireMaterial } from './wires';

/** Height of the contact wire above the rail: where the model's raised pantograph ends. */
export const CONTACT = 5.79;
const MESSENGER = 1.45; // above the contact wire at a support
const LOWEST = 0.45; // and at mid-span
const BODY = 7.75; // straight cross wire that carries the tracks' wires
const STAGGER = 0.2;
const POLE = 19;
const PER_MESH = 12;

/** Steel pole with two crossarms for the power lines that run above the railway. */
function poleShape() {
  const h = [
    new THREE.BoxGeometry(0.05, POLE + 1, 0.34).translate(0.15, POLE / 2 - 0.5, 0),
    new THREE.BoxGeometry(0.05, POLE + 1, 0.34).translate(-0.15, POLE / 2 - 0.5, 0),
    new THREE.BoxGeometry(0.3, POLE + 1, 0.04).translate(0, POLE / 2 - 0.5, 0),
    new THREE.BoxGeometry(0.9, 1.6, 0.9).translate(0, -0.9, 0),
  ];
  for (const y of ARMS) h.push(new THREE.BoxGeometry(3.2, 0.16, 0.12).translate(0, y, 0));
  return mergeGeometries(h);
}
/** Plain steel pole that just clears the wires. */
const MAST = 9.6;
const mastShape = () => mergeGeometries([
  new THREE.BoxGeometry(0.28, MAST + 1, 0.03).translate(0, MAST / 2 - 0.5, 0.13),
  new THREE.BoxGeometry(0.28, MAST + 1, 0.03).translate(0, MAST / 2 - 0.5, -0.13),
  new THREE.BoxGeometry(0.03, MAST + 1, 0.26).translate(0, MAST / 2 - 0.5, 0),
  new THREE.BoxGeometry(0.8, 1.6, 0.8).translate(0, -0.9, 0),
]);
/** An arm reaches this far; wider gaps get a beam across. */
const ARM = 6;
/** In a tunnel an arm hangs this far beside the middle of its track, m */
const DROP = 0.9;
const ARMS = [POLE - 0.4, POLE - 2.8];
const discs = () => mergeGeometries([0, 1, 2].map((i) => new THREE.CylinderGeometry(0.1, 0.13, 0.09, 10).translate(0, -i * 0.15, 0)));

/**
 * Poles and running wires. In New Jersey, cross wires between tall poles as the Pennsylvania
 * Railroad built them; elsewhere, plain poles with an arm for each track. Under the roof of a station
 * made by hand (`roofs`, from and to along the northbound track) there is only the wire: the station hangs it.
 */
export function catenary({ file, line }: Pick<WorldData, 'file' | 'line'>, roofs: [number, number][] = []): { stretches: Stretch[]; resize: (height: number) => void; /** Where each pole stands, east and north */ poles: [number, number][]; /** The poles and the beams between them, for camera 1 */ bars: Beam[] } {
  const { supports, under, tunnels } = line;
  const hung = new Map(line.hung);
  const tracks = [...Object.values(file.tracks), ...Object.values(file.paths ?? {})];
  const bare = new Map(line.bare.map(([s, ...none]) => [s, new Set(none)]));
  const { step } = file;
  const modern = file.look.wires === 'modern';
  const steel = new THREE.MeshStandardMaterial({ color: 0x55594f, roughness: 0.85, metalness: 0.25 });
  const glaze = new THREE.MeshStandardMaterial({ color: 0x5a2f20, roughness: 0.35 });
  const wire = wireMaterial();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const [pole, disc] = [share(modern ? mastShape() : poleShape()), share(discs())];
  /** Those of the stretch being made */
  let [poles, insulators]: THREE.Matrix4[][] = [[], []];
  const hang = (p: THREE.Vector3) => insulators.push(new THREE.Matrix4().setPosition(p));

  /** How far the place of each track in its own list is ahead of the player track, which grows along a line with many curves */
  const ahead = tracks.map(() => 0);
  const sites = supports.map(([s, x, y, dx, dy, z, right, left, ...offsets], n) => {
    const at = (o: number, h: number) => toScene(x - dy * o, y + dx * o, z + h);
    const turn = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(dy, dx) - Math.PI / 2);
    // Where each track passes this support, along that track.
    const own = tracks.map((t, k) => {
      const [px, py] = [x - dy * offsets[k], y + dx * offsets[k]];
      const near = Math.round(s / step) + ahead[k];
      let [best, found] = [Infinity, near];
      for (let i = Math.max(0, near - 30); i < Math.min(t.x.length, near + 30); i++) {
        const d = Math.hypot(t.x[i] - px, t.y[i] - py);
        if (d < best) [best, found] = [d, i];
      }
      if (best < 2) ahead[k] += found - near;
      return found * step;
    });
    const none = bare.get(s);
    return { s, right, left, none, roofed: roofs.some(([from, to]) => s >= from && s <= to), offsets: offsets.filter((_, k) => !none?.has(k)), own, at, turn, inside: hung.has(Math.round(s * 10) / 10), from: hung.get(Math.round(s * 10) / 10) ?? 0, stagger: n % 2 ? STAGGER : -STAGGER };
  });

  type Site = (typeof sites)[number];
  const crossWires = (w: Wires, a: Site) => {
    const width = a.left - a.right;
    w.hanging(a.at(a.right, 12.2), a.at(a.left, 12.2), 3.6, 0.014, 14);
    w.segment(a.at(a.right, BODY), a.at(a.left, BODY), 0.012);
    w.segment(a.at(a.right, CONTACT + 0.32), a.at(a.left, CONTACT + 0.32), 0.009);
    for (const o of a.offsets) {
      const u = (o - a.right) / width;
      w.segment(a.at(o, 12.2 - 4 * 3.6 * u * (1 - u)), a.at(o, BODY), 0.009);
      w.segment(a.at(o, BODY), a.at(o, CONTACT + MESSENGER), 0.012);
      w.segment(a.at(o + a.stagger, CONTACT + 0.32), a.at(o + a.stagger, CONTACT), 0.012);
      hang(a.at(o, BODY - 0.08));
    }
    for (const [o, side] of [[a.right, 1], [a.left, -1]]) for (const h of [BODY, CONTACT + 0.32]) hang(a.at(o + side * 0.7, h + 0.12));
  };
  /** Each track's wires hang from an arm on the nearest pole, or from a beam where that is far. */
  const far = (a: Site, o: number) => Math.min(o - a.right, a.left - o) > ARM;
  /** What is thick of that: a double beam from pole to pole, and the posts of the arms below it */
  const beam = (a: Site): [THREE.Vector3, THREE.Vector3, number][] => {
    const hung = a.offsets.filter((o) => far(a, o));
    if (!hung.length) return [];
    return [
      ...[MAST - 0.3, MAST - 0.9].map((h): [THREE.Vector3, THREE.Vector3, number] => [a.at(a.right, h), a.at(a.left, h), 0.09]),
      ...(a.inside && !a.from ? [] : hung.map((o): [THREE.Vector3, THREE.Vector3, number] => {
        const foot = o + (o - a.right < a.left - o ? -2 : 2);
        return [a.at(foot, MAST - 0.3), a.at(foot, CONTACT + 0.2), 0.06];
      })),
    ];
  };
  const arms = (w: Wires, a: Site) => {
    const high = CONTACT + room(a.s);
    for (const [from, to, half] of beam(a)) w.segment(from, to, half);
    for (const o of a.offsets) {
      const right = o - a.right < a.left - o;
      const pole = right ? a.right : a.left;
      const back = right ? -1 : 1;
      // Hung from the beam, the arm has its own short post beside the track. So it has in a tunnel, from the lining.
      const bored = a.inside && !a.from;
      const foot = bored ? o + back * DROP : far(a, o) ? o + back * 2 : pole;
      if (bored) w.segment(a.at(foot, CROWN), a.at(foot, CONTACT + 0.2), 0.05);
      w.segment(a.at(foot, high + 0.05), a.at(o, high), 0.03);
      w.segment(a.at(foot, CONTACT + 0.25), a.at(o, high), 0.035);
      w.segment(a.at(foot - back * (bored ? 0.1 : 0.6), CONTACT + 0.55), a.at(o + a.stagger, CONTACT + 0.02), 0.02);
      if (bored) continue; // the camera passes too close for these, as they do not fade like wires
      hang(a.at(foot - back * 0.4, high + 0.2));
      hang(a.at(foot - back * 0.4, CONTACT + 0.65));
    }
  };

  /** Room above the contact wire is short beneath bridges. */
  const room = (s: number) => [...under, ...roofs].reduce((h, [a, b]) => {
    const away = Math.max(a - s, s - b, 0);
    return Math.min(h, 0.5 + away * 0.05);
  }, MESSENGER);

  function* make(first: number): Making {
    [poles, insulators] = [[], []];
    const origin = sites[first].at(0, 0).round();
    const w = new Wires(origin);
    const last = Math.min(first + PER_MESH, sites.length - 1);
    for (let i = first; i < last || (i === last && last === sites.length - 1); i++) {
      const a = sites[i];
      // In a hall, below a long road bridge and below a beam the arms are fixed to posts from above.
      if (a.from && !a.roofed) for (const o of [a.right, a.left]) w.segment(a.at(o, a.from + 0.2), a.at(o, CONTACT + 0.1), 0.07);
      for (const o of a.inside || a.roofed ? [] : [a.right, a.left]) {
        poles.push(new THREE.Matrix4().compose(a.at(o, 0), a.turn, one));
        if (!modern) for (const h of ARMS) for (const e of [-1.45, 1.45]) hang(a.at(o + e, h + 0.4));
      }
      if (a.roofed) { /* hung by the station */ } else if (modern || a.inside) arms(w, a);
      else crossWires(w, a);
      if (i === sites.length - 1) break;
      const b = sites[i + 1];
      tracks.forEach((t, k) => {
        // A wire that begins or ends goes on to the support after.
        if (a.none?.has(k) && b.none?.has(k)) return;
        const [s0, s1] = [a.own[k], b.own[k]];
        const pieces = Math.max(Math.round((s1 - s0) / 5), 1);
        const [contact, messenger]: THREE.Vector3[][] = [[], []];
        for (let j = 0; j <= pieces; j++) {
          const u = j / pieces;
          const p = along(t, s0 + (s1 - s0) * u, step);
          const side = a.stagger + (b.stagger - a.stagger) * u;
          contact.push(toScene(p.x - p.dy * side, p.y + p.dx * side, p.z + CONTACT));
          const lift = Math.min(LOWEST + (MESSENGER - LOWEST) * (2 * u - 1) ** 2, room(a.s + (b.s - a.s) * u));
          messenger.push(toScene(p.x - p.dy * side * 0.3, p.y + p.dx * side * 0.3, p.z + CONTACT + lift));
          if (j % 2 && j < pieces) w.segment(messenger[j], contact[j], 0.005);
        }
        w.path(contact, 0.011);
        w.path(messenger, 0.013);
      });
      for (const o of a.inside || b.inside || a.roofed || b.roofed || tunnels.some(([c]) => c > a.s && c < b.s) ? [] : ['right', 'left'] as const) {
        if (modern) w.hanging(a.at(a[o], MAST), b.at(b[o], MAST), 0.9, 0.011, 10);
        else for (const h of ARMS) for (const e of [-1.45, 1.45]) w.hanging(a.at(a[o] + e, h + 0.35), b.at(b[o] + e, h + 0.35), 1.3, 0.012, 10);
      }
    }
    yield w.mesh(wire);
    for (const [shape, material, list] of [[pole, steel, poles], [disc, glaze, insulators]] as const) {
      const m = new THREE.InstancedMesh(shape, material, list.length);
      list.forEach((x, i) => m.setMatrixAt(i, x));
      m.computeBoundingSphere();
      m.castShadow = material === steel;
      yield m;
    }
  }

  const stand = sites.flatMap((a) => (a.inside || a.roofed ? [] : [a.right, a.left].map((o): [number, number] => { const p = a.at(o, 0); return [p.x, -p.z]; })));
  const stretches: Stretch[] = [];
  for (let first = 0; first < sites.length - 1; first += PER_MESH) {
    stretches.push({ centre: sites[Math.min(first + PER_MESH / 2, sites.length - 1)].at(0, 0), make: () => make(first) });
  }
  const place = (p: THREE.Vector3): Place => [p.x, -p.z, p.y];
  const bars = sites.flatMap((a) => (a.roofed ? [] : [
    ...(a.inside ? [] : [a.right, a.left].map((o): [THREE.Vector3, THREE.Vector3, number] => [a.at(o, 0), a.at(o, modern ? MAST : POLE), modern ? 0.14 : 0.17])),
    ...(modern ? beam(a) : []),
  ]).map(([from, to, half]): Beam => ({ from: place(from), to: place(to), half })));
  return { stretches, poles: stand, bars, resize: (height) => { wire.uniforms.height.value = height; } };
}
