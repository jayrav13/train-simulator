import { BAY, BOX, EAST, FAN, fixtures, H, LOW, PLATFORMS, SIZE, WALLS, type Fixture, type Platform } from './plan';
import type { Close } from '../../sight';
import { SHAPE } from './signs';
import { CLEAR, Site, toRoute } from './site';

/** Where a line across the station at `u` lies inside an outline: from and to, north. */
export function span(outline: [number, number][], u: number): [number, number] | null {
  let [lo, hi] = [Infinity, -Infinity];
  outline.forEach(([au, av], i) => {
    const [bu, bv] = outline[(i + 1) % outline.length];
    if ((au - u) * (bu - u) > 0 || au === bu) return;
    const v = av + ((bv - av) * (u - au)) / (bu - au);
    [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  });
  return hi > lo ? [lo, hi] : null;
}

export const extent = (outline: [number, number][]): [number, number] => [Math.min(...outline.map((p) => p[0])), Math.max(...outline.map((p) => p[0]))];

/** The walls of the room at a place along it: from and to, north. West of the fan it is as wide as our two tracks. */
export function room(site: Site, u: number): [number, number] {
  if (u < FAN) return [Site.at(site.north, u) - BOX, Site.at(site.south, u) + BOX];
  return span(WALLS, Math.min(u, EAST - 0.01)) ?? [0, 0];
}

/** Something that stands on a platform, with its place */
export interface Placed extends Fixture {
  platform: Platform;
  v: number;
  along: number;
  across: number;
}

export interface Column {
  u: number; v: number;
  /** Its foot and its head above the rails */
  foot: number; head: number;
  kind: 'platform' | 'added' | 'track' | 'yard';
}

/** How wide each kind of column is, m */
export const WIDE: Record<Column['kind'], number> = { platform: 0.44, added: 0.6, track: 0.44, yard: 0.62 };

/** A row of lamps along a platform edge, or along a wall */
export interface Row { from: [u: number, v: number]; to: [u: number, v: number]; h: number; platform?: Platform }

/** A board across a platform: its place along the station, its middle and half its width, its underside and top above the rails */
export interface Board { index: number; u: number; v: number; half: number; foot: number; head: number }
/** How tall it is where the platform is wide enough, m */
const BOARD = 0.56;

/** A track no further than this from the edge of a platform belongs to it, m */
const BESIDE = 2.6;

/** Room kept between what stands on a platform and its edge, for people to pass, m */
const PASS = 0.85;

/** Where everything of the station stands. Only numbers, so that it can be checked without a screen. */
export class Layout {
  readonly placed: Placed[] = [];
  readonly columns: Column[] = [];
  readonly rows: Row[] = [];

  constructor(readonly site: Site) {
    for (const p of PLATFORMS) this.furnish(p);
    this.forest();
    for (const p of PLATFORMS) this.light(p);
  }

  /** The boards with the station's name and tracks, hung across every platform where nothing else stands */
  *boards(): Generator<Board> {
    for (const [index, platform] of PLATFORMS.entries()) {
      for (let u = Math.ceil(-470 / (2 * BAY)) * 2 * BAY + BAY / 2; u < 70; u += 2 * BAY) {
        const at = Layout.middle(platform, u);
        if (!at || at[1] < 2.6 || this.placed.some((o) => o.platform === platform && Math.abs(o.u - u) < o.along / 2 + 0.6)) continue;
        const half = Math.min(BOARD * SHAPE, at[1] - 0.5) / 2;
        yield { index, u, v: at[0], half, foot: 3.42, head: 3.42 + (2 * half) / SHAPE };
      }
    }
  }

  /** The columns, the boards, and the walls where the station is only as wide as our two tracks, as the chase camera keeps away from them */
  close(): Close[] {
    const walls: Close[] = [];
    for (let u = this.site.start; u < FAN; u += 10) {
      const [a, b] = [room(this.site, u), room(this.site, Math.min(u + 10, FAN - 0.01))];
      const z = this.site.level(u);
      for (const side of [0, 1]) walls.push({ from: toRoute(u, a[side]), to: toRoute(Math.min(u + 10, FAN), b[side]), half: 0, z, top: z + H.deck });
    }
    for (const { u, v, half, foot, head } of this.boards()) {
      const z = this.site.level(u);
      walls.push({ from: toRoute(u, v - half), to: toRoute(u, v + half), half: 0.05, z: z + foot, top: z + head });
    }
    return walls.concat(this.columns.map(({ u, v, foot, head, kind }) => {
      const [at, rail] = [toRoute(u, v), this.site.level(u)];
      return { from: at, to: at, half: WIDE[kind] / 2, z: rail + foot, top: rail + head };
    }));
  }

  /** The middle and width of a platform at a place along it. */
  static middle(p: Platform, u: number): [number, number] | null {
    const s = span(p.outline, u);
    return s ? [(s[0] + s[1]) / 2, s[1] - s[0]] : null;
  }

  /**
   * Where a train can stand at one side of a platform: the longest stretch with a track right beside it, from and to along
   * the station. None for a side without one.
   */
  beside(p: Platform, side: 0 | 1): { from: [number, number]; to: [number, number] } | null {
    const [start, end] = extent(p.outline);
    let [best, run]: [number, number][][] = [[], []];
    for (let u = Math.ceil(start); u <= end; u += 1) {
      const s = span(p.outline, u);
      const v = s && this.site.across(u).find((o) => { const off = side ? o - s[1] : s[0] - o; return off > 1.4 && off < BESIDE; });
      if (v) run.push([u, v]);
      if (run.length > best.length) best = run;
      if (!v) run = [];
    }
    return best.length > 1 ? { from: best[0], to: best.at(-1)! } : null;
  }

  private fits(p: Platform, u: number, along: number, across: number): number | null {
    const ends = [-0.5, 0, 0.5].map((k) => Layout.middle(p, u + k * along));
    if (ends.some((e) => !e || e[1] < across + 2 * PASS)) return null;
    const v = ends[1]![0];
    // Straight, though the platform may bend a little.
    if (ends.some((e) => Math.abs(e![0] - v) > (e![1] - across) / 2 - PASS)) return null;
    return this.placed.some((o) => o.platform === p && Math.abs(o.u - u) < (o.along + along) / 2 + 1.2) ? null : v;
  }

  /** Stairs, lifts and rooms: where the plan has them, or as near as the platform is wide enough. */
  private furnish(p: Platform) {
    for (const f of fixtures(p.name)) {
      const [along, across] = f.kind === 'room' ? [f.to, Math.min(SIZE.room[1], 2.2)] : SIZE[f.kind];
      for (const shift of [0, 2, -2, 4, -4, 6, -6, 9, -9, 12, -12, 16, -16, 20, -20]) {
        const v = this.fits(p, f.u + shift, along, across);
        if (v === null) continue;
        this.placed.push({ ...f, u: f.u + shift, platform: p, v, along, across });
        break;
      }
    }
  }

  private taken(p: Platform, u: number, margin: number) {
    return this.placed.some((o) => o.platform === p && Math.abs(o.u - u) < o.along / 2 + margin);
  }

  /** Columns in rows across the station: one down the middle of each platform, others between the tracks, and those added in the 1960s wherever there was room. */
  private forest() {
    const { site } = this;
    let seed = 7;
    const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    for (let u = Math.ceil((FAN + 6) / BAY) * BAY; u < EAST - 3; u += BAY) {
      const low = u > LOW + 1;
      const [south, north] = room(site, u);
      const head = low ? H.beam : H.girder;
      const on = PLATFORMS.map((p) => ({ p, at: Layout.middle(p, u) })).filter((o) => o.at);
      if (low) {
        for (const { p, at } of on) {
          const [v, width] = at!;
          if (width < 2.9 || this.taken(p, u, 0.9)) continue;
          for (const o of width > 9 ? [-width / 4, width / 4] : [0]) this.columns.push({ u, v: v + o, foot: H.platform, head, kind: 'platform' });
        }
      }
      // Between the tracks, on blocks of concrete. West of Ninth Avenue only every other row, as the tracks there are too close.
      if (!low && Math.round(u / BAY) % 2) continue;
      const tracks = [south - CLEAR, ...site.across(u), north + CLEAR];
      for (let i = 1; i < tracks.length; i++) {
        const gap = tracks[i] - tracks[i - 1];
        const size = low ? 0.5 : 0.8;
        if (gap < 2 * CLEAR + size + 0.1) continue;
        const places = gap > 9.5 ? [tracks[i - 1] + CLEAR + size / 2 + 0.25, tracks[i] - CLEAR - size / 2 - 0.25] : [(tracks[i] + tracks[i - 1]) / 2];
        for (const v of places) {
          if (v < south + 0.6 || v > north - 0.6 || on.some(({ at }) => Math.abs(at![0] - v) < at![1] / 2 + 0.5)) continue;
          if (!site.clear(u, v, size, size, CLEAR + 0.02)) continue;
          this.columns.push({ u, v, foot: H.floor, head, kind: low ? 'track' : 'yard' });
        }
      }
    }
    // For the arena and the offices above, from 1963: thicker, and where they fell, not where the old ones stand.
    for (const p of PLATFORMS) {
      for (let u = -222 + random() * 4; u < 22; u += 5 + random() * 9) {
        const at = Layout.middle(p, u);
        if (!at || at[1] < 4.4 || this.taken(p, u, 1.1) || (u > -76 && u < -56)) continue;
        const v = at[0] + (random() - 0.5) * Math.min(at[1] - 4.2, 1.6);
        if (this.columns.some((c) => Math.hypot(c.u - u, c.v - v) < 1.7)) continue;
        this.columns.push({ u, v, foot: H.platform, head: H.beam, kind: 'added' });
      }
    }
  }

  /** Lamps hang in two rows over every platform, a little inside its edges. */
  private light(p: Platform) {
    const [from, to] = extent(p.outline);
    // The rows come together where a platform tapers.
    const inset = (s: [number, number] | number[]) => Math.min(0.75, (s[1] - s[0]) / 2 - 0.15);
    for (const side of [0, 1]) {
      let last: [number, number] | null = null;
      for (let u = from; ; u = Math.min(u + 12, to)) {
        const s = span(p.outline, Math.min(Math.max(u, from + 0.05), to - 0.05));
        const here: [number, number] | null = s && s[1] - s[0] > 1.2 ? [u, side ? s[1] - inset(s) : s[0] + inset(s)] : null;
        if (last && here) this.rows.push({ from: last, to: here, h: H.tube, platform: p });
        last = here;
        if (u >= to) break;
      }
    }
  }
}
