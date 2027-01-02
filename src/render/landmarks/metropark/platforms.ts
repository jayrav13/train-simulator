import type * as THREE from 'three';
import type { Making } from '../../geometry';
import { Kit, meshes, round, type P } from '../san-francisco/kit';
import { HUE, type Look } from './look';
import { BAY, EDGE, GLASS, HALL, LINKWAY, LOW, NARROW, RAMP, ROOF, STRIP, TOP, TWO, type Flat } from './plan';
import { uv } from './sheet';
import { across, bays, cuts, facing, SIDES, span, type Bay, type Site, type Way } from './site';

const WAYS = ['one', 'two'] as const;

/** How far back the floor reaches: past the glass, around a waiting room, and narrower in the open */
export function depth(way: Way, u: number) {
  const s = SIDES[way];
  if (s.rooms.some(([a, b]) => u > a - 0.01 && u < b + 0.01)) return s.room;
  return way === 'two' && (u > s.roof[1] || u < s.roof[0]) ? NARROW : s.back;
}

/** A quad that lies level across a platform, its corners given from the track towards the back, whichever way round that is. */
function level(kit: Kit, m: THREE.Material, way: Way, u: Flat, near: number, far: number, h: number, front: 1 | -1, tint?: THREE.ColorRepresentation, uv?: [number, number, number, number], tile = BAY) {
  kit.floor(m, u, span(way, near, far), h, front, tint, uv, tile);
}

/** Concrete floors on dark steel and piers, a mustard strip, a wooden edge; open and dark below. */
export function* platforms(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  for (const way of WAYS) {
    const s = SIDES[way];
    const f = facing(way);
    const also = [...s.rooms.flat(), ...s.roof, ...(way === 'two' ? [...HALL.well] : [])];
    let n = 0;
    for (const u of cuts([s.from, s.to], BAY, also)) {
      const m = (u[0] + u[1]) / 2;
      const back = depth(way, m);
      const l = (u[1] - u[0]) / 0.61;
      const well = way === 'two' && m > HALL.well[0] && m < HALL.well[1];
      // Where the stair goes down to the tunnel the floor ends at the glass.
      level(kit, look.paving, way, u, STRIP, well ? s.glass + 0.55 : back, TOP, 1);
      if (well) level(kit, look.paving, way, u, s.room - 0.75, back, TOP, 1);
      const [o0, o1] = span(way, EDGE + 0.1, STRIP);
      kit.floor(look.strip, u, [o0, o1], TOP + 0.012, 1, undefined, f > 0 ? [0, 1, l, 0] : [0, 0, l, 1]);
      level(kit, look.plain, way, u, EDGE, EDGE + 0.1, TOP, 1, HUE.wood);
      // A plank along the edge, the slab above it, a girder set back, and the dark behind.
      kit.wall(look.plain, u, across(way, EDGE), [TOP - 0.16, TOP], f, HUE.wood);
      kit.wall(look.plain, u, across(way, EDGE + 0.05), [TOP - 0.34, TOP - 0.16], f, 0x8e8c85);
      level(kit, look.plain, way, u, EDGE + 0.04, EDGE + 2.2, TOP - 0.34, -1, HUE.dark);
      kit.wall(look.plain, u, across(way, EDGE + 0.55), [TOP - 0.82, TOP - 0.34], f, 0x2d2b29);
      kit.wall(look.plain, u, across(way, EDGE + 2.2), [-1.3, TOP - 0.3], f, 0x191817);
      kit.wall(look.plain, u, across(way, back), [TOP - 0.45, TOP], -f as 1 | -1, 0x8e8c85);
      kit.wall(look.plain, u, across(way, back - 0.3), [-1.5, TOP - 0.45], -f as 1 | -1, 0x3a3835);
      level(kit, look.plain, way, u, back - 0.3, back, TOP - 0.45, -1, HUE.dark);
      kit.box(look.plain, [u[0] - 0.16, u[0] + 0.16], span(way, EDGE + 0.62, EDGE + 0.94), [-1.3, TOP - 0.34], 0x33302d);
      kit.box(look.plain, [u[0] - 0.34, u[0] + 0.34], span(way, EDGE + 0.5, EDGE + 1.06), [-1.3, -0.42], 0x8f8c84);
      // Sides of what stands out behind.
      for (const [a, next, way1] of [[u[0], u[0] - 0.1, -1], [u[1], u[1] + 0.1, 1]] as const) {
        const d = next < s.from || next > s.to ? EDGE : depth(way, next);
        if (d >= back) continue;
        kit.cross(look.plain, a, span(way, Math.max(d - 0.3, EDGE), back), [TOP - 0.45, TOP], way1, 0x8e8c85);
        kit.cross(look.plain, a, span(way, Math.max(d - 0.3, EDGE + 0.5), back - 0.3), [-1.5, TOP - 0.45], way1, 0x3a3835);
      }
      if (++n % 10 === 0) yield;
    }
    yield;
  }
  low(kit, look);
  ramps(kit, look);
  yield;
  yield* meshes(kit, 'Metropark platforms', [look.strip, look.paving]);
}

