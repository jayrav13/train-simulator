import { railed, type Building, type Deck, type Lid, type Platform, type Steel, type Tunnel } from '../route-file';
import type { Route } from '../sim/route';
import { roofPieces } from './roof-shape';
import type { Square } from './world-file';

/** A place in route coordinates: east, north, up */
export type Place = [number, number, number];

type Solid = Pick<Building, 'p' | 'z' | 'top'>;

/** Height of the walls and fences along a bridge, m */
const PARAPET = 1.5;
/** A view this far above a tunnel sees the hill from outside, m */
const HILL = 40;
/** A building over the line hides the train from above, however high the view: this is above all that are not an overview, m */
const ROOF = 130;
/** Top of a tunnel above the rails, m, as in tunnels.ts */
const CROWN = 7.2;
/** An arch or lift span as a box around its bars: wider than their middles, below the rails, and above its top, m */
const [BARS, SILL, CAP] = [0.6, 2, 2.8];
/** The towers of a lift span stand this far beyond its ends, m, as in steel.ts */
const TOWERS = 9.4;

/** A deck the chase camera goes under. `roof`: part of a building over the line, where it goes in also from high up, as the train would be hidden for long. Only an overview passes over. */
type Over = Pick<Deck, 'depth' | 'sections'> & { kind?: Deck['kind']; roof?: boolean };
interface Obstacles { buildings: Solid[]; decks: Over[]; blocks: Square['blocks']; tunnels?: Tunnel[]; steel?: Steel[]; lids?: Lid[]; barriers?: Square['barriers']; close?: Close[]; platforms?: Pick<Platform, 'roofs' | 'flights'>[]; /** Where no camera may be, though it may look past: the room around trains that stand at a station */ full?: Solid[] }

/**
 * Something slim that stands or hangs close beside a track, such as a column or the girder of a platform above:
 * a line on the map, of no length for a column, half as wide as `half`, from height z to top. It hides little
 * from afar, but the chase camera does not go down beside it if the other side of the train has more room.
 */
export interface Close { from: [x: number, y: number]; to: [x: number, y: number]; half: number; z: number; top: number }

/** Part of what holds the wires up, such as a pole or a beam over the tracks: a bar from one place to another, half as thick as `half`, m */
export interface Beam { from: Place; to: Place; half: number }

/** Room beside the train, to its left and right: up to the nearest thing from the middle of the track, m */
export interface Room { left: number; right: number }

type Bounds = { x0: number; x1: number; y0: number; y1: number };
/** What came with one square or station, or a part of it, and the rectangle it all lies in, so that what is far away is passed over at once */
type Group = Bounds & { walls: Box[]; bridges: Box[]; close: Close[]; full: Box[] };
/** All of one square or station, and the same in parts, so that only those near a place are searched */
type Whole = Bounds & { parts: Group[] };
/** Room around a camera that stands on a platform, m */
const ELBOW = 2.5;
/** How long and wide a part is, m */
const PART = 100;

/** The roof over the tunnel of another railway, as solid pieces */
const covered = (t: Lid) => t.slice(1).map((b, i): Solid => {
  const a = t[i];
  return { p: [[a[0], a[1]], [a[2], a[3]], [b[2], b[3]], [b[0], b[1]]], z: Math.min(a[5], b[5]), top: Math.max(a[4], b[4]) };
});
/** A low wall beside its tracks, which hides nothing from above */
const low = (w: NonNullable<Square['barriers']>[number]) => w.slice(1).map((b, i): Close => {
  const a = w[i];
  return { from: [a[0], a[1]], to: [b[0], b[1]], half: 0.1, z: Math.min(a[2], b[2]), top: Math.max(a[3], b[3]) };
});

/** Stairs up from a platform to a hall above, which hide the train from beside them */
const stairs = (p: Pick<Platform, 'flights'>) => (p.flights ?? []).filter((f) => f.open).flatMap(({ p: way, w }) => way.slice(1).map((b, i): Solid => {
  const a = way[i];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [ox, oy] = [(-(b[1] - a[1]) / l) * (w / 2), ((b[0] - a[0]) / l) * (w / 2)];
  return { p: [[a[0] - ox, a[1] - oy], [b[0] - ox, b[1] - oy], [b[0] + ox, b[1] + oy], [a[0] + ox, a[1] + oy]], z: Math.min(a[2], b[2]) - 0.5, top: Math.max(a[2], b[2]) + 0.2 };
}));

/** `walls` hide the train from anywhere, `bridges` are what the low camera goes under. */
const group = (walls: Box[], bridges: Box[], close: Close[] = [], full: Box[] = []): Group => {
  const g: Group = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, walls, bridges, close, full };
  const widen = (x0: number, x1: number, y0: number, y1: number) => {
    if (x0 < g.x0) g.x0 = x0;
    if (x1 > g.x1) g.x1 = x1;
    if (y0 < g.y0) g.y0 = y0;
    if (y1 > g.y1) g.y1 = y1;
  };
  for (const s of walls) widen(s.x0, s.x1, s.y0, s.y1);
  for (const s of bridges) widen(s.x0, s.x1, s.y0, s.y1);
  for (const s of full) widen(s.x0, s.x1, s.y0, s.y1);
  for (const { from: [ax, ay], to: [bx, by] } of close) widen(Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by));
  return g;
};
/** The same in parts of `PART` by where each thing begins. Every part is as wide as what is in it. */
const parted = (walls: Box[], bridges: Box[], close: Close[] = [], full: Box[] = []): Whole => {
  const cells = new Map<string, [Box[], Box[], Close[], Box[]]>();
  const cell = (x: number, y: number) => {
    const key = `${Math.floor(x / PART)} ${Math.floor(y / PART)}`;
    if (!cells.has(key)) cells.set(key, [[], [], [], []]);
    return cells.get(key)!;
  };
  for (const s of walls) cell(s.x0, s.y0)[0].push(s);
  for (const s of bridges) cell(s.x0, s.y0)[1].push(s);
  for (const s of close) cell(...s.from)[2].push(s);
  for (const s of full) cell(s.x0, s.y0)[3].push(s);
  const { x0, x1, y0, y1 } = group(walls, bridges, close, full);
  return { x0, x1, y0, y1, parts: [...cells.values()].map((c) => group(...c)) };
};
const near = (s: Bounds, x: number, y: number, reach: number) => s.x0 <= x + reach && s.x1 >= x - reach && s.y0 <= y + reach && s.y1 >= y - reach;

type Box = { b: Solid; x0: number; x1: number; y0: number; y1: number; bridge: boolean; /** The middle of a piece of tunnel, from one end to the other */ bore?: [x: number, y: number, toX: number, toY: number]; hall?: boolean; open?: boolean; roof?: boolean; /** A roof over a platform, or stairs up from one */ platform?: boolean; /** A railway bridge or viaduct */ deck?: boolean };

/** Finds whether buildings or bridges stand between two places. */
export class Sight {
  private readonly groups = new Map<Obstacles, Whole>();

  /** The parts that reach within some distance of a place */
  private parts(x: number, y: number, reach: number): Group[] {
    const some: Group[] = [];
    for (const whole of this.groups.values()) {
      if (near(whole, x, y, reach)) for (const g of whole.parts) if (near(g, x, y, reach)) some.push(g);
    }
    return some;
  }

  remove(square: Obstacles) { this.groups.delete(square); }

