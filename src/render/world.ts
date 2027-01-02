import * as THREE from 'three';
import { buffers } from './buffers';
import { bridges, fences } from './bridges';
import { buildings } from './buildings';
import { cars } from './cars';
import { Card } from './card';
import { catenary } from './catenary';
import { free, freeMaterial, freeShapes, isShared, keepOnCard } from './free';
import type { RouteFile } from '../route-file';
import type { Trip } from '../sim/plan';
import type { Simulation } from '../sim/simulation';
import type { Making } from './geometry';
import { AT_ONCE as PHOTOS_AT_ONCE, Ground, photosNear } from './ground';
import { landmarks, without, type Landmark } from './landmarks';
import { loadSquare, photoAt, squareAt, type WorldData } from './load';
import type { TrainModels } from './models';
import { berths, choose, keyOf, ParkedView, solids, type Parked, type Berth, type Standing } from './parked';
import { platforms } from './platforms';
import { AT_ONCE, Sections, WAIT, type Part } from './sections';
import { Sight, type Beam } from './sight';
import { trackside } from './trackside';
import { depth, tunnels } from './tunnels';
import { markings } from './streets';
import { track } from './track';
import { Trees } from './trees';
import { steel } from './steel';
import { soak } from './wet';
import { walls } from './walls';
import type { Square } from './world-file';

/** Track and wires are there within this distance of the camera, m. */
const LINE_REACH = 5000;
/** Everything beside the track is there within this distance, m. */
const SQUARE_REACH = 4000;
/** The train does not run on unless all is there within this distance, m. */
const NEEDED = 1200;
/** Time to spend on new parts in each frame, ms */
const PER_FRAME = 2;
/** Something new waits this long for its programs at most, frames */
const PATIENCE = 30;

const toSquare = (size: number, [kx, ky]: number[], x: number, z: number) => {
  const away = (v: number, k: number) => Math.max(k * size - v, v - (k + 1) * size, 0);
  return Math.hypot(away(x, kx), away(-z, ky));
};

/** What a trip that begins at a place waits for beside what the region always needs: nearest first, and the land before its photos */
export function firstFiles(region: string, file: RouteFile, { x, z }: THREE.Vector3) {
  const squares = file.world.squares.map((q) => ({ q, d: toSquare(file.world.square, q, x, z) })).filter(({ d }) => d < SQUARE_REACH).sort((a, b) => a.d - b.d);
  return [
    { paths: squares.map(({ q: [kx, ky] }) => squareAt(region, kx, ky)), atOnce: AT_ONCE },
    { paths: photosNear(file, x, z).map((key) => photoAt(region, key)), atOnce: PHOTOS_AT_ONCE },
  ];
}

/** Makes what draws a thing, and tells when that is ready. */
export type Compile = (o: THREE.Object3D) => Promise<unknown>;
/** Does something the rest of the frame can go on without, and tells of an error instead of passing it on. */
export type Attempt = (name: string, act: () => void) => void;

/**
 * Everything that does not move: land, track, wires, bridges, buildings, stations and trees.
 * Only the part around the camera is in memory. Track and wires are made from what is known of
 * the whole line, so they never wait for a download; the rest arrives in squares.
 */
export class World {
  readonly group = new THREE.Group();
  /** What hides the train from the camera, as far as it has been loaded */
  readonly sight = new Sight();
  /** Where the poles of the wires stand, east and north */
  readonly poles: [number, number][];
  /** And these with the beams between them, as camera 1 sees them */
  readonly bars: Beam[];
  private readonly detail = new Set<THREE.Object3D>();
  private readonly materials = new Set<THREE.Material>();
  /** Shapes used in many places, which outlast each of them */
  private readonly shapes = new Set<THREE.BufferGeometry>();
  private readonly sections: Sections;
  private settling = false;
  private readonly early: WorldData['early'];
  /** Whether anything came, went or looks different since the last frame */
  private changed = true;
  private readonly card = new Card();
  /** What programs have been made for: a material, and what else about a thing makes them differ */
  private readonly kinds = new Set<string>();

  /** `compile` makes the programs that draw something. */
  static async create(data: WorldData, renderer: THREE.WebGLRenderer, compile: Compile) {
    const { photo } = data;
    const ground = Ground.create(data, renderer);
    const world = new World(data, ground, new Trees(renderer), await landmarks(data), compile);
    // What comes early waits for the far photo too, as together they would only slow each other down.
    await photo;
    return world;
  }

  /** Road crossings with gates and bells in the squares now loaded, in route coordinates */
  readonly bells = new Map<object, { x: number; y: number }>();

  readonly resize: (height: number) => void;

  /** How deep in a tunnel a place is, from 0 to 1 */
  readonly depth: (eye: THREE.Vector3) => number;

