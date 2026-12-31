import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { CONTACT } from '../src/render/catenary';
import { along } from '../src/render/geometry';
import { landmarks } from '../src/render/landmarks';
import type { WorldData } from '../src/render/load';
import { readRegion } from './world';

/**
 * Every station made by hand must leave every track free, as trains and their wires are not its own. This builds all of
 * them as the game does, also one added later, and looks at the finished shapes. A station needs no test of its own for it.
 */

/** Free on each side of the middle of a track, m, up to a height above the rails: beside the steps of a train, then beside its body */
const [STEPS, BODY] = [1.5, 1.7];
/** From just above the ballast, to where a platform ends, to just above the wire, where what holds it begins, m */
const [LOW, EDGE, HIGH] = [0.3, 1.35, CONTACT + 0.4];
/** Other tracks have no wires under a low roof, as in New York: up to above the roof of a coach, m */
const COACH = 4.7;

/** Stands in for the page: pictures are not looked at, so drawing one does nothing. */
/** How many were asked for so far */
let pictures = 0;
function pretend() {
  const picture = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(4 * w * h) });
  const context = (canvas: { width: number; height: number }) => new Proxy({} as Record<string | symbol, unknown>, {
    get: (set, name) => {
      if (name === 'canvas') return canvas;
      if (name === 'getImageData') return (_x: number, _y: number, w: number, h: number) => picture(w, h);
      if (name === 'createImageData') return (w: number, h: number) => picture(w, h);
      if (name === 'measureText') return (text: string) => ({ width: text.length * 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (String(name).startsWith('create')) return () => ({ addColorStop() { /* not seen */ }, setTransform() { /* not seen */ } });
      return set[name] ?? (() => undefined);
    },
    set: (set, name, value) => { set[name] = value; return true; },
  });
  return { createElement: () => { pictures++; const el = { width: 300, height: 150, getContext: () => context(el) }; return el; } };
}

/** A piece of track, up to 2 m long: its middle, the way it runs, and half its length, m */
interface Piece { x: number; y: number; z: number; dx: number; dy: number; half: number; high: number; track: string }
type Point = [along: number, left: number, up: number];

/** What is left of a flat shape on one side of a limit, for one of its three measures. */
function cut(shape: Point[], k: 0 | 1 | 2, limit: number, side: 1 | -1): Point[] {
  const left: Point[] = [];
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length];
    const [p, q] = [(limit - a[k]) * side, (limit - b[k]) * side];
    if (p >= 0) left.push(a);
    if (p * q < 0) { const t = p / (p - q); left.push([0, 1, 2].map((n) => a[n] + (b[n] - a[n]) * t) as Point); }
  });
  return left;
}

/** Whether any part of a triangle is where a train, or the wire over it, needs to be. */
const inTheWay = (shape: Point[], { half, high }: Piece) => ([[STEPS, LOW, EDGE], [BODY, EDGE, high]] as const).some(([wide, from, to]) => {
  let rest = shape;
  for (const [k, limit, side] of [[2, from, -1], [2, to, 1], [1, wide, 1], [1, -wide, -1], [0, half, 1], [0, -half, -1]] as const) {
    rest = cut(rest, k, limit, side);
    if (rest.length < 3) return false;
  }
  return true;
});

const CELL = 8;

/** Finds what stands in the way on any of a region's tracks. */
class Tracks {
  private readonly cells = new Map<string, Piece[]>();

  constructor({ file, line }: Pick<WorldData, 'file' | 'line'>) {
    const all = [...Object.entries(file.tracks), ...line.sides.map((t, i) => [`side track ${i}`, t] as const)];
    for (const [track, t] of all) {
      const long = (t.x.length - 1) * file.step;
      for (let s = 0; s < long; s += 2) {
        const half = Math.min(2, long - s) / 2;
        const p: Piece = { ...along(t, s + half, file.step), half, high: track in file.tracks ? HIGH : COACH, track };
        const key = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
        const cell = this.cells.get(key);
        if (cell) cell.push(p); else this.cells.set(key, [p]);
      }
    }
  }