  /** `crown` gives the height of a hall's ceiling above the rails where it is not that of a tunnel. */
  add(square: Obstacles, crown?: (t: Tunnel) => number | undefined) {
    const { buildings, decks, blocks, tunnels = [], steel = [], lids = [], barriers = [], close = [], platforms = [], full = [] } = square;
    const spans = (some: Obstacles['decks']) => some.flatMap(({ depth, sections, roof }) => sections.slice(1).map((b, i): Solid & Pick<Box, 'roof'> => {
      const a = sections[i];
      return {
        p: [[a[0], a[1]], [a[2], a[3]], [b[2], b[3]], [b[0], b[1]]],
        z: Math.min(a[4], b[4]) - depth, top: Math.max(a[4], b[4]) + (roof ? ROOF : PARAPET), roof,
      };
    }));
    // Bridge piers and abutments: a box turned by an angle.
    const piers = blocks.map(([x, y, angle, along, across, z, top]): Solid => {
      const [c, s] = [Math.cos(angle) / 2, Math.sin(angle) / 2];
      return {
        p: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + u * along * c - v * across * s, y + u * along * s + v * across * c]),
        z, top,
      };
    });
    // Arches and lift spans, with the towers: the chase camera goes through between their sides.
    const frames = steel.map(({ kind, ends: [[ax, ay, az], [bx, by, bz]], half, high }): Solid => {
      const length = Math.hypot(bx - ax, by - ay);
      const [dx, dy] = [(bx - ax) / length, (by - ay) / length];
      const [more, side] = [kind === 'lift' ? TOWERS : BARS, half + BARS];
      return {
        p: [[-more, -side], [length + more, -side], [length + more, side], [-more, side]].map(([u, v]) => [ax + dx * u - dy * v, ay + dy * u + dx * v]),
        z: Math.min(az, bz) - SILL, top: Math.max(az, bz) + high + CAP,
      };
    });
    const box = (bridge: boolean) => (b: Solid): Box => {
      const [x, y] = [b.p.map((q) => q[0]), b.p.map((q) => q[1])];
      return { b, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y), bridge };
    };
    // The hill over a tunnel and to both sides of it.
    const hills = tunnels.flatMap((t) => t.sections.slice(1).flatMap((b, i): (Solid & Pick<Box, 'bore' | 'hall'>)[] => {
      const { sections, hall } = t;
      const a = sections[i];
      const out = ([lx, ly, rx, ry]: typeof a, u: number): [number, number] => [lx + (rx - lx) * u, ly + (ry - ly) * u];
      const part = (u: number, v: number, z: number) => ({ p: [out(a, u), out(a, v), out(b, v), out(b, u)], z: a[4] + z, top: a[4] + HILL });
      if (hall) return [{ ...part(0, 1, (crown?.(t) ?? CROWN) - 0.3), hall: true }];
      // A second tunnel may lie beside one for a single track.
      const beside = Math.hypot(a[2] - a[0], a[3] - a[1]) < 6 ? 0.55 : 1.5;
      return [{ ...part(0, 1, 6.9), bore: [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2] }, part(-beside, 0, -2), part(1, 1 + beside, -2)];
    }));
    // A rail bridge carries the tracks, so the chase camera is never under one, nor under the viaduct of another railway beside them.
    this.groups.set(square, parted([
      ...[...buildings, ...lids.flatMap(covered)].map(box(false)),
      ...spans(decks.filter(railed)).map((b) => ({ ...box(false)(b), deck: true })),
      ...[...roofPieces(platforms), ...platforms.flatMap(stairs)].map((b) => ({ ...box(false)(b), platform: true })),
    ], [
      ...spans(decks.filter((d) => !railed(d))).map((b) => ({ ...box(true)(b), roof: b.roof })),
      ...piers.map(box(true)),
      // One sees between the bars, so they only matter to `duck`.
      ...frames.map((b) => ({ ...box(true)(b), open: true })),
      ...hills.map((h) => ({ ...box(true)(h), bore: h.bore, hall: h.hall })),
    ], [...close, ...barriers.flatMap(low)], full.map(box(false))));
  }

  /** What stands within some distance, for many looks around the same place. Without `bridges`, what `clear` then looks past is left out, and so are the roofs over platforms without `roofs`. */
  around([x, y]: Place, reach: number, bridges = true, roofs = true): Sight {
    const some = new Sight();
    const key: Obstacles = { buildings: [], decks: [], blocks: [] };
    const [walls, spans, full]: Box[][] = [[], [], []];
    for (const g of this.parts(x, y, reach)) {
      for (const s of g.walls) if ((roofs || !s.platform) && near(s, x, y, reach)) walls.push(s);
      if (bridges) for (const s of g.bridges) if (near(s, x, y, reach)) spans.push(s);
      for (const s of g.full) if (near(s, x, y, reach)) full.push(s);
    }
    some.groups.set(key, parted(walls, spans, [], full));
    return some;
  }

  /** Whether a camera at a place would be in a standing train, or so close that it fills the picture */
  filled([x, y, z]: Place): boolean {
    for (const g of this.parts(x, y, 0)) {
      if (g.full.some((s) => s.x0 <= x && s.x1 >= x && s.y0 <= y && s.y1 >= y && z <= s.b.top && crosses(s.b, [x, y, z], [x, y, z + 0.01]))) return true;
    }
    return false;
  }

  /** Whether an arch or lift span is so close to a place that its bars would be all over the picture, though `walled` looks between them */
  framed([x, y]: Place): boolean {
    return this.parts(x, y, WALL).some((g) => g.bridges.some((s) => s.open && near(s, x, y, WALL)));
  }

  /** Whether trains stand at a station within some distance */
  trains({ x, y }: { x: number; y: number }, reach: number): boolean {
    return this.parts(x, y, reach).some((g) => g.full.some((s) => near(s, x, y, reach)));
  }

  /** Whether something slim, such as a column or a lamp, stands so close to a place that a camera there would look at nothing else */
  crowded([x, y, z]: Place): boolean {
    for (const g of this.parts(x, y, ELBOW)) {
      for (const { from: [ax, ay], to: [bx, by], half, z: foot, top } of g.close) {
        if (z < foot || z > top) continue;
        const [dx, dy] = [bx - ax, by - ay];
        const u = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0), 1);
        if (Math.hypot(ax + dx * u - x, ay + dy * u - y) < half + ELBOW) return true;
      }
    }
    return false;
  }

  /**
   * Which share of the picture of camera 3 is taken up by what stands higher than a camera and close to it, such as a wall,
   * a column or a roof, on average over some places in the middle of the picture. Once it is more than `limit`, it says 1.
   */
  walled(eye: Place, looks: Place[], limit = 1): number {
    const most = limit * looks.length * ACROSS.length * UPWARD.length;
    const solids: (Bounds & { b: Solid })[] = [];
    const add = (s: Bounds & { b: Solid }) => { if (s.b.top > eye[2] && near(s, eye[0], eye[1], WALL)) solids.push(s); };
    for (const g of this.parts(eye[0], eye[1], WALL)) {
      g.walls.forEach(add);
      for (const s of g.bridges) if (!s.open) add(s);
      for (const c of g.close) {
        const [[ax, ay], [bx, by]] = [c.from, c.to];
        const m = c.half * 1.5;
        const bounds = { x0: Math.min(ax, bx) - m, x1: Math.max(ax, bx) + m, y0: Math.min(ay, by) - m, y1: Math.max(ay, by) + m };
        // There can be hundreds, and only those near it need a shape.
        if (c.top > eye[2] && near(bounds, eye[0], eye[1], WALL)) solids.push({ b: slab(c), ...bounds });
      }
    }
    if (!solids.length) return 0;
    let taken = 0;
    for (const look of looks) {
      const [dx, dy, dz] = [look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]];
      const far = Math.hypot(dx, dy) || 1;
      const tall = Math.tan((lens(Math.hypot(far, dz)) * Math.PI) / 360);
      for (const u of ACROSS) for (const v of UPWARD) {
        const [across, up] = [u * tall * WINDOW, dz / far + v * tall];
        // No further than to the train
        const reach = Math.min(WALL / Math.hypot(1, across), far);
        const to: Place = [eye[0] + ((dx - dy * across) / far) * reach, eye[1] + ((dy + dx * across) / far) * reach, eye[2] + up * reach];
        const [x0, x1, y0, y1] = [Math.min(eye[0], to[0]), Math.max(eye[0], to[0]), Math.min(eye[1], to[1]), Math.max(eye[1], to[1])];
        if (solids.some((s) => s.x0 <= x1 && s.x1 >= x0 && s.y0 <= y1 && s.y1 >= y0 && crosses(s.b, eye, to)) && ++taken > most) return 1;
      }
    }
    return taken / (looks.length * ACROSS.length * UPWARD.length);
  }

  /**
   * Which share of the picture of camera 1 the buildings close to it take up, also those below it: from just above a roof, that hides what is beside the train.
   * With `all`, for a place to go to, standing trains, road bridges and what is slim count as well.
   */
  covered(eye: Place, focus: Place, aspect: number, all = false): number {
    const solids: Solid[] = [];
    for (const g of this.parts(eye[0], eye[1], WALL)) {
      // The bridge that carries the train is no roof.
      for (const s of g.walls) if (near(s, eye[0], eye[1], WALL) && !(s.deck && s.b.top < focus[2])) solids.push(s.b);
      if (!all) continue;
      for (const s of g.full) if (near(s, eye[0], eye[1], WALL)) solids.push(s.b);
      for (const s of g.bridges) if (!s.open && near(s, eye[0], eye[1], WALL)) solids.push(s.b);
      for (const c of g.close) if (Math.hypot((c.from[0] + c.to[0]) / 2 - eye[0], (c.from[1] + c.to[1]) / 2 - eye[1]) < WALL + Math.hypot(c.to[0] - c.from[0], c.to[1] - c.from[1]) / 2) solids.push(slab(c));
    }
    if (!solids.length) return 0;
    const [dx, dy, dz] = [focus[0] - eye[0], focus[1] - eye[1], focus[2] - eye[2]];
    const flat = Math.hypot(dx, dy) || 1;
    const far = Math.hypot(flat, dz);
    let taken = 0;
    for (const u of ACROSS) for (const v of LEVELS) {
      const [across, up] = [u * TALL * aspect, v * TALL];
      // Ahead on the map and up, for a metre along the middle of the picture
      const [on, rise] = [(flat - dz * up) / far, (dz + flat * up) / far];
      const reach = WALL / Math.hypot(1, across, up);
      const to: Place = [eye[0] + ((dx * on + dy * across) / flat) * reach, eye[1] + ((dy * on - dx * across) / flat) * reach, eye[2] + rise * reach];
      if (solids.some((s) => crosses(s, eye, to))) taken++;
    }
    return taken / (ACROSS.length * LEVELS.length);
  }

  /** Whether something slim, which `clear` looks past, stands between two places */
  screened(from: Place, to: Place): boolean {
    const [x0, x1] = [Math.min(from[0], to[0]), Math.max(from[0], to[0])];
    const [y0, y1] = [Math.min(from[1], to[1]), Math.max(from[1], to[1])];
    for (const whole of this.groups.values()) {
      if (whole.x0 > x1 || whole.x1 < x0 || whole.y0 > y1 || whole.y1 < y0) continue;
      for (const g of whole.parts) {
        if (g.x0 <= x1 && g.x1 >= x0 && g.y0 <= y1 && g.y1 >= y0 && g.close.some((c) => crosses(slab(c), from, to))) return true;
      }
    }
    return false;
  }

  /** `bridges` off looks past road and foot bridges, which the chase camera goes under by itself. */
  clear(from: Place, to: Place, bridges = true): boolean {
    const [x0, x1] = [Math.min(from[0], to[0]), Math.max(from[0], to[0])];
    const [y0, y1] = [Math.min(from[1], to[1]), Math.max(from[1], to[1])];
    const beside = (s: Bounds) => s.x0 <= x1 && s.x1 >= x0 && s.y0 <= y1 && s.y1 >= y0;
    const blocks = (s: Box) => !s.open && beside(s) && crosses(s.b, from, to);
    for (const whole of this.groups.values()) {
      if (beside(whole) && whole.parts.some((g) => beside(g) && (g.walls.some(blocks) || (bridges && g.bridges.some(blocks))))) return false;
    }
    return true;
  }

  /** The middle of the tunnel that a place is in, straight beside that place, east and north. */
  bore([x, y]: Place): [number, number] | null {
    let [best, middle]: [number, [number, number] | null] = [Infinity, null];
    for (const g of this.parts(x, y, 0)) {
      for (const { bore, x0, x1, y0, y1 } of g.bridges) {
        if (!bore || x0 > x || x1 < x || y0 > y || y1 < y) continue;
        const [mx, my, nx, ny] = bore;
        const l = Math.hypot(nx - mx, ny - my) || 1;
        const [dx, dy] = [(nx - mx) / l, (ny - my) / l];
        // The rectangles around two tunnels side by side overlap.
        const left = (y - my) * dx - (x - mx) * dy;
        if (Math.abs(left) < best) [best, middle] = [Math.abs(left), [x + dy * left, y - dx * left]];
      }
    }
    return middle;
  }

  /** Whether a place is below ground, in a tunnel or a hall. */
  buried([x, y]: Place): boolean {
    for (const g of this.parts(x, y, 0)) {
      if (g.bridges.some((o) => (o.bore || o.hall) && o.x0 <= x && o.x1 >= x && o.y0 <= y && o.y1 >= y)) return true;
    }
    return false;
  }

  /** The height of the ceiling of the hall that a place is in, or nothing. */
  ceiling([x, y]: Place): number | null {
    let low: number | null = null;
    for (const g of this.parts(x, y, 0)) {
      for (const o of g.bridges) {
        if (!o.hall || o.x0 > x || o.x1 < x || o.y0 > y || o.y1 < y || (low !== null && o.b.z >= low) || !crosses(o.b, [x, y, o.b.z], [x, y, o.b.z + 1])) continue;
        low = o.b.z;
      }
    }
    return low;
  }

  /** Whether a place is straight above or below part of a bridge. Between the bars of a steel one the view may go up and down. */
  spanned([x, y, z]: Place): boolean {
    for (const g of this.parts(x, y, 0)) {
      if (g.bridges.some((s) => !s.open && s.x0 <= x && s.x1 >= x && s.y0 <= y && s.y1 >= y && crosses(s.b, [x, y, s.b.z], [x, y, z < s.b.z ? s.b.z : s.b.top]))) {
        return true;
      }
    }
    return false;
  }

  /**
   * How far the chase camera must have come down for the bridges around it, 0 to 1. It is 1 while a bridge
   * is in the way of either view, and falls off with how far the train is from where that begins or ends.
   * `forward` is the way the train faces. With `over`, bridges well below the camera are passed over, and a building over the line only by an overview, which may begin also below it.
   * `through` says where the train runs through the steel bridge with some outline, in metres of track ahead of the
   * focus, or nothing for one on another track. Steel is minded by that alone: it never enters the view from the
   * side where the track curves away. Without `through`, as for an overview, no steel is minded.
   */
  duck(focus: Place, forward: [number, number], wanted: Offset, low: Offset, over: boolean, through?: (outline: Solid['p']) => [from: number, to: number] | null): number {
    const far = Math.max(Math.hypot(wanted[0], wanted[1]), Math.hypot(low[0], low[1])) + AROUND;
    // From further out the way down is longer, and so is the time for it.
    const long = LONG_RAMP * Math.sqrt(Math.max(far / NEAR, 1));
    let most = 0;
    for (const g of this.parts(focus[0], focus[1], far + long)) {
      for (const s of g.bridges) {
        const ramp = s.open ? long : (RAMP * long) / LONG_RAMP;
        if (!near(s, focus[0], focus[1], far + ramp)) continue;
        const { z, top } = s.b;
        const height = focus[2] + wanted[2];
        // Wholly above the view, or below what it looks at. In between it counts in part, as on a slope it comes and goes.
        // Under the ceiling of a tunnel or hall there is nothing beside the walls to look in from, however high it is. A building
        // is long and full of things, which only the low view keeps clear of: halfway down it would ride through them.
        const part = s.bore || s.hall || s.roof ? 1 : Math.min(1, Math.max(height, focus[2]) + 1.6 - z, top - focus[2]);
        // Nor can it ask for more than it counts.
        if (part <= Math.max(most, 0) || (s.roof ? !through : over && height > top + 1)) continue;
        // What is so far off that it could not add to what is there already is passed over before the arithmetic.
        if (!s.open && most > 0 && !near(s, focus[0], focus[1], far + ASIDE + ramp * (1 - most / part))) continue;
        const span = s.open ? through?.(s.b.p) : undefined;
        if (s.open && !span) continue;
        if (span) {
          const gap = Math.max(span[0] - Math.max(wanted[0], low[0], 0) - AROUND, Math.min(wanted[0], low[0], 0) - AROUND - span[1], 0);
          most = Math.max(most, part * (1 - gap / ramp));
        } else {
          // Further out the view is above it already.
          const share = wanted[2] > 0 ? Math.min((top + 1 - focus[2]) / wanted[2], 1) : 1;
          const view: Offset = share < 1 ? [wanted[0] * share, wanted[1] * share, 0] : wanted;
          // What only reaches the far end of the view, as on a curve, counts the more the further in it comes.
          const deep = Math.min((Math.abs(view[1]) + ASIDE - beside(s.b.p, focus, forward, Math.sign(view[1]))) / (SOFT * Math.abs(view[1]) + 1), 1);
          if (deep > 0) most = Math.max(most, part * deep * (1 - away(s.b.p, focus, forward, view) / ramp));
          most = Math.max(most, part * (1 - away(s.b.p, focus, forward, low) / ramp), part * (1 - aside(s.b.p, focus, forward, low, ramp)));
        }
        if (most >= 1) return 1;
      }
    }
    return most * most * (3 - 2 * most);
  }

  /**
   * How much room there is on each side of the track for a camera coming in low, for each stretch of it: from and
   * to, in metres forward of the focus. `track` says how far left of the line straight ahead it lies there.
   */
  room(focus: Place, [fx, fy]: [number, number], stretches: [from: number, to: number][], height: number, track: (forward: number) => number): Room[] {
    const rooms = stretches.map((): Room => ({ left: Infinity, right: Infinity }));
    const reach = Math.max(...stretches.flat().map(Math.abs)) + 12;
    for (const g of this.parts(focus[0], focus[1], reach)) {
      for (const { from, to, half, z, top } of g.close) {
        const [ax, ay, bx, by] = [from[0] - focus[0], from[1] - focus[1], to[0] - focus[0], to[1] - focus[1]];
        const [au, bu] = [ax * fx + ay * fy, bx * fx + by * fy];
        if (Math.min(au, bu) > reach || Math.max(au, bu) < -reach || top < focus[2] - 0.5 || z > focus[2] + height + HEAD) continue;
        const [av, bv] = [ay * fx - ax * fy, by * fx - bx * fy];
        rooms.forEach((room, i) => {
          const [lo, hi] = stretches[i];
          if (Math.min(au, bu) > hi || Math.max(au, bu) < lo) return;
          // Both ends of the part of it along this stretch
          for (const end of [Math.min(Math.max(au, lo), hi), Math.min(Math.max(bu, lo), hi)]) {
            const v = (au === bu ? av : av + ((bv - av) * (end - au)) / (bu - au)) - track(end);
            if (v > 0) room.left = Math.min(room.left, v - half);
            else room.right = Math.min(room.right, -v - half);
          }
        });
      }
    }
    return rooms;
  }
}