  /** Where trains can stand at the stations made by hand, and for the trip under way what they hide */
  private readonly parked: { how: Parked; berths: Berth[] }[];
  private standing: ReturnType<typeof solids> | null = null;

  private constructor(data: WorldData, private readonly ground: Ground, private readonly trees: Trees, private readonly special: Landmark[], private readonly compile: Compile) {
    const { region, file, line, early } = data;
    this.early = early;
    this.group.add(ground.far, trees.group);
    this.prepare(this.group);
    for (const m of [...ground.materials, ...trees.materials]) this.materials.add(m);
    const wires = catenary({ file, line }, special.flatMap((l) => l.roofs ?? []));
    const ownBuffer = (x: number, y: number) => special.some((l) => l.replaces?.buffer?.(x, y));
    this.resize = (height) => { wires.resize(height); for (const l of special) l.resize?.(height); };
    this.poles = [...wires.poles, ...special.flatMap((l) => l.poles ?? [])];
    this.bars = [...wires.bars, ...special.flatMap((l) => l.bars ?? [])];
    const deep = depth({ file, line });
    this.depth = (eye) => special.reduce<number | undefined>((d, l) => d ?? l.depth?.(eye), undefined) ?? deep(eye);
    const ceiling = (t: Square['tunnels'][number]) => special.reduce<number | undefined>((h, l) => h ?? l.ceiling?.(t), undefined);
    for (const l of special) if (l.sight) this.sight.add(l.sight);
    this.parked = special.flatMap(({ parked: how }) => (how ? [{ how, berths: berths(data, how.stands) }] : []));

    const { square: size, squares } = file.world;
    const [stops, houses, bores] = [platforms(file), buildings(ground), tunnels(line.tunnels)];
    const makers = [
      markings(file), cars(file), bridges(file), walls(file), trackside(), steel(), bores, stops, fences, houses, (s: Square) => trees.make(s),
      ...special.flatMap((l) => l.ground ?? []),
    ];
    this.sections = new Sections([
      ...[...track({ file, line }, ownBuffer), ...wires.stretches, ...buffers({ file, line }, ownBuffer)].map(({ centre, make }) => this.part(
        LINE_REACH, (x, z) => Math.hypot(centre.x - x, centre.z - z), make)),
      ...special.flatMap((l) => l.parts).map(({ centre, make, reach }) => this.part(
        reach, (x, z) => Math.hypot(centre.x - x, centre.z - z), make)),
      ...squares.map((entry): Part => {
        const [kx, ky] = entry;
        let square: Square | null = null;
        /** The same without what stations made by hand take the place of, which must not stand in the way of a camera either */
        let plain: Square | null = null;
        /** And with the tunnels they line themselves, as a camera in there must know of them */
        let solid: Square | null = null;
        const { ground: land, trees: woods, sight, bells } = { ground, trees, sight: this.sight, bells: this.bells };
        const part = this.part(SQUARE_REACH, (x, z) => toSquare(size, entry, x, z), function* () {
          plain = without(square!, special);
          sight.add(solid = { ...plain, tunnels: square!.tunnels }, ceiling);
          for (const c of square!.crossings) {
            const [lx, ly, rx, ry] = c.sections[c.sections.length >> 1];
            if (c.gates.length) bells.set(c, { x: (lx + rx) / 2, y: (ly + ry) / 2 });
          }
          // The land leaves holes for every tunnel.
          yield* land.make(square!, [kx, ky]);
          for (const make of makers) yield* make(plain, [kx, ky]);
        });
        return {
          ...part,
          load: async () => { square = await loadSquare({ region, file, early }, entry); },
          leave: () => {
            part.leave();
            if (!square) return;
            if (solid) sight.remove(solid);
            solid = null;
            for (const c of square.crossings) bells.delete(c);
            land.leave(square);
            if (plain) woods.leave(plain);
            square = plain = null;
          },
        };
      }),
    ]);
  }

  /** Something that comes and goes as one. */
  private part(reach: number, distance: Part['distance'], making: () => Making): Part {
    const group = new THREE.Group();
    const [world, prepare, detail, card, programs] = [this.group, this.prepare.bind(this), this.detail, this.card, this.programs.bind(this)];
    const changed = () => { this.changed = true; };
    return {
      reach, distance,
      *make() {
        world.add(group);
        for (const o of making()) {
          if (o) {
            keepOnCard(o);
            prepare(o);
            // Not in the world yet: if the part is taken away meanwhile, nothing has to be undone.
            yield* programs(o);
            group.add(o);
            if (o.userData.reach) detail.add(o);
            o.updateMatrixWorld(true);
            card.add(o);
            changed();
          }
          yield;
        }
      },
      leave() {
        group.removeFromParent();
        for (const o of group.children) detail.delete(o);
        freeShapes(group);
        group.clear();
        changed();
      },
    };
  }

