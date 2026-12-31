import * as THREE from 'three';
import type { Making } from '../../geometry';
import { tubeColour, type Kit } from './kit';
import { extent, span } from './layout';
import type { RGB } from './lamps';
import { plain, strip, type Painter, type Skin } from './painter';
import { H, MAIL, PLATFORMS, type Platform } from './plan';
import type { P } from './site';

/** The floors of the platforms: grey where they were renewed in 2020, red elsewhere */
const FLOOR: Record<Platform['owner'], RGB> = { amtrak: [0.4, 0.415, 0.43], njt: [0.46, 0.15, 0.12], lirr: [0.45, 0.16, 0.13] };
const FACE: RGB = [0.2, 0.2, 0.21];
/** The warning strip and the yellow line take this much of each edge, m */
const EDGE = 0.9;

/** All platforms: floor, both edges with their warning strips, and the walls below them. */
export function* platforms(kit: Kit): Making {
  for (const p of PLATFORMS) {
    const { rough, fine } = kit.painters();
    const [from, to] = extent(p.outline);
    const us = [from + 0.02];
    for (let u = Math.ceil((from + 1) / 6) * 6; u < to - 1; u += 6) us.push(u);
    us.push(to - 0.02);
    // Corners of the outline too, so that its ends keep their shape.
    for (const [u] of p.outline) if (u > from + 0.5 && u < to - 0.5 && !us.some((o) => Math.abs(o - u) < 0.8)) us.push(u);
    us.sort((a, b) => a - b);
    const cuts = us.map((u) => ({ u, at: span(p.outline, u)! })).filter((c) => c.at);
    const tint = FLOOR[p.owner];
    for (let i = 1; i < cuts.length; i++) {
      const [a, b] = [cuts[i - 1], cuts[i]];
      // Across: south edge, the floor in three, north edge
      const lines = (c: typeof a) => {
        const [s, n] = c.at;
        const e = Math.min(EDGE, (n - s) / 2);
        return [s, s + e, s + e + (n - s - 2 * e) / 3, n - e - (n - s - 2 * e) / 3, n - e, n];
      };
      const [la, lb] = [lines(a), lines(b)];
      for (let k = 0; k < 5; k++) {
        const q: P[] = [[a.u, la[k], H.platform], [b.u, lb[k], H.platform], [b.u, lb[k + 1], H.platform], [a.u, la[k + 1], H.platform]];
        if (k === 0) fine.quad(q[0], q[1], q[2], q[3], strip(kit.band.edge, a.u, b.u));
        else if (k === 4) fine.quad(q[0], q[1], q[2], q[3], strip(kit.band.edge, a.u, b.u, 1, 0));
        else if (la[k + 1] - la[k] > 0.01 || lb[k + 1] - lb[k] > 0.01) rough.quad(q[0], q[1], q[2], q[3], plain(q[0], q[1], q[2], q[3], 2.2), tint);
      }
      // The walls below both edges, dark with dust
      const [s0, s1, n0, n1]: P[] = [[a.u, la[0], H.floor], [b.u, lb[0], H.floor], [a.u, la[5], H.floor], [b.u, lb[5], H.floor]];
      const up = (q: P): P => [q[0], q[1], H.platform];
      rough.quad(s0, s1, up(s1), up(s0), plain(s0, s1, up(s1), up(s0)), FACE);
      rough.quad(n1, n0, up(n0), up(n1), plain(n1, n0, up(n0), up(n1)), FACE);
    }
    for (const [c, west] of [[cuts[0], true], [cuts.at(-1)!, false]] as const) {
      const [s, n]: P[] = [[c.u, c.at[0], H.floor], [c.u, c.at[1], H.floor]];
      const [a, b] = west ? [n, s] : [s, n];
      rough.quad(a, b, [b[0], b[1], H.platform], [a[0], a[1], H.platform], plain(a, b, [b[0], b[1], H.platform], [a[0], a[1], H.platform]), FACE);
    }
    yield rough.mesh(kit.rough);
    yield fine.mesh(kit.fine);
  }
  // The Mail Platform: bare concrete, without lamps.
  const { rough } = kit.painters();
  const points = MAIL.map(([u, v]) => new THREE.Vector2(u, v));
  for (const f of THREE.ShapeUtils.triangulateShape(points, [])) {
    if (THREE.ShapeUtils.isClockWise(f.map((i) => points[i]))) f.reverse();
    const [a, b, c] = f.map((i): P => [MAIL[i][0], MAIL[i][1], H.platform]);
    rough.quad(a, b, c, c, plain(a, b, c, c), [0.42, 0.4, 0.37]);
  }
  const clockwise = THREE.ShapeUtils.isClockWise(points);
  MAIL.forEach((m, i) => {
    const o = MAIL[(i + 1) % MAIL.length];
    const [a, b]: P[] = clockwise ? [[o[0], o[1], H.floor], [m[0], m[1], H.floor]] : [[m[0], m[1], H.floor], [o[0], o[1], H.floor]];
    rough.quad(a, b, [b[0], b[1], H.platform], [a[0], a[1], H.platform], plain(a, b, [b[0], b[1], H.platform], [a[0], a[1], H.platform]), FACE);
  });
  yield rough.mesh(kit.rough);
}

