import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AFTER, Look, within } from '../src/render/cab/look';
import { EYE, LOOK, SIGHT } from '../src/render/cab/plan';
import { type CameraMode, Cameras } from '../src/render/cameras';
import { Still } from '../src/render/still';
import type { TrainView } from '../src/render/train-view';
import type { Train } from '../src/sim/train';

const HIGH = Math.tan(Math.PI / 6);
/** The tilt of the view straight ahead where the panel leaves this share of the height free */
const tilted = (free: number) => Math.atan((2 * free - 1) * HIGH) - SIGHT;
const TILT = tilted(0.8);
const wide = (w: number, h: number) => (HIGH * w) / h;

describe('how far the driver can look around', () => {
  it('leaves the view straight ahead alone, in every window', () => {
    for (const free of [0.5, 0.7, 0.8, 0.95]) for (const aspect of [1, 1.5, 2, 3, 5, 8]) {
      for (const v of within(0, 0, tilted(free), HIGH, HIGH * aspect)) expect(v).toBeCloseTo(0, 12);
    }
  });

  it('never shows anything further back than the windows in the doors', () => {
    for (const aspect of [1, 1.5, 1.6, 1.8, 2.7, 3.6, 4.7]) for (const side of [-1, 1]) for (let up = -1; up <= 1; up += 0.1) {
      const [yaw, pitch] = within(side * 9, up, TILT, HIGH, HIGH * aspect);
      const camera = new THREE.PerspectiveCamera(60, aspect);
      camera.rotation.set(TILT + pitch, yaw, 0, 'YXZ');
      camera.updateMatrixWorld();
      for (const x of [-1, 1]) for (const y of [-1, 1]) {
        const d = new THREE.Vector3(x, y, 0.5).unproject(camera);
        const left = Math.atan2(-d.x, -d.z);
        expect(left, `${aspect}, ${side}, ${up}`).toBeLessThan(LOOK.left + 1e-6);
        expect(left).toBeGreaterThan(-LOOK.right - 1e-6);
      }
      expect(Math.abs(yaw)).toBeLessThanOrEqual(LOOK.head);
      expect(yaw * side).toBeGreaterThan(0.5);
    }
  });
});

describe('turning the head', () => {
  const at60 = (look: Look, seconds: number, stands: boolean, each?: () => void) => {
    for (let i = 0; i < seconds * 60; i++) { look.update(1 / 60, stands, TILT, HIGH, wide(1440, 800)); each?.(); }
  };
  const turned = (stands: boolean) => {
    const look = new Look();
    look.hold(true);
    at60(look, 0.1, stands);
    look.drag(200, 20);
    at60(look, 1, stands);
    return look;
  };

  it('comes to rest where the hand put it at any frame rate, never past it', () => {
    for (const fps of [5, 10, 15, 20, 21, 24, 30, 60, 120]) {
      const look = new Look();
      look.hold(true);
      look.drag(100, 0);
      for (let t = 0; t < 1.5; t += 1 / fps) {
        look.update(Math.min(1 / fps, 0.1), true, TILT, HIGH, wide(1440, 800));
        expect(look.yaw, `${fps} fps`).toBeGreaterThanOrEqual(0);
        expect(look.yaw, `${fps} fps`).toBeLessThan(0.35 * 1.001);
      }
      expect(look.yaw, `${fps} fps`).toBeCloseTo(0.35, 2);
    }
  });

  it('goes with the hand, smoothly, to the left when dragged to the right', () => {
    const look = new Look();
    look.hold(true);
    look.drag(200, 0);
    let [last, most] = [0, 0];
    at60(look, 1, true, () => { most = Math.max(most, Math.abs(look.yaw - last)); last = look.yaw; });
    expect(look.yaw).toBeCloseTo(0.7, 3);
    expect(most).toBeLessThan(0.1);
  });

  it('stays at a stand, and turns back gently when the train moves off', () => {
    const look = turned(true);
    look.hold(false);
    const { yaw } = look;
    at60(look, 60, true);
    expect(look.yaw).toBe(yaw);
    let [last, most] = [look.yaw, 0];
    at60(look, 0.5, false, () => { most = Math.max(most, last - look.yaw); last = look.yaw; });
    expect(look.yaw).toBeLessThan(yaw);
    expect(look.yaw).toBeGreaterThan(0.2);
    expect(most).toBeLessThan(0.02);
    at60(look, 8, false);
    expect([look.yaw, look.pitch]).toEqual([0, 0]);
  });

  it('while moving, turns back some seconds after it is let go, and never while it is held', () => {
    const look = turned(false);
    const { yaw } = look;
    at60(look, 30, false);
    look.ahead();
    at60(look, 1, false);
    expect(look.yaw).toBe(yaw);
    look.hold(false);
    at60(look, AFTER - 0.5, false);
    expect(look.yaw).toBe(yaw);
    at60(look, 9, false);
    expect(look.yaw).toBe(0);
  });

  it('can be taken hold of on its way back, without a jump', () => {
    const look = turned(true);
    look.hold(false);
    look.ahead();
    at60(look, 0.4, true);
    const { yaw } = look;
    look.hold(true);
    look.drag(1, 0);
    at60(look, 3, true);
    expect(Math.abs(look.yaw - yaw)).toBeLessThan(0.1);
    expect(look.yaw).toBeGreaterThan(0.1);
  });

  it('a drag far past the limit turns back as soon as the hand does', () => {
    const look = turned(true);
    for (let i = 0; i < 20; i++) { look.drag(300, 0); at60(look, 0.1, true); }
    const { yaw } = look;
    look.drag(-60, 0);
    at60(look, 1, true);
    expect(look.yaw).toBeCloseTo(yaw - 0.21, 2);
  });
});

