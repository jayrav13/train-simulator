/** Places the labels of stations on the map in Career, so that they cover neither each other, nor a station, nor, where possible, the line. */
import { clamp } from '../../sim/units';
import { brief, FONT, type Measure } from './names';
import type { Size } from './view';

export type Box = [left: number, top: number, right: number, bottom: number];
export interface Spot { x: number; y: number; wide: number; /** Labels with less of it are placed first */ rank: number }
/** `near` is where the pointer from the dot ends, at half the height */
export interface Label { left: number; top: number; near: number }

export const HIGH = 20;
/** Tried again this often, each time with the one first that fared worst. That can take 12 ms, so there is a number for while the map moves. */
export const TRIES = 40;
export const HASTY = 3;
/** More than this and a label is too far away, or covers too much */
const MOST = 330;
/** What it costs to leave one out, and what a good place costs at most */
const LOST = 1000;
/** The rank of one that is worth more than several others */
const PICKED = -2;
const FINE = 45;

/** Where a label may stand, as seen from its dot, best first. `side` 0 is above or below it. */
const PLACES = [1, -1, 0].flatMap((side) => [10, 22, 40, 64, 92, 124].flatMap((dx) => [0, 10, 20, 32, 46, 62, 80, 100, 122].flatMap((d) => (d ? [-d, d] : [0]))
  .filter((dy) => side || Math.abs(dy) >= 20)
  .map((dy) => ({ side, dx, dy, cost: (side ? dx : Math.abs(dx - 40) + 14) * 0.8 + Math.abs(dy) + (side < 0 ? 3 : 0) }))))
  .sort((a, b) => a.cost - b.cost);

type Pointer = [x0: number, y0: number, x1: number, y1: number];
/** Whether two straight lines cross */
function cross([a, b, c, d]: Pointer, [e, f, g, h]: Pointer): boolean {
  const side = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
  return side(a, b, c, d, e, f) * side(a, b, c, d, g, h) < 0 && side(e, f, g, h, a, b) * side(e, f, g, h, c, d) < 0;
}
/** Whether a pointer runs over the dot of another station */
function beside([x0, y0, x1, y1]: Pointer, { x, y }: Spot): boolean {
  const t = clamp(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1);
  return Math.hypot(x0 + (x1 - x0) * t - x, y0 + (y1 - y0) * t - y) < 5;
}
/** Whether a pointer runs through a label */
const through = (p: Pointer, [l, t, r, b]: Box) => cross(p, [l, t, r, b]) || cross(p, [l, b, r, t]);

/** `line` has points along the line, x and y in turn, and `taken` is what labels must keep clear of. Null where there is no room. */
export function placeLabels(spots: Spot[], line: number[], taken: Box[], width: number, height: number, tries = TRIES): (Label | null)[] {
  const order = spots.map((_, i) => i).sort((a, b) => spots[a].rank - spots[b].rank);
  let best: (Label | null)[] = [];
  let least = Infinity;
  for (let i = 0; i < tries; i++) {
    const { found, costs } = attempt(order);
    const sum = costs.reduce((a, b) => a + b, 0);
    if (sum < least) {
      least = sum;
      best = found;
    }
    const worst = order.reduce((a, b) => (costs[b] > costs[a] ? b : a), order[0]);
    // All of them are close to their dots.
    if (!spots.length || costs[worst] < FINE) break;
    order.splice(order.indexOf(worst), 1);
    order.unshift(worst);
  }
  return best;

  function attempt(all: number[]) {
    const found: (Label | null)[] = spots.map(() => null);
    const costs = spots.map((s) => (s.rank === PICKED ? 10 * LOST : LOST));
    const boxes = [...taken];
    const pointers: Pointer[] = [];
    for (const i of all) {
      const { x, y, wide } = spots[i];
      let least = MOST;
      let label: Label | null = null;
      for (const { side, dx, dy, cost: own } of PLACES) {
        if (own >= least) break;
        const left = side > 0 ? x + dx : side < 0 ? x - dx - wide : x - wide / 2 + dx - 40;
        const top = y + dy - HIGH / 2;
        const [right, bottom] = [left + wide, top + HIGH];
        if (left < 4 || top < 4 || right > width - 4 || bottom > height - 4) continue;
        if (boxes.some((b) => left < b[2] + 2 && right > b[0] - 2 && top < b[3] + 1 && bottom > b[1] - 1)) continue;
        if (spots.some((s, k) => k !== i && s.x > left - 6 && s.x < right + 6 && s.y > top - 5 && s.y < bottom + 5)) continue;
        const near = side > 0 ? left : side < 0 ? right : clamp(x, left + 6, right - 6);
        const pointer: Pointer = [x, y, near, y + dy];
        let cost = own;
        for (const p of pointers) if (cross(p, pointer)) cost += 200;
        spots.forEach((s, k) => { if (k !== i && beside(pointer, s)) cost += 60; });
        for (const b of boxes) if (through(pointer, b)) cost += 200;
        for (const p of pointers) if (through(p, [left, top, right, bottom])) cost += 200;
        for (let k = 0; k < line.length && cost < least; k += 2) if (line[k] > left - 3 && line[k] < right + 3 && line[k + 1] > top - 2 && line[k + 1] < bottom + 2) cost += 12;
        if (cost < least) {
          least = cost;
          label = { left, top, near };
        }
      }
      if (!label) continue;
      found[i] = label;
      costs[i] = least;
      boxes.push([label.left, label.top, label.left + wide, label.top + HIGH]);
      pointers.push([x, y, label.near, label.top + HIGH / 2]);
    }
    return { found, costs };
  }
}

export const NAME = `600 13px ${FONT}`;
/** Beside the name in a label: its padding and border, and an arrow with a mark for each way */
const PADDING = 12;
const MARK = 26;
/** The zoom buttons in the upper left corner, the scale in the lower right one, and north above that */
export const corners = ({ width, height }: Size): Box[] => [[0, 0, 186, 48], [width - 112, height - 34, width, height], [width - 34, 0, width, 38]];

export interface Named { id: string; name: string; x: number; y: number; marks: number }
export interface Placed { text: string; wide: number; at: Label | null }

/** A label for each station in sight. `ends` are the first and last of the line. */
export function nameStations(measure: Measure, seen: Named[], ends: string[], picked: string | null, line: number[], taken: Box[], { width, height }: Size, tries = TRIES): Placed[] {
  const layout = (short: boolean, first: string | null) => {
    const labels = seen.map(({ id, name, x, y, marks }, i) => {
      const text = short ? brief(name) : name;
      // The ends of the line first, then those with the least room around them
      const room = Math.min(999, ...seen.map((o, k) => (k === i ? 999 : Math.hypot(o.x - x, o.y - y))));
      return { x, y, text, wide: Math.ceil(measure(text, NAME)) + PADDING + marks * MARK, rank: id === first ? PICKED : ends.includes(id) ? -1 : room };
    });
    return placeLabels(labels, line, taken, width, height, tries).map((at, i): Placed => ({ text: labels[i].text, wide: labels[i].wide, at }));
  };
  const lost = (all: Placed[]) => all.some((p) => !p.at);
  let all = layout(false, null);
  if (lost(all)) all = layout(true, null);
  // The picked one plays no part until here: placed first, it can take the room that others need. It also stays where it was this way.
  const i = seen.findIndex((s) => s.id === picked);
  return i >= 0 && !all[i].at ? layout(true, picked) : all;
}