const STEEL: RGB = [0.62, 0.63, 0.65];

/** Columns: black riveted steel on the platforms, the same on blocks of concrete between the tracks, and heavier ones in the yard. */
export function* columns(kit: Kit): Making {
  const { layout, band } = kit;
  let { fine } = kit.painters();
  const steel = (wide: number) => (from: number, to: number, a: P): Skin => {
    // The picture lies on its side: its length runs up the column.
    const [l, h] = [band.steel.v0, band.steel.v1];
    const [s0, s1] = [a[2] / band.steel.tile, (a[2] + 1) / band.steel.tile];
    void [from, to, wide];
    return [s0, l, s0, h, s1, h, s1, l];
  };
  let count = 0;
  for (const c of layout.columns) {
    const size = c.kind === 'yard' ? 0.62 : c.kind === 'added' ? 0.6 : 0.44;
    let foot = c.foot;
    if (c.kind === 'track' || c.kind === 'yard') {
      // On a block of concrete, clear of the ballast
      const block = c.kind === 'yard' ? 1.25 : 0.55;
      fine.box(c.u, c.v, size + 0.36, size + 0.36, c.foot, block, (from, to) => strip(band.wall, from, to, 0.55, 0.75), [0.8, 0.78, 0.74], true, strip(band.wall, 0, 0.8, 0.5, 0.6));
      foot = block;
    }
    // In lengths, each lit at both ends, as the light falls off towards the ceiling.
    const lifts = [foot, Math.min(foot + 1.3, c.head), (foot + c.head) / 2 + 0.6, c.head].filter((h, i, all) => !i || h > all[i - 1] + 0.05);
    for (let k = 1; k < lifts.length; k++) {
      const tall = lifts[k] - lifts[k - 1];
      fine.box(c.u, c.v, size, size, lifts[k - 1], lifts[k], (_f, _t, a) => {
        const [l, h] = [band.steel.v0, band.steel.v1];
        const [s0, s1] = [a[2] / band.steel.tile, (a[2] + tall) / band.steel.tile];
        return [s0, l, s0, h, s1, h, s1, l];
      }, c.kind === 'added' ? [0.5, 0.5, 0.52] : STEEL, false);
    }
    if (++count % 60 === 0) yield;
    if (count % 400 === 0) {
      yield fine.mesh(kit.fine);
      fine = kit.painters().fine;
    }
  }
  void steel;
  if (!fine.empty) yield fine.mesh(kit.fine);
}

/** The rows of tubes over the platform edges, and the single lamps of the tunnel and the yard. They glow. */
export function* lights(kit: Kit): Making {
  const { layout, band, bulbs } = kit;
  const { fine } = kit.painters();
  const [WIDE, DEEP] = [0.17, 0.07];
  let count = 0;
  for (const r of layout.rows) {
    const [[u0, v0], [u1, v1]] = [r.from, r.to];
    const glow = tubeColour(r.platform?.owner ?? '').map((c) => c * 7) as RGB;
    const at = (u: number, v: number, side: number, h: number): P => [u, v + side * WIDE / 2, h];
    // The tubes from below, and the fitting from both sides
    fine.quad(at(u0, v0, -1, r.h), at(u0, v0, 1, r.h), at(u1, v1, 1, r.h), at(u1, v1, -1, r.h), [u0 / band.tube.tile, band.tube.v0, u0 / band.tube.tile, band.tube.v1, u1 / band.tube.tile, band.tube.v1, u1 / band.tube.tile, band.tube.v0], glow, true);
    for (const side of [-1, 1]) {
      const [a, b] = side < 0 ? [at(u0, v0, -1, r.h), at(u1, v1, -1, r.h)] : [at(u1, v1, 1, r.h), at(u0, v0, 1, r.h)];
      fine.quad(a, b, [b[0], b[1], r.h + DEEP], [a[0], a[1], r.h + DEEP], strip(band.white, 0, 1), glow.map((c) => c * 0.22) as RGB, true);
    }
    if (++count % 50 === 0) yield;
  }
  for (const b of bulbs) {
    const [u, v, h] = b.at;
    const [fu, fv] = b.facing;
    // A short lamp flat against what carries it
    const [au, av] = [-fv * 0.45, fu * 0.45];
    const q: P[] = [[u - au, v - av, h - 0.09], [u + au, v + av, h - 0.09], [u + au, v + av, h + 0.09], [u - au, v - av, h + 0.09]];
    const out = (p: P): P => [p[0] + fu * 0.1, p[1] + fv * 0.1, p[2]];
    fine.quad(out(q[1]), out(q[0]), out(q[3]), out(q[2]), strip(band.white, 0, 1), b.colour.map((c) => c * 5) as RGB, true);
  }
  yield fine.mesh(kit.fine);
}

export type { Painter };
