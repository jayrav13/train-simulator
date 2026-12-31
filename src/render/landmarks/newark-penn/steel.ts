import * as THREE from 'three';
import { Builder, type Making } from '../../geometry';
import { FRAMES, Kit, type Frame } from './frame';
import { SHADE, type Look } from './look';
import { BELL, EAST, H, LOBBY, UPPER, WEST, belled, section } from './plan';
import { girder } from './shell';

/** Things made around their own middle: x across to the city side, y up from the rails, z along the hall. */
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function block(b: Builder, x: [number, number], y: [number, number], z: [number, number], tile = 2) {
  const ring = (h: number) => [v(x[0], h, z[1]), v(x[1], h, z[1]), v(x[1], h, z[0]), v(x[0], h, z[0])];
  b.box(ring(y[0]), ring(y[1]), tile);
}

/** A steel column of the time: two flanges and a web, on a block of concrete. */
function column(b: Builder, x: number, from: number, to: number, foot: number) {
  block(b, [x - 0.17, x + 0.17], [from, to], [-0.19, -0.155]);
  block(b, [x - 0.17, x + 0.17], [from, to], [0.155, 0.19]);
  block(b, [x - 0.015, x + 0.015], [from, to], [-0.155, 0.155]);
  // Cover plates riveted on, a little wider, at the foot and the head.
  block(b, [x - 0.2, x + 0.2], [foot, foot + 0.5], [-0.22, 0.22]);
  block(b, [x - 0.2, x + 0.2], [to - 0.35, to], [-0.21, 0.21]);
}

/** A plate standing across the hall between two lines, with an angle riveted along each: the built-up ribs of the bells. */
function rib(b: Builder, inner: [number, number][], outer: [number, number][], thick = 0.03, wide = 0.26) {
  for (let i = 0; i < inner.length - 1; i++) {
    const [a, c, d, e] = [inner[i], inner[i + 1], outer[i + 1], outer[i]];
    for (const z of [thick / 2, -thick / 2]) {
      const p = [a, c, d, e].map(([x, y]) => v(x, y, z));
      const uv: [number, number, number, number] = [i / 4, 0, (i + 1) / 4, 0.3];
      // Both faces of the plate; which way round depends on the side of the hall it is on.
      b.quad(p[0], p[1], p[2], p[3], uv);
      b.quad(p[1], p[0], p[3], p[2], uv);
    }
    for (const [[x0, y0], [x1, y1]] of [[a, c], [e, d]]) {
      const p = [v(x0, y0, -wide / 2), v(x1, y1, -wide / 2), v(x1, y1, wide / 2), v(x0, y0, wide / 2)];
      b.quad(p[0], p[1], p[2], p[3], [0, 0, 0.2, 0.13]);
      b.quad(p[1], p[0], p[3], p[2], [0, 0, 0.2, 0.13]);
    }
  }
}

/** Take what a builder holds as a shape around its own middle, to be put in many places. */
function shape(b: Builder, material: THREE.Material) {
  const m = b.mesh(material);
  return m.geometry.translate(m.position.x, m.position.y, m.position.z);
}

/**
 * One frame of a bell: two columns joined halfway up, a round arch between their heads, and around it the
 * pointed rib that carries the glass, tied to the arch by struts on each shoulder.
 */
function bellFrame(material: THREE.Material, glazed: boolean) {
  const b = new Builder();
  b.tint.set(SHADE.steel);
  const c = BELL.columns;
  for (const x of [-c, c]) column(b, x, -0.8, H.spring, 1.22);
  // The tie between the columns, with a brace at each end.
  block(b, [-c, c], [3.95, 4.25], [-0.1, 0.1]);
  for (const side of [-1, 1]) {
    rib(b, [[side * c, 3.35], [side * (c - 0.6), 3.95]], [[side * c, 3.6], [side * (c - 0.35), 3.95]], 0.03, 0.16);
  }
  const arc = (r: number, from: number, to: number, n: number): [number, number][] => Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return [Math.sin(a) * r, H.spring + Math.cos(a) * r];
  });
  rib(b, arc(c - 0.14, -Math.PI / 2, Math.PI / 2, 14), arc(c + 0.17, -Math.PI / 2, Math.PI / 2, 14));
  if (glazed) {
    // The pointed rib, 0.2 m under the roofing: from the flat roof up the curved foot, and straight to the peak.
    const low = 0.22;
    const half: [number, number][] = [[BELL.foot + 0.6, H.deck], [BELL.foot, H.deck], [3.5, H.deck + 0.1], [2.9, H.deck + 0.3], [2.5, H.deck + 0.55], [BELL.shoulder, H.shoulder - low], [1.1, H.shoulder - low + (H.peak - H.shoulder) * 0.51], [0, H.peak - low]];
    for (const side of [-1, 1]) {
      const outer = half.map(([x, y]): [number, number] => [side * x, y]);
      const inner = half.map(([x, y], i): [number, number] => [side * Math.max(x - (i > 4 ? 0.26 : 0.1), 0), y - (i > 4 ? 0.2 : 0.42)]);
      rib(b, inner, outer);
      // Struts from the arch to the rib: the pierced web on each shoulder.
      for (const a of [0.42, 0.78, 1.14]) {
        const [x0, y0] = [Math.sin(a) * (c + 0.17), H.spring + Math.cos(a) * (c + 0.17)];
        const reach = a < 0.6 ? 0.72 : a < 1 ? 0.7 : 0.75;
        const [x1, y1] = [x0 + Math.sin(a * 0.75) * reach, y0 + Math.cos(a * 0.75) * reach];
        rib(b, [[side * x0, y0], [side * x1, y1]], [[side * (x0 + 0.09), y0 - 0.07], [side * (x1 + 0.09), y1 - 0.07]], 0.05, 0.1);
      }
      // The girder of the flat roof, from the column out to where the foot of the bell begins.
      block(b, [side > 0 ? c : -BELL.foot - 0.6, side > 0 ? BELL.foot + 0.6 : -c], [H.beam, H.deck - 0.42], [-0.13, 0.13]);
    }
  } else block(b, [-c, c], [H.beam, H.deck], [-0.13, 0.13]);
  return shape(b, material);
}