/** Planks at the height of the rails beyond the south-west ends, and across the tracks, for trains on the tracks in the middle. */
function low(kit: Kit, look: Look) {
  for (const [way, { u, o }] of [['one', LOW.one], ['two', LOW.two]] as const) {
    for (const [a, b] of cuts(u, 2.4)) {
      kit.floor(look.planks, [a, b], o, LOW.top, 1, 0xffffff, [a / 2.4, o[0] / 2.4, b / 2.4, o[1] / 2.4]);
      kit.box(look.plain, [a - 0.09, a + 0.09], [o[0] + 0.1, o[1] - 0.1], [-1, LOW.top - 0.07], 0x4a433b);
    }
    for (const x of o) kit.box(look.plain, u, x === o[0] ? [x, x + 0.06] : [x - 0.06, x], [LOW.top - 0.24, LOW.top - 0.002], 0x6d645a);
    for (const x of u) kit.box(look.plain, x === u[0] ? [x, x + 0.06] : [x - 0.06, x], o, [LOW.top - 0.24, LOW.top - 0.004], 0x6d645a);
    // A rail of timber at the back.
    const back = across(way, way === 'one' ? 4.9 : 4.56);
    for (const [a, b] of cuts(u, 2.4)) { kit.box(look.plain, [a, a + 0.09], [back - 0.05, back + 0.05], [LOW.top, LOW.top + 1.05], 0x7b7063); kit.box(look.plain, [a, b], [back - 0.025, back + 0.025], [LOW.top + 0.96, LOW.top + 1.08], 0x857a6c); kit.box(look.plain, [a, b], [back - 0.02, back + 0.02], [LOW.top + 0.48, LOW.top + 0.58], 0x7b7063); }
    // Steps from the end of the high platform, between dark panels of mesh.
    const end = way === 'one' ? SIDES.one.from : SIDES.two.from;
    const [x0, x1] = span(way, EDGE + 0.5, way === 'one' ? 4.9 : 4.5);
    for (let i = 0; i < 5; i++) {
      const h = TOP - ((i + 1) * (TOP - LOW.top)) / 6;
      kit.box(look.plain, [end - (i + 1) * 0.32, end - i * 0.32], [x0, x1], [h - 0.3, h], i % 2 ? 0xa5a39c : 0x9f9d96);
      kit.floor(look.plain, [end - (i + 1) * 0.32, end - (i + 1) * 0.32 + 0.05], [x0, x1], h + 0.01, 1, HUE.yellow);
    }
    for (const x of [x0 - 0.05, x1 + 0.05]) {
      kit.bar(look.plain, [end, x, TOP + 1.05], [end - 1.9, x, LOW.top + 1.05], 0.06, HUE.black);
      for (const d of [0.02, 1.86]) kit.box(look.plain, [end - d - 0.03, end - d + 0.03], [x - 0.03, x + 0.03], [LOW.top - 0.1, (d > 1 ? LOW.top : TOP) + 1.07], HUE.black);
    }
    if (way === 'one') kit.floor(look.planks, [-2.95, end - 1.55], [x0, x1], LOW.top + 0.004, 1);
    else { kit.floor(look.planks, [-28.05, end - 1.55], [o[0], o[1]], LOW.top + 0.004, 1); kit.box(look.plain, [-28.05, end - 1.5], [o[0] + 0.05, o[1]], [-1, LOW.top - 0.01], 0x4a433b); }
    // Between the rails, a little below their top.
    const t = across(way, 0);
    for (const u0 of way === 'one' ? [-36, -12] : [-56, -33]) kit.box(look.planks, [u0, u0 + 2.7], [t - 0.62, t + 0.62], [-0.22, -0.035], 0xd2cdc4, 2.4);
  }
}