  /** What of a thing in the scene is in the way of which track, and where, one place for each stretch of 10 m. */
  faults(thing: THREE.Object3D): string[] {
    const found = new Map<string, string>();
    thing.updateMatrixWorld(true);
    thing.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const { position: pos, along: wire } = o.geometry.attributes as Record<string, THREE.BufferAttribute | undefined>;
      // Wires are where wires belong, and a pool of light is nothing to run into.
      if (!pos || wire || [o.material].flat().every((m: THREE.Material) => m.blending === THREE.AdditiveBlending)) return;
      const index = o.geometry.index as THREE.BufferAttribute | null;
      const places = o instanceof THREE.InstancedMesh
        ? Array.from({ length: o.count }, (_, i) => { const m = new THREE.Matrix4(); o.getMatrixAt(i, m); return m.premultiply(o.matrixWorld); })
        : [o.matrixWorld];
      const v = [0, 1, 2].map(() => new THREE.Vector3());
      for (const m of places) {
        for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
          v.forEach((c, k) => c.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(m));
          this.look(v, (p, at) => found.set(`${p.track}, ${Math.round(at[0].x / 10)}, ${Math.round(at[0].z / 10)}`, `${name(o)} on ${p.track} near ${at.map((c) => `${c.x.toFixed(1)}, ${(-c.z).toFixed(1)}, ${(c.y - p.z).toFixed(1)}`).join(' / ')}`));
        }
      }
    });
    return [...found.values()];
  }

  private look(v: THREE.Vector3[], found: (p: Piece, at: THREE.Vector3[]) => void) {
    const [x, y, z] = [v.map((c) => c.x), v.map((c) => -c.z), v.map((c) => c.y)];
    const range = (a: number[]) => [Math.floor((Math.min(...a) - BODY - 1) / CELL), Math.floor((Math.max(...a) + BODY + 1) / CELL)];
    const [[x0, x1], [y0, y1]] = [range(x), range(y)];
    const [low, high] = [Math.min(...z), Math.max(...z)];
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) for (const p of this.cells.get(`${cx},${cy}`) ?? []) {
      if (high < p.z + LOW || low > p.z + p.high) continue;
      const shape = v.map((_, i): Point => {
        const [ex, ey] = [x[i] - p.x, y[i] - p.y];
        return [ex * p.dx + ey * p.dy, ey * p.dx - ex * p.dy, z[i] - p.z];
      });
      if (inTheWay(shape, p)) found(p, v);
    }
  }
}
const name = (o: THREE.Object3D | null): string => (o ? o.name || name(o.parent) : 'something');

beforeAll(() => {
  vi.stubGlobal('document', pretend());
  vi.stubGlobal('ImageData', class { data; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(4 * width * height); } });
});
afterAll(() => { vi.unstubAllGlobals(); });

describe.each(REGIONS)('stations made by hand in $name', ({ id }) => {
  const { file, line } = readRegion(id);
  const tracks = new Tracks({ file, line });

  it('would be noticed on any track', () => {
    const plain = new THREE.MeshBasicMaterial();
    for (const [track, t] of [...Object.entries(file.tracks), ['side', line.sides.find((q) => q.x.length > 5)!] as const]) {
      const p = along(t, ((t.x.length - 1) * file.step) / 2, file.step);
      /** A thing of some size, so far to the left of the track and above it */
      const put = (size: [number, number, number], left: number, up: number, copies = 0) => {
        const shape = new THREE.BoxGeometry(...size);
        const at = new THREE.Matrix4().setPosition(p.x - p.dy * left, p.z + up, -(p.y + p.dx * left));
        const o = copies ? new THREE.InstancedMesh(shape, plain, copies) : new THREE.Mesh(shape, plain);
        if (o instanceof THREE.InstancedMesh) o.setMatrixAt(copies - 1, at); else o.applyMatrix4(at);
        const group = new THREE.Group();
        group.add(o);
        return tracks.faults(group).filter((f) => track === 'side' || f.includes(` on ${track} near`));
      };
      expect(put([0.24, 4, 0.24], 1.6, 3), 'a post').not.toEqual([]);
      expect(put([0.24, 4, 0.24], 1.6, 3, 3), 'one of many posts').not.toEqual([]);
      expect(put([0.24, 4, 0.24], 2.1, 3), 'a post beside it').toEqual([]);
      // Its corners and edges are far from the track.
      expect(put([12, 0.2, 12], 0, 3), 'a ceiling').not.toEqual([]);
      expect(put([12, 0.2, 12], 0, 7), 'a ceiling over the wires').toEqual([]);
      expect(put([12, 0.2, 12], 0, -0.2), 'a floor').toEqual([]);
    }
  });

  it('stand clear of every track and wire', async () => {
    const all = await landmarks({ region: id, file, line } as WorldData);
    if (id === 'new-jersey') expect(all.length).toBeGreaterThanOrEqual(4);
    all.forEach((station, i) => {
      let shapes = 0;
      const faults = station.parts.flatMap((part, k) => [...part.make()].flatMap((o) => {
        if (!o) return [];
        shapes++;
        return tracks.faults(o).map((f) => `part ${k + 1}: ${f}`);
      }));
      expect(shapes, `shapes of station ${i + 1}`).toBeGreaterThan(5);
      expect(faults, `station ${i + 1} of ${id}, counted as in landmarks/index.ts`).toEqual([]);
    });
  });

  // Otherwise the first shape that needs many of them freezes the screen: a station names them ahead of its shapes, by hand (`ahead` or `stepwise`).
  it('draw their pictures one at each step, and before any shape', async () => {
    const faults: string[] = [];
    (await landmarks({ region: id, file, line } as WorldData)).forEach((station, i) => station.parts.forEach((part, k) => {
      let [before, step, shaped] = [pictures, 0, false];
      for (const o of part.make()) {
        step++;
        if (o) shaped = true;
        // Two for one that glows, or has a canvas to try things on
        if (pictures > before + (shaped ? 0 : 2)) faults.push(`station ${i + 1}, part ${k + 1}, step ${step}: ${pictures - before}${shaped ? ' after a shape' : ''}`);
        before = pictures;
      }
    }));
    expect(faults).toEqual([]);
  });
});