/** A plain column with its foot on a platform, as tall as `to`. */
function plain(material: THREE.Material, to: number) {
  const b = new Builder();
  b.tint.set(SHADE.steel);
  column(b, 0, -0.8, to, 1.22);
  return shape(b, material);
}

/** Three brown discs: where a wire hangs from the roof. */
const insulator = () => {
  const b = new Builder();
  b.tint.set(0x6a3a26);
  for (const y of [0.05, 0.14, 0.23]) block(b, [-0.09, 0.09], [y, y + 0.05], [-0.09, 0.09]);
  b.tint.set(0x30332e);
  block(b, [-0.02, 0.02], [-0.06, 0.34], [-0.02, 0.02]);
  return b;
};

/** The steel that carries the roof: the frames of the two bells, the columns, and the girders between them. */
export function* steel(f: Frame, look: Look): Making {
  const kit = new Kit(f);
  const many = (g: THREE.BufferGeometry, material: THREE.Material, at: THREE.Matrix4[], shadows = true) => {
    const m = new THREE.InstancedMesh(g, material, at.length);
    at.forEach((x, i) => m.setMatrixAt(i, x));
    m.computeBoundingSphere();
    m.castShadow = shadows;
    m.receiveShadow = true;
    return m;
  };
  const [bells, flats, tall, short, hang]: THREE.Matrix4[][] = [[], [], [], [], []];
  const sections = FRAMES.map((s) => section(f, s));
  for (const [k, c] of sections.entries()) {
    const { s } = c;
    bells.push(f.place(s, c.b, 0));
    // Under the lobby there is no bell, only the girder.
    (belled(s) || s === LOBBY[0] ? bells : flats).push(f.place(s, c.d, 0));
    tall.push(f.place(s, c.rows.a, 0), f.place(s, c.rows.e, 0));
    for (const o of UPPER.columns) short.push(f.place(s, o, 0));
    for (const t of [c.t[1], 0, c.t[3], c.t[4]]) hang.push(f.place(s, t, H.beam - 0.34));

    // Girders across the hall, from one row of columns to the next.
    const across = (from: number, to: number) => girder(kit, look, [s, from, H.beam], [s, to, H.beam], H.deck - H.beam, 0.3);
    across(EAST(s) + 0.5, c.rows.a);
    across(c.rows.a, c.rows.b[0] - 2.45);
    across(c.rows.b[1] + 2.45, UPPER.east);
    across(UPPER.west, c.rows.d[0] - (belled(s) || s === LOBBY[0] ? 2.45 : 0));
    across(c.rows.d[1] + (belled(s) || s === LOBBY[0] ? 2.45 : 0), c.rows.e);
    across(c.rows.e, WEST(s) - 0.5);
    // Under Platform H, from column to column.
    girder(kit, look, [s, UPPER.columns[0], H.under - 0.5], [s, UPPER.columns[1], H.under - 0.5], 0.5, 0.3, SHADE.deep);

    const next = sections[k + 1];
    if (next) {
      // And along it, on top of each row.
      const run = (from: number, to: number, h: number, deep: number, tint: number = SHADE.steel) => girder(kit, look, [s, from, h], [next.s, to, h], deep, 0.26, tint);
      for (const row of ['a', 'e'] as const) run(c.rows[row], next.rows[row], H.deck - 0.55, 0.55);
      for (const i of [0, 1]) {
        run(c.rows.b[i], next.rows.b[i], H.beam - 0.02, 0.4);
        run(c.rows.d[i], next.rows.d[i], H.beam - 0.02, 0.4);
        run(UPPER.columns[i], UPPER.columns[i], H.under - 0.5, 0.5, SHADE.deep);
      }
    }
    if (k % 4 === 3) yield;
  }
  yield* kit.meshes();
  yield many(bellFrame(look.paint, true), look.paint, bells);
  yield;
  yield many(bellFrame(look.paint, false), look.paint, flats);
  yield many(plain(look.paint, H.beam), look.paint, tall);
  yield many(plain(look.paint, H.under - 0.5), look.paint, short);
  yield many(shape(insulator(), look.paint), look.insulator, hang, false);
}
