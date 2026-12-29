import * as THREE from 'three';
import { Keyboard } from './input/keyboard';
import { Cameras, type CameraMode } from './render/cameras';
import { installHaze } from './render/haze';
import { loadWorld } from './render/load';
import { loadModels } from './render/models';
import { Picture } from './render/picture';
import { SignalsView } from './render/signals-view';
import { Sky } from './render/sky';
import { TrainView } from './render/train-view';
import { soak } from './render/wet';
import { World } from './render/world';
import { playerRoute } from './route-file';
import { Driver } from './sim/driver';
import { Simulation } from './sim/simulation';
import { DT } from './sim/train';
import scenario from '../data/nec-trenton-pj/scenario.json';
import { Hud } from './ui/hud';
import { Menus } from './ui/menus';
import { SignalPanel } from './ui/signal-panel';

const MOST_PIXELS = 6e6;

const status = document.querySelector<HTMLElement>('#status')!;

async function start() {
  const [data, models] = await Promise.all([loadWorld(), loadModels()]);
  const route = playerRoute(data.file);
  const sim = new Simulation(route, scenario);
  const { train } = sim;

  const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.querySelector('#view')!.append(renderer.domElement);

  installHaze();
  const scene = new THREE.Scene();
  const world = await World.create(data, renderer);
  const view = new TrainView(train, models);
  const leader = sim.traffic ? new TrainView(sim.traffic, models) : null;
  const signals = new SignalsView(route, sim.signals);
  scene.add(world.group, view.group, signals.group);
  if (leader) scene.add(leader.group);
  soak(scene);
  const sky = new Sky(scene, renderer);
  const picture = new Picture(renderer);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 12_000);
  const cameras = new Cameras(camera, renderer.domElement, data.scenery.supports.map(([s]) => s));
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
    // Very large screens are drawn a little less finely, to keep up.
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(MOST_PIXELS / (innerWidth * innerHeight))));
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    world.resize(renderer.domElement.height);
    picture.resize();
  };
  addEventListener('resize', resize);
  resize();

  let last = performance.now();
  let owed = 0;
  let fps = 60;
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
    sky.update(train.rail, camera.position, train.time);
    world.update(camera.position, cameras.subject);
    hud.update(sim, fps);
    signalPanel.update(sim);
    picture.render(scene, camera);
  });
  status.textContent = '';

  // For automated checks in development builds.
  if (import.meta.env.DEV) {
    let skipper: Driver | null = null;
    Object.assign(window, {
      sim: {
        world: sim, train, cameras, renderer, camera, scene, picture, sky,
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
