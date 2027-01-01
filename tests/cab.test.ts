import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { prepare, regionOf } from '../src/regions';
import { shapes, standing } from '../src/render/cab/build';
import { within } from '../src/render/cab/look';
import { clear, closest, CONTROLS, edge, EYE, glass, type Part, PANE, SIDE, SIGHT } from '../src/render/cab/plan';
import { readings } from '../src/render/cab/readings';
import { place } from '../src/render/cab/shape';
import { NEAR } from '../src/render/cameras';
import { Driver } from '../src/sim/driver';
import { Simulation } from '../src/sim/simulation';

/** Whether the driver sees a place: metres to the right of the track, above the rails, and ahead of the nose */
const seen = (right: number, up: number, ahead: number) => {
  const away = 10.16 + ahead - EYE[2];
  return clear((right - EYE[0]) / away, (up - EYE[1]) / away);
};

describe('what the cab leaves in sight', () => {
  it('shows the track from close ahead of the nose', () => {
    for (let ahead = 8; ahead < 2000; ahead *= 1.3) for (const rail of [-0.72, 0.72]) expect(seen(rail, 0, ahead), `rail ${rail} at ${ahead}`).toBe(true);
  });

  it('shows signals beside and above the track, until the train stands close before them', () => {
    for (let ahead = 15; ahead < 1000; ahead *= 1.2) for (const [right, up] of [[2.8, 3.5], [3.5, 5], [-2.8, 5], [0, 6.5]]) expect(seen(right, up, ahead), `${right}, ${up} at ${ahead}`).toBe(true);
  });

  it('shows the platform and the walls of light at the stop', () => {
    for (let ahead = 9; ahead < 60; ahead += 3) for (const side of [-1.66, 1.66]) expect(seen(side, 1.3, ahead), `${side} at ${ahead}`).toBe(true);
  });

  it('hides what is behind the post and below the desk', () => {
    expect(clear(-EYE[0] / 0.9, 0)).toBe(false);
    expect(clear(0, -0.5)).toBe(false);
  });
});

it('keeps every control far enough from the eye to be drawn whole, and out of the view of the track, wherever it stands', () => {
  const work = shapes();
  let step = work.next();
  while (!step.done) step = work.next();
  const { position, part } = step.value.moving.attributes;
  const p = new THREE.Vector3();
  for (const [i, name] of (Object.keys(CONTROLS) as Part[]).entries()) for (let share = 0; share <= 1; share += 0.1) {
    const m = standing(name, share);
    let [nearest, top] = [Infinity, -Infinity];
    for (let k = 0; k < position.count; k++) {
      if (part.getX(k) !== i + 1) continue;
      p.fromBufferAttribute(position as THREE.BufferAttribute, k).applyMatrix4(m);
      nearest = Math.min(nearest, (p.z - EYE[2]) * Math.cos(SIGHT) - (p.y - EYE[1]) * Math.sin(SIGHT));
      top = Math.max(top, p.y);
    }
    expect(nearest, `${name} at ${share}`).toBeGreaterThan(NEAR);
    expect(top, `${name} at ${share}`).toBeLessThan(edge(CONTROLS[name].at[0])[1] + 0.1);
  }
});

/** Whether a direction goes through one of the two panes, whose frame is a little further in */
function inPane(right: number, up: number) {
  let share = 0.7;
  for (let i = 0; i < 60; i++) share += 0.5 * (glass(EYE[0] + right * share, EYE[1] + up * share) - EYE[2] - share);
  const [u, v] = [Math.abs(EYE[0] + right * share), EYE[1] + up * share];
  return u > PANE.post && u < PANE.low && v > PANE.bottom && v < PANE.top;
}

