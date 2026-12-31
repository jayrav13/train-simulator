import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONTACT } from '../src/render/catenary';
import { along } from '../src/render/geometry';
import { make, PARTS } from '../src/render/landmarks/new-brunswick';
import type { Look } from '../src/render/landmarks/new-brunswick/look';
import { EDGE, FOUR, HOUSE, ONE, REPLACED, TOP, TWO } from '../src/render/landmarks/new-brunswick/plan';
import { Kit, Site } from '../src/render/landmarks/new-brunswick/site';
import { stone } from '../src/render/landmarks/new-brunswick/stone';
import { clearOrbit, Sight } from '../src/render/sight';
import { readRegion } from './world';

/** From the middle of a track, m: nothing stands closer from the platforms up, nor below them, where a train is no wider than its steps */
const CLEAR = 1.7;

/** The station made by hand (#150) must leave every track free, as the trains and their wires are not its own. */
describe('New Brunswick', () => {
  const { file, line, squares } = readRegion('new-jersey');
  const site = new Site(file);
  // Its shapes need no pictures, so they are built here as in the game, and looked at corner by corner.
  const plain = new THREE.MeshBasicMaterial();
  const look = new Proxy({}, { get: () => plain }) as Look;

  const centre = site.route(-40, 5, 0);
  /** Points on the ways of all four tracks near the station, in the scene */
  const rails = Object.values(file.tracks).flatMap((t) => {
    const at: { x: number; y: number; z: number; dx: number; dy: number }[] = [];
    for (let s = 0; s < (t.x.length - 1) * file.step; s += 1) {
      const p = along(t, s, file.step);
      if (Math.hypot(p.x - centre[0], p.y - centre[1]) < 420) at.push(p);
    }
    return at;
  });

  /** Everything too close to a track among these shapes, by where it is */
  function close(o: THREE.Object3D) {
    const found = new Set<string>();
    const v = [0, 1, 2].map(() => new THREE.Vector3());
    // The hands of the clock hang between its boards, which are looked at.
    if (o instanceof THREE.Group) return [];
    const m = o as THREE.Mesh;
    const pos = m.geometry.getAttribute('position');
    const index = m.geometry.index;
    const all = o instanceof THREE.InstancedMesh ? Array.from({ length: o.count }, (_, i) => { const x = new THREE.Matrix4(); o.getMatrixAt(i, x); return x; }) : [new THREE.Matrix4().setPosition(o.position)];
    for (const at of all) for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
      v.forEach((c, k) => c.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(at));
      // Along each side of the face, as a long beam may cross a track between its ends.
      for (let k = 0; k < 3; k++) {
        const [a, b] = [v[k], v[(k + 1) % 3]];
        const n = Math.ceil(a.distanceTo(b) / 1.5) || 1;
        for (let j = 0; j < n; j++) {
          const [x, y, z] = [a.x + ((b.x - a.x) * j) / n, -a.z - ((b.z - a.z) * j) / n, a.y + ((b.y - a.y) * j) / n];
          const [cx, cy] = [Math.floor(x / 10), Math.floor(y / 10)];
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const r of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
            const [ex, ey] = [x - r.x, y - r.y];
            if (Math.abs(ex * r.dx + ey * r.dy) > 0.6 || Math.abs(ey * r.dx - ex * r.dy) > CLEAR) continue;
            if (z > r.z - 0.1 && z < r.z + CONTACT + 0.6) { const [u, w] = site.where(x, y); found.add(`${o.name} at ${u.toFixed(0)}, ${w.toFixed(1)}, ${(z - r.z).toFixed(1)}`); }
          }
        }
      }
    }
    return [...found];
  }
  const cells = new Map<string, typeof rails>();
  for (const r of rails) { const k = `${Math.floor(r.x / 10)},${Math.floor(r.y / 10)}`; cells.set(k, [...(cells.get(k) ?? []), r]); }
  const built = PARTS.flatMap(({ makers }) => makers.flatMap((m) => [...m(site, look)].filter((o) => o !== undefined)));

  it('stands where the station of the map is', () => {
    const [u, o] = site.where(...site.route(-87, -14, 0).slice(0, 2) as [number, number]);
    expect(u).toBeCloseTo(-87, 1);
    expect(o).toBeCloseTo(-14, 1);
    // Track 4 is as far from track 1 as the plan has it, all along the platforms.
    for (let s = TWO.from; s <= TWO.to; s += 8) {
      const [x, y] = site.route(s, FOUR, 0);
      const off = Math.min(...rails.map((r) => Math.hypot(r.x - x, r.y - y)));
      expect(off, `track 4 at ${s}`).toBeLessThan(0.55);
    }
  });

  it('takes the place of the buildings and platforms of the map', () => {
    const { replaces } = make({ file, line } as Parameters<typeof make>[0]);
    expect(squares.flatMap((s) => s.platforms).filter((p) => replaces!.platform!(p)).length).toBeGreaterThanOrEqual(2);
    expect(squares.flatMap((s) => s.buildings).filter((b) => replaces!.building!(b))).toHaveLength(REPLACED.length);
  });

  it('keeps everything clear of every track and of the wires', () => {
    expect(built.length).toBeGreaterThan(12);
    expect(built.flatMap(close)).toEqual([]);
  });

  it('has no fence of the walls where people walk: on the platform by the house and in the foot bridge', () => {
    const through: string[] = [];
    const v = [0, 1, 2].map(() => new THREE.Vector3());
    for (const m of [...stone(site, look)].filter((o) => o !== undefined) as THREE.Mesh[]) {
      const [pos, { index }] = [m.geometry.getAttribute('position'), m.geometry];
      for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
        v.forEach((c, k) => c.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).add(m.position));
        for (let k = 0; k < 3; k++) for (let j = 0; j < 8; j++) {
          const q = v[k].clone().lerp(v[(k + 1) % 3], j / 8);
          const [u, o] = site.where(q.x, -q.z);
          if (q.y - site.at(u, o, 0).y < TOP + 0.05) continue;
          if ((u > ONE.from + 0.1 && u < -100 && o < 0 && o > -9) || Math.hypot(u + 78.3, o - 21.65) < 1.8) through.push(`${u.toFixed(1)}, ${o.toFixed(1)}`);
        }
      }
    }
    expect(through).toEqual([]);
  });

  it('lays a deck that rises and falls with the line, so that what is painted on it stays above', () => {
    /** How far the middle of each face lies from where it should be, at most */
    const off = (every?: number) => {
      const kit = new Kit(site.at);
      kit.flat(plain, [[-36, -8], [84, -8], [84, -30], [-36, -30]], 0.6, 0xffffff, 3, every);
      const [m] = [...kit.meshes(() => true, 'deck')] as THREE.Mesh[];
      const [pos, { index }] = [m.geometry.getAttribute('position'), m.geometry];
      let most = 0;
      for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).add(m.position));
        for (const q of [a.clone().add(b).add(c).divideScalar(3), a.clone().lerp(b, 0.5), b.clone().lerp(c, 0.5), c.clone().lerp(a, 0.5)]) {
          const [u, o] = site.where(q.x, -q.z);
          most = Math.max(most, Math.abs(q.y - site.at(u, o, 0.6).y));
        }
      }
      return most;
    };
    expect(off(6)).toBeLessThan(0.004);
    expect(off()).toBeGreaterThan(0.01);
  });

  it('would notice a post on a track', () => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4, 0.24), plain);
    post.position.copy(site.at(20, FOUR + 1.2, TOP + 2));
    expect(close(post)).not.toEqual([]);
    post.position.copy(site.at(20, FOUR + 2.2, TOP + 2));
    expect(close(post)).toEqual([]);
  });

  it('sends camera 1 to the free side of a train below its roofs', () => {
    const sight = new Sight();
    sight.add(make({ file, line } as Parameters<typeof make>[0]).sight!);
    const wanted = { yaw: 0.35, pitch: 0.22, distance: 38 };
    for (const [u, o, way] of [[-60, 0, 1], [-20, 0, 1], [20, 0, 1], [-40, FOUR, -1], [-65, FOUR, -1]]) {
      const [x, y, z] = site.route(u, o, 0);
      const [tx, ty] = site.route(u - way * 5, o, 0);
      const l = Math.hypot(tx - x, ty - y);
      expect(clearOrbit(sight, [x, y, z + 2.5], [(tx - x) / l, (ty - y) / l], wanted, false), `at ${u}, ${o}`).toEqual({ ...wanted, yaw: -0.35 });
    }
  });

  it('has its platforms beside the doors of a train', () => {
    expect(EDGE).toBeLessThan(1.8);
    expect(ONE.to - ONE.from).toBeGreaterThan(200);
    expect(HOUSE.track).toBeLessThan(ONE.back);
  });
});
