import * as THREE from 'three';
import { railed, type Deck, type Platform, type RouteFile, type SquareFile } from '../route-file';
import { Builder, toScene, type Making } from './geometry';
import type { Square } from './world-file';
import { asphalt, chainLink, concrete } from './textures';

const PARAPET = 0.9;
const SCREEN = 1.7;
/** Height of the edges of a viaduct for another railway, above a deck that lies below the rails, m */
const KERB = 1.25;
/** Half the distance between the middles of the rails, and half the width of a rail's head, m */
const [RAIL, HEAD] = [0.7535, 0.037];
/** Half the width of the panels that a track lies in at a crossing, m */
const PANEL = 1.45;

const materials = () => ({
  stone: new THREE.MeshStandardMaterial({ map: concrete(), color: 0xc2bcae, roughness: 0.95 }),
  road: new THREE.MeshStandardMaterial({ map: asphalt(), color: 0xc8c8c8, roughness: 0.95 }),
  paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  // Just above the road and below the tops of the rails, so nudged forward by a hair to stay in order far away.
  panel: new THREE.MeshStandardMaterial({ map: concrete(), color: 0x8f8a80, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -6 }),
  groove: new THREE.MeshStandardMaterial({ color: 0x14120f, roughness: 1, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -12 }),
  plate: new THREE.MeshStandardMaterial({ color: 0x5b554c, roughness: 0.8, metalness: 0.2 }),
  gate: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
});

/** Road and rail bridges with their walls, supports and road markings, and level crossings. */
export function bridges(file: Pick<RouteFile, 'look'>): (square: Square) => Making {
  const m = materials();
  return (square) => build(square, m, file.look.platformHeight);
}