/** Ways from the platform towards Trenton to the pavement of Route 27, of concrete with black rails. */
function ramps(kit: Kit, look: Look) {
  const strip = (a: P, b: P, c: P, d: P) => kit.quad(look.paving, a, b, c, d, 0xffffff, undefined, BAY);
  const [o0, o1] = RAMP.o;
  const [u0, u1] = RAMP.u;
  const back = across('two', NARROW);
  kit.box(look.paving, [u1, u1 + 1.9], [back - 0.02, o1], [-1.2, TOP - 0.003], 0xffffff, BAY);
  for (const [a, b] of cuts(RAMP.u, 4)) {
    const h = (u: number) => RAMP.street + ((TOP - RAMP.street) * (u - u0)) / (u1 - u0);
    strip([a, o0, h(a)], [b, o0, h(b)], [b, o1, h(b)], [a, o1, h(a)]);
    for (const [o, f] of [[o0, -1], [o1, 1]] as const) {
      const [p, q] = f > 0 ? [b, a] : [a, b];
      kit.quad(look.plain, [p, o, -1.2], [q, o, -1.2], [q, o, h(q) + 0.18], [p, o, h(p) + 0.18], HUE.pier);
      rail(kit, look, [a, o - f * 0.06, h(a)], [b, o - f * 0.06, h(b)]);
    }
  }
  kit.box(look.paving, [u0 - 1.9, u0], [o0, RAMP.out], [-1.2, RAMP.street], 0xffffff, BAY);
  rail(kit, look, [u0 - 1.85, o0 + 0.06, RAMP.street], [u0 - 0.02, o0 + 0.06, RAMP.street]);
  // Across the ditch to the traffic lights.
  const { u: [a, b], to, street } = LINKWAY;
  kit.quad(look.paving, [a, back, TOP], [b, back, TOP], [b, to, street], [a, to, street], 0xffffff, undefined, BAY);
  for (const [u, f] of [[a, -1], [b, 1]] as const) {
    const [p, q] = f > 0 ? [back, to] : [to, back];
    const h = (o: number) => TOP + ((street - TOP) * (o - back)) / (to - back);
    kit.quad(look.plain, [u, p, -1.2], [u, q, -1.2], [u, q, h(q)], [u, p, h(p)], HUE.pier);
    rail(kit, look, [u - f * 0.06, back, TOP], [u - f * 0.06, to, street]);
  }
}

/** A black rail of two bars between two posts */
export function rail(kit: Kit, look: Look, a: P, b: P, high = 1.06) {
  for (const [u, o, h] of [a, b]) kit.box(look.plain, [u - 0.03, u + 0.03], [o - 0.03, o + 0.03], [h - 0.05, h + high], HUE.black);
  for (const k of [high - 0.03, 0.55]) kit.bar(look.plain, [a[0], a[1], a[2] + k], [b[0], b[1], b[2] + k], 0.05, HUE.black);
}

/** Height of the underside of the roof, so far from the middle of the track */
export const under = (way: Way, out: number) => ROOF.front - ((ROOF.front - ROOF.back) * (out - ROOF.out)) / (SIDES[way].rear - ROOF.out);

