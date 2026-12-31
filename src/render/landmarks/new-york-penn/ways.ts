import type { Making } from '../../geometry';
import type { Kit } from './kit';
import { Layout, type Placed } from './layout';
import type { RGB } from './lamps';
import { plain, strip, type Painter } from './painter';
import { BAY, H, PLATFORMS } from './plan';
import { board, EXIT, LIFT, PLATE, SHAPE } from './signs';
import type { P } from './site';

/** The landing at the foot of a stairway, m */
const FOOT = 1;
const STEPS = 22;
/** Its sides stand this far above the steps */
const RAIL = 1;
const TILE: RGB = [0.95, 0.96, 0.97];
const SIGN: RGB = [1.25, 1.25, 1.25];

/** A stairway or an escalator up to the concourse, walled in below and at its sides, with light coming down it. */
function way(kit: Kit, { fine, rough, sign }: { fine: Painter; rough: Painter; sign: Painter }, f: Placed) {
  const { band } = kit;
  const d = f.to;
  const [from, long] = [f.u - (d * f.along) / 2 + d * FOOT, f.along - FOOT];
  const [s, n] = [f.v - f.across / 2, f.v + f.across / 2];
  const rise = H.beam - H.platform;
  const moving = f.kind === 'escalator';
  const skin = moving ? band.panel : band.block;
  const tint: RGB = moving ? [0.9, 0.92, 0.95] : TILE;
  for (let i = 0; i < STEPS; i++) {
    const [u0, u1] = [from + (d * long * i) / STEPS, from + (d * long * (i + 1)) / STEPS];
    const [h0, h1] = [H.platform + (rise * i) / STEPS, H.platform + (rise * (i + 1)) / STEPS];
    // Seen from the foot: with `d` east, south is on the right.
    const [r, l] = d > 0 ? [s, n] : [n, s];
    if (moving) {
      fine.quad([u0, r, h0], [u1, r, h1], [u1, l, h1], [u0, l, h0], strip(band.step, 0, 6, 0.4, 1), [0.55, 0.55, 0.58]);
    } else {
      fine.quad([u0, r, h0], [u0, r, h1], [u0, l, h1], [u0, l, h0], [0, band.step.v0, 0, band.step.v1, 1, band.step.v1, 1, band.step.v0]);
      rough.quad([u0, r, h1], [u1, r, h1], [u1, l, h1], [u0, l, h1], plain([u0, r, h1], [u1, r, h1], [u1, l, h1], [u0, l, h1], 1), [0.42, 0.42, 0.44]);
    }
    // Both sides, from the platform to above the steps, or to the ceiling
    for (const v of [s, n]) {
      const [t0, t1] = [Math.min(h0 + RAIL, H.beam), Math.min(h1 + RAIL, H.beam)];
      const q: P[] = [[u0, v, H.platform], [u1, v, H.platform], [u1, v, t1], [u0, v, t0]];
      const at = (h: number) => (h - H.platform) / 3;
      fine.both(q[0], q[1], q[2], q[3], [u0 / skin.tile, skin.v0, u1 / skin.tile, skin.v0, u1 / skin.tile, skin.v0 + (skin.v1 - skin.v0) * Math.min(at(t1), 1), u0 / skin.tile, skin.v0 + (skin.v1 - skin.v0) * Math.min(at(t0), 1)], tint);
      if (t1 < H.beam - 0.01) fine.both([u0, v - 0.04, t0], [u1, v - 0.04, t1], [u1, v + 0.04, t1], [u0, v + 0.04, t0], strip(band.white, 0, 1), [0.05, 0.05, 0.06]);
    }
  }
  const head = from + d * long;
  // Its back, where it goes through the ceiling
  const back: P[] = d > 0 ? [[head, n, H.platform], [head, s, H.platform], [head, s, H.beam], [head, n, H.beam]] : [[head, s, H.platform], [head, n, H.platform], [head, n, H.beam], [head, s, H.beam]];
  fine.both(back[3], back[2], back[1], back[0], strip(skin, s, n, 0, 1), tint);
  // The light of the concourse above its upper half
  const mid = from + d * long * 0.45;
  const [a, b] = d > 0 ? [mid, head] : [head, mid];
  fine.quad([a, s, H.beam - 0.02], [a, n, H.beam - 0.02], [b, n, H.beam - 0.02], [b, s, H.beam - 0.02], strip(band.white, 0, 1), [4.2, 4, 3.5], true);
  // Over its foot, the way out
  const at = f.u - (d * f.along) / 2;
  const [l, r] = d > 0 ? [n, s] : [s, n];
  const mount = (r - l) / 2;
  const [x0, x1] = [f.v - Math.sign(mount) * 0.45, f.v + Math.sign(mount) * 0.45];
  sign.quad([at, x0, 3.75], [at, x1, 3.75], [at, x1, 4.2], [at, x0, 4.2], EXIT, SIGN, true);
}