  /** Wait until the programs for something are ready, if it needs new ones. While loading there is no picture to hold up. */
  private *programs(o: THREE.Object3D): Generator<typeof WAIT, void> {
    if (this.settling) return;
    let fresh = false;
    o.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      const how = m instanceof THREE.InstancedMesh ? (m.instanceColor ? 'copies in colours' : 'copies') : '';
      for (const { uuid } of [m.material].flat() as THREE.Material[]) {
        const kind = `${uuid} ${how} ${m.receiveShadow}`;
        if (this.kinds.has(kind)) continue;
        this.kinds.add(kind);
        fresh = true;
      }
    });
    if (!fresh) return;
    let ready = false;
    void this.compile(o).then(() => { ready = true; });
    for (let n = 0; n < PATIENCE && !ready; n++) yield WAIT;
  }

  private prepare(root: THREE.Object3D) {
    soak(root);
    root.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
      if (!(o instanceof THREE.Mesh)) return;
      if (isShared(o.geometry)) this.shapes.add(o.geometry);
      for (const m of [o.material, o.customDepthMaterial ?? []].flat() as THREE.Material[]) this.materials.add(m);
    });
  }

  /** Whether the ground around the last camera position is as sharp as it gets. */
  get sharp() { return this.ground.sharp; }

  /** Whether everything that is ever drawn around a place is there. */
  whole({ x, z }: THREE.Vector3) { return this.sections.share(x, z) === 1 && this.ground.sharp; }

  /** Whether everything is there that a train passing here needs. */
  ready({ x, z }: THREE.Vector3) { return this.sections.share(x, z, NEEDED) === 1; }

  /** Whether something that a train passing here needs cannot come any more, as the site was updated since this page opened */
  outdated({ x, z }: THREE.Vector3) { return this.sections.outdated(x, z, NEEDED); }

  /** Load everything around a place, where the camera is about to be. */
  async settle({ x, z }: THREE.Vector3, progress: (share: number) => Promise<void>) {
    this.settling = true;
    this.sections.renew();
    for (;;) {
      this.sections.plan(x, z);
      this.ground.update(new THREE.Vector3(x, 0, z), true);
      this.sections.work(25);
      if (this.sections.failures > 10 || this.sections.outdated(x, z)) throw this.sections.error;
      const share = this.sections.share(x, z);
      await progress(share);
      if (share === 1) break;
    }
    await this.ground.whole;
    this.settling = false;
  }

  /** The trains that stand at stations during a trip, one group for each. They belong to the trip: the world only tells the cameras where they are. */
  park(trip: Trip, models: TrainModels): ParkedView[] {
    if (this.standing) this.sight.remove(this.standing);
    const all: Standing[][] = this.parked.map(({ how, berths: some }, i) => choose(how, some, `${i} ${keyOf(trip)}`)).filter((some) => some.length);
    this.sight.add(this.standing = solids(all.flat()));
    return all.map((some) => new ParkedView(some, models));
  }

  /** Free all memory. The world cannot be used again. */
  dispose() {
    this.group.removeFromParent();
    // While everything is still in place, so that shared parts of shapes go too.
    free(this.group);
    this.sections.close();
    this.shapes.forEach((g) => g.dispose());
    this.ground.dispose();
    this.trees.dispose();
    this.materials.forEach(freeMaterial);
  }

  /** `subject` is the distance to what the camera must not lose behind trees, or 0, and `hidden` whether the loading page covers the picture. Says whether the picture is another one now, even if the camera stands still. */
  update(eye: THREE.Vector3, subject: number, hidden: boolean, sim?: Simulation, attempt: Attempt = (_, act) => act()): boolean {
    if (!this.settling) {
      attempt('scenery', () => {
        this.sections.plan(eye.x, eye.z);
        this.sections.work(PER_FRAME);
      });
    }
    if (this.card.next(hidden)) this.changed = true;
    // Hide fine detail that is too far away to see.
    for (const o of this.detail) o.visible = (o.userData.centre as THREE.Vector3).distanceTo(eye) < o.userData.reach + 250;
    // The first picture is there: what came early for it and nobody took goes.
    if (!hidden) this.early?.clear();
    // While a place is loaded, photos are fetched for that, not for where the camera still is.
    if (!this.settling) attempt('ground', () => this.ground.update(eye, hidden));
    attempt('trees', () => this.trees.update(eye, subject));
    this.special.forEach((l, i) => { if (l.update) attempt(`landmark ${i + 1}`, () => { if (l.update!(eye, sim)) this.changed = true; }); });
    const changed = this.changed || this.ground.changed;
    this.changed = this.ground.changed = false;
    return changed;
  }
}
