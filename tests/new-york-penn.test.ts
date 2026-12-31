import { describe, expect, it } from 'vitest';
import { CONTACT } from '../src/render/catenary';
import { Layout, room, span } from '../src/render/landmarks/new-york-penn/layout';
import { BAY, EAST, FAN, H, LOW, PLATFORMS, SLOT, WALLS } from '../src/render/landmarks/new-york-penn/plan';
import { cuts } from '../src/render/landmarks/new-york-penn/shell';
import { CLEAR, Site } from '../src/render/landmarks/new-york-penn/site';
import { readRegion } from './world';

/** The station made by hand (#144) must leave every track free, as the trains and their wires are not its own. */
describe('New York Penn Station', () => {
  const { file, line } = readRegion('new-jersey');
  const site = new Site(file, line);
  const layout = new Layout(site);

  it('stands in the hall of the map', () => {
    expect(site.start).toBeGreaterThan(-1200);
    expect(site.start).toBeLessThan(FAN - 100);
    expect(site.level(-200)).toBeCloseTo(site.level(-20), 1);
  });

  it('lays its floor without gaps, also where the walls jump', () => {
    const breaks = WALLS.map(([u]) => u);
    for (const [from, to, step] of [[FAN, LOW, BAY], [LOW, EAST, BAY / 2]]) {
      const at = cuts(from, to, step, breaks);
      expect([at[0], at[at.length - 1]]).toEqual([from, to]);
      for (const b of breaks) if (b > from && b < to) expect(at.filter((u) => Math.abs(u - b) < 0.05)).toEqual([b]);
      // A piece this short would be a sign of two cuts for one place.
      at.slice(1).forEach((u, i) => expect(u - at[i]).toBeGreaterThan(0.05));
    }
  });

  it('keeps its columns clear of every track', () => {
    expect(layout.columns.length).toBeGreaterThan(600);
    const size = { platform: 0.44, track: 0.44, added: 0.6, yard: 0.62 };
    const near = layout.columns.filter((c) => !site.clear(c.u, c.v, size[c.kind], size[c.kind]));
    expect(near.map((c) => `${c.kind} at ${c.u.toFixed(0)}, ${c.v.toFixed(1)}: ${site.away(c.u, c.v).toFixed(2)} m`)).toEqual([]);
  });

  it('keeps stairs, lifts and rooms on their platforms and clear of every track', () => {
    expect(layout.placed.filter((f) => f.kind === 'stairs' || f.kind === 'escalator').length).toBeGreaterThan(60);
    const wrong = layout.placed.filter((f) => {
      const ends = [-0.5, 0.5].map((k) => span(f.platform.outline, f.u + k * f.along));
      const inside = ends.every((e) => e && f.v - f.across / 2 > e[0] + 0.5 && f.v + f.across / 2 < e[1] - 0.5);
      return !inside || !site.clear(f.u, f.v, f.along, f.across);
    });
    expect(wrong.map((f) => `${f.kind} on ${f.platform.name} at ${f.u.toFixed(0)}`)).toEqual([]);
  });

  it('hangs its lamps over the platforms, not over the tracks', () => {
    const over = layout.rows.filter((r) => [r.from, r.to].some(([u, v]) => site.away(u, v) < CLEAR));
    expect(over).toEqual([]);
  });

  it('leaves the platform edges where trains pass', () => {
    // Platforms come from the map as they are: a train is 1.6 m wide from its middle.
    for (const way of [site.north, site.south]) {
      for (const [u, v] of way) {
        if (u < LOW || u > 0) continue;
        for (const p of PLATFORMS) {
          const s = span(p.outline, u);
          if (s) expect(Math.min(Math.abs(s[0] - v), Math.abs(s[1] - v)), `platform ${p.name} at ${u.toFixed(0)}`).toBeGreaterThan(1.55);
          if (s) expect(v < s[0] || v > s[1]).toBe(true);
        }
      }
    }
  });

  it('keeps its low ceiling off the wires and the walls off the trains', () => {
    expect(SLOT).toBeGreaterThanOrEqual(CLEAR);
    expect(H.slot).toBeGreaterThan(CONTACT + 0.9);
    expect(H.deck).toBeGreaterThan(CONTACT + 0.9);
    for (const way of [site.north, site.south]) {
      for (const [u, v] of way) {
        if (u > EAST) continue;
        const [south, north] = room(site, u);
        expect(v - south, `south wall at ${u.toFixed(0)}`).toBeGreaterThan(CLEAR + 0.3);
        expect(north - v, `north wall at ${u.toFixed(0)}`).toBeGreaterThan(CLEAR + 0.3);
      }
    }
    // No other track runs into a wall either. West of Eleventh Avenue the yard of the Long Island Rail Road lies beside the tunnel, outside it.
    const outside: string[] = [];
    for (const r of site.rails) {
      for (const [u, v] of r) {
        if (u < -1000 || u > EAST - 1) continue;
        const [south, north] = room(site, u);
        if (v < south + 1.2 || v > north - 1.2) outside.push(`${u.toFixed(0)}, ${v.toFixed(1)} in ${south.toFixed(1)}..${north.toFixed(1)}`);
      }
    }
    expect(outside).toEqual([]);
  });
});