/** A place beside the locomotive: metres forward and to the left of the focus, and above it */
export type Offset = [forward: number, left: number, up: number];

/** Distance along the line over which the camera comes down before a bridge and rises after it, for a view up to NEAR, m */
const RAMP = 60;
/** The same at a steel bridge, which is long and often taken at full speed, m */
const LONG_RAMP = 100;
/** For a view up to this far from the train, m */
const NEAR = 50;
/** Things this far above the camera are still beside its view, m */
const HEAD = 1;
/** What reaches only this much of the way from the far end of the view to the train counts in part */
const SOFT = 0.35;
/** Room kept along and across the line from the focus to the camera: half a locomotive, and some air, m */
const [AROUND, ASIDE] = [9, 2.5];
/** How far beside the low view a bridge still counts in part, m */
const FADE = 10;

/** How far to one side of the line straight ahead an outline begins, m: nothing for one that crosses it. */
function beside(p: [number, number][], focus: Place, [fx, fy]: [number, number], side: number): number {
  let least = Infinity;
  for (const [x, y] of p) least = Math.min(least, ((y - focus[1]) * fx - (x - focus[0]) * fy) * side);
  return Math.max(least, 0);
}

/**
 * How far an outline is from the low view, 0 to 1 and more: sideways as a share of `FADE`, along the track of `ramp`.
 * A bridge that runs beside the track, and not across it, comes and goes sideways.
 */