/** Dark red sheet over pale ribs, on dark steel: a beam at each column, and bars along it. */
export function* roofs(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  for (const way of WAYS) {
    const s = SIDES[way];
    const f = facing(way);
    const all = bays(s);
    let n = 0;
    for (const b of all) {
      const { u, room, notch } = b;
      const front = notch ? ROOF.notch : ROOF.out;
      const rear = room >= 0 ? s.room + 0.3 : s.rear;
      const h = (out: number) => under(way, out);
      const face = (m: THREE.Material, lift: number, up: boolean, tint: number, per: number, a = front, c = rear) => {
        const [o0, o1] = [across(way, a), across(way, c)];
        const [p, q] = [h(a) + lift, h(c) + lift];
        const v = (c - a) / per;
        const corners: P[] = [[u[0], o0, p], [u[1], o0, p], [u[1], o1, q], [u[0], o1, q]];
        if (up !== f > 0) kit.quad(m, corners[0], corners[1], corners[2], corners[3], tint, [0, 0, (u[1] - u[0]) / per, v]);
        else kit.quad(m, corners[1], corners[0], corners[3], corners[2], tint, [0, 0, (u[1] - u[0]) / per, v]);
      };
      face(look.seams, ROOF.deep, true, 0xffffff, 1.63);
      face(look.deck, 0.02, false, 0xe4e6e6, 1.2);
      // The red edge in front and a gutter behind.
      const top = h(front) + ROOF.deep;
      kit.box(look.plain, u, span(way, front - 0.07, front), [top - 0.3, top + 0.02], HUE.red);
      kit.box(look.plain, u, span(way, front, front + 0.1), [h(front) - 0.13, h(front) + 0.02], HUE.steel);
      kit.box(look.plain, u, span(way, rear, rear + 0.12), [h(rear) + 0.06, h(rear) + ROOF.deep + 0.01], HUE.redDark);
      if (notch) for (const x of [u[0], u[1]]) if (all.some((c) => !c.notch && (Math.abs(c.u[0] - x) < 0.02 || Math.abs(c.u[1] - x) < 0.02))) kit.box(look.plain, [x - 0.04, x + 0.04], span(way, ROOF.out - 0.07, front), [h(front) - 0.05, top + 0.02], HUE.red);
      // Bars along the roof, and pipes and cables beside them.
      for (const out of [3.15, 4.15, s.glass - 0.05]) if (out > front) kit.box(look.plain, u, span(way, out - 0.05, out + 0.05), [h(out) - 0.15, h(out) + 0.01], HUE.steel);
      kit.box(look.plain, u, span(way, 3.92, 3.97), [h(3.9) - 0.1, h(3.9) - 0.05], 0xa8aaa8);
      kit.box(look.plain, u, span(way, 4.02, 4.05), [h(4) - 0.08, h(4) - 0.05], 0x8f918f);
      if (room >= 0) kit.box(look.plain, u, span(way, s.room - 0.1, s.room), [h(s.room) - 0.24, h(s.room) + 0.02], HUE.steel);
      if (++n % 10 === 0) yield;
    }
    yield;
    // At each column: a beam that gets thinner towards the track, the column, and its foot of concrete.
    const ends = [...new Set(all.flatMap(({ u }) => u.map((x) => Math.round(x * 100) / 100)))].sort((a, b) => a - b);
    for (const u of ends) {
      const near = all.filter((b) => Math.abs(b.u[0] - u) < 0.02 || Math.abs(b.u[1] - u) < 0.02);
      const front = near.every((b) => b.notch) ? ROOF.notch : ROOF.out;
      const o = across(way, s.glass);
      const x = Math.min(Math.max(u, s.roof[0] + 0.12), s.roof[1] - 0.12);
      beam(kit, look, way, x, front + 0.1, s.glass, under(way, front), under(way, s.glass));
      kit.bar(look.plain, [x, o, under(way, s.glass) - 0.13], [x, across(way, s.rear - 0.05), under(way, s.rear) - 0.06], 0.12, HUE.steel, 0.16);
      kit.box(look.plain, [x - 0.11, x + 0.11], [o - 0.11, o + 0.11], [TOP + GLASS.feet - 0.02, under(way, s.glass)], HUE.steel);
      kit.box(look.plain, [x - 0.24, x + 0.24], [o - 0.24, o + 0.24], [TOP, TOP + GLASS.feet], HUE.pier);
    }
    // The ends of the roof, closed with red.
    for (const [x, d] of [[s.roof[0], -1], [s.roof[1], 1]] as const) {
      const [a, b] = [across(way, ROOF.out - 0.07), across(way, s.rear + 0.12)];
      const q: P[] = [[x + d * 0.03, a, under(way, ROOF.out) - 0.04], [x + d * 0.03, b, under(way, s.rear) - 0.04], [x + d * 0.03, b, under(way, s.rear) + ROOF.deep + 0.01], [x + d * 0.03, a, under(way, ROOF.out) + ROOF.deep + 0.01]];
      if ((d > 0) === (b > a)) kit.quad(look.plain, q[0], q[1], q[2], q[3], HUE.red); else kit.quad(look.plain, q[1], q[0], q[3], q[2], HUE.red);
    }
    yield;
  }
  yield* meshes(kit, 'Metropark roofs');
}

