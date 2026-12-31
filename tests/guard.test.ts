import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Guard, type Fault } from '../src/render/guard';

/** A scene, and a stand-in for the renderer that looks at objects in the order three.js does. */
function stage() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const add = (name: string, to: THREE.Object3D = scene) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.name = name;
    to.add(mesh);
    return mesh;
  };
  const broken = new Set<THREE.Object3D>();
  /** Fail while they are drawn, rather than when they are looked at */
  const torn = new Set<THREE.Object3D>();
  const state = { background: false, tries: 0, drawn: [] as string[], time: 0, slow: 0 };
  const visit = (o: THREE.Object3D) => {
    if (o.visible && o.layers.test(camera.layers)) {
      if (broken.has(o)) throw new Error(`no ${o.name}`);
      if (o !== scene) state.drawn.push(o.name);
    }
    for (const c of o.children) visit(c);
  };
  const faults: Fault[] = [];
  const guard = new Guard((f) => faults.push(f), () => state.time);
  const frame = () => guard.run(scene, () => {
    state.tries++;
    state.time += state.slow;
    state.drawn = [];
    visit(scene);
    // Three.js looks at each object once more, as it draws them.
    for (const o of scene.children) if (o.layers.test(camera.layers)) o.layers.test(camera.layers);
    // See-through things with two sides are drawn twice, with one side each.
    for (const o of scene.children as THREE.Mesh[]) {
      const m = o.material as THREE.Material | undefined;
      if (!m?.transparent || !o.layers.test(camera.layers)) continue;
      const twice = m.side === THREE.DoubleSide;
      if (twice) m.side = THREE.BackSide;
      if (torn.has(o)) throw new Error(`torn ${o.name}`);
      if (twice) m.side = THREE.DoubleSide;
    }
    if (state.background) throw new Error('no background');
  });
  return { scene, add, broken, torn, state, faults, frame, guard };
}

describe('something that cannot be drawn', () => {
  it('is left out and told once, and the rest is drawn, also what hangs below it', () => {
    const { scene, add, broken, state, faults, frame } = stage();
    const station = new THREE.Group();
    station.name = 'station';
    scene.add(station);
    add('platform', station);
    const clock = add('clock', station);
    clock.position.set(10, 5, -20);
    clock.updateMatrixWorld(true);
    add('hand', clock);
    add('train');
    const test = THREE.Layers.prototype.test;
    expect(frame()).toBe(true);
    expect(state.tries).toBe(1);

    broken.add(clock);
    expect(frame()).toBe(true);
    expect(state.drawn).toEqual(['station', 'platform', 'hand', 'train']);
    expect(faults.map((f) => f.object)).toEqual([clock]);
    expect(faults[0].text).toBe('drawing failed: Error: no clock. Left out: station / clock, Mesh, MeshBasicMaterial, at x 10, y 20, z 5');

    state.tries = 0;
    expect(frame()).toBe(true);
    expect(state.tries).toBe(1);
    expect(faults.length).toBe(1);
    expect(THREE.Layers.prototype.test).toBe(test);
  });

  it('may be many things: a few in each frame, until the picture is back', () => {
    const { add, broken, state, faults, frame } = stage();
    for (let i = 0; i < 50; i++) broken.add(add(`tree ${i}`));
    add('train');
    let frames = 1;
    while (!frame() && frames < 10) frames++;
    expect(frames).toBe(3);
    expect(state.drawn).toEqual(['train']);
    expect(faults.length).toBe(50);
  });

  it('is put back if there are too many of them', () => {
    const { scene, add, broken, faults, frame } = stage();
    for (let i = 0; i < 300; i++) broken.add(add(`tree ${i}`));
    for (let i = 0; i < 200; i++) expect(frame()).toBe(false);
    expect(faults.length).toBe(1);
    expect(scene.children.every((o) => o.layers.mask === 1)).toBe(true);
  });

  it('may be no object at all: then nothing is left out, and it seldom tries', () => {
    const { add, state, faults, frame } = stage();
    add('platform');
    add('train');
    state.background = true;
    for (let i = 0; i < 180; i++) expect(frame()).toBe(false);
    expect(faults.map((f) => [f.object, f.text])).toEqual([[null, 'drawing failed: Error: no background. Nothing found to leave out, so the picture stands still']]);
    expect(state.tries).toBeLessThan(20);

    state.background = false;
    for (let i = 0; i < 60; i++) frame();
    expect(frame()).toBe(true);
    expect(state.drawn).toEqual(['platform', 'train']);
  });

  it('is searched for again after giving up, as something else may be to blame by then', () => {
    const { add, broken, state, faults, frame } = stage();
    add('platform');
    const sign = add('sign');
    state.background = true;
    for (let i = 0; i < 100; i++) frame();
    state.background = false;
    broken.add(sign);
    let frames = 0;
    while (!frame() && frames < 5000) frames++;
    expect(frames).toBeLessThan(600);
    expect(state.drawn).toEqual(['platform']);
    expect(faults.map((f) => f.object)).toEqual([null, sign]);
  });

  it('is searched for at once in a new trip', () => {
    const { add, broken, state, frame, guard } = stage();
    add('platform');
    const sign = add('sign');
    state.background = true;
    for (let i = 0; i < 5000; i++) frame();
    state.background = false;
    broken.add(sign);
    guard.begin();
    expect(frame()).toBe(true);
    expect(state.drawn).toEqual(['platform']);
  });

  it('leaves others of the same see-through material with both sides', () => {
    const { add, torn, state, faults, frame } = stage();
    const material = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide });
    const [fence, other] = [add('fence'), add('other')];
    fence.material = other.material = material;
    torn.add(fence);
    expect(frame()).toBe(true);
    expect(faults.map((f) => f.object)).toEqual([fence]);
    expect(material.side).toBe(THREE.DoubleSide);

    // Also when there is nothing to leave out.
    torn.add(other);
    other.layers.enable(0);
    state.background = true;
    frame();
    expect(material.side).toBe(THREE.DoubleSide);
  });

  it('does not hold up a frame for long', () => {
    const { add, broken, state, faults, frame } = stage();
    for (let i = 0; i < 10; i++) broken.add(add(`tree ${i}`));
    state.slow = 10;
    let longest = 0;
    for (let i = 0, done = false; i < 100 && !done; i++) {
      const from = state.time;
      done = frame();
      longest = Math.max(longest, state.time - from);
    }
    expect(faults.length).toBe(10);
    expect(longest).toBeLessThanOrEqual(70);
  });
});