function aside(p: [number, number][], focus: Place, [fx, fy]: [number, number], [ahead, left]: Offset, ramp: number): number {
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of p) {
    const [a, b] = [x - focus[0], y - focus[1]];
    const [u, v] = [a * fx + b * fy, b * fx - a * fy];
    [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
  }
  const along = Math.max(u0 - Math.max(ahead, 0) - AROUND, Math.min(ahead, 0) - AROUND - u1, 0);
  const across = Math.max(v0 - Math.max(left, 0) - ASIDE, Math.min(left, 0) - ASIDE - v1, 0);
  return along / ramp + across / FADE;
}

/**
 * How far the train can move, either way, before the line from the focus to the camera meets an outline, m.
 * The line is taken to be `AROUND` longer at each end and `ASIDE` wide.
 */
export function away(p: [number, number][], focus: Place, [fx, fy]: [number, number], [ahead, left]: Offset): number {
  // The least and most the train can have moved on while the two overlap.
  let [from, to] = [Infinity, -Infinity];
  const meet = (u: number, v: number) => {
    // The part of the line within `ASIDE` of this point, from 0 at the focus to 1 at the camera.
    let [t0, t1] = [0, 1];
    if (Math.abs(left) > 1e-6) {
      const [a, b] = [(v - ASIDE) / left, (v + ASIDE) / left];
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    } else if (Math.abs(v) > ASIDE) return;
    if (t0 > t1 + 1e-9) return;
    from = Math.min(from, u - Math.max(ahead * t0, ahead * t1));
    to = Math.max(to, u - Math.min(ahead * t0, ahead * t1));
  };
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = [p[j][0] - focus[0], p[j][1] - focus[1]];
    const [bx, by] = [p[i][0] - focus[0], p[i][1] - focus[1]];
    const [au, av] = [ax * fx + ay * fy, ay * fx - ax * fy];
    const [bu, bv] = [bx * fx + by * fy, by * fx - bx * fy];
    meet(bu, bv);
    // Where the edge crosses the sides of the strip around either end of the line.
    for (let k = 0; k < 4; k++) {
      const v = (k < 2 ? 0 : left) + (k % 2 ? ASIDE : -ASIDE);
      if ((av - v) * (bv - v) < 0) meet(au + ((bu - au) * (v - av)) / (bv - av), v);
    }
  }
  return Math.max(from - AROUND, -to - AROUND, 0);
}