/** The ends of the seams over the red edge: only seen from close by, so they come and go with the furniture, and cast no shadow. */
export function* seams(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  for (const way of WAYS) {
    for (const { u, notch } of bays(SIDES[way])) {
      const front = notch ? ROOF.notch : ROOF.out;
      const top = under(way, front) + ROOF.deep;
      const count = Math.round(((u[1] - u[0]) / 1.63) * 4);
      for (let i = 0; i < count; i++) { const x = u[0] + ((i + 0.5) * (u[1] - u[0])) / count; kit.box(look.plain, [x - 0.02, x + 0.02], span(way, front, front + 0.3), [top, top + 0.05], 0x96504b); }
    }
    yield;
  }
  yield* meshes(kit, 'Metropark seams', [look.plain]);
}

function beam(kit: Kit, look: Look, way: Way, u: number, a: number, c: number, ha: number, hc: number) {
  const [o0, o1] = [across(way, a), across(way, c)];
  const w = 0.06;
  const side = (x: number, d: 1 | -1) => {
    const q: P[] = [[x, o0, ha - 0.16], [x, o1, hc - 0.42], [x, o1, hc + 0.01], [x, o0, ha + 0.01]];
    if ((d > 0) === (o1 > o0)) kit.quad(look.plain, q[0], q[1], q[2], q[3], HUE.steel); else kit.quad(look.plain, q[1], q[0], q[3], q[2], HUE.steel);
  };
  side(u + w, 1); side(u - w, -1);
  kit.bar(look.plain, [u, o0, ha - 0.16], [u, o1, hc - 0.42], 0.2, HUE.steel, 0.03);
  kit.box(look.plain, [u - w, u + w], [Math.min(o0, o0 + 0.02), Math.max(o0, o0 + 0.02)], [ha - 0.16, ha], HUE.steel);
}

/** What fills a bay of the glass wall */
export type Fill = 'plain' | 'violet' | 'amber' | 'door' | 'room' | 'hall';
/** Coloured glass in every sixth or seventh bay, never beside a door: where exactly is our own guess. */
export function fills(way: Way): Map<Bay, Fill> {
  const all = bays(SIDES[way]);
  const found = new Map<Bay, Fill>();
  let since = way === 'one' ? 2 : 3;
  let turn = way === 'one' ? 0 : 1;
  for (const b of all) {
    const wide = b.u[1] - b.u[0];
    if (b.door) found.set(b, 'door');
    else if (b.room >= 0) found.set(b, way === 'two' && b.room === HALL.room ? 'hall' : 'room');
    else if (++since > 5 && wide > 4.6 && !b.notch) { found.set(b, turn++ % 2 ? 'amber' : 'violet'); since = 0; } else found.set(b, 'plain');
  }
  return found;
}

/** A frame of dark bars with glass in it, from one place to another: `cols` columns, bars across at some heights above its foot. */
export function frame(kit: Kit, look: Look, [a, b]: [P, P], heights: number[], cols: number, glass: THREE.Material | null, { thick = 0.07, tint = HUE.steel as number, pic = [0, 0, 1, 1] as [number, number, number, number] } = {}) {
  const at = (t: number, h: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t + h];
  const [low, high] = [heights[0], heights[heights.length - 1]];
  for (let i = 0; i <= cols; i++) kit.bar(look.plain, at(i / cols, low), at(i / cols, high), thick, tint);
  for (const h of heights) kit.bar(look.plain, at(0, h), at(1, h), thick, tint, thick);
  if (glass) kit.quad(glass, at(0, low), at(1, low), at(1, high), at(0, high), 0xffffff, pic);
}

