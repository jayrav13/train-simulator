import * as THREE from 'three';
import { Keyboard } from './input/keyboard';
import { Cameras, type CameraMode } from './render/cameras';
import { loadWorld } from './render/load';
import { Ground } from './render/ground';
import { addReflections, loadModels } from './render/models';
import { SignalsView } from './render/signals-view';
import { TrainView } from './render/train-view';
import { buildWorld, updateDetail } from './render/world';
import { playerRoute } from './route-file';
import { Driver } from './sim/driver';
import { Simulation } from './sim/simulation';
import { DT } from './sim/train';
import scenario from '../data/nec-trenton-pj/scenario.json';
import { Hud } from './ui/hud';
import { Menus } from './ui/menus';
import { SignalPanel } from './ui/signal-panel';

const status = document.querySelector<HTMLElement>('#status')!;

async function start() {
  const [data, models] = await Promise.all([loadWorld(), loadModels()]);
  const route = playerRoute(data.file);
  const sim = new Simulation(route, scenario);
  const { train } = sim;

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
  const ground = await Ground.create(data, renderer);
  addReflections(models, renderer);
  const view = new TrainView(train, models);
  const leader = sim.traffic ? new TrainView(sim.traffic, models) : null;
  const signals = new SignalsView(route, sim.signals);
  scene.add(ground.group, world, view.group, signals.group);
  if (leader) scene.add(leader.group);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 12_000);
  const cameras = new Cameras(camera, renderer.domElement);
  const hud = new Hud(document.body);
  const signalPanel = new SignalPanel();
  const menus = new Menus(sim);
  let paused = false;
  const look = (m: CameraMode) => () => { cameras.mode = m; };
  const keyboard = new Keyboard(train, {
    Digit1: look('chase'), Digit2: look('front'), Digit3: look('trackside'),
    KeyO: () => {
      const order = ['dry', 'wet', 'leaves'] as const;
      train.rail = order[(order.indexOf(train.rail) + 1) % order.length];
    },
    KeyZ: () => sim.safety.acknowledge(),
    KeyT: () => signalPanel.toggleStrip(),
    KeyH: () => menus.toggleHelp(),
    KeyI: () => menus.toggleInfo(),
    KeyP: () => { paused = !paused; status.textContent = paused ? 'Paused' : ''; },
  });

  const driver = () => new Driver(train, route.data.stations.at(-1)!);
  if (new URLSearchParams(location.search).has('auto')) sim.autopilot = driver();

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
  const advance = (seconds: number) => {
    owed += seconds;
    while (owed >= DT) {
      sim.step();
      owed -= DT;
    }
  };

  renderer.setAnimationLoop((now) => {
    const real = (now - last) / 1000;
    last = now;
    // After a stall, slow the simulation down rather than jump.
    const dt = Math.min(real, 0.1);
    if (real > 0) fps += (1 / real - fps) * 0.05;
    if (!paused && !menus.reading) {
      if (!sim.autopilot) keyboard.update(dt);
      advance(dt);
    }
    view.update(owed);
    if (leader) {
      leader.group.visible = sim.traffic !== null;
      if (sim.traffic) leader.update(owed);
    }
    signals.update();
    cameras.update(train, view, owed);
    view.centre(sunFocus);
    sun.target.position.copy(sunFocus);
    sun.position.copy(sunFocus).add(new THREE.Vector3(180, 230, 140));
    updateDetail(world, camera.position);
    ground.update(camera.position);
    hud.update(sim, fps);
    signalPanel.update(sim);
    renderer.render(scene, camera);
  });
  status.textContent = '';

  // For automated checks in development builds.
  if (import.meta.env.DEV) {
    let skipper: Driver | null = null;
    Object.assign(window, {
      sim: {
        world: sim, train, cameras, renderer,
        /** Run the scripted driver for a while without drawing. */
        skip(seconds: number) {
          const before = sim.autopilot;
          sim.autopilot ??= (skipper ??= driver());
          advance(seconds);
          sim.autopilot = before;
        },
      },
    });
  }
}

start().catch((e: unknown) => {
  console.error(e);
  status.textContent = e instanceof Error ? e.message : String(e);
});
