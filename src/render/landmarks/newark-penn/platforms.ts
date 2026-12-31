import type { Making } from '../../geometry';
import { FIRST, Kit, LAST, NORTH, SOUTH, type Frame } from './frame';
import { SHADE, type Look } from './look';
import { EAST, EDGE, SLOT, WEST, section, type Section } from './plan';

/** Height of the platforms above the rails, as everywhere on the line, m */
export const TOP = 1.22;

/** The five platforms of the main level: their edges at a place, and whether a track runs along each. */
export const PLATFORMS: { name: string; from: number; to: number; east: (c: Section) => number; west: (c: Section) => number; tracks: [boolean, boolean] }[] = [
  { name: 'A', from: FIRST, to: LAST, east: (c) => c.east + 0.5, west: (c) => c.t.A - EDGE, tracks: [false, true] },
  { name: 'B', from: FIRST, to: LAST, east: (c) => c.t[1] + EDGE, west: () => SLOT.east, tracks: [true, true] },
  { name: 'C', from: FIRST, to: LAST, east: () => SLOT.west, west: () => -EDGE, tracks: [true, true] },
  { name: 'D', from: FIRST, to: LAST, east: (c) => c.t[3] + EDGE, west: (c) => c.t[4] - EDGE, tracks: [true, true] },
  { name: 'E', from: SOUTH + 0.8, to: LAST, east: (c) => c.t[5] + EDGE, west: (c) => c.west - 0.5, tracks: [true, false] },
];

/** Old concrete platforms with a worn yellow strip, their edges standing out over a dark gap. */
export function* platforms(f: Frame, look: Look): Making {
  const kit = new Kit(f);
  for (const p of PLATFORMS) {
    const cuts: number[] = [];
    for (let s = p.from; s < p.to; s += 4) cuts.push(s);
    cuts.push(p.to);
    const at = cuts.map((s) => section(f, s));
    for (let i = 0; i < cuts.length - 1; i++) {
      const s: [number, number] = [cuts[i], cuts[i + 1]];
      const [e0, e1, w0, w1] = [p.east(at[i]), p.east(at[i + 1]), p.west(at[i]), p.west(at[i + 1])];
      kit.floor(look.slab, s, [e0, w0, e1, w1], TOP, 1, [s[0] / 4, e0 / 4, s[1] / 4, w0 / 4], SHADE.floor);
      for (const [side, a, b, track] of [[1, e0, e1, p.tracks[0]], [-1, w0, w1, p.tracks[1]]] as const) {
        if (!track) continue;
        // The strip, worn through in places, and a steel edge for the feet.
        const strip: [number, number, number, number] = side > 0 ? [a + 0.14, a + 0.75, b + 0.14, b + 0.75] : [a - 0.75, a - 0.14, b - 0.75, b - 0.14];
        kit.floor(look.yellow, s, strip, TOP + 0.012, 1, [s[0] / 4, 0, s[1] / 4, 1], SHADE.floor);
        const nose: [number, number, number, number] = side > 0 ? [a, a + 0.14, b, b + 0.14] : [a - 0.14, a, b - 0.14, b];
        kit.floor(look.paint, s, nose, TOP + 0.006, 1, [s[0] / 2, 0, s[1] / 2, 0.07], 0x55554f);
        // The edge of the slab, the dark underside, and the wall set back below.
        kit.wall(look.slab, s, [a, b], [TOP - 0.26, TOP], -side as 1 | -1, [s[0] / 4, 0, s[1] / 4, 0.07], SHADE.deep);
        const back: [number, number] = [a + side * 0.4, b + side * 0.4];
        kit.floor(look.slab, s, side > 0 ? [a, back[0], b, back[1]] : [back[0], a, back[1], b], TOP - 0.26, -1, [0, 0, 1, 0.1], 0x33312d);
        kit.wall(look.slab, s, back, [-1, TOP - 0.26], -side as 1 | -1, [s[0] / 4, 0, s[1] / 4, 0.5], 0x4a4842);
      }
    }
    // The ends.
    for (const [i, front] of [[0, -1], [cuts.length - 1, 1]] as const) {
      kit.cross(look.slab, cuts[i], [p.east(at[i]), p.west(at[i])], [-1, TOP], front, [0, 0, 3, 0.5], SHADE.deep);
    }
    yield;
  }
  // The floor of the slot in which PATH's track M runs, from one end of the hall to the other.
  for (let s = SOUTH; s < NORTH; s += 8) {
    const to = Math.min(s + 8, NORTH);
    kit.floor(look.slab, [s, to], [SLOT.east - 0.4, SLOT.west + 0.4], -0.3, 1, [s / 4, 0, to / 4, 1], 0x4c4a45);
  }
  yield* kit.meshes(() => false);
}

export { EAST, WEST };
