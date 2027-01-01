import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { without } from '../src/render/landmarks';
import { make } from '../src/render/landmarks/22nd-street';
import { slope } from '../src/render/landmarks/22nd-street/cut';
import { freeway } from '../src/render/landmarks/22nd-street/freeway';
import type { Look } from '../src/render/landmarks/22nd-street/look';
import { at, DECK, OVER, SLOT } from '../src/render/landmarks/22nd-street/plan';
import { Site } from '../src/render/landmarks/22nd-street/site';
import { surface } from '../src/render/streets';
import { readRegion } from './world';

/** 22nd Street meets what the map build makes around it: its freeway, and the ground of its slope. */
describe('22nd Street by hand', () => {
  const { file, line, squares } = readRegion('bay-area');
  const site = new Site(file);
  const look = new Proxy({} as Record<string, THREE.Material>, { get: (all, name) => all[String(name)] ??= new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }) }) as unknown as Look;

  it('leaves no hole where its freeway joins that of the map', () => {
    const station = make({ file, line, region: 'bay-area' } as unknown as Parameters<typeof make>[0]);
    const own = new THREE.Group();
    for (const o of freeway(site, look)) if (o) own.add(o);
    own.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const pieces = (decks: (typeof squares)[number]['decks']) => decks.flatMap((d) => d.sections.slice(1).map((b, i) => [d.sections[i], b] as const)).filter(([a, b]) => Math.min(a[4], b[4]) > 18);
    /** Whether a place lies on a piece of a deck: on one side of all four edges, or the other */
    const on = ([a, b]: readonly [number[], number[]], x: number, y: number) => {
      const ring = [[a[0], a[1]], [a[2], a[3]], [b[2], b[3]], [b[0], b[1]]];
      const sides = ring.map(([px, py], i) => { const [qx, qy] = ring[(i + 1) % 4]; return (qx - px) * (y - py) - (qy - py) * (x - px); });
      return sides.every((v) => v > -0.05) || sides.every((v) => v < 0.05);
    };
    const near = ([a]: readonly [number[], number[]]) => { const [u, o] = site.where(a[0], a[1]); return Math.abs(u) < 260 && Math.abs(o) < 70; };
    const holes: string[] = [];
    let looked = 0;
    const left = squares.flatMap((s) => pieces(without(s, [station]).decks)).filter(near);
    for (const [a, b] of squares.flatMap((s) => pieces(s.decks)).filter(near)) {
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5);
      for (let i = 0; i <= steps; i++) for (let k = 0.5; k < 12; k++) {
        const [t, w] = [i / steps, k / 12];
        const [p, q] = [0, 1].map((n) => (a[n] + (a[n + 2] - a[n]) * w) * (1 - t) + (b[n] + (b[n + 2] - b[n]) * w) * t);
        const [u, o] = site.where(p, q);
        // Only around the two joints, and not in the slot, which is meant to be open.
        if (Math.min(Math.abs(u - OVER.from), Math.abs(u - OVER.to)) > 12 || (u > OVER.from && u < OVER.to && Math.abs(o - at(SLOT, u)) < DECK.slot + 0.1)) continue;
        looked++;
        if (left.some((piece) => on(piece, p, q))) continue;
        ray.set(new THREE.Vector3(p, 40, -q), down);
        const hit = ray.intersectObject(own)[0];
        if (!hit || hit.point.y < 18) holes.push(`${u.toFixed(1)}, ${o.toFixed(1)}`);
      }
    }
    expect(looked).toBeGreaterThan(500);
    expect(holes).toEqual([]);
  });

  it('has its plants on the ground', () => {
    const { square: size } = file.world;
    const faults: string[] = [];
    let plants = 0;
    squares.forEach((s, n) => {
      const [kx, ky] = file.world.squares[n];
      if (Math.hypot((kx + 0.5) * size - site.flat(0, 0)[0], (ky + 0.5) * size - site.flat(0, 0)[1]) > size) return;
      const height = surface(s, [kx, ky], file);
      const ground = (x: number, y: number) => (Math.floor(x / size) === kx && Math.floor(y / size) === ky ? height(x - kx * size, y - ky * size) : null);
      for (const o of slope(site, look, ground)) {
        if (!(o instanceof THREE.InstancedMesh)) continue;
        const m = new THREE.Matrix4();
        for (let i = 0; i < o.count; i++) {
          plants++;
          o.getMatrixAt(i, m);
          const [foot, top] = [new THREE.Vector3(), new THREE.Vector3(0, 1, 0)].map((v) => v.applyMatrix4(m));
          const z = ground(foot.x, -foot.z)!;
          if (foot.y > z + 0.2 || top.y < z + 0.2) faults.push(`${foot.x.toFixed(0)}, ${(-foot.z).toFixed(0)}: ${(foot.y - z).toFixed(2)} to ${(top.y - z).toFixed(2)}`);
        }
      }
    });
    expect(plants).toBeGreaterThan(1000);
    expect(faults).toEqual([]);
  });
});