function* build(square: Square, m: ReturnType<typeof materials>, platformHeight: number): Making {
  const [stone, road, paint, plate, mesh, gate, panel, groove] = Array.from({ length: 8 }, () => new Builder());
  const yellow = new THREE.Color(0xd9a41c);
  const white = new THREE.Color(0xe8e6de);
  const red = new THREE.Color(0xb3201a);

  for (const d of square.decks) {
    const at = d.sections.map(([lx, ly, rx, ry, z]) => ({ l: toScene(lx, ly, z), r: toScene(rx, ry, z) }));
    let run = 0;
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]];
      const down = (p: THREE.Vector3, h: number) => p.clone().setY(p.y - h);
      const length = a.l.distanceTo(b.l);
      const width = a.l.distanceTo(a.r);
      const sides = d.kind === 'rail' ? plate : stone;
      const top = d.kind === 'road' || d.kind === 'ramp' ? road : stone;
      top.quad(a.r, b.r, b.l, a.l, [run / 4, 0, (run + length) / 4, width / 4]);
      if (d.kind !== 'ramp') stone.quad(...[a.l, b.l, b.r, a.r].map((p) => down(p, d.depth)) as Four, [run / 4, 0, (run + length) / 4, width / 4]);
      for (const [p, q] of [[b.l, a.l], [a.r, b.r]]) {
        sides.quad(down(p, d.depth), down(q, d.depth), q, p, [run / 4, 0, (run + length) / 4, d.depth / 4]);
      }
      // Low walls along the edges, or the girders of a rail bridge.
      const open = d.open?.[i - 1] ?? 0;
      const walls = d.kind === 'rail' ? d.walls! : [!(open & 1), !(open & 2)];
      const [thick, high] = d.kind === 'rail' ? [0.35, 1.15] : d.kind === 'viaduct' ? [0.2, KERB] : [0.28, PARAPET];
      ([[a.l, b.l, a.r, b.r], [b.r, a.r, b.l, a.l]] as Four[]).forEach(([p, q, p2, q2], k) => {
        if (!walls[k]) return;
        const [pi, qi] = [p.clone().lerp(p2, thick / p.distanceTo(p2)), q.clone().lerp(q2, thick / q.distanceTo(q2))];
        const low = [p, pi, qi, q].map((v) => down(v, 0.02));
        // The walls of a ramp run out where it meets the ground.
        const end = (n: number) => (d.kind === 'ramp' ? Math.min((at.length - 1 - n) / 3, 1) * high + 0.03 : high);
        const [hp, hq] = k ? [end(i), end(i - 1)] : [end(i - 1), end(i)];
        const box = (of: Four) => sides.box(of, of.map((v, n) => down(v, -(n === 0 || n === 1 ? hp : hq))), 4);
        if (!railed(d)) box(low as Four);
        // Each side runs against the other.
        else for (const [from, to] of girder(d, i, k, thick, high, square.platforms, platformHeight)) {
          const [u, v] = k ? [1 - to, 1 - from] : [from, to];
          box([low[0].clone().lerp(low[3], u), low[1].clone().lerp(low[2], u), low[1].clone().lerp(low[2], v), low[0].clone().lerp(low[3], v)]);
        }
        if (d.kind === 'road' || d.kind === 'foot') {
          const [m, n] = [p.clone().lerp(pi, 0.5), q.clone().lerp(qi, 0.5)];
          mesh.quad(down(m, -high), down(n, -high), down(n, -high - SCREEN), down(m, -high - SCREEN), [run / 3, 0, (run + length) / 3, 1]);
        }
      });
      if ((d.kind === 'road' || d.kind === 'ramp') && d.lanes && !(open & 4)) markings(d, a, b, width, i);
      run += length;
    }
    yield;
  }

  function markings(d: Deck, a: Edge, b: Edge, width: number, i: number) {
    const strip = (o: number, color: THREE.Color, from = 0, to = 1) => {
      const p = (e: Edge, w: number) => e.l.clone().lerp(e.r, 0.5 + (o + w) / width);
      const q = (w: number, u: number) => { const v = p(a, w).lerp(p(b, w), u); v.y += 0.02; return v; };
      paint.tint = color;
      paint.quad(q(0.06, from), q(0.06, to), q(-0.06, to), q(-0.06, from));
    };
    const lane = Math.min(3.5, (width - 0.4) / d.lanes!);
    const half = (d.lanes! * lane) / 2;
    strip(half, white);
    strip(-half, d.oneway ? yellow : white);
    for (let k = 1; k < d.lanes!; k++) {
      const o = k * lane - half;
      if (!d.oneway && k * 2 === d.lanes) { strip(-0.12, yellow); strip(0.12, yellow); }
      else if (i % 2) strip(o, white, 0, 0.55);
    }
  }

  for (const c of square.crossings) crossing(c);

  /** A road over the rails, with gates that are always lowered, as there are no cars. */
  function crossing(c: SquareFile['crossings'][number]) {
    const at = c.sections.map(([lx, ly, rx, ry, z]) => ({ l: toScene(lx, ly, z), r: toScene(rx, ry, z) }));
    let run = 0;
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]];
      const [length, width] = [a.l.distanceTo(b.l), a.l.distanceTo(a.r)];
      (c.kind === 'road' ? road : stone).quad(a.r, b.r, b.l, a.l, [run / 4, 0, (run + length) / 4, width / 4]);
      // No lines where the road is made of panels.
      const [mx, my] = [0, 1].map((k) => (c.sections[i - 1][k] + c.sections[i - 1][k + 2] + c.sections[i][k] + c.sections[i][k + 2]) / 4);
      const railed = c.tracks.some((t) => t.slice(1).some((q, k) => far(mx, my, t[k], q) < PANEL + length / 2));
      if (c.kind === 'road' && c.lanes && !railed) markings(c, a, b, width, i);
      run += length;
    }
    for (const t of c.tracks) {
      let along = 0;
      for (let i = 1; i < t.length; i++) {
        const [[x0, y0, z0], [x1, y1, z1]] = [t[i - 1], t[i]];
        const length = Math.hypot(x1 - x0, y1 - y0);
        const [sx, sy] = [-(y1 - y0) / length, (x1 - x0) / length];
        const strip = (to: Builder, left: number, right: number, down: number) => to.quad(
          toScene(x0 + sx * right, y0 + sy * right, z0 - down), toScene(x1 + sx * right, y1 + sy * right, z1 - down),
          toScene(x1 + sx * left, y1 + sy * left, z1 - down), toScene(x0 + sx * left, y0 + sy * left, z0 - down),
          [along / 2.4, right / 2.4, (along + length) / 2.4, left / 2.4]);
        strip(panel, PANEL, -PANEL, 0.018);
        for (const k of [-1, 1]) {
          // Room for the flanges inside each rail, and a joint outside it.
          const [flange, joint] = [k * (RAIL - HEAD - 0.07), k * (RAIL + HEAD + 0.03)];
          strip(groove, Math.max(flange, joint), Math.min(flange, joint), 0.014);
        }
        along += length;
      }
    }
    const [mx, my] = c.sections[c.sections.length >> 1];
    for (const [x, y, angle, reach, z] of c.gates) {
      const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
      // Cars stop at a line a little before the arm.
      const away = -uy * (x - mx) + ux * (y - my) > 0 ? 1 : -1;
      const line = (d: number, o: number) => {
        const [px, py] = [x + ux * d - uy * o * away, y + uy * d + ux * o * away];
        const height = c.sections.reduce((best, [lx, ly, rx, ry, h]) => {
          const far = Math.hypot((lx + rx) / 2 - px, (ly + ry) / 2 - py);
          return far < best[0] ? [far, h] : best;
        }, [Infinity, z])[1];
        return toScene(px, py, height + 0.05);
      };
      paint.tint = white;
      const ends = [line(1.1, 2.5), line(reach - 0.2, 2.5), line(reach - 0.2, 3.1), line(1.1, 3.1)] as Four;
      paint.quad(...(away > 0 ? ends : ends.reverse() as Four));
      plate.post(x, y, angle, 0.12, 0.12, z - 0.5, z + 3.6);
      plate.post(x, y, angle, 1.1, 0.12, z + 2.3, z + 2.42);
      const bands = Math.max(Math.round(reach / 0.6), 1);
      const band = reach / bands;
      for (let k = 0; k < bands; k++) {
        gate.tint = k % 2 ? white : red;
        gate.post(x + ux * band * (k + 0.5), y + uy * band * (k + 0.5), angle, band, 0.06, z + 1.05, z + 1.17);
      }
      for (const turn of [0.7, -0.7]) {
        const [cx, cy] = [Math.cos(turn) * 0.6, Math.sin(turn) * 0.6];
        const p = (s: number, h: number) => toScene(x + ux * cx * s - uy * 0.09, y + uy * cx * s + ux * 0.09, z + 3.2 + cy * s + h);
        const back = (s: number, h: number) => toScene(x + ux * cx * s + uy * 0.09, y + uy * cx * s - ux * 0.09, z + 3.2 + cy * s + h);
        gate.tint = white;
        gate.quad(p(-1, -0.1), p(1, -0.1), p(1, 0.1), p(-1, 0.1));
        gate.quad(back(1, -0.1), back(-1, -0.1), back(-1, 0.1), back(1, 0.1));
      }
      for (const o of [-0.45, 0.45]) {
        gate.tint = red;
        gate.post(x + ux * o, y + uy * o, angle, 0.24, 0.2, z + 2.24, z + 2.48);
      }
    }
  }

  for (const [x, y, angle, thick, across, z0, z1, pier] of square.blocks) {
    if (!pier) { stone.post(x, y, angle, thick, across, z0, z1, 4); continue; }
    // A road bridge stands on rows of columns under a beam.
    stone.post(x, y, angle, thick * 1.2, across, z1 - 1.1, z1, 4);
    const columns = Math.max(Math.round(across / 5), 2);
    for (let k = 0; k < columns; k++) {
      const o = ((k + 0.5) / columns - 0.5) * across;
      stone.post(x - Math.sin(angle) * o, y + Math.cos(angle) * o, angle, thick, thick, z0, z1 - 1.1, 4);
    }
  }

  for (const [b, material, shadows] of [
    [stone, m.stone, true], [road, m.road, true], [paint, m.paint, false],
    [panel, m.panel, true], [groove, m.groove, false], [plate, m.plate, true], [mesh, screenMaterial(), false], [gate, m.gate, true],
  ] as const) if (!b.empty) yield b.mesh(material, shadows);
}

