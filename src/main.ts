import * as THREE from 'three';
import { Keyboard } from './input/keyboard';
import { Cameras, type CameraMode } from './render/cameras';
import { loadWorld } from './render/load';
import { TrainView } from './render/train-view';
import { buildWorld, updateDetail } from './render/world';
import { playerRoute } from './route-file';
import { ACS64, AMFLEET } from './sim/config';
import { Driver } from './sim/driver';
import { DT, Train } from './sim/train';
import { Hud } from './ui/hud';

const status = document.querySelector<HTMLElement>('#status')!;

async function start() {
  const data = await loadWorld();
  const route = playerRoute(data.file);
  const train = new Train(route, [ACS64, ...Array(7).fill(AMFLEET)], route.data.stations[0].mark);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.querySelector('#view')!.append(renderer.domElement);

  const scene = new THREE.Scene();
  const sky = new THREE.Color(0xb9cfe0);
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 800, 7000);
  scene.add(new THREE.HemisphereLight(0xdbe9f5, 0x6b6a55, 1.6));
  const sun = new THREE.DirectionalLight(0xfff0d8, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 130, bottom: -130, near: 10, far: 700 });
  sun.shadow.normalBias = 0.15;
  scene.add(sun, sun.target);

  const world = buildWorld(data);
  const view = new TrainView(train);
  scene.add(world, view.group);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 12_000);
  const cameras = new Cameras(camera, renderer.domElement);
  const hud = new Hud(document.body);
  let paused = false;
  const look = (m: CameraMode) => () => { cameras.mode = m; };
  const keyboard = new Keyboard(train, {
    Digit1: look('chase'), Digit2: look('front'), Digit3: look('trackside'),
    KeyO: () => {
      const order = ['dry', 'wet', 'leaves'] as const;
      train.rail = order[(order.indexOf(train.rail) + 1) % order.length];
    },
    KeyP: () => { paused = !paused; status.textContent = paused ? 'Paused' : ''; },
  });

  const auto = new URLSearchParams(location.search).has('auto')
    ? new Driver(train, route.data.stations.at(-1)!) : null;

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  let last = performance.now();
  let owed = 0;
  let fps = 60;
  const sunFocus = new THREE.Vector3();
  const advance = (seconds: number, driver = auto) => {
    owed += seconds;
    while (owed >= DT) {
      driver?.update();
      train.step(DT);
      owed -= DT;
    }
  };

  renderer.setAnimationLoop((now) => {
    const real = (now - last) / 1000;
    last = now;
    // After a stall, slow the simulation down rather than jump.
    const dt = Math.min(real, 0.1);
    if (real > 0) fps += (1 / real - fps) * 0.05;
    if (!paused) {
      if (!auto) keyboard.update(dt);
      advance(dt);
    }
    view.update(owed);
    cameras.update(train, view, owed);
    view.centre(sunFocus);
    sun.target.position.copy(sunFocus);
    sun.position.copy(sunFocus).add(new THREE.Vector3(180, 230, 140));
    updateDetail(world, camera.position);
    hud.update(train, fps);
    renderer.render(scene, camera);
  });
  status.textContent = '';

  // For automated checks in development builds.
  if (import.meta.env.DEV) {
    Object.assign(window, {
      sim: {
        train, cameras, renderer,
        /** Run the scripted driver for a while without drawing. */
        skip(seconds: number) {
          const d = auto ?? new Driver(train, route.data.stations.at(-1)!);
          advance(seconds, d);
        },
      },
    });
  }
}

start().catch((e: unknown) => {
  console.error(e);
  status.textContent = e instanceof Error ? e.message : String(e);
});
