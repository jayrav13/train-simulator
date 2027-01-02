import * as THREE from 'three';
import { Cues, sound } from './audio/cues';
import { Listener } from './audio/mix';
import { GROUPS, Sounds, type Group } from './audio/sounds';
import { Keyboard } from './input/keyboard';
import { Cab } from './render/cab';
import { Cameras, type CameraMode, DRAWN, NEAR } from './render/cameras';
import { toScene } from './render/geometry';
import { installHaze } from './render/haze';
import { Base, loadRouteFile, loadWorld } from './render/load';
import { loadModels, type TrainModels } from './render/models';
import type { ParkedView } from './render/parked';
import { Picture } from './render/picture';
import { Tracks } from './render/signal-place';
import { SignalsView } from './render/signals-view';
import { buriedIn } from './render/tunnels';
import { StopMarker } from './render/stop-marker';
import { Sky } from './render/sky';
import { Still } from './render/still';
import { TrainView } from './render/train-view';
import { soak } from './render/wet';
import { firstFiles, World, type Attempt } from './render/world';
import { readAddress, writeAddress } from './address';
import { stationOf, type Journey } from './network';
import { prepare, regionOf, REGIONS, type Region } from './regions';
import { wayOf, type RouteFile } from './route-file';
import type { RailCondition } from './sim/adhesion';
import { leavesCosts } from './sim/pace';
import { trainOf } from './sim/plan';
import { Clock, RATES, STALL } from './sim/clock';
import { SCORE } from './sim/config';
import { Driver } from './sim/driver';
import { Simulation } from './sim/simulation';
import { arrivalOf } from './ui/arrival';
import { Career } from './ui/career';
import { CareerPage } from './ui/career-page';
import { DoneScreen, TurnScreen } from './ui/done';
import { misfits } from './ui/fit';
import { Hud } from './ui/hud';
import { Loading } from './ui/loading';
import { Log } from './ui/log';
import { LineMap } from './ui/map/line-map';
import { Menus } from './ui/menus';
import { Newcomer } from './ui/newcomer';
import { reverserLock } from './ui/navigation';
import { SignalPanel } from './ui/signal-panel';
import { nextTrip, TripChooser } from './ui/trip-chooser';
import { COMMIT, VERSION } from './version';

const MOST_PIXELS = 6e6;

/** Longest wait for sharp ground photos before a trip starts anyway, ms */
const PATIENCE = 10_000;

const status = document.querySelector<HTMLElement>('#status')!;
const loading = new Loading();

const log = new Log(() => `Version ${VERSION} ${COMMIT.slice(0, 7) || 'development'}, window ${innerWidth} × ${innerHeight}, ${navigator.userAgent}`);
addEventListener('error', (e) => log.fault(`error: ${e.message}`));
addEventListener('unhandledrejection', (e) => log.fault(`error: ${String(e.reason)}`));
/** For what the picture and the driving can go on without. The train, the controls and the cameras are not: an error there stops the frame. */
const attempt: Attempt = (name, act) => {
  try { act(); } catch (e) { if (log.fault(`error in ${name}: ${String(e)}`)) console.error(`error in ${name}`, e); }
};
addEventListener('pagehide', () => { if (log.on) log.flush(); });