it.each([[900, 600], [1200, 650], [1440, 800], [1920, 950], [2560, 940], [3840, 1080], [5120, 1080]])('has walls all around the windows, none of them cut away, at %i x %i', (width, height) => {
  const work = shapes();
  let step = work.next();
  while (!step.done) step = work.next();
  const shell = new THREE.Mesh(step.value.still, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  // As in cameras.ts, with the panel of the game about 130 pixels high
  const camera = new THREE.PerspectiveCamera(60, width / height, 0.01, 100);
  const slope = Math.tan(Math.PI / 6);
  camera.position.copy(place(EYE));
  camera.lookAt(camera.position.clone().add(new THREE.Vector3(0, 0, 1)));
  camera.rotateX(Math.atan((1 - 260 / height) * slope) - SIGHT);
  camera.updateMatrixWorld();
  const way = camera.getWorldDirection(new THREE.Vector3());
  const near = Math.min(NEAR, closest(slope * camera.aspect));
  const ray = new THREE.Raycaster();
  const wrong: string[] = [];
  for (let i = 0; i <= 64; i++) for (let j = 0; j <= 24; j++) {
    const [x, y] = [i / 32 - 1, j / 12 - 1];
    ray.setFromCamera(new THREE.Vector2(x, y), camera);
    const { x: left, y: up, z: ahead } = ray.ray.direction;
    const hit = ray.intersectObject(shell)[0] as THREE.Intersection | undefined;
    if (hit) {
      const away = hit.point.sub(camera.position).dot(way);
      if (away < near) wrong.push(`${x.toFixed(2)}, ${y.toFixed(2)} cut at ${away.toFixed(3)}`);
    } else if (ahead <= 0 || !inPane(-left / ahead, up / ahead)) wrong.push(`${x.toFixed(2)}, ${y.toFixed(2)} open`);
  }
  expect(wrong).toEqual([]);
});

/** Whether a direction, to the right, up and ahead, goes through the window in one of the doors */
function inSide(right: number, up: number, ahead: number) {
  const share = (Math.sign(right) * SIDE.at - EYE[0]) / right;
  const [v, w] = [EYE[1] + up * share, EYE[2] + ahead * share];
  return v > SIDE.bottom && v < SIDE.top && w > SIDE.from && w < SIDE.to;
}

describe('looking around', () => {
  const work = shapes();
  let step = work.next();
  while (!step.done) step = work.next();
  const shell = new THREE.Mesh(step.value.still, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  // The eye stays where it is, so each direction is looked along once, for all views.
  const ray = new THREE.Raycaster();
  const ways: { way: THREE.Vector3; away: number }[] = [];
  for (let up = -75; up <= 60; up += 2.5) for (let left = -180; left < 180; left += 2.5) {
    const way = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - up), THREE.MathUtils.degToRad(left));
    ray.set(place(EYE), way);
    const hit = ray.intersectObject(shell)[0] as THREE.Intersection | undefined;
    const out = (way.z > 0 && inPane(-way.x / way.z, way.y / way.z)) || inSide(-way.x, way.y, way.z);
    ways.push({ way, away: hit?.distance ?? (out ? Infinity : 0) });
  }

  it.each([[900, 600], [1200, 750], [1440, 800], [1920, 950], [2560, 940], [3840, 1080], [5120, 1080]])('shows no gap, and nothing cut away, as far as the head turns, at %i x %i', (width, height) => {
    const camera = new THREE.PerspectiveCamera(60, width / height, 0.01, 100);
    const slope = Math.tan(Math.PI / 6);
    const tilt = Math.atan((1 - 260 / height) * slope) - SIGHT;
    const near = Math.min(NEAR, closest(slope * camera.aspect, true));
    const wrong = new Set<string>();
    let looked = 0;
    // On a curve the cab does not point quite along the track, which is what one looks along.
    for (const skew of [-0.1, 0, 0.1]) for (let yaw = -1.5; yaw <= 1.5; yaw += 0.25) for (let pitch = -0.6; pitch <= 0.6; pitch += 0.2) {
      const [y, p] = within(yaw, pitch, tilt, slope, slope * camera.aspect);
      camera.rotation.set(0, 0, 0);
      camera.rotateY(Math.PI + skew + y);
      camera.rotateX(tilt + p);
      camera.updateMatrixWorld();
      const ahead = camera.getWorldDirection(new THREE.Vector3());
      const q = new THREE.Vector3();
      for (const { way, away } of ways) {
        if (way.dot(ahead) < 0.05) continue;
        q.copy(way).project(camera);
        if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1) continue;
        looked++;
        if (away * way.dot(ahead) < near) wrong.add(`${away ? 'cut' : 'open'}: ${way.toArray().map((v) => v.toFixed(2)).join(', ')} turned ${y.toFixed(2)}, ${p.toFixed(2)}, skew ${skew}`);
      }
    }
    expect(looked).toBeGreaterThan(50_000);
    expect([...wrong].slice(0, 10)).toEqual([]);
  });
});

it('builds shapes without a hole in the numbers', () => {
  const work = shapes();
  let step = work.next();
  while (!step.done) step = work.next();
  for (const g of [step.value.still, step.value.moving]) {
    for (const [name, { array }] of Object.entries(g.attributes)) expect(Array.from(array).every(Number.isFinite), name).toBe(true);
    expect(Array.from(g.index!.array).reduce((a, b) => Math.max(a, b))).toBeLessThan(g.attributes.position.count);
  }
});

it('shows on its screens what the simulation says', () => {
  const file = JSON.parse(readFileSync('public/route/new-jersey/route.json', 'utf8'));
  const region = regionOf('new-jersey');
  const { route, trip } = prepare(file, { region: region.id, from: 'hamilton', to: 'trenton', pattern: 'express' });
  const sim = new Simulation(route, trip);
  expect(readings(sim)).toMatchObject({ mph: 0, warning: '', aspect: sim.safety.cab.name.toUpperCase(), pipe: sim.train.brakes.pipe[0] });
  sim.autopilot = new Driver(sim.train, sim.next);
  for (let i = 0; i < 480 * 60; i++) sim.step();
  const r = readings(sim);
  expect(r.mph).toBeCloseTo(sim.train.speed / 0.44704, 3);
  expect(r.mph).toBeGreaterThan(20);
  expect([r.signal, r.track]).toEqual([sim.safety.cab.mph, sim.safety.track]);
  sim.train.controls.emergency = true;
  expect(readings(sim).warning).toBe('EMERGENCY');
});
