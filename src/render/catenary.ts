import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { along, toScene } from './geometry';
import type { WorldData } from './load';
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
const ARMS = [POLE - 0.4, POLE - 2.8];
const discs = () => mergeGeometries([0, 1, 2].map((i) => new THREE.CylinderGeometry(0.1, 0.13, 0.09, 10).translate(0, -i * 0.15, 0)));

/** Poles, cross wires and running wires in the style the Pennsylvania Railroad built here. */
export function catenary({ file, scenery }: WorldData) {
  const group = new THREE.Group();
  const { supports, under } = scenery;
  const tracks = Object.values(file.tracks);
  const { step } = file;
  const steel = new THREE.MeshStandardMaterial({ color: 0x55594f, roughness: 0.85, metalness: 0.25 });
  const glaze = new THREE.MeshStandardMaterial({ color: 0x5a2f20, roughness: 0.35 });
  const wire = wireMaterial();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const [poles, insulators]: THREE.Matrix4[][] = [[], []];
  const hang = (p: THREE.Vector3) => insulators.push(new THREE.Matrix4().setPosition(p));

  const sites = supports.map(([s, x, y, dx, dy, z, right, left, ...offsets], n) => {
    const at = (o: number, h: number) => toScene(x - dy * o, y + dx * o, z + h);
    const turn = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(dy, dx) - Math.PI / 2);
    // Where each track passes this support, along that track.
    const own = tracks.map((t, k) => {
      const [px, py] = [x - dy * offsets[k], y + dx * offsets[k]];
      const near = Math.round(s / step);
      let [best, found] = [Infinity, near];
      for (let i = Math.max(0, near - 30); i < Math.min(t.x.length, near + 30); i++) {
        const d = Math.hypot(t.x[i] - px, t.y[i] - py);
        if (d < best) [best, found] = [d, i];
      }
      return found * step;
    });
    for (const o of [right, left]) poles.push(new THREE.Matrix4().compose(at(o, 0), turn, one));
    return { s, right, left, offsets, own, at, stagger: n % 2 ? STAGGER : -STAGGER };
  });

  /** Room above the contact wire is short beneath bridges. */
  const room = (s: number) => under.reduce((h, [a, b]) => {
    const away = Math.max(a - s, s - b, 0);
    return Math.min(h, 0.5 + away * 0.05);
  }, MESSENGER);

  for (let first = 0; first < sites.length - 1; first += PER_MESH) {
    const origin = sites[first].at(0, 0).round();
    const w = new Wires(origin);
    const last = Math.min(first + PER_MESH, sites.length - 1);
    for (let i = first; i < last || (i === last && last === sites.length - 1); i++) {
      const a = sites[i];
      // Cross wires between the poles.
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
      if (i === sites.length - 1) break;
      const b = sites[i + 1];
      tracks.forEach((t, k) => {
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
      for (const o of ['right', 'left'] as const) {
        for (const h of ARMS) for (const e of [-1.45, 1.45]) w.hanging(a.at(a[o] + e, h + 0.35), b.at(b[o] + e, h + 0.35), 1.3, 0.012, 10);
      }
    }
    group.add(w.mesh(wire));
  }
  for (const a of sites) for (const o of [a.right, a.left]) for (const h of ARMS) for (const e of [-1.45, 1.45]) hang(a.at(o + e, h + 0.4));

  for (const [shape, material, list] of [[poleShape(), steel, poles], [discs(), glaze, insulators]] as const) {
    // Split along the line so that what is out of sight is skipped.
    const size = Math.ceil(list.length / 8);
    for (let from = 0; from < list.length; from += size) {
      const part = list.slice(from, from + size);
      const m = new THREE.InstancedMesh(shape, material, part.length);
      part.forEach((x, i) => m.setMatrixAt(i, x));
      m.computeBoundingSphere();
      m.castShadow = material === steel;
      group.add(m);
    }
  }
  return { group, resize: (height: number) => { wire.uniforms.height.value = height; } };
}