/** The glass walls behind both platforms, and the waiting rooms. */
export function* glazing(site: Site, look: Look): Making {
  // A kit for each platform, as a shape goes to the graphics card whole, in one frame.
  for (const way of WAYS) {
    const kit = new Kit(site.at);
    const s = SIDES[way];
    const f = facing(way);
    const o = across(way, s.glass);
    const bars = GLASS.bars;
    let n = 0;
    for (const [b, fill] of fills(way)) {
      const u: Flat = [b.u[0] + 0.14, b.u[1] - 0.14];
      const wide = u[1] - u[0];
      const cols = Math.max(Math.round(wide / 1.45), 1);
      // Seen from the track the picture runs from left to right.
      const ends: [P, P] = f > 0 ? [[u[1], o, TOP], [u[0], o, TOP]] : [[u[0], o, TOP], [u[1], o, TOP]];
      if (fill === 'plain') frame(kit, look, ends, bars, cols, look.glass);
      else if (fill === 'violet' || fill === 'amber') frame(kit, look, ends, [bars[0], bars[3]], 3, look.art, { pic: fill === 'violet' ? [0, 0, 0.5, 1] : [0.5, 0, 1, 1] });
      else if (fill === 'door') { for (const x of u) kit.box(look.plain, [x - 0.05, x + 0.05], [o - 0.05, o + 0.05], [TOP, TOP + GLASS.top], HUE.steel); kit.box(look.plain, u, [o - 0.04, o + 0.04], [TOP + 2.5, TOP + 2.6], HUE.steel); }
      if (++n % 12 === 0) yield;
    }
    for (const [i, r] of s.rooms.entries()) { if (way === 'two' && i === HALL.room) hall(kit, look, r); else room(kit, look, way, r, i); yield; }
    yield* meshes(kit, 'Metropark glass', [look.glass, look.art, look.sheet, look.lit, look.lamp, look.mesh]);
  }
}

/** A heated room behind the glass: pale pillars, doors at both ends of its front, a bench along the back, light. */
function room(kit: Kit, look: Look, way: Way, [a, b]: Flat, n: number) {
  const s = SIDES[way];
  const f = facing(way);
  const [front, back] = [s.glass, s.room];
  const o = (out: number) => across(way, out);
  const high = [0.48, 1.35, 2.2, GLASS.top];
  const put = (x0: P, x1: P, heights = high, cols = 2) => frame(kit, look, f > 0 ? [x1, x0] : [x0, x1], heights, cols, look.glass);
  const m = (a + b) / 2;
  // Its front: a door at each end, a pillar beside it, and low walls with glass between.
  for (const [door, pillar] of [[[a + 0.16, a + 1.3], a + 1.55], [[b - 1.3, b - 0.16], b - 1.55]] as [Flat, number][]) {
    frame(kit, look, f > 0 ? [[door[1], o(front), TOP], [door[0], o(front), TOP]] : [[door[0], o(front), TOP], [door[1], o(front), TOP]], [0.05, 2.15], 1, look.glass, { tint: 0x9fa3a2, thick: 0.1 });
    frame(kit, look, [[door[0], o(front), TOP], [door[1], o(front), TOP]], [2.3, GLASS.top], 1, look.glass);
    kit.box(look.plain, [pillar - 0.24, pillar + 0.24], [o(front) - 0.24, o(front) + 0.24], [TOP, under(way, front) - 0.4], HUE.wall);
  }
  const run: Flat = [a + 1.8, b - 1.8];
  put([run[0], o(front), TOP], [run[1], o(front), TOP], high, 6);
  kit.box(look.plain, run, [o(front) - 0.1, o(front) + 0.1], [TOP, TOP + 0.46], HUE.pier);
  // Back and sides.
  put([a + 0.1, o(back - 0.08), TOP], [b - 0.1, o(back - 0.08), TOP], high, 8);
  kit.box(look.plain, [a, b], [o(back - 0.1) - 0.1, o(back - 0.1) + 0.1], [TOP - 0.4, TOP + 0.46], HUE.pier);
  for (const x of [a + 0.08, b - 0.08]) {
    frame(kit, look, [[x, o(front), TOP], [x, o(back - 0.1), TOP]], high, 3, look.glass);
    kit.box(look.plain, [x - 0.08, x + 0.08], span(way, front, back), [TOP - 0.4, TOP + 0.46], HUE.pier);
  }
  for (const x of [a + 0.12, m, b - 0.12]) kit.box(look.plain, [x - 0.12, x + 0.12], [o(back - 0.12) - 0.12, o(back - 0.12) + 0.12], [TOP - 1.9, under(way, back)], HUE.steel);
  // Inside: lamps close below the ribs of the roof, benches, a map on a stand.
  const h = under(way, 7.2) - 0.04;
  for (const x of [a + 3, m, b - 3]) {
    kit.box(look.plain, [x - 0.66, x + 0.66], span(way, 6.86, 7.14), [h, h + 0.08], 0xc4c4be);
    kit.floor(look.lamp, [x - 0.6, x + 0.6], span(way, 6.9, 7.1), h - 0.02, -1);
  }
  for (const x of [m - 3, m + 3]) bench(kit, look, x, o(back - 0.75), f, 2.2);
  // Menlo Park is just up the road.
  if (way === 'one' && n === 5) bulb(kit, look, m, o(7.2), h);
  if (n % 2) { kit.box(look.plain, [m - 0.5, m + 0.5], [o(back - 0.5) - 0.03, o(back - 0.5) + 0.03], [TOP + 0.75, TOP + 2], HUE.black); kit.wall(look.sheet, [m - 0.46, m + 0.46], o(back - 0.5) + f * 0.036, [TOP + 0.79, TOP + 1.96], f, 0xffffff, uv('times')); }
}

