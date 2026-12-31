import { FAN, LOW } from './plan';
import type { P } from './site';

export type RGB = [number, number, number];

/** The white of fluorescent tubes on the platforms, the warmer one of the Long Island side, and sodium lamps in the yard */
export const COLD: RGB = [0.86, 0.95, 1.08];
export const WARM: RGB = [1.02, 0.96, 0.84];
export const SODIUM: RGB = [1.25, 0.66, 0.2];

interface Line { u0: number; u1: number; v0: number; v1: number; h: number; colour: RGB; power: number }
interface Spot { at: P; colour: RGB; power: number; reach: number }

/** Lines of light are looked up in cells this long, m */
const CELL = 40;
/** A row of tubes lights what is nearer than this, m */
const FAR = 26;

/**
 * The light of the station, worked out once for every corner of every surface, as no sun reaches in.
 * Rows of tubes are lines of light, single lamps are points.
 */
export class Lamps {
  private readonly lines = new Map<number, Line[]>();
  private readonly spots = new Map<number, Spot[]>();

  row(from: [number, number], to: [number, number], h: number, colour: RGB, power = 1) {
    const line = { u0: from[0], u1: to[0], v0: from[1], v1: to[1], h, colour, power };
    for (let k = Math.floor((line.u0 - FAR) / CELL); k <= Math.floor((line.u1 + FAR) / CELL); k++) {
      if (!this.lines.has(k)) this.lines.set(k, []);
      this.lines.get(k)!.push(line);
    }
  }

  spot(at: P, colour: RGB, power: number, reach = 30) {
    const spot = { at, colour, power, reach };
    for (let k = Math.floor((at[0] - reach) / CELL); k <= Math.floor((at[0] + reach) / CELL); k++) {
      if (!this.spots.has(k)) this.spots.set(k, []);
      this.spots.get(k)!.push(spot);
    }
  }

  /** What little light there is everywhere, from walls and ceilings. */
  private static around(u: number): RGB {
    const w = Math.min(Math.max((u - LOW + 30) / 60, 0), 1);
    const dark = u < FAN ? 0.012 : 0.075;
    return [dark * 1.1 + w * 0.045, dark + w * 0.055, dark * 0.8 + w * 0.075];
  }

  /** The light that falls on a place whose face looks along `n`. */
  shade([u, v, h]: P, [nu, nv, nh]: P): RGB {
    const out = Lamps.around(u);
    for (const l of this.lines.get(Math.floor(u / CELL)) ?? []) {
      // The nearest point of the row
      const t = Math.min(Math.max((u - l.u0) / (l.u1 - l.u0 || 1), 0), 1);
      const [du, dv, dh] = [l.u0 + (l.u1 - l.u0) * t - u, l.v0 + (l.v1 - l.v0) * t - v, l.h - h];
      if (Math.abs(dv) > FAR || Math.abs(du) > FAR) continue;
      const d = Math.hypot(du, dv, dh) + 0.001;
      const facing = (nu * du + nv * dv + nh * dh) / d;
      // The fittings throw their light down: above them only what comes back from the floor arrives.
      const down = dh < 0 ? 0.22 : 1;
      const lit = Math.max(0.16 + 0.84 * facing, 0) * down * l.power / (0.5 + d) ** 1.25 / (1 + Math.abs(du) / 5);
      out[0] += l.colour[0] * lit; out[1] += l.colour[1] * lit; out[2] += l.colour[2] * lit;
    }
    for (const s of this.spots.get(Math.floor(u / CELL)) ?? []) {
      const [du, dv, dh] = [s.at[0] - u, s.at[1] - v, s.at[2] - h];
      const d = Math.hypot(du, dv, dh) + 0.001;
      if (d > s.reach) continue;
      const facing = (nu * du + nv * dv + nh * dh) / d;
      const lit = Math.max(0.2 + 0.8 * facing, 0) * s.power / (1 + (d / 2.2) ** 2) * (1 - d / s.reach);
      out[0] += s.colour[0] * lit; out[1] += s.colour[1] * lit; out[2] += s.colour[2] * lit;
    }
    return out;
  }
}