/**
 * Where the girder on one side of a railway bridge stands between two of its sections, from 0 at the one before `i` to 1 at it:
 * not where the top of a platform lies at its height, as it would come up through the edge (#318). `k` is 0 for the left side and 1 for the right.
 */
export function girder({ sections }: Pick<Deck, 'sections'>, i: number, k: number, thick: number, tall: number, platforms: Pick<Platform, 'p' | 'wall' | 'high'>[], platformHeight: number): [from: number, to: number][] {
  if (!platforms.length) return [[0, 1]];
  const [a, b] = [sections[i - 1], sections[i]];
  /** A line along it, so far in from the edge */
  const line = (by: number) => [a, b].map((s) => {
    const u = by / Math.hypot(s[2] - s[0], s[3] - s[1]);
    return [0, 1].map((n) => s[n] + (s[n + 2] - s[n]) * (k ? 1 - u : u));
  });
  const lines = [0, thick / 2, thick].map(line);
  const [xs, ys] = [0, 1].map((n) => lines.flatMap((l) => l.map((q) => q[n])));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const near = platforms.filter(({ p, wall, high = platformHeight }) => wall.some(([z]) => z + high > Math.min(a[4], b[4])) && wall.some(([z]) => z + high < Math.max(a[4], b[4]) + tall)
    && p.some(([x]) => x >= x0) && p.some(([x]) => x <= x1) && p.some(([, y]) => y >= y0) && p.some(([, y]) => y <= y1));
  if (!near.length) return [[0, 1]];
  const cuts = [0, 1];
  for (const [[ax, ay], [bx, by]] of lines) for (const { p } of near) p.forEach(([cx, cy], j) => {
    const [dx, dy] = p[(j + 1) % p.length];
    const across = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (!across) return;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / across;
    const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / across;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
  });
  cuts.sort((m, n) => m - n);
  const free: [number, number][] = [];
  for (let c = 1; c < cuts.length; c++) {
    const [from, to] = [cuts[c - 1], cuts[c]];
    const u = (from + to) / 2;
    if (to - from < 1e-6 || lines.some(([m, n]) => near.some(({ p }) => within(m[0] + (n[0] - m[0]) * u, m[1] + (n[1] - m[1]) * u, p)))) continue;
    const last = free[free.length - 1];
    if (last?.[1] === from) last[1] = to; else free.push([from, to]);
  }
  return free;
}