/** A lamp of the oldest kind, on a long wire */
function bulb(kit: Kit, look: Look, u: number, o: number, h: number) {
  round(kit, look.plain, [u, o, h], [u, o, h - 0.62], 0.008, HUE.black, 5);
  round(kit, look.plain, [u, o, h - 0.62], [u, o, h - 0.7], 0.03, 0x9a7a3a, 8);
  for (const d of [-1, 1]) { kit.bar(look.lamp, [u, o + d * 0.006, h - 0.7], [u, o + d * 0.024, h - 0.83], 0.006); kit.bar(look.lamp, [u, o + d * 0.024, h - 0.83], [u, o, h - 0.86], 0.006); }
  for (const [a, b, r] of [[0.69, 0.74, 0.035], [0.74, 0.8, 0.06], [0.8, 0.87, 0.066], [0.87, 0.91, 0.045]]) round(kit, look.glass, [u, o, h - a], [u, o, h - b], r, 0xffffff, 10);
}

/** The way down to the tunnel: a stair behind a railing, with a painted wall at its foot, and the shaft of the lift. */
function hall(kit: Kit, look: Look, [a, b]: Flat) {
  const s = TWO;
  const o = (out: number) => across('two', out);
  const high = [0.48, 1.35, 2.2, GLASS.top];
  for (const x of [a + 0.08, b - 0.08]) frame(kit, look, [[x, o(s.glass), TOP], [x, o(s.room - 0.1), TOP]], high, 3, look.glass);
  frame(kit, look, [[a + 0.1, o(s.room - 0.08), TOP], [b - 0.1, o(s.room - 0.08), TOP]], high, 11, look.glass);
  kit.box(look.plain, [a, b], span('two', s.room - 0.2, s.room), [TOP - 0.4, TOP + 0.46], HUE.pier);
  for (const x of [a + 0.12, 103.6, b - 0.12]) kit.box(look.plain, [x - 0.12, x + 0.12], [o(s.room - 0.12) - 0.12, o(s.room - 0.12) + 0.12], [TOP - 1.9, under('two', s.room)], HUE.steel);
  // The lift, in the brick of the tower.
  const [l0, l1] = HALL.lift;
  kit.box(look.brick, [l0, l1], span('two', 5.15, 7.5), [TOP, under('two', 7)], 0xffffff, 1.6);
  kit.box(look.plain, [l0 + 0.85, l1 - 0.85], span('two', 5.11, 5.2), [TOP, TOP + 2.15], 0x8d9290);
  kit.box(look.plain, [(l0 + l1) / 2 - 0.01, (l0 + l1) / 2 + 0.01], span('two', 5.1, 5.15), [TOP, TOP + 2.15], 0x3a3d3d);
  // The well: as deep as the land lets it, and darker towards its foot.
  const [w0, w1] = HALL.well;
  const [near, far] = [s.glass + 0.55, s.room - 0.75];
  const deep = -0.62;
  const grey = (k: number) => Math.round(0xb4 * k) * 0x10101;
  const steps = 11;
  for (let i = 0; i < steps; i++) {
    const [x0, x1] = [w1 - (i + 1) * 0.3, w1 - i * 0.3];
    const h = TOP - ((i + 1) * (TOP - deep)) / steps;
    kit.floor(look.paving, [x0, x1], span('two', near, far), h, 1, grey(1 - i * 0.07));
    kit.cross(look.plain, x1, span('two', near, far), [h, h + (TOP - deep) / steps], -1, grey(0.8 - i * 0.055));
    kit.floor(look.plain, [x1 - 0.05, x1], span('two', near, far), h + (TOP - deep) / steps + 0.008, 1, HUE.yellow);
  }
  kit.floor(look.plain, [w0, w1 - steps * 0.3], span('two', near, far), deep, 1, grey(0.16));
  for (const [out, way] of [[near, 1], [far, -1]] as const) kit.wall(look.plain, [w0, w1], o(out), [deep, TOP], way, grey(0.52));
  kit.cross(look.sheet, w0 + 0.01, span('two', near, far), [deep + 0.35, TOP + 0.9], 1, 0xd8d8d8, uv('mural'));
  kit.box(look.plain, [w0 - 0.12, w0], span('two', near, far), [deep, TOP + 0.95], HUE.wall);
  // Panels of black mesh around it.
  for (const [p, q] of cuts([w0, w1], 1.8)) mesh(kit, look, [p, o(near - 0.05), TOP], [q, o(near - 0.05), TOP], 1.07);
}