/** Where a route runs in at one end of a steel bridge and out at the other, given its outline, or nothing if it passes by. */
export function runsThrough(route: Route, [a, b, c, d]: [number, number][]): [from: number, to: number] | null {
  const [ax, ay, bx, by] = [(a[0] + d[0]) / 2, (a[1] + d[1]) / 2, (b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
  const [from, to] = route.locate([[ax, ay], [bx, by]]);
  const p = route.position((from + to) / 2);
  const beside = Math.abs((p.x - ax) * (by - ay) - (p.y - ay) * (bx - ax)) / Math.hypot(bx - ax, by - ay);
  return to > from && beside < Math.hypot(d[0] - a[0], d[1] - a[1]) / 2 ? [from, to] : null;
}

/** Something slim as a prism */
function slab({ from: [ax, ay], to: [bx, by], half, z, top }: Close): Solid {
  const l = Math.hypot(bx - ax, by - ay);
  const [u, v] = l ? [((bx - ax) / l) * half, ((by - ay) / l) * half] : [half, 0];
  return { p: [[ax - u + v, ay - v - u], [bx + u + v, by + v - u], [bx + u - v, by + v + u], [ax - u - v, ay - v + u]], z, top };
}

/** Whether a straight line meets a prism. */
function crosses({ p, z, top }: Solid, a: Place, b: Place): boolean {
  // The part of the line between the floor and roof heights.
  let [t0, t1] = [0, 1];
  const rise = b[2] - a[2];
  if (Math.abs(rise) < 1e-6) {
    if (a[2] < z || a[2] > top) return false;
  } else {
    const [u, v] = [(z - a[2]) / rise, (top - a[2]) / rise];
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return false;
  }
  // Plain numbers, as this is asked some hundred thousand times for one place of camera 3
  const ax = a[0] + (b[0] - a[0]) * t0, ay = a[1] + (b[1] - a[1]) * t0;
  const bx = a[0] + (b[0] - a[0]) * t1, by = a[1] + (b[1] - a[1]) * t1;
  const ux = bx - ax, uy = by - ay;
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const cx = p[i][0], cy = p[i][1], dx = p[j][0], dy = p[j][1];
    if (cy > ay !== dy > ay && ax < ((dx - cx) * (ay - cy)) / (dy - cy) + cx) inside = !inside;
    if (ux * (cy - ay) - uy * (cx - ax) > 0 !== ux * (dy - ay) - uy * (dx - ax) > 0
      && (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx) > 0 !== (dx - cx) * (by - cy) - (dy - cy) * (bx - cx) > 0) return true;
  }
  return inside;
}

/** Where the chase camera sits around the locomotive. */
export interface Orbit { yaw: number; pitch: number; distance: number }

/** Camera place for an orbit. `behind` is the direction from the train's nose to its tail, east and north. */
export function orbitPlace(focus: Place, behind: [number, number], { yaw, pitch, distance }: Orbit): Place {
  const angle = Math.atan2(behind[1], behind[0]) + yaw;
  const flat = Math.cos(pitch) * distance;
  return [focus[0] + Math.cos(angle) * flat, focus[1] + Math.sin(angle) * flat, focus[2] + Math.sin(pitch) * distance];
}

/** Room kept between the chase camera and a wall beside it, m */
const ROOM = 3;

/** Whether a view shows the whole locomotive, now and once the train is `ahead` metres further, with some room beside it. */
export function shows(sight: Sight, focus: Place, behind: [number, number], o: Orbit, ahead = 0, bridges = false, room = ROOM): boolean {
  const camera = orbitPlace(focus, behind, o);
  const [x, y] = [camera[0] - focus[0], camera[1] - focus[1]];
  const flat = Math.hypot(x, y) || 1;
  return [0, ahead].every((on) => [-8, 0, 8].every((d) => [-room, 0, room].every((side) => {
    const [u, v] = [behind[0] * -on, behind[1] * -on];
    if (!d && !side && sight.filled([camera[0] + u, camera[1] + v, camera[2]])) return false;
    const from: Place = [focus[0] + u + behind[0] * d, focus[1] + v + behind[1] * d, focus[2]];
    return sight.clear(from, [camera[0] + u - (y / flat) * side, camera[1] + v + (x / flat) * side, camera[2]], bridges);
  })));
}

/**
 * The wanted view if nothing is in the way, otherwise the most similar one that shows the whole locomotive.
 * With `ahead`, it must also do so once the train is that many metres further, so the view moves away in time.
 * `kept` is the view in use instead of the wanted one, which stays for as long as it does. With `roofs`, those over
 * platforms count as well, and where nothing else is in the way the other side of the train comes first.
 */
export function clearOrbit(sight: Sight, focus: Place, behind: [number, number], wanted: Orbit, bridges = true, ahead = 0, kept?: Orbit, roofs = true): Orbit {
  const reach = wanted.distance + Math.abs(ahead) + 20;
  const beside = sight.around(focus, reach, bridges, roofs);
  const good = (o: Orbit, far: number, room: number) => shows(beside, focus, behind, o, far, bridges, room);
  // Where there is no room to spare, a view that is clear for now will do.
  for (const [far, room] of [[ahead, ROOM], [0, 0]]) {
    if (good(wanted, far, room)) return wanted;
    if (kept && good(kept, far, room)) return kept;
    const across = { ...wanted, yaw: -wanted.yaw };
    if (roofs && good(across, far, room) && shows(sight.around(focus, reach, bridges, false), focus, behind, wanted, far, bridges, room)) return across;
    // Lower first, to look in under a building over the tracks; then closer; then from the other side.
    for (const yaw of [wanted.yaw, -wanted.yaw]) {
      for (const size of [1, 0.8, 0.6, 0.45]) {
        for (const pitch of [wanted.pitch, 0.14, 0.08, 0.04]) {
          const o = { yaw, pitch: Math.min(pitch, wanted.pitch), distance: Math.max(wanted.distance * size, 12) };
          if (good(o, far, room)) return o;
        }
      }
    }
  }
  // Nothing shows all of it. Then at least not from inside a standing train, but from just above.
  for (const pitch of [wanted.pitch, ...ABOVE.filter((p) => p > wanted.pitch)]) {
    const o = { ...wanted, pitch };
    const [x, y, z] = orbitPlace(focus, behind, o);
    if (![0, ahead].some((on) => beside.filled([x - behind[0] * on, y - behind[1] * on, z]))) return pitch === wanted.pitch ? wanted : o;
  }
  return wanted;
}

/** How far up it looks from instead, in turn, rad */
const ABOVE = [0.12, 0.2, 0.3, 0.45];

/** The most the chase view turns for a pole, and by how much at a time, rad */
const [TURN, LITTLE] = [0.32, 0.04];
/** A pole nearer than this to the middle of the picture is in front of the locomotive, as a slope; how far off it should be after a turn, if it can; and half its width with some air, m */
const [BEFORE, WELL, HALF_POLE] = [0.16, 0.3, 0.45];

/** Whether a pole of the wires is in front of the locomotive, or closer than a slope of `edge` to the middle of the picture. */
export function poleBefore(poles: [number, number][], focus: Place, [x, y]: Place, edge = BEFORE): boolean {
  const far = Math.hypot(focus[0] - x, focus[1] - y) || 1;
  const [u, v] = [(focus[0] - x) / far, (focus[1] - y) / far];
  return poles.some(([px, py]) => {
    const on = (px - x) * u + (py - y) * v;
    return on > -0.5 && on < far + 10 && Math.abs((px - x) * v - (py - y) * u) < edge * on + HALF_POLE;
  });
}

/** How far to turn a view of a standing train so that no pole of the wires is in front of the locomotive, rad: the
 *  least that does, or 0. It stays on its side. `drawn` is where the camera is for a view, as it may have come down a little for a bridge. */
export function turnAside(sight: Sight, poles: [number, number][], focus: Place, behind: [number, number], view: Orbit, drawn: (o: Orbit) => Place): number {
  if (!poleBefore(poles, focus, drawn(view))) return 0;
  const near = poles.filter(([x, y]) => Math.hypot(x - focus[0], y - focus[1]) < view.distance + 40);
  const around = sight.around(focus, view.distance + 20, false);
  // Where the view has no room to spare from a building, neither needs the other.
  const room = shows(around, focus, behind, view) ? ROOM : 0;
  for (const edge of [WELL, BEFORE]) {
    for (let by = LITTLE; by <= TURN; by += LITTLE) {
      for (const turn of [by, -by]) {
        const o = { ...view, yaw: view.yaw + turn };
        // Neither straight behind the train nor to its other side
        if (Math.sin(o.yaw) * Math.sin(view.yaw) <= 0 || Math.abs(Math.sin(o.yaw)) < 0.1) continue;
        if (!poleBefore(near, focus, drawn(o), edge) && shows(around, focus, behind, o, 0, false, room)) return turn;
      }
    }
  }
  return 0;
}

/** What of the wires is nearer to the camera than this can lie across the picture, and nothing nearer than `LENS` is drawn, m */
const [CLOSE, LENS] = [30, 0.5];
/** Half the height of the picture of camera 1, as a slope */
const TALL = 0.466;
/** More of the picture than this behind bars close to the lens, and the view of a standing train moves */
const BARRED = 0.025;
/** What it may change then: turn by so much, look from higher or lower, rad, and from further or nearer, as a factor */
const [TURNS, LIFTS, SIZES] = [[0, 0.08, -0.08, 0.16, -0.16, 0.24, -0.24, 0.32, -0.32], [0, 0.06, -0.06, 0.12, -0.12, 0.18], [1, 0.9, 1.1, 0.8, 1.2, 0.7, 1.3]];
/** What moving costs: a whole `TURN`, or as much of the other two, against 1% of the picture behind bars */
const [UP, SIZE, PERCENT] = [0.25, 0.4, 0.3];

/** Those that reach within some distance of a place, m, by the middle of each, as a beam can be long */
export const barsNear = (bars: Beam[], [x, y]: Place, reach = CLOSE) => bars.filter(({ from, to }) => Math.hypot((from[0] + to[0]) / 2 - x, (from[1] + to[1]) / 2 - y) < reach + Math.hypot(to[0] - from[0], to[1] - from[1]) / 2);

/** Which share of the picture of camera 1 bars close to the lens take up. `aspect`: how much wider than high the window is */
export function barred(bars: Beam[], eye: Place, focus: Place, aspect: number): number {
  const broad = TALL * aspect;
  const far = Math.hypot(focus[0] - eye[0], focus[1] - eye[1], focus[2] - eye[2]) || 1;
  const [fx, fy, fz] = [(focus[0] - eye[0]) / far, (focus[1] - eye[1]) / far, (focus[2] - eye[2]) / far];
  const flat = Math.hypot(fx, fy) || 1;
  /** Ahead of the camera, to its right and up */
  const seen = ([x, y, z]: Place): Place => {
    const [a, b, c] = [x - eye[0], y - eye[1], z - eye[2]];
    const on = (a * fx + b * fy) / flat;
    return [a * fx + b * fy + c * fz, (a * fy - b * fx) / flat, c * flat - on * fz];
  };
  let sum = 0;
  for (const { from, to, half } of bars) {
    const [a, b] = [seen(from), seen(to)];
    // The part of it within the picture: each of these is above 0 there.
    let [t0, t1] = [0, 1];
    for (const inside of [(p: Place) => p[0] - LENS, (p: Place) => CLOSE - p[0], (p: Place) => broad * p[0] - p[1], (p: Place) => broad * p[0] + p[1], (p: Place) => TALL * p[0] - p[2], (p: Place) => TALL * p[0] + p[2]]) {
      const [u, v] = [inside(a), inside(b)];
      if (u < 0 && v < 0) { t1 = -1; break; }
      if (u < 0) t0 = Math.max(t0, u / (u - v));
      else if (v < 0) t1 = Math.min(t1, u / (u - v));
    }
    if (t1 <= t0) continue;
    const at = (t: number) => a.map((v, i) => v + (b[i] - v) * t);
    const [p, q] = [at(t0), at(t1)];
    // Its width on the picture changes evenly from one end to the other.
    sum += Math.hypot(q[1] / q[0] - p[1] / p[0], q[2] / q[0] - p[2] / p[0]) * half * (1 / p[0] + 1 / q[0]);
  }
  return sum / (4 * TALL * broad);
}

/**
 * How to move a view of a standing train for the wires: aside, so that no pole is in front of the locomotive (`turnAside`),
 * and where beams or poles close to the lens then still take up much of the picture, a little in any way: what moves it
 * least for what it clears. Says what to add to the view.
 */
export function clearWires(sight: Sight, poles: [number, number][], bars: Beam[], focus: Place, behind: [number, number], view: Orbit, aspect: number, drawn: (o: Orbit) => Place): Orbit {
  const aside: Orbit = { yaw: turnAside(sight, poles, focus, behind, view, drawn), pitch: 0, distance: 0 };
  const moved = (by: Orbit): Orbit => ({ yaw: view.yaw + by.yaw, pitch: view.pitch + by.pitch, distance: view.distance + by.distance });
  const reach = view.distance * 1.3 + CLOSE;
  const near = barsNear(bars, focus, reach);
  const now = barred(near, drawn(moved(aside)), focus, aspect);
  if (now < BARRED) return aside;
  const close = poles.filter(([x, y]) => Math.hypot(x - focus[0], y - focus[1]) < reach);
  const around = sight.around(focus, reach, false);
  const room = shows(around, focus, behind, moved(aside)) ? ROOM : 0;
  const before = poleBefore(close, focus, drawn(moved(aside)));
  let [best, least] = [aside, now * 100 * PERCENT + Math.abs(aside.yaw) / TURN];
  for (const yaw of TURNS) for (const pitch of LIFTS) for (const size of SIZES) {
    const cost = Math.abs(yaw) / TURN + Math.abs(pitch) / UP + Math.abs(size - 1) / SIZE;
    if (cost >= least) continue;
    const by: Orbit = { yaw, pitch, distance: view.distance * (size - 1) };
    const o = moved(by);
    if (o.pitch < LOWEST || o.distance < NEAREST || Math.sin(o.yaw) * Math.sin(view.yaw) <= 0 || Math.abs(Math.sin(o.yaw)) < 0.1) continue;
    const eye = drawn(o);
    const all = cost + barred(near, eye, focus, aspect) * 100 * PERCENT;
    if (all < least && (before || !poleBefore(close, focus, eye)) && shows(around, focus, behind, o, 0, false, room)) [best, least] = [by, all];
  }
  return best;
}
/** No lower, rad, nor nearer, m, does it go by itself for that */
const [LOWEST, NEAREST] = [0.04, 12];

/** Height of the trackside camera above the rails, m */
const STAND = 3;
/** And in a tunnel, from the middle of the track, m */
const TIGHT = 2.35;
/** Where along a tunnel to stand for a train that stands, from its nose, m */
const WALLS = [150, 120, 90, 60, 40, 25, 15, -35, -50, -70];
/** Distance of the trackside camera from the player's track, and the least from any track, m */
const [BESIDE, CLEAR] = [11, 5];
/** A standing locomotive is small from further away than this, which is then only for where nothing closer shows it, m */
const FURTHEST = 250;

/** Something higher than camera 3 and within this of it takes up its picture, m; where in the picture that is looked for, as shares of half its width and height; and how much wider than high a window usually is */
const [WALL, ACROSS, UPWARD, WINDOW] = [20, [-0.9, -0.7, -0.5, -0.3, -0.1, 0.1, 0.3, 0.5, 0.7, 0.9], [-0.5, 0, 0.5], 1.6];
/** The same as `UPWARD` for camera 1, which looks down on what is close to it */
const LEVELS = [-0.9, -0.7, -0.5, -0.3, -0.1, 0.1, 0.3, 0.5, 0.7, 0.9];
/** More of the picture than this behind such things is too much, if another place has less by so much */
export const [WALLED, LESS] = [0.1, 0.05];
/** A place for a train on its way is looked for this far ahead of it, and matters until the locomotive is so far past: then the coaches still go by, m */
const [LEAD, PAST] = [180, 200];
/** And it is at most about one support further on, or a train that stops would be small, and no nearer to a train on its way than this, m */
const [SPAN, EARLY] = [100, 100];
/** Where the train is hidden for more of its way everywhere, a place may hide it for this much more of it */
const MORE = 0.05;
/** How high the picture of camera 3 is, in degrees, for a train so far away, m */
export const lens = (far: number) => Math.min(Math.max(2400 / far, 12), 55);

/** Less of its way in sight than this is too little for a train that comes past */
const HIDDEN = 0.7;
/** Where on its platform to stand for a train that other trains hide from everywhere else: from its nose, and how far from the middle of its track, or of any other, m */
const [ALONG, EDGE, MARGIN] = [[-45, -60, -75, -90, -35, -110, -25, 15], [3.2, 3.6, 4, 2.8], 2.7];
/** And where for one that a wall or a row of columns hides from beside the line: so far ahead of its nose, m. The further, the longer it can stay as the train leaves, and `lens` makes the train as large from there */
const AHEAD = [120, 100, 80, 60, 50, 40];
/** So many of the five points of `screenedAt` are a row of columns, and not only one of them */
export const ROW = 3;

export interface Spot { s: number; place: Place; seen: number; /** Close beside the track: good for a train that stands, until it comes near */ edge?: boolean }

/** Whether the whole locomotive is in sight from a place, with its nose at some chainage */
export function sees(sight: Sight, route: Route, from: Place, nose: number): boolean {
  return [-18, -10, -2].every((d) => { const t = route.position(nose + d); return sight.clear(from, [t.x, t.y, t.z + 2.5]); });
}

/** Which share of the picture a wall or the like takes from a place while a train stands with its nose at some chainage */
export function walledAt(sight: Sight, route: Route, from: Place, nose: number): number {
  const t = route.position(Math.max(nose - 10, 0));
  return sight.walled(from, [[t.x, t.y, t.z + 2]]);
}

/** Of five points along the locomotive, how many something slim hides, such as a row of columns */
export function screenedAt(sight: Sight, route: Route, from: Place, nose: number): number {
  return [-18, -14, -10, -6, -2].filter((d) => { const t = route.position(nose + d); return sight.screened(from, [t.x, t.y, t.z + 2.5]); }).length;
}

/**
 * A place beside the line to watch the train pass, midway between two wire supports near a chainage, or as far
 * on as the line goes. The first choice is to the right of the train; others are the left, beyond any other tracks,
 * and the spans around it. `seen` is the share of the way past that the locomotive is in sight. `nose` is where a
 * train stands: a place that shows it there comes before all others. One with a wall or the like close by, which would
 * fill much of the picture, is only taken if no other shows the train as well.
 * A standing train that a wall or a row of columns hides even from the best of them is seen from its platform, a little ahead of it.
 */
export function trackside(sight: Sight, route: Route, near: number, masts: number[], toTrack: (x: number, y: number) => number, nose?: number): Spot {
  /** Where the train is */
  const now = nose ?? near - LEAD;
  near = Math.min(near, route.length - 1);
  // The ends of the line stand in for a support beyond them.
  const posts = [0, ...masts, route.length];
  const first = Math.max(posts.findIndex((m) => m > near), 1);
  type Choice = Spot & { worth: number };
  let best: Choice | null = null;
  /** The first that leaves nothing to wish for, but for a wall beside it */
  let free: Choice | null = null;
  /** The first that would, but something hides the train on its way from there now, as where it has just left a station */
  let late: Choice | null = null;
  /** How far from that one others matter: with a wall beside it, as far as from any with a wall */
  let lateReach = 1;
  /** Which share of its picture that takes */
  let shut = 0;
  const all: Choice[] = [];
  /** Where the middle of the train is in the pictures from a place */
  const looks = (s: number) => (nose === undefined ? [-160, -120, -80, -40, 0, 40, 80, 120, 160].map((ds) => s + ds) : [nose - 10])
    .filter((at) => at >= 0 && at <= route.length).map((at): Place => { const t = route.position(at); return [t.x, t.y, t.z + 2]; });
  const walled = ({ s, place }: Spot, limit?: number): number => sight.walled(place, looks(s), limit);
  const passed = (place: Place, s: number, far: number) => {
    let [seen, all] = [0, 0];
    for (let ds = -far; ds <= far; ds += 10) {
      if (s + ds < 0 || s + ds > route.length) continue;
      const t = route.position(s + ds);
      all++;
      if (sight.clear(place, [t.x, t.y, t.z + 2.5])) seen++;
    }
    return seen / all;
  };
  /** How much of the way still to come is hidden, m */
  const hides = ({ place, s }: Spot) => {
    let hidden = 0;
    for (let at = Math.max(s - LEAD, now, 0); at <= Math.min(s + PAST, route.length); at += 10) {
      const t = route.position(at);
      if (!sight.clear(place, [t.x, t.y, t.z + 2.5])) hidden += 10;
    }
    return hidden;
  };
  /** Where somebody on the platform stands, if there is room between the tracks and what else is there */
  const beside = (s: number, away: number, side: number): Place | null => {
    if (s < 5 || s > route.length - 1) return null;
    const [p, q] = [route.position(s - 2), route.position(s + 1)];
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    const place: Place = [q.x + ((q.y - p.y) / l) * side * away, q.y - ((q.x - p.x) / l) * side * away, q.z + STAND];
    return toTrack(place[0], place[1]) < MARGIN || sight.filled(place) || sight.crowded(place) ? null : place;
  };
  const below = (s: number) => { const p = route.position(s); return sight.buried([p.x, p.y, 0]); };
  /** Whether a wall or a row of columns hides a standing train from a place. In a tunnel a wall is always close. */
  const poor = ({ place }: Spot) => nose !== undefined && !below(nose - 10) && (screenedAt(sight, route, place, nose) >= ROW || walledAt(sight, route, place, nose) > WALLED);
  /** A little ahead of a standing train, as somebody on its platform sees it */
  const onPlatform = (): Spot | null => {
    if (nose === undefined) return null;
    for (const d of AHEAD) for (const away of EDGE) for (const side of [1, -1]) {
      const s = nose + d;
      const at = beside(s, away, side);
      if (at && sees(sight, route, at, nose) && !screenedAt(sight, route, at, nose) && walledAt(sight, route, at, nose) <= WALLED) return { s, place: at, seen: passed(at, s, 100), edge: true };
    }
    return null;
  };
  /** In a tunnel there is only room against the wall. */
  const wall = (s: number): Spot => {
    const [p, back] = [route.position(s), route.position(s - 5)];
    const l = Math.hypot(p.x - back.x, p.y - back.y);
    const [right, up] = [(p.x - back.x) / l, (p.y - back.y) / l];
    const [place] = [1, -1].map((side): Place => [p.x + up * side * TIGHT, p.y - right * side * TIGHT, p.z + STAND])
      .sort((a, b) => toTrack(b[0], b[1]) - toTrack(a[0], a[1]));
    return { s, place, seen: passed(place, s, 80) };
  };
  /** From inside a tunnel, past its wall */
  let mouth: Spot | null = null;
  if (nose === undefined) {
    if (below(near)) return wall(near);
  } else {
    // A standing train is not seen through the mouth of a tunnel from everywhere: the wall ever closer to it, and then behind it.
    for (const s of [near, ...WALLS.map((d) => nose + d)]) {
      if (s < 5 || s > near || !below(s)) continue;
      const spot: Spot = wall(s);
      if (!sees(sight, route, spot.place, nose)) continue;
      if (!poor(spot)) return spot;
      mouth ??= spot;
    }
  }
  for (const step of nose === undefined ? [0, 1, -1, 2, 3] : [0, 1, -1, 2, 3, -2, -3, -4]) {
    const i = first + step;
    if (i < 1 || i >= posts.length) continue;
    const s = (posts[i - 1] + posts[i]) / 2;
    // Too far to take the place of one with a wall. For one that only shows the train a little later the other side of the track does, and no other span.
    if (free && Math.abs(s - (free as Choice).s) >= SPAN) continue;
    if (!free && late && Math.abs(s - (late as Choice).s) >= lateReach) continue;
    // Beside a tunnel there is earth.
    if (nose !== undefined && best && below(s)) continue;
    const p = route.position(s);
    const q = route.position(s + 5);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    const right = [(q.y - p.y) / d, -(q.x - p.x) / d];
    for (const side of [1, -1]) {
      let away = BESIDE;
      const at = (): Place => [p.x + right[0] * side * away, p.y + right[1] * side * away, p.z + STAND];
      while (away < 40 && toTrack(at()[0], at()[1]) < CLEAR) away += 1;
      const place = at();
      const clear = toTrack(place[0], place[1]) >= CLEAR;
      if (!clear && best) continue; // tracks as far as it may go
      const inside = sight.filled(place);
      const shown = !inside && (nose === undefined || sees(sight, route, place, nose));
      const seen = passed(place, s, 160);
      const close = nose === undefined || Math.abs(s - nose) < FURTHEST;
      const spot: Choice = { s, place, seen, worth: seen + (clear ? 2 : 0) + (shown ? 4 : 0) + (shown && close ? 1 : 0) - (inside ? 8 : 0) };
      all.push(spot);
      if (!free && clear && shown && close && seen > 0.95) {
        // Another shows it from now on, or hides less of its way.
        if (nose === undefined && now > 0 && (!sees(sight, route, place, now) || (late && hides(spot) > Math.max(hides(late) - 10, 0)))) {
          if (!late) lateReach = walled(spot) > WALLED ? SPAN : 1;
          late ??= spot;
          continue;
        }
        shut = walled(spot);
        if (shut <= WALLED && !poor(spot)) return spot;
        free = spot;
      }
      if (!best || spot.worth > best.worth) best = spot;
    }
  }
  const chosen: Choice = free ?? late ?? best!;
  best = chosen;
  if (!free) shut = walled(chosen);
  if (shut > WALLED) {
    const { seen, worth } = chosen;
    const before = hides(chosen);
    let least = shut - LESS;
    for (const o of all) {
      // As good in every other way, and no more of the way hidden
      if (o === chosen || Math.abs(o.s - chosen.s) >= SPAN || o.worth - o.seen < worth - seen - 0.01 || o.seen <= (free ? 0.95 : seen - MORE)) continue;
      if ((nose === undefined && o.s < chosen.s && o.s - now < EARLY) || hides(o) > before) continue;
      const by = walled(o, least);
      if (by > least || (by === least && best !== chosen)) continue;
      [best, least] = [o, by];
      if (by <= WALLED) break;
    }
  }
  if (poor(best!)) {
    // Another span or the other side, with the fewest columns in front, and only then the platform
    const { seen, worth } = chosen;
    const open = all.filter((o) => o.worth - o.seen > worth - seen - 0.01 && sees(sight, route, o.place, nose!) && !poor(o) && !sight.framed(o.place)).map((o) => ({ o, slim: screenedAt(sight, route, o.place, nose!) })).sort((a, b) => a.slim - b.slim);
    const other = open[0]?.o ?? onPlatform() ?? mouth;
    if (other) return other;
  }
  // Between standing trains: on the platform itself. For one that still moves, where most of its way is seen.
  if (!sight.trains(route.position(nose ?? near), 250)) return best!;
  const hidden = nose === undefined ? best!.seen < HIDDEN : !sees(sight, route, best!.place, nose);
  if (!hidden) return best!;
  let most = nose === undefined ? best!.seen : -1;
  for (const d of ALONG) for (const away of EDGE) for (const side of [1, -1]) {
    const s = (nose ?? near) + d;
    const place = beside(s, away, side);
    if (!place) continue;
    const seen = passed(place, s, 100);
    if (nose === undefined ? seen <= most : !sees(sight, route, place, nose)) continue;
    [best, most] = [{ s, place, seen, worth: 0 }, seen];
    if (nose !== undefined || seen > 0.95) return best;
  }
  return best!;
}
