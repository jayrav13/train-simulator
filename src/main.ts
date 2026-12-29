import * as THREE from 'three';
import { Keyboard } from './input/keyboard';
import { Cameras, type CameraMode } from './render/cameras';
import { installHaze } from './render/haze';
import { loadWorld } from './render/load';
import { loadModels } from './render/models';
import { Picture } from './render/picture';
import { Sight } from './render/sight';
import { SignalsView } from './render/signals-view';
import { Sky } from './render/sky';
import { TrainView } from './render/train-view';
import { soak } from './render/wet';
import { World } from './render/world';
import { directionOf, routeFor } from './route-file';
import { Driver } from './sim/driver';
import { Simulation } from './sim/simulation';
import { DT } from './sim/train';
import trips from '../data/nec-trenton-pj/trips.json';
import { Career } from './ui/career';
import { CareerPage } from './ui/career-page';
import { DoneScreen } from './ui/done';
import { Hud } from './ui/hud';
import { Menus } from './ui/menus';
import { reverserLock } from './ui/navigation';
import { SignalPanel } from './ui/signal-panel';
import { TripChooser, type Choice } from './ui/trip-chooser';

const MOST_PIXELS = 6e6;

const status = document.querySelector<HTMLElement>('#status')!;

async function start() {
  const [data, models] = await Promise.all([loadWorld(), loadModels()]);

  const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.querySelector('#view')!.append(renderer.domElement);

  installHaze();
  const scene = new THREE.Scene();
  const world = await World.create(data, renderer);
  scene.add(world.group);
  soak(scene);
  const sky = new Sky(scene, renderer);
  const picture = new Picture(renderer);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 12_000);
  const cameras = new Cameras(camera, renderer.domElement, new Sight(data.scenery.buildings, data.scenery.decks));
  const hud = new Hud(document.body);
  const signalPanel = new SignalPanel();
  const menus = new Menus();
  const career = new Career();
  const careerPage = new CareerPage(career, trips);

  const tripFor = ({ from, to }: Choice) => {
    const trip = trips.find((t) => t.from === from && t.to === to);
    if (!trip) throw new Error(`No trip from ${from} to ${to}`);
    return trip;
  };

  /** Everything that belongs to one trip. */
  const begin = (choice: Choice) => {
    const trip = tripFor(choice);
    const route = routeFor(data.file, directionOf(data.file, choice));
    const sim = new Simulation(route, trip);
    const view = new TrainView(sim.train, models);
    const leader = sim.traffic ? new TrainView(sim.traffic, models) : null;
    const signals = new SignalsView(route, sim.signals);
    const group = new THREE.Group().add(view.group, signals.group);
    if (leader) group.add(leader.group);
    soak(group);
    if (run) {
      scene.remove(run.group);
      sim.train.rail = run.sim.train.rail;
    }
    scene.add(group);
    cameras.begin(route.locate(data.scenery.supports.map(([, x, y]) => [x, y])));
    keyboard.train = sim.train;
    menus.describe(sim);
    if (auto) sim.autopilot = new Driver(sim.train, sim.destination);
    owed = 0;
    run = { sim, view, leader, signals, group, choice, reported: false };
    pause(false);
  };
  type Run = {
    sim: Simulation; view: TrainView; leader: TrainView | null; signals: SignalsView; group: THREE.Group;
    choice: Choice;
    /** Whether the score has been shown and saved */
    reported: boolean;
  };
  let run = null as Run | null;
  let owed = 0;

  const names = data.file.directions.north.stations.map((s) => s.name);
  const chooser = new TripChooser(names, ({ from, to }) => {
    const direction = directionOf(data.file, { from, to });
    const { track, stations } = data.file.directions[direction];
    const mark = (name: string) => stations.find((s) => s.name === name)!.mark;
    return {
      direction, track, metres: mark(to) - mark(from),
      schedule: tripFor({ from, to }).schedule, best: career.best({ from, to }),
    };
  }, begin);
  const done = new DoneScreen(() => begin(run!.choice), () => chooser.next(run!.choice));
  const finish = ({ sim, choice }: Run) => {
    const result = sim.score.result!;
    const best = career.best(choice);
    if (!sim.assisted) career.add({ ...choice, ...result, at: new Date().toISOString() });
    done.show(choice, result, best, !sim.assisted);
  };
  const openCareer = () => careerPage.toggle(run!.choice);

  let paused = false;
  const pause = (on: boolean) => { paused = on; status.textContent = on ? 'Paused' : ''; };
  const look = (m: CameraMode) => () => { cameras.mode = m; };
  const changeRail = () => {
    const order = ['dry', 'wet', 'leaves'] as const;
    const { train } = run!.sim;
    train.rail = order[(order.indexOf(train.rail) + 1) % order.length];
  };
  const changeDirection = () => {
    const { train } = run!.sim;
    const lock = reverserLock(train);
    if (lock) hud.say(lock);
    else train.controls.reverser = train.controls.reverser === 1 ? -1 : 1;
  };
  /** Give focus back to the page after a click, so Space brakes instead of pressing the button again. */
  const button = (selector: string, action: () => void) => {
    const b = document.querySelector<HTMLButtonElement>(selector)!;
    b.addEventListener('click', () => { b.blur(); action(); });
  };
  button('#rail-button', changeRail);
  button('#direction-button', changeDirection);
  button('#trips-button', () => chooser.change());
  button('#career-button', openCareer);
  const keyboard = new Keyboard({
    Digit1: look('chase'), Digit2: look('front'), Digit3: look('trackside'),
    KeyO: changeRail,
    KeyR: changeDirection,
    KeyZ: () => run!.sim.safety.acknowledge(),
    KeyT: () => signalPanel.toggleStrip(),
    KeyH: () => menus.toggleHelp(),
    KeyI: () => menus.toggleInfo(),
    KeyC: openCareer,
    KeyN: () => chooser.change(),
    KeyP: () => pause(!paused),
  });

  // ?from=Hamilton&to=Trenton skips the launch screen, and ?auto drives.
  const query = new URLSearchParams(location.search);
  const auto = query.has('auto');
  const asked = { from: query.get('from') ?? names[0], to: query.get('to') ?? names[names.length - 1] };
  begin(asked);
  if (!auto && !query.has('from') && !query.has('to')) chooser.launch();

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
  let fps = 60;
  const advance = (seconds: number) => {
    owed += seconds;
    while (owed >= DT) {
      run!.sim.step();
      owed -= DT;
    }
  };

  renderer.setAnimationLoop((now) => {
    const real = (now - last) / 1000;
    last = now;
    // After a stall, slow the simulation down rather than jump.
    const dt = Math.min(real, 0.1);
    if (real > 0) fps += (1 / real - fps) * 0.05;
    const { sim, view, leader, signals } = run!;
    const { train } = sim;
    if (!paused && !menus.reading && !chooser.open && !done.open && !careerPage.open) {
      if (!sim.autopilot) keyboard.update(dt);
      advance(dt);
    }
    if (sim.score.result && !run!.reported && !menus.reading && !chooser.open && !careerPage.open) {
      run!.reported = true;
      finish(run!);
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
    const skippers = new WeakMap<Simulation, Driver>();
    const tools = {
      sim: {
        get world() { return run!.sim; },
        get train() { return run!.sim.train; },
        cameras, renderer, camera, scene, picture, sky,
        /** Run the scripted driver for a while without drawing. */
        skip(seconds: number) {
          const { sim } = run!;
          const before = sim.autopilot;
          sim.autopilot ??= (skippers.get(sim) ?? skippers.set(sim, new Driver(sim.train, sim.destination)).get(sim)!);
          advance(seconds);
          sim.autopilot = before;
        },
      },
    };
    Object.assign(window, tools);
  }
}

start().catch((e: unknown) => {
  console.error(e);
  status.textContent = e instanceof Error ? e.message : String(e);
});