async function main() {
  /** The track of each region looked at so far; its world is loaded when a trip there starts. */
  const files = new Map<string, RouteFile>();
  const coming = new Map<string, Promise<RouteFile>>();
  const fetchRoute = (id: string) => {
    let p = coming.get(id);
    if (!p) {
      p = loadRouteFile(id).then((f) => { files.set(id, f); return f; });
      coming.set(id, p);
      // Try again next time.
      p.catch(() => coming.delete(id));
    }
    return p;
  };

  // Only a finished picture is put on the canvas (`Picture`), which needs no depth there.
  const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance', depth: false });
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.querySelector('#view')!.append(renderer.domElement);

  let trains = null as Promise<TrainModels> | null;
  const fetchModels = () => trains ??= loadModels((t) => renderer.initTexture(t)).catch((e: unknown) => {
    trains = null; // try again next time
    throw e;
  });
  /** The region of a trip that the player seems about to start, on its way already */
  type Soon = { region: string; base: Base | null };
  let soon = null as Soon | null;
  const expect = (region: string | null) => {
    if (soon?.region === region) return;
    soon?.base?.stop();
    soon = null;
    if (!region || place?.region.id === region) return;
    const mine: Soon = { region, base: null };
    soon = mine;
    // If anything fails here, starting the trip tries again and says why.
    const failed = () => {
      mine.base?.stop(); // what is still coming would have no taker
      if (soon === mine) soon = null;
    };
    fetchRoute(region).then((file) => {
      if (soon !== mine) return;
      mine.base = new Base(region, file);
      mine.base.all.catch(failed);
    }, failed);
    fetchModels().catch(() => {});
  };

  const address = readAddress(location.search, REGIONS);
  /** Whether the autopilot drives, kept when the same trip is run again or back */
  let auto = address.auto;

  installHaze();
  const scene = new THREE.Scene();
  const sky = new Sky(scene, renderer);
  const picture = new Picture(renderer, ({ error, object, text }) => {
    console.error(text, error, object);
    log.fault(text);
  });

  const camera = new THREE.PerspectiveCamera(50, 1, NEAR, DRAWN);
  const cameras = new Cameras(camera, renderer.domElement);
  const cab = new Cab(scene, (o) => picture.compile(o, scene, camera), (e) => {
    log.fault(`error in cab: ${String(e)}`);
    console.error('error in cab', e);
  });
  const hud = new Hud(document.body);
  const signalPanel = new SignalPanel();
  const menus = new Menus();
  const lineMap = new LineMap();
  const career = new Career(REGIONS);
  const newcomer = new Newcomer(career);
  const sounds = new Sounds();
  for (const event of ['keydown', 'click']) addEventListener(event, () => void sounds.wake(), true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) sounds.sleep(); else void sounds.wake(); });
  // Scores may have been imported.
  const careerPage = new CareerPage(career, REGIONS, (journey) => {
    careerPage.close();
    chooser.leave();
    done.leave();
    drive(journey);
  }, () => !!run && !run.sim.score?.result, () => { if (chooser.open) chooser.renew(); else done.renew(); });

  /** The region in use. */
  interface Place { region: Region; file: RouteFile; world: World; supports: [number, number][]; covers: { at: [number, number]; half: number }[]; tracks: Tracks; buried: (x: number, y: number) => boolean }
  let place = null as Place | null;
  let models = null as TrainModels | null;

  /** Load a region, after freeing the one before it. */
  const wait = (region: Region) => {
    loading.show(region.name);
    document.body.classList.add('waiting');
  };
  const enter = async (region: Region, choice: Journey): Promise<Place> => {
    expect(region.id);
    if (place?.region === region) return place;
    wait(region);
    if (run) {
      rail = run.sim.train.rail;
      scene.remove(run.group);
      run.marker.dispose();
      for (const p of run.parked) p.dispose();
      run = keyboard.train = null;
    }
    place?.world.dispose();
    place = null;
    lineMap.leave();
    const file = await fetchRoute(region.id);
    const base = soon?.base ?? new Base(region.id, file);
    soon = null; // from here on it is not broken off
    const make = async () => {
      const [data, both] = await Promise.all([
        loadWorld(file, base, (share) => void loading.step('Downloading', share * 0.5), () => firstFiles(region.id, file, startOf(file, choice).from)),
        fetchModels(),
      ]);
      models = both;
      return { data, world: await World.create(data, renderer, (o) => picture.compile(o, scene, camera)) };
    };
    const { data, world } = await make().catch((e: unknown) => {
      base.stop(); // or a file that is still coming would write over the reason
      throw e;
    });
    scene.add(world.group);
    world.resize(renderer.domElement.height);
    const { supports, sides, under } = data.line;
    const line = wayOf(file, 'north');
    const covers = under.map(([a, b]) => {
      const i = Math.round((a + b) / 2 / file.step);
      return { at: [line.x[i], line.y[i]] as [number, number], half: (b - a) / 2 };
    });
    const tracks = new Tracks([...Object.values(file.tracks), ...sides]);
    return place = { region, file, world, supports: supports.map(([, x, y]) => [x, y]), covers, tracks, buried: buriedIn({ file, line: data.line }) };
  };

  /** A trip before it begins, and where its train stands, in the scene */
  const startOf = (file: RouteFile, choice: Journey) => {
    const { region, route, trip } = prepare(file, choice);
    const sim = new Simulation(route, trip);
    const { x, y, z } = route.position(sim.train.front);
    return { region, route, trip, sim, from: toScene(x, y, z) };
  };

  /** Everything that belongs to one trip. */
  const start = async (choice: Journey) => {
    // Replaced rather than added, so that Back leaves the simulator as it always has.
    history.replaceState(null, '', writeAddress(choice, auto));
    chooser.driving(choice);
    const { file, world, supports, covers, tracks, buried } = await enter(regionOf(choice.region), choice);
    const { region, route, trip, sim, from } = startOf(file, choice);
    if (loading.open || !world.ready(from)) {
      if (!loading.open) wait(region);
      await world.settle(from, (share) => loading.step('Building the world', 0.5 + share * 0.4));
    }
    const view = new TrainView(sim.train, models!);
    const leader = sim.traffic ? new TrainView(sim.traffic, models!) : null;
    const signals = new SignalsView(route, tracks, sim.signals, buried);
    const marker = new StopMarker(route);
    const parked = world.park(trip, models!);
    const group = new THREE.Group().add(view.group, signals.group, ...parked.map((p) => p.group));
    if (leader) group.add(leader.group);
    soak(group);
    // Not part of the world, so it does not get wet.
    group.add(marker.group);
    if (run) {
      scene.remove(run.group);
      run.marker.dispose();
      for (const p of run.parked) p.dispose();
      rail = run.sim.train.rail;
    }
    sim.train.rail = rail;
    scene.add(group);
    cameras.begin(route.locate(supports), world.sight, (x, y) => tracks.away(x, y), world.poles, world.bars);
    keyboard.train = sim.train;
    menus.describe(sim, region);
    hud.begin();
    lineMap.begin(sim, region.id);
    log.begin(sim);
    picture.begin();
    if (auto) sim.autopilot = new Driver(sim.train, sim.next);
    // A new trip starts at normal speed.
    clock = new Clock(() => sim.step());
    run = { sim, view, leader, signals, marker, parked, group, choice, cues: new Cues(sim), listener: new Listener(sim, covers.map(({ at, half }) => {
      const [s] = route.locate([at]);
      return [s - half, s + half];
    })), reported: false, saved: null, turned: false, drawn: false };
    pause(false);
    if (loading.open) {
      // Draw it unseen until the ground photos around the train have arrived.
      await loading.step('Loading aerial photos', 0.9);
      const until = performance.now() + PATIENCE;
      while (!world.sharp && performance.now() < until) await loading.step('Loading aerial photos', 0.95);
      document.body.classList.remove('waiting');
      loading.hide();
    }
  };
  const begin = (choice: Journey) => { start(choice).catch(failed); };
  const drive = (choice: Journey) => {
    // A trip picked in the menu or in Career is yours to drive.
    auto = false;
    newcomer.starts(regionOf(choice.region), choice);
    begin(choice);
  };
  type Run = {
    sim: Simulation; view: TrainView; leader: TrainView | null; signals: SignalsView; marker: StopMarker; parked: ParkedView[]; group: THREE.Group;
    choice: Journey; cues: Cues; listener: Listener;
    /** Whether the score has been shown and saved */
    reported: boolean;
    /** Its id in Career, once it is there */
    saved: string | null;
    /** Whether a run back has been offered since the train last came to the end of the line */
    turned: boolean;
    /** Whether its first picture has been drawn */
    drawn: boolean;
  };
  let run = null as Run | null;
  let clock = new Clock(() => {});
  /** Kept from trip to trip */
  let rail: RailCondition = 'dry';

  const chooser = new TripChooser(REGIONS, (journey) => {
    const file = files.get(journey.region);
    if (!file) {
      // If this fails, starting the trip says why.
      fetchRoute(journey.region).then(() => { if (chooser.open) chooser.refresh(); }, () => {});
      return null;
    }
    const { direction, route, trip } = prepare(file, journey);
    const mark = (id: string) => route.data.stations.find((s) => s.id === id)!.mark;
    const slow = (run?.sim.train.rail ?? rail) === 'leaves' ? leavesCosts(route, trainOf(trip.coaches), mark(trip.from), trip.calls.map((c) => mark(c.station))) : [];
    return { direction, track: route.data.track, metres: mark(journey.to) - mark(journey.from), schedule: trip.open ? null : trip.calls[trip.calls.length - 1].arrive + slow.reduce((t, c) => t + c.left(-Infinity), 0) };
  }, () => career.look(), drive, (open) => {
    // Without a trip in the address, reloading shows the main menu again.
    history.replaceState(null, '', open ? location.pathname : writeAddress(run!.choice, auto));
  }, (journey) => openCareer(journey), (journey) => expect(journey && journey.region), () => newcomer.here);
  const openMenu = () => { if (run!.sim.score?.result || run!.sim.atEnd) chooser.next(run!.choice); else chooser.change(); };
  const done = new DoneScreen(() => begin(run!.choice), openMenu, () => {
    const { choice, saved } = run!;
    careerPage.show(choice, saved ? { trip: saved } : { station: choice.to });
  });
  const turn = new TurnScreen(() => begin(nextTrip(regionOf(run!.choice.region), run!.choice)), openMenu);
  const finish = (finished: Run) => {
    const { sim, choice } = finished;
    const { pattern } = choice;
    const result = sim.score?.result;
    // Open mode has no score to save.
    if (!result || pattern === 'open') return;
    const at = new Date().toISOString();
    if (!sim.assisted) finished.saved = career.add({ ...choice, pattern, at, train: 'acs-64-amfleet', rail: sim.train.rail, rules: SCORE.rules, result });
    const trip = { region: regionOf(choice.region), journey: choice, result, metres: sim.destination.mark - sim.origin.mark, at, id: finished.saved };
    done.show(() => arrivalOf(trip, career.look(), career.problem));
    log.note(`arrived: ${result.total}, time ${result.time}, ride ${result.smooth}, stop ${result.stop}${finished.saved ? '' : ', not saved'}`);
    if (log.on) log.flush();
  };
  const openCareer = (choice = run!.choice) => {
    careerPage.show(choice);
  };

  let paused = false;
  /** Paused only while Help, opened from the menu, is showing */
  let forHelp = false;
  const pause = (on: boolean) => { paused = on; forHelp = false; };
  const showHelp = () => {
    const inMenu = menus.reading;
    menus.closeMenu();
    menus.toggleHelp();
    if (inMenu && menus.helping && !paused) { pause(true); forHelp = true; }
    helpGone();
  };
  const helpGone = () => { if (forHelp && !menus.helping) pause(false); };
  const look = (m: CameraMode) => () => { cameras.choose(m); };
  const RAILS = ['dry', 'wet', 'leaves'] as const;
  const weather = [...document.querySelectorAll<HTMLInputElement>('#menu [name=rail]')];
  const speeds = [...document.querySelectorAll<HTMLInputElement>('#menu [name=rate]')];
  for (const [i, input] of speeds.entries()) input.addEventListener('change', () => { clock.rate = RATES[i]; });
  const showSpeed = () => { for (const [i, input] of speeds.entries()) input.checked = RATES[i] === clock.rate; };
  const percent = (group: Group) => `${Math.round(sounds.level(group) * 100)}%`;
  /** The settings on their page of the menu, and in short on its first page */
  const showSettings = () => {
    const now = run?.sim.train.rail ?? rail;
    for (const input of weather) input.checked = input.value === now;
    const heard = (group: Group) => `${group} ${sounds.muted(group) ? 'off' : percent(group)}`;
    const text = `${GROUPS.map(heard).join(', ')}, ${now}`;
    document.querySelector('#settings-note')!.textContent = text[0].toUpperCase() + text.slice(1);
  };
  const setRail = (to: RailCondition) => {
    const { sim, choice } = run!;
    sim.train.rail = to;
    showSettings();
    // Info says when each stop is due.
    menus.describe(sim, regionOf(choice.region));
  };
  for (const [i, input] of weather.entries()) input.addEventListener('change', () => {
    setRail(RAILS[i]);
  });
  const changeRail = () => {
    const { train } = run!.sim;
    setRail(RAILS[(RAILS.indexOf(train.rail) + 1) % RAILS.length]);
    hud.say({ dry: 'Dry rail', wet: 'Wet rail: less grip', leaves: `Leaves on the rail: very little grip${run!.sim.score ? ', more time' : ''}` }[train.rail]);
  };
  const showMenu = () => { showSpeed(); showSettings(); showLog(); menus.openMenu(); };
  /** For what the menu leads to: it makes way. */
  const leave = (action: () => void) => () => { menus.closeMenu(); action(); };
  const setAuto = (on: boolean) => {
    const { sim } = run!;
    auto = on;
    sim.autopilot = on ? new Driver(sim.train, sim.next) : null;
    if (!on) sim.train.controls.sand = false;
    history.replaceState(null, '', writeAddress(run!.choice, auto));
  };
  const takeOver = () => {
    if (!run?.sim.autopilot || loading.open) return;
    setAuto(false);
    hud.say('Autopilot off. You are driving');
  };
  /** When it was last said that the trip will not be saved */
  let warned = -Infinity;
  const toggleAuto = () => {
    const { sim } = run!;
    // The menu says so beside the button.
    const inMenu = menus.reading;
    if (inMenu) menus.closeMenu();
    if (sim.autopilot) return takeOver();
    if (sim.overshot) return hud.say(`Autopilot cannot back up to ${sim.next.name}. Reverse to the mark yourself`, 5);
    if (sim.score && !sim.score.result && !sim.assisted && !inMenu && performance.now() - warned > 5000) {
      warned = performance.now();
      return hud.say('With autopilot this trip will not be saved. Press L again to start it', 5);
    }
    warned = -Infinity;
    setAuto(true);
    hud.say('Autopilot on. Touch any control to take over');
  };
  const changeDirection = () => {
    takeOver();
    const { train } = run!.sim;
    const lock = reverserLock(train);
    if (lock) hud.say(lock);
    else train.controls.reverser = train.controls.reverser === 1 ? -1 : 1;
  };
  /** Give focus back to the page after a click, so Space brakes instead of pressing the button again. In the menu it stays. */
  const button = (selector: string, action: () => void) => {
    const b = document.querySelector<HTMLButtonElement>(selector)!;
    b.addEventListener('click', () => {
      if (!b.closest('dialog')) b.blur();
      action();
    });
  };
  const [muteSystem, muteTrain] = GROUPS.map((group) => {
    const b = document.querySelector<HTMLButtonElement>(`#${group}-sounds`)!;
    const slider = document.querySelector<HTMLInputElement>(`#${group}-volume`)!;
    const show = () => {
      slider.value = String(sounds.level(group) * 100);
      slider.classList.toggle('muted', sounds.muted(group));
      slider.nextElementSibling!.textContent = sounds.muted(group) ? 'Off' : percent(group);
      b.setAttribute('aria-pressed', String(!sounds.muted(group)));
      b.title = `${sounds.muted(group) ? 'Turn on' : 'Mute'} ${group} sounds`;
    };
    const toggle = () => {
      sounds.toggle(group);
      show();
      showSettings();
      hud.say(`${group === 'system' ? 'System' : 'Train'} sounds ${sounds.muted(group) ? 'off' : 'on'}`);
    };
    slider.addEventListener('input', () => {
      sounds.setLevel(group, slider.valueAsNumber / 100);
      show();
      showSettings();
    });
    // Let go, or moved a step with the keyboard. The train itself is silent while the menu is open.
    slider.addEventListener('change', () => sounds.sample(group));
    show();
    button(`#${group}-sounds`, toggle);
    return toggle;
  });
  const showLog = () => {
    document.querySelector('#log-button')!.setAttribute('aria-checked', String(log.on));
    document.querySelector('#log-note')!.textContent = log.on ? 'Writing down what the screen says' : 'Off. Notes what the screen says, to share';
    document.querySelector<HTMLElement>('#log-share')!.hidden = !log.size;
  };
  button('#log-button', () => { log.toggle(); showLog(); });
  button('#log-copy', () => {
    const b = document.querySelector('#log-copy')!;
    const say = (text: string) => { b.textContent = text; setTimeout(() => { b.textContent = 'Copy log'; }, 2000); };
    navigator.clipboard.writeText(log.text).then(() => say('Copied'), () => say('Not allowed: save it'));
  });
  button('#log-save', () => {
    const url = URL.createObjectURL(new Blob([log.text], { type: 'text/plain' }));
    Object.assign(document.createElement('a'), { href: url, download: `train-simulator-log-${new Date().toISOString().slice(0, 16).replace(':', '')}.txt` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  /** Where it makes way for Help, asking for the map closes Help. */
  const toggleMap = () => {
    if (!lineMap.aside) lineMap.toggle();
    if (lineMap.aside) showHelp();
  };
  const zoomIn = () => lineMap.zoomIn();
  const zoomOut = () => lineMap.zoomOut();
  const followStop = () => lineMap.followStop();
  button('#map-hide', toggleMap);
  button('#map-button', toggleMap);
  button('#map-in', zoomIn);
  button('#map-out', zoomOut);
  button('#map-auto', () => lineMap.toggleAuto());
  button('#direction-button', changeDirection);
  button('#menu-button', showMenu);
  const actions: Record<string, () => void> = {
    Digit1: look('chase'), Digit2: look('front'), Digit3: look('trackside'), Digit4: look('nose'),
    KeyO: changeRail,
    KeyR: changeDirection,
    KeyL: toggleAuto,
    KeyZ: () => run!.sim.safety.acknowledge(),
    KeyT: () => signalPanel.toggleStrip(),
    KeyG: () => { menus.toggleDetails(); helpGone(); },
    KeyV: toggleMap,
    // Without Shift, + is = on many keyboards.
    '+': zoomIn, '=': zoomIn, '-': zoomOut,
    Digit0: followStop, Numpad0: followStop, 0: followStop,
    KeyH: showHelp,
    KeyI: leave(() => menus.toggleInfo()),
    KeyC: leave(() => { if (careerPage.open) careerPage.close(); else openCareer(); }),
    KeyN: leave(openMenu),
    Escape: showMenu,
    KeyP: () => pause(!paused),
    KeyB: () => { run!.listener.bell = !run!.listener.bell; },
  };
  for (const [id, key] of [['trips', 'KeyN'], ['career', 'KeyC'], ['info', 'KeyI'], ['help', 'KeyH']]) button(`#${id}-button`, actions[key]);
  for (const type of ['keydown', 'keyup'] as const) addEventListener(type, (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || !run || loading.open || document.querySelector('dialog[open]')) return;
    log.note(`key ${type === 'keydown' ? 'down' : 'up'}: ${e.code.replace(/^(Key|Digit)/, '')}`);
  });
  // Nothing to act on until the first trip has begun.
  const keyboard = new Keyboard({
    ...Object.fromEntries(Object.entries(actions).map(([key, act]) => [key, () => { if (careerPage.open || (run && !loading.open)) act(); }])),
    KeyM: muteSystem,
    KeyK: muteTrain,
  }, takeOver);
  for (const id of ['auto-button', 'autopilot-button']) button(`#${id}`, actions.KeyL);

  if (address.journey) begin(address.journey);
  else chooser.launch(address.problem ? `${address.problem} Choose a trip here instead.` : '');

  const resize = () => {
    // Very large screens are drawn a little less finely, to keep up.
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(MOST_PIXELS / (innerWidth * innerHeight))));
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    place?.world.resize(renderer.domElement.height);
    picture.resize();
    cameras.free = document.querySelector('#desk')!.getBoundingClientRect().top / innerHeight;
  };
  addEventListener('resize', resize);
  resize();

  /** While the trip stands still, only what changes is drawn. */
  const still = new Still();
  // Whatever the player does may change the picture, such as a setting. Before anything else hears of it.
  for (const event of ['resize', 'keydown', 'click', 'input', 'change', 'wheel', 'focus', 'pageshow', 'visibilitychange']) addEventListener(event, () => still.wake(), { capture: true, passive: true });

  let last = performance.now();
  let fps = 60;
  /** The cab is made ready from here on, so that camera 2 has it at once, ms */
  const idleFrom = last + 15_000;

  /** The camera, as the place to listen from */
  const ear = () => {
    const { x, y, z } = camera.position;
    const m = camera.matrixWorld.elements;
    return { x, y: -z, z: y, right: [m[0], -m[2]] as [number, number], still: cameras.mode === 'trackside' };
  };

  const frame = (now: number) => {
    const real = (now - last) / 1000;
    last = now;
    if (real > 0) fps += (1 / real - fps) * 0.05;
    if (!run || !place) return sounds.run(null);
    const { sim, view, leader, signals } = run;
    const { train } = sim;
    // On a slow connection, wait rather than run into a world that is not there yet.
    const held = !loading.open && !place.world.ready(camera.position);
    const note = paused ? 'Paused' : held ? (place.world.outdated(camera.position) ? 'The simulator was updated. Reload the page to go on' : 'Loading the line ahead') : '';
    if (status.textContent !== note) {
      status.textContent = note;
      if (note) log.note(note);
    }
    const covered = loading.open || menus.reading || chooser.open || done.open || turn.open || careerPage.open;
    const running = !paused && !held && !covered;
    if (running) {
      // Levers move under a held key as fast as ever.
      if (!sim.autopilot) keyboard.update(Math.min(real, STALL));
      clock.pass(real);
      if (sim.autopilot && sim.overshot && Math.abs(train.speed) < 0.01) {
        setAuto(false);
        hud.say(`Autopilot off: it ran past ${sim.next.name} and cannot back up`, 6);
      }
    }
    // The result has the screen to itself.
    document.body.classList.toggle('arrived', done.open || turn.open);
    if (!sim.atEnd) run.turned = false;
    else if (!run.turned && !menus.reading && !chooser.open && !careerPage.open) {
      run.turned = true;
      const region = regionOf(run.choice.region);
      const back = nextTrip(region, run.choice);
      turn.show(stationOf(region, back.from)!.name, stationOf(region, back.to)!.name);
    }
    if (sim.score?.result && !run.reported && !menus.reading && !chooser.open && !careerPage.open) {
      run.reported = true;
      finish(run);
    }
    view.update(clock.owed);
    if (leader) {
      leader.group.visible = sim.traffic !== null;
      if (sim.traffic) leader.update(clock.owed);
    }
    signals.update();
    if (!cab.ready && !loading.open && (cameras.mode === 'front' || now > idleFrom)) cab.prepare();
    cameras.cab = cab.ready;
    cameras.paused = !running;
    cameras.update(train, view, clock.owed, clock.rate);
    const { marker, parked, cues, listener } = run;
    const { world } = place;
    attempt('stop marker', () => marker.update(sim, camera.position));
    for (const p of parked) p.update(camera.position);
    attempt('sky', () => sky.update(train.rail, camera.position, train.time, world.depth(camera.position)));
    const horn = running && keyboard.holding('KeyF');
    attempt('cab', () => { if (cab.update(cameras.mode === 'front' ? view.loco : null, sim, { horn, bell: listener.bell }, sky.outside, real)) still.wake(); });
    if (world.update(camera.position, cameras.subject, loading.open, sim, attempt)) still.wake();
    hud.update(sim, fps, { horn, bell: listener.bell, rate: clock.rate });
    if (running) log.watch(hud.shown, real);
    signalPanel.update(sim);
    attempt('map', () => lineMap.update(real, covered));
    sound(attempt, sounds, () => cues.next(clock.rate), () => (running ? listener.next(ear(), horn, world.bells.values(), clock.rate) : null));
    // Behind the loading page it is drawn too: that puts everything on the graphics card.
    if (still.needs(running || loading.open, camera, now) && !picture.render(scene, camera)) still.wake();
    if (!run.drawn) {
      run.drawn = true;
      // What comes into view later, or the first look at it would wait for its programs. Not before the first picture, as the light of the sky is part of them.
      for (const o of [marker.group, ...parked.map((p) => p.group)]) void picture.compile(o, scene, camera);
    }
  };
  renderer.setAnimationLoop(frame);
  // Chrome can stop drawing a tab without calling it hidden, and the last horn would go on.
  setInterval(() => { if (performance.now() - last > 1000) sounds.run(null); }, 500);
  renderer.domElement.addEventListener('webglcontextlost', () => loading.fail('The graphics stopped', 'Your browser ran out of graphics memory or restarted its graphics. Reload the page to start again.'));

  // For automated checks in development builds.
  if (import.meta.env.DEV) {
    const skippers = new WeakMap<Simulation, Driver>();
    const tools = {
      sim: {
        get world() { return run!.sim; },
        get train() { return run!.sim.train; },
        fit: misfits,
        cameras, cab, sounds, lineMap, renderer, camera, scene, picture, sky, still,
        /** Whether all that can be seen from the camera has loaded, which it has not for a while after `skip` */
        get whole() { return !loading.open && place!.world.whole(camera.position); },
        /**
         * Let the scripted driver finish the trip while timing every frame, including the graphics
         * card's work, which the browser's own frame rate hides. Runs `rate` times faster than life,
         * for at most `seconds`; combine with `skip` to look at one stretch.
         */
        async measure(rate = 6, seconds = 45) {
          const end = performance.now() + seconds * 1000;
          const { sim } = run!;
          renderer.setAnimationLoop(null);
          sim.autopilot ??= new Driver(sim.train, sim.next);
          const gl = renderer.getContext();
          const pixel = new Uint8Array(4);
          const rows: { s: number; ms: number; calls: number; triangles: number }[] = [];
          while (!sim.score?.result && !sim.atEnd && run!.sim === sim && performance.now() < end) {
            const start = performance.now();
            still.wake(); // Every frame counts here.
            frame(last + (rate * 1000) / 60);
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            const { calls, triangles } = renderer.info.render;
            rows.push({ s: Math.round(sim.train.front), ms: performance.now() - start, calls, triangles });
            // Let photos arrive.
            await new Promise((r) => setTimeout(r));
          }
          last = performance.now();
          renderer.setAnimationLoop(frame);
          const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
          const at = (share: number) => +ms[Math.floor(share * (ms.length - 1))].toFixed(1);
          return {
            pixels: renderer.domElement.width * renderer.domElement.height, frames: ms.length,
            median: at(0.5), p99: at(0.99), p999: at(0.999), worst: at(1), over60fps: ms.filter((m) => m > 1000 / 60).length,
            slowest: [...rows].sort((a, b) => b.ms - a.ms).slice(0, 8).map((r) => [r.s, +r.ms.toFixed(1)]),
            calls: Math.max(...rows.map((r) => r.calls)), triangles: Math.max(...rows.map((r) => r.triangles)),
          };
        },
        /** Free the region and load it again, to look for leaks. */
        reload() {
          place!.region = { ...place!.region };
          return start(run!.choice);
        },
        /** Run the scripted driver for a while without drawing. */
        skip(seconds: number) {
          const { sim } = run!;
          const before = sim.autopilot;
          sim.autopilot ??= (skippers.get(sim) ?? skippers.set(sim, new Driver(sim.train, sim.next)).get(sim)!);
          clock.advance(seconds);
          sim.autopilot = before;
        },
      },
    };
    Object.assign(window, tools);
  }
}

function failed(e: unknown) {
  console.error(e);
  log.note(`error: ${String(e)}`);
  loading.fail('Could not load', e instanceof Error ? e.message : String(e));
}

main().catch(failed);