const within = (x: number, y: number, p: [number, number][]) => p.reduce((odd, [ax, ay], i) => {
  const [bx, by] = p[(i + 1) % p.length];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
}, false);

type Four = [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];

/** Distance from a point to a straight piece of track, m */
function far(x: number, y: number, [ax, ay]: number[], [bx, by]: number[]) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0), 1);
  return Math.hypot(ax + dx * t - x, ay + dy * t - y);
}
interface Edge { l: THREE.Vector3; r: THREE.Vector3 }

let screen: THREE.Material | null = null;
const screenMaterial = () => (screen ??= new THREE.MeshStandardMaterial({
  map: chainLink(), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.7,
}));

/** Chain-link fences along both edges of the railway. */
export function* fences(square: Square): Making {
  const w = new Builder();
  for (const f of square.fences) {
    let run = 0;
    for (let i = 1; i < f.length; i++) {
      const [a, b] = [toScene(...f[i - 1]), toScene(...f[i])];
      const u = run / 3;
      run += a.distanceTo(b);
      const [c, d] = [b.clone(), a.clone()];
      c.y += 2.1; d.y += 2.1;
      a.y -= 0.1; b.y -= 0.1;
      w.quad(a, b, c, d, [u, 0, run / 3, 1]);
    }
  }
  if (!w.empty) yield w.mesh(screenMaterial(), false);
}