describe('cameras 2 and 4', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const seat = (mode: CameraMode = 'front') => {
    let now = 1000;
    vi.stubGlobal('performance', { now: () => now });
    const hands = new Map<string, (e: unknown) => void>();
    const el = { addEventListener: (name: string, f: (e: unknown) => void) => hands.set(name, f), setPointerCapture: () => {} };
    const cameras = new Cameras(new THREE.PerspectiveCamera(50, 1.8), el as unknown as HTMLElement);
    cameras.choose(mode);
    cameras.cab = mode === 'front';
    const loco = new THREE.Object3D();
    const view = { loco, nose: () => ({ position: new THREE.Vector3(0, 0, 10), ahead: new THREE.Vector3(0, 0, 40) }) } as unknown as TrainView;
    const train = { speed: 0 };
    const still = new Still();
    const frames = (n: number) => {
      let drawn = 0;
      for (let i = 0; i < n; i++) { now += 1000 / 60; cameras.update(train as Train, view, 0); if (still.needs(false, cameras.camera, now)) drawn++; }
      return drawn;
    };
    const turn = () => cameras.camera.quaternion.toArray();
    const send = (name: string, e: object = {}) => hands.get(name)!({ pointerId: 1, buttons: 1, movementX: 0, movementY: 0, ...e });
    return { cameras, train, frames, turn, send };
  };

  it('looks straight ahead as it always has, and comes back to exactly that', () => {
    const { cameras, frames, turn, send } = seat();
    frames(1);
    const plain = new THREE.PerspectiveCamera();
    plain.position.set(-EYE[0], EYE[1], EYE[2]);
    plain.lookAt(-EYE[0], EYE[1], EYE[2] + 1);
    plain.rotateX(TILT);
    const straight = turn();
    straight.forEach((v, i) => { expect(v).toBeCloseTo(plain.quaternion.toArray()[i], 12); });
    send('pointerdown'); send('pointermove', { movementX: -150 }); send('pointerup', { buttons: 0 });
    frames(60);
    expect(turn()).not.toEqual(straight);
    cameras.choose('front'); // again
    frames(1);
    expect(turn()).not.toEqual(straight);
    frames(600);
    expect(turn()).toEqual(straight);
  });

  it.each(['front', 'nose'] as const)('draws while the head turns, and lets the picture rest after: %s', (mode) => {
    const { cameras, frames, send } = seat(mode);
    frames(60);
    expect(frames(300)).toBeLessThan(8);
    send('pointerdown'); send('pointermove', { movementX: 100 }); send('pointerup', { buttons: 0 });
    expect(frames(20)).toBe(20);
    frames(100);
    expect(frames(300)).toBeLessThan(8);
    cameras.choose(mode);
    frames(600);
    expect(frames(300)).toBeLessThan(8);
  });

  it('does not turn the chase camera meanwhile, and begins ahead when one comes from there', () => {
    const { cameras, frames, turn, send } = seat();
    const { wanted } = cameras as unknown as { wanted: object };
    const before = { ...wanted };
    frames(1);
    const straight = turn();
    send('pointerdown'); send('pointermove', { movementX: 100, movementY: 10 }); send('pointerup', { buttons: 0 });
    frames(60);
    expect(wanted).toEqual(before);
    cameras.cab = false;
    send('pointermove', { movementX: 100 });
    expect(wanted).toEqual(before);
    cameras.cab = true;
    cameras.begin([], null as never, () => 0);
    cameras.choose('front');
    frames(1);
    expect(turn()).toEqual(straight);
  });

  it('each begins ahead, whichever way the other one looked', () => {
    const { cameras, frames, turn, send } = seat('nose');
    frames(1);
    const straight = turn();
    const drag = () => { send('pointerdown'); send('pointermove', { movementX: 100 }); send('pointerup', { buttons: 0 }); frames(60); };
    drag();
    expect(turn()).not.toEqual(straight);
    cameras.cab = true;
    cameras.choose('front');
    frames(1);
    const seated = turn();
    drag();
    expect(turn()).not.toEqual(seated);
    cameras.choose('nose');
    frames(1);
    expect(turn()).toEqual(straight);
  });

  it.each(['front', 'nose'] as const)('keeps the view while the trip is paused on the move, and turns back when it goes on: %s', (mode) => {
    const { cameras, train, frames, turn, send } = seat(mode);
    train.speed = 30;
    cameras.paused = true;
    frames(1);
    const straight = turn();
    send('pointerdown'); send('pointermove', { movementX: 100 }); send('pointerup', { buttons: 0 });
    frames(60);
    const aside = turn();
    frames(1200);
    expect(turn()).toEqual(aside);
    cameras.paused = false;
    frames(600);
    expect(turn()).toEqual(straight);
  });
});
