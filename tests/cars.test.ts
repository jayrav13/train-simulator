import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { carParks, cars, NEAR, shape, SHAPES, type CarPark } from '../src/render/cars';
import { BAY, bayRow } from '../src/render/streets';
import { REGIONS } from '../src/regions';
import { readRegion } from './world';

function all<T>(g: Generator<unknown, T>): T {
  for (;;) {
    const step = g.next();
    if (step.done) return step.value;
  }
}

it('has lamps that face away from the car, at both ends', () => {
  for (const s of SHAPES) {
    const g = shape(s).toNonIndexed();
    const [p, c] = [g.getAttribute('position'), g.getAttribute('color')];
    const seen = { front: 0, back: 0 };
    for (let i = 0; i < p.count; i += 3) {
      const [a, b, d] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k));
      const forward = b.clone().sub(a).cross(d.clone().sub(a)).normalize().x;
      const color = new THREE.Color().fromBufferAttribute(c, i).getHex();
      if (color === 0xcfd6da) { expect(forward).toBeCloseTo(1); seen.front++; }
      if (color === 0x6a0d0d) { expect(forward).toBeCloseTo(-1); seen.back++; }
    }
    expect(seen).toEqual({ front: 4, back: 4 });
  }
});

describe.each(REGIONS.map((r) => r.id))('car parks of %s', (id) => {
  const { file, squares } = readRegion(id);
  const { square: size } = file.world;
  const parks = (load: number) => file.world.squares.map(([kx, ky], i) => all(carParks(squares[i].rows, [kx, ky], size, load)));
  const first = parks(1);
  const shares = (p: CarPark[][]) => p.flat().map((q) => q.share);

  it('are each 20 to 50% full', () => {
    for (const { share, bays, cars: taken } of first.flat()) {
      expect(share).toBeGreaterThanOrEqual(0.2);
      expect(share).toBeLessThanOrEqual(0.5);
      expect(Math.abs(taken.length - share * bays)).toBeLessThanOrEqual(0.5);
      expect(new Set(taken.map((c) => `${c.row},${c.bay}`)).size).toBe(taken.length);
    }
    expect(Math.min(...shares(first))).toBeLessThan(0.25);
    expect(Math.max(...shares(first))).toBeGreaterThan(0.45);
  });

  it('keep their cars when built again, and change them for another load', () => {
    expect(parks(1)).toEqual(first);
    const other = shares(parks(2));
    expect(other.filter((s, i) => Math.abs(s - shares(first)[i]) > 0.01).length).toBeGreaterThan(other.length * 0.8);
  });

  it('have one share for rows side by side, nearly always also across the edge of a square', () => {
    const bays = file.world.squares.flatMap(([kx, ky], i) => first[i].flatMap(({ share, rows }, park) => rows.flatMap((row) => {
      const [x, y, dx, dy, n] = bayRow(squares[i].rows[row]);
      return Array.from({ length: n }, (_, k) => ({ share, park, square: i, x: kx * size + x + dx * (k + 0.5) * BAY, y: ky * size + y + dy * (k + 0.5) * BAY }));
    })));
    const cells = new Map<string, typeof bays>();
    let [within, across, differ] = [0, 0, 0];
    for (const p of bays) {
      const [cx, cy] = [Math.floor(p.x / NEAR), Math.floor(p.y / NEAR)];
      for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++) {
        for (const q of cells.get(`${a},${b}`) ?? []) {
          if (Math.hypot(p.x - q.x, p.y - q.y) >= NEAR) continue;
          if (p.square === q.square) within += p.park === q.park ? 0 : 1;
          else { across++; if (p.share !== q.share) differ++; }
        }
      }
      if (!cells.has(`${cx},${cy}`)) cells.set(`${cx},${cy}`, []);
      cells.get(`${cx},${cy}`)!.push(p);
    }
    expect(within).toBe(0);
    // One large car park near Newark lies half in one square and half in the next.
    expect(differ).toBeLessThanOrEqual(across * (id === 'new-jersey' ? 0.25 : 0.1));
  });

  it('are drawn the same when a square is built again, and otherwise for another load', () => {
    const busiest = squares.reduce((best, s, i) => (s.rows.length > squares[best].rows.length ? i : best), 0);
    const draw = (load: number) => {
      const make = cars(file, load);
      const out: number[] = [];
      const [kx, ky] = file.world.squares[busiest];
      for (const o of make(squares[busiest], [kx, ky])) {
        if (o instanceof THREE.InstancedMesh) out.push(...o.instanceMatrix.array, ...o.instanceColor!.array);
      }
      return out;
    };
    const drawn = draw(1);
    expect(drawn.length).toBeGreaterThan(1000);
    expect(draw(1)).toEqual(drawn);
    expect(draw(2)).not.toEqual(drawn);
  });
});