/** A panel of fine black mesh in a frame */
export function mesh(kit: Kit, look: Look, a: P, b: P, high: number, post = true) {
  const up = ([u, o, h]: P, k: number): P => [u, o, h + k];
  if (post) for (const x of [a, b]) kit.box(look.plain, [x[0] - 0.035, x[0] + 0.035], [x[1] - 0.035, x[1] + 0.035], [x[2], x[2] + high + 0.03], HUE.black);
  for (const k of [0.1, high]) kit.bar(look.plain, up(a, k), up(b, k), 0.05, HUE.black, 0.07);
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  kit.quad(look.mesh, up(a, 0.1), up(b, 0.1), up(b, high), up(a, high), 0x303234, [0.03, 0.02, 0.03 + long * 0.42, 0.02 + high * 0.62]);
}

/** A black bench of slats, with its back away from the track it looks at */
export function bench(kit: Kit, look: Look, u: number, o: number, f: 1 | -1, long = 1.9) {
  const at = (x: number, w: number): Flat => (f > 0 ? [o + x, o + x + w] : [o - x - w, o - x]);
  const span: Flat = [u - long / 2, u + long / 2];
  for (let k = 0; k < 4; k++) kit.box(look.plain, span, at(-0.1 + k * 0.125, 0.095), [TOP + 0.43, TOP + 0.47], 0x26282a);
  for (let k = 0; k < 3; k++) kit.box(look.plain, span, at(-0.17 - k * 0.02, 0.03), [TOP + 0.55 + k * 0.13, TOP + 0.65 + k * 0.13], 0x26282a);
  for (const x of [span[0] + 0.15, span[1] - 0.15]) { kit.box(look.plain, [x - 0.03, x + 0.03], at(-0.15, 0.5), [TOP + 0.38, TOP + 0.43], HUE.black); kit.box(look.plain, [x - 0.03, x + 0.03], at(0.08, 0.06), [TOP, TOP + 0.4], HUE.black); kit.box(look.plain, [x - 0.03, x + 0.03], at(-0.19, 0.04), [TOP + 0.38, TOP + 0.92], HUE.black); }
}
