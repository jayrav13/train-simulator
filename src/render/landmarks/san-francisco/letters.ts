import type * as THREE from 'three';
import type { Kit, P } from './kit';

/**
 * Solid letters, as of bent sheet, drawn as strips: no picture, so they are sharp from close by. Measured in
 * heights of a letter: x to the right as it is read, y up from the foot.
 */
type At = [x: number, y: number];
/** The two edges of a stroke, from one end to the other */
type Strip = [At, At][];

/** How wide a stroke is */
const T = 0.17;
const ROUND = 7;

/** Part of a ring, from one angle to another in quarter turns, 0 to the right and 1 up. `rx` and `ry` reach its outer edge. */
const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Strip => {
  const n = Math.ceil(Math.abs(to - from) * ROUND);
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return [[cx + rx * c, cy + ry * s], [cx + (rx - T) * c, cy + (ry - T) * s]];
  });
};
const level = (x0: number, x1: number, y: number): Strip => [[[x0, y], [x0, y + T]], [[x1, y], [x1, y + T]]];
const upright = (x: number, y0 = 0, y1 = 1): Strip => [[[x, y0], [x + T, y0]], [[x, y1], [x + T, y1]]];
/** A slanting stroke, cut off level at both ends */
const slant = (x0: number, y0: number, x1: number, y1: number, wide = T * 1.12): Strip => [[[x0, y0], [x0 + wide, y0]], [[x1, y1], [x1 + wide, y1]]];

const HALF = (1 + T) / 2;
export const LETTERS: Record<string, { wide: number; strokes: Strip[] }> = {
  S: { wide: 0.68, strokes: [[
    ...arc(0.34, 1 - HALF / 2, 0.34, HALF / 2, 0.35, 3),
    // The lower half turns the other way, so that its edges change sides.
    ...arc(0.34, HALF / 2, 0.34, HALF / 2, 1, -1.65).map(([a, b]): [At, At] => [b, a]).slice(1),
  ]] },
  A: { wide: 0.86, strokes: [slant(0, 0, 0.335, 1), slant(0.86 - T * 1.12, 0, 0.335, 1), level(0.17, 0.69, 0.22)] },
  N: { wide: 0.78, strokes: [upright(0), upright(0.78 - T), slant(0, 1, 0.78 - T * 1.25, 0, T * 1.25)] },
  F: { wide: 0.6, strokes: [upright(0), level(0, 0.6, 1 - T), level(0, 0.53, 0.44)] },
  R: { wide: 0.72, strokes: [
    upright(0), level(0, 0.41, 1 - T), level(0, 0.41, 0.42), arc(0.41, 0.71, 0.29, 0.29, -1, 1), slant(0.3, 0.44, 0.72 - T * 1.15, 0, T * 1.15),
  ] },
  C: { wide: 0.77, strokes: [arc(0.42, 0.5, 0.42, 0.5, 0.45, 3.55)] },
  I: { wide: T, strokes: [upright(0)] },
  O: { wide: 0.88, strokes: [arc(0.44, 0.5, 0.44, 0.5, 0, 4)] },
};
const GAP = 0.17;
const SPACE = 0.34;

/** Where each letter begins, in heights, and how long the whole text is */
export function set(text: string) {
  let x = 0;
  const at = [...text].map((c) => {
    const x0 = x;
    x += c === ' ' ? SPACE : LETTERS[c].wide + GAP;
    return x0;
  });
  return { at, wide: x - GAP };
}

/** Letters of height `high` that stand at `h`, to be read by somebody who looks along the track. `v` is their middle, and they reach `deep` on from `u`. */
export function write(kit: Kit, m: THREE.Material, text: string, { u, v, h, high, deep, tint }: { u: number; v: number; h: number; high: number; deep: number; tint: THREE.ColorRepresentation }) {
  const { at, wide } = set(text);
  [...text].forEach((c, k) => {
    if (c === ' ') return;
    // To the right is where `v` falls.
    const place = ([x, y]: At, back: boolean): P => [back ? u + deep : u, v + (wide / 2 - at[k] - x) * high, h + y * high];
    for (const strip of LETTERS[c].strokes) for (let i = 1; i < strip.length; i++) {
      const [[a, b], [d, e]] = [strip[i - 1], strip[i]];
      let p = [a, b, e, d];
      const turn = p.reduce((sum, [x, y], j) => { const [x1, y1] = p[(j + 1) % 4]; return sum + x * y1 - x1 * y; }, 0);
      /** Edges that the next piece of the stroke hides */
      let hidden = [i > 1, false, i < strip.length - 1, false];
      if (turn < 0) { p = p.toReversed(); hidden = [hidden[2], hidden[1], hidden[0], hidden[3]]; }
      const [front, back] = [p.map((x) => place(x, false)), p.map((x) => place(x, true))];
      kit.quad(m, front[0], front[1], front[2], front[3], tint);
      kit.quad(m, back[3], back[2], back[1], back[0], tint);
      for (let j = 0; j < 4; j++) if (!hidden[j]) { const n = (j + 1) % 4; kit.quad(m, back[j], back[n], front[n], front[j], tint); }
    }
  });
  return wide * high;
}