/** A lift in its yellow frame, and a closed room of painted blocks. */
function room(kit: Kit, { fine, sign }: { fine: Painter; sign: Painter }, f: Placed) {
  const { band } = kit;
  if (f.kind === 'lift') {
    fine.box(f.u, f.v, f.along, f.across, H.platform, H.beam, (from, to) => strip(band.panel, from, to), [1.15, 0.86, 0.2], false);
    // Its doors at both ends, and what it is
    for (const d of [-1, 1]) {
      const u = f.u + d * (f.along / 2 + 0.02);
      const [l, r] = d > 0 ? [f.v - 0.6, f.v + 0.6] : [f.v + 0.6, f.v - 0.6];
      fine.quad([u, l, H.platform], [u, r, H.platform], [u, r, H.platform + 2.15], [u, l, H.platform + 2.15], strip(band.panel, 0, 4), [1, 1, 1.02]);
      sign.quad([u, l, H.platform + 2.25], [u, r, H.platform + 2.25], [u, r, H.platform + 2.85], [u, l, H.platform + 2.85], LIFT, SIGN, true);
    }
    return;
  }
  fine.box(f.u, f.v, f.along, f.across, H.platform, H.beam, (from, to) => strip(band.block, from, to), TILE, false);
  // A door in its south side
  const v = f.v - f.across / 2 - 0.02;
  fine.quad([f.u - 0.5, v, H.platform], [f.u + 0.5, v, H.platform], [f.u + 0.5, v, H.platform + 2.1], [f.u - 0.5, v, H.platform + 2.1], strip(band.panel, 0, 2), [0.3, 0.36, 0.5]);
}

/** What stands on the platforms: stairways, escalators, lifts and rooms. */
export function* ways(kit: Kit): Making {
  let p = kit.painters();
  let count = 0;
  for (const f of kit.layout.placed) {
    if (f.kind === 'stairs' || f.kind === 'escalator') way(kit, p, f); else room(kit, p, f);
    yield;
    if (++count % 30 === 0) {
      yield p.rough.mesh(kit.rough); yield p.fine.mesh(kit.fine); yield p.sign.mesh(kit.sign);
      p = kit.painters();
    }
  }
  if (!p.rough.empty) yield p.rough.mesh(kit.rough);
  if (!p.fine.empty) yield p.fine.mesh(kit.fine);
  if (!p.sign.empty) yield p.sign.mesh(kit.sign);
}

/** Boards with the station's name and the tracks to both sides, hung across every platform, and plates on its columns. */
export function* names(kit: Kit): Making {
  const { layout, band } = kit;
  const { fine, sign } = kit.painters();
  const [LOW, TALL] = [3.42, 0.56];
  for (const [index, p] of PLATFORMS.entries()) {
    for (let u = Math.ceil(-470 / (2 * BAY)) * 2 * BAY + BAY / 2; u < 70; u += 2 * BAY) {
      const at = Layout.middle(p, u);
      if (!at || at[1] < 2.6 || layout.placed.some((o) => o.platform === p && Math.abs(o.u - u) < o.along / 2 + 0.6)) continue;
      const half = Math.min(TALL * SHAPE, at[1] - 0.5) / 2;
      const tall = (2 * half) / SHAPE;
      const [s, n] = [at[0] - half, at[0] + half];
      // Looking east one sees its west face.
      sign.quad([u - 0.04, n, LOW], [u - 0.04, s, LOW], [u - 0.04, s, LOW + tall], [u - 0.04, n, LOW + tall], board(index, true), SIGN, true);
      sign.quad([u + 0.04, s, LOW], [u + 0.04, n, LOW], [u + 0.04, n, LOW + tall], [u + 0.04, s, LOW + tall], board(index, false), SIGN, true);
      for (const v of [s + 0.3, n - 0.3]) fine.box(u, v, 0.05, 0.05, LOW + tall, H.slab, () => strip(band.white, 0, 1), [0.25, 0.25, 0.27], false);
      fine.box(u, at[0], 0.08, 2 * half, LOW + tall, LOW + tall + 0.03, () => strip(band.white, 0, 1), [0.25, 0.25, 0.27]);
    }
    yield;
  }
  // Plates on the columns, towards the tracks on both sides
  let count = 0;
  for (const c of layout.columns) {
    if (c.kind !== 'platform' || count++ % 2) continue;
    const [w, t, low] = [0.6, 0.15, c.foot + 1.75];
    for (const side of [-1, 1]) {
      const v = c.v + side * 0.235;
      const [a, b] = side < 0 ? [c.u - w / 2, c.u + w / 2] : [c.u + w / 2, c.u - w / 2];
      sign.quad([a, v, low], [b, v, low], [b, v, low + t], [a, v, low + t], PLATE, SIGN, true);
    }
  }
  yield fine.mesh(kit.fine);
  yield sign.mesh(kit.sign);
}
