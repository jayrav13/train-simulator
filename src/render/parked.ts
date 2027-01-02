import * as THREE from 'three';
import type { LineFile, Rails, RouteFile } from '../route-file';
import { ACS64, AMFLEET } from '../sim/config';
import type { Trip } from '../sim/plan';
import { CONTACT } from './catenary';
import { toScene } from './geometry';
import type { TrainModels, VehicleModel } from './models';
import type { Close, Sight } from './sight';
import { TAIL } from './train-view';

/** A track beside a platform where a train may stand, as a station made by hand names it. Which rails those are is looked up, never among those of our own trains. */
export interface Stand {
  track: string;
  /** Tracks at the same platform have the same one: at least one platform stays empty */
  platform: number;
  /** The stretch beside the platform, east and north: a train stands wholly in it, and at a terminal close to `to`, before the buffers */
  from: [x: number, y: number];
  to: [x: number, y: number];
}
export interface Parked {
  stands: Stand[];
  /** How many of them have a train, at least and at most, and how many coaches those have */
  trains: [few: number, many: number];
  coaches: [few: number, many: number];
  /** Whether the tracks end at `to`. Elsewhere a train stands anywhere along its platform */
  ends: boolean;
  /** The wire over a track that trains touch, in the scene. None below ground, where there is no sun to cast a shadow either */
  wire?: (track: string) => THREE.Vector3[];
}

/** A stand with its rails: metres along them, counted from their first point */
export interface Berth extends Stand { rails: Rails; /** Chainage of each point */ at: number[]; s: [from: number, to: number] }
/** A vehicle of a standing train: its middle on the rails, and whether its front faces the way these count */
export interface Standing { berth: Berth; cars: { loco: boolean; s: number; way: 1 | -1 }[]; /** Whether the pantograph is down, as no wire is over it */ down: boolean; below: boolean }

/** A track runs this close to both ends of its stand, m */
const ON = 0.6;
/** Nearer than this to the middle of a track that our trains use none may stand, m: twice half a train and some air */
export const APART = 3.6;
/** How often along a stand that is looked at, m */
const STEP = 4;
/** It is drawn from this far on, m */
const REACH = 1500;
/** What of a standing train hides the locomotive behind it: up to where the roof bends in, and half the width there, m */
const [TOP, HALF] = [3.6, 1.5];
/** Half the width of a train and its height, and how near to it a camera may come, m */
const [SIDE, ROOF, AIR] = [1.6, 3.9, 0.6];

/** The place on a track nearest to a point: how far along it, and how far beside it, m */
function nearest({ x, y }: Rails, at: number[], [px, py]: [number, number]): { s: number; off: number } {
  let [s, off] = [0, Infinity];
  for (let i = 1; i < x.length; i++) {
    const [dx, dy] = [x[i] - x[i - 1], y[i] - y[i - 1]];
    const u = Math.min(Math.max(((px - x[i - 1]) * dx + (py - y[i - 1]) * dy) / (dx * dx + dy * dy || 1), 0), 1);
    const d = Math.hypot(x[i - 1] + dx * u - px, y[i - 1] + dy * u - py);
    if (d < off) [s, off] = [at[i - 1] + (at[i] - at[i - 1]) * u, d];
  }
  return { s, off };
}

/** The rails of every stand that has them, from the tracks that no train of ours uses, and as much of the stretch as is clear of those that one does. */
export function berths({ file, line }: { file: Pick<RouteFile, 'tracks' | 'paths'>; line: Pick<LineFile, 'sides'> }, stands: Stand[]): Berth[] {
  if (!stands.length) return [];
  const [x, y] = stands[0].to;
  /** Points of our own tracks nearby, a few metres from each other: this is done once for a region */
  const own = [...Object.values(file.tracks), ...Object.values(file.paths ?? {})].flatMap((t) => t.x.flatMap((a, i): [number, number, number, number][] => (i && Math.abs(a - x) + Math.abs(t.y[i] - y) < 2000 ? [[t.x[i - 1], t.y[i - 1], a, t.y[i]]] : [])));
  const clear = (berth: Pick<Berth, 'rails' | 'at'>, s: number) => {
    const [px, py] = placeOn(berth, s);
    return own.every(([ax, ay, bx, by]) => {
      if (Math.abs(ax - px) > 40 || Math.abs(ay - py) > 40) return true;
      const [dx, dy] = [bx - ax, by - ay];
      const u = Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0), 1);
      return Math.hypot(ax + dx * u - px, ay + dy * u - py) >= APART;
    });
  };
  const lengths = new Map<Rails, number[]>();
  return stands.flatMap((stand) => {
    for (const rails of line.sides) {
      // Most are far away.
      if (!rails.x.some((x, i) => Math.abs(x - stand.to[0]) + Math.abs(rails.y[i] - stand.to[1]) < 200)) continue;
      let at = lengths.get(rails);
      if (!at) {
        at = [0];
        for (let i = 1; i < rails.x.length; i++) at.push(at[i - 1] + Math.hypot(rails.x[i] - rails.x[i - 1], rails.y[i] - rails.y[i - 1]));
        lengths.set(rails, at);
      }
      const [a, b] = [nearest(rails, at, stand.from), nearest(rails, at, stand.to)];
      if (a.off > ON || b.off > ON) continue;
      const berth = { ...stand, rails, at };
      const steps = Math.ceil(Math.abs(b.s - a.s) / STEP);
      let [best, run]: number[][] = [[], []];
      for (let i = 0; i <= steps; i++) {
        const s = a.s + ((b.s - a.s) * i) / steps;
        if (clear(berth, s)) run.push(s); else run = [];
        if (run.length > best.length) best = run;
      }
      return best.length > 1 ? [{ ...berth, s: [best[0], best.at(-1)!] as [number, number] }] : [];
    }
    return [];
  });
}

/** A place on the rails of a berth, in route coordinates */
export function placeOn({ rails: { x, y, z }, at }: Pick<Berth, 'rails' | 'at'>, s: number): [number, number, number] {
  let [a, b] = [0, at.length - 1];
  while (b - a > 1) { const m = (a + b) >> 1; if (at[m] <= s) a = m; else b = m; }
  const u = (s - at[a]) / (at[b] - at[a] || 1);
  return [x[a] + (x[b] - x[a]) * u, y[a] + (y[b] - y[a]) * u, z[a] + (z[b] - z[a]) * u];
}

/** Whether two berths have too little room between them for a train on each */
function close(a: Berth, b: Berth): boolean {
  const [from, to] = b.s;
  const steps = Math.ceil(Math.abs(to - from) / STEP);
  for (let i = 0; i <= steps; i++) {
    const [x, y] = placeOn(b, from + ((to - from) * i) / steps);
    const { s, off } = nearest(a.rails, a.at, [x, y]);
    if (off < APART && s > Math.min(...a.s) - 1 && s < Math.max(...a.s) + 1) return true;
  }
  return false;
}

/** The head of the raised pantograph: how far behind the middle of the locomotive, and how far to each side and up or down the wire may be, m */
const HEAD = { behind: 4.56, side: 0.6, high: 0.06 };

/** Whether a wire lies on the raised pantograph of a locomotive there. */
function wired(wire: THREE.Vector3[], berth: Berth, s: number, way: 1 | -1): boolean {
  const p = toScene(...placeOn(berth, s - way * HEAD.behind));
  return wire.some((b, i) => {
    if (!i) return false;
    const a = wire[i - 1];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const u = Math.min(Math.max(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0), 1);
    return Math.hypot(a.x + dx * u - p.x, a.z + dz * u - p.z) < HEAD.side && Math.abs(a.y + (b.y - a.y) * u - p.y - CONTACT) < HEAD.high;
  });
}

/** Numbers from 0 to 1 that are always the same for the same text */
function dice(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What makes two trips the same one, for what stands beside them */
export const keyOf = ({ from, calls, open }: Pick<Trip, 'from' | 'calls' | 'open'>) => [from, ...calls.map((c) => c.station), open ? 'open' : ''].join(' ');

/** Which trains stand at a station during a trip: worked out from the trip alone, so that it looks the same each time. */
export function choose({ trains, coaches, ends, wire }: Omit<Parked, 'stands'>, all: Berth[], key: string): Standing[] {
  const roll = dice(key);
  const between = ([few, many]: [number, number]) => few + Math.floor(roll() * (many - few + 1));
  const order = all.map((berth) => ({ berth, by: roll() })).sort((a, b) => a.by - b.by).map(({ berth }) => berth);
  const platforms = new Set(all.map((b) => b.platform)).size;
  const used = new Set<number>();
  const wanted = between(trains);
  const out: Standing[] = [];
  for (const berth of order) {
    if (out.length === wanted) break;
    if (!used.has(berth.platform) && used.size === platforms - 1) continue;
    // Some tracks come too close to each other on the map for a train on each.
    if (out.some((o) => close(o.berth, berth))) continue;
    const [from, to] = berth.s;
    const room = Math.abs(to - from);
    const most = Math.floor((room - ACS64.length) / AMFLEET.length);
    const count = Math.min(between(coaches), most);
    if (count < 1) continue;
    used.add(berth.platform);
    /** Which way the berth runs along its rails */
    const on = to > from ? 1 : -1;
    const long = ACS64.length + count * AMFLEET.length;
    // How far from `to`: a little before the buffers, or anywhere
    const back = roll() * (ends ? Math.min(3, room - long) : room - long);
    // The locomotive is at the far end from the buffers as often as at them.
    const leaves = roll() < 0.5;
    const specs = [ACS64, ...Array<typeof AMFLEET>(count).fill(AMFLEET)];
    const way = (leaves ? -on : on) as 1 | -1;
    /** The end that the locomotive faces */
    let s = leaves ? to - on * (back + long) : to - on * back;
    const cars = specs.map((spec) => {
      const middle = s - way * (spec.length / 2);
      s -= way * spec.length;
      return { loco: spec === ACS64, s: middle, way };
    });
    out.push({ berth, below: !wire, down: !wire || !wired(wire(berth.track), berth, cars[0].s, way), cars });
  }
  return out;
}

/** The outline of each vehicle for the cameras. */
export function solids(trains: Standing[]): Parameters<Sight['add']>[0] {
  const cars = trains.flatMap(({ berth, cars: some }) => some.map(({ s, loco }) => {
    const half = (loco ? ACS64 : AMFLEET).length / 2;
    const [[ax, ay, az], [bx, by, bz]] = [placeOn(berth, s - half), placeOn(berth, s + half)];
    return { ax, ay, bx, by, z: Math.min(az, bz), high: Math.max(az, bz), dx: (bx - ax) / (2 * half), dy: (by - ay) / (2 * half) };
  }));
  /** A box as long as each, and as wide to each side and as high as asked for */
  const boxes = (half: number, top: number) => cars.map(({ ax, ay, bx, by, z, high, dx, dy }) => ({
    p: [[ax, ay, 1], [bx, by, 1], [bx, by, -1], [ax, ay, -1]].map(([x, y, side]): [number, number] => [x - dy * side * half, y + dx * side * half]),
    z: z - 1, top: high + top,
  }));
  return {
    decks: [], blocks: [],
    buildings: boxes(HALF, TOP),
    full: boxes(SIDE + AIR, ROOF + AIR),
    close: cars.map(({ ax, ay, bx, by, z, high }): Close => ({ from: [ax, ay], to: [bx, by], half: SIDE, z: z - 1, top: high + ROOF })),
  };
}

/** A shape of a model, drawn once for all vehicles of its kind: where it is in the model, and which truck it turns with, if any */
interface Piece { shape: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; shadow: boolean; at: { place: THREE.Matrix4; truck?: 0 | 1 }[] }

/** What the shapes are, worked out once for each model. They are the models' own, which stay as long as the page does: nothing here may free them or let go of their points. */
const known = new WeakMap<VehicleModel, Piece[]>();
function pieces(model: VehicleModel): Piece[] {
  const before = known.get(model);
  if (before) return before;
  const found: Piece[] = [];
  /** All wheels are copies of one. */
  let wheels: Piece | null = null;
  const look = (root: THREE.Object3D, truck?: 0 | 1) => {
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const at = { place: inverse.clone().multiply(o.matrixWorld), truck };
      const wheel = o.name.startsWith('axle');
      if (wheel && wheels) { wheels.at.push(at); return; }
      const piece: Piece = { shape: o.geometry as THREE.BufferGeometry, material: o.material as THREE.Material, shadow: truck === undefined, at: [at] };
      if (wheel) wheels = piece;
      found.push(piece);
    });
  };
  look(model.body);
  model.trucks.forEach((t, k) => look(t, k as 0 | 1));
  known.set(model, found);
  return found;
}

/** The roof of the locomotive ends below this, and its pantograph is above, m; and how much of its height is left when it is down */
const [DECK, FOLDED] = [4.2, 0.15];
const folded = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** Whether a shape reaches above the roof */
function high(shape: THREE.BufferGeometry): boolean {
  if (!shape.boundingBox) shape.computeBoundingBox();
  return shape.boundingBox!.max.y > DECK;
}
/** A shape with the pantograph down. Everything but the places of its points is that of the model, so it stays as long as that. */
export function lowered(shape: THREE.BufferGeometry): THREE.BufferGeometry {
  let low = folded.get(shape);
  if (low) return low;
  const points = shape.getAttribute('position').clone() as THREE.BufferAttribute;
  for (let i = 0; i < points.count; i++) if (points.getY(i) > DECK) points.setY(i, DECK + (points.getY(i) - DECK) * FOLDED);
  low = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(shape.attributes)) low.setAttribute(name, name === 'position' ? points : a);
  low.setIndex(shape.index);
  folded.set(shape, low);
  return low;
}

/** The trains that stand at one station, for one trip: each shape of the two models is drawn once for all of them. */
export class ParkedView {
  readonly group = new THREE.Group();
  private readonly centre: THREE.Vector3;
  private readonly copies: THREE.InstancedMesh[] = [];

  constructor(trains: Standing[], models: TrainModels) {
    this.group.name = 'standing trains';
    const cars = trains.flatMap(({ berth, cars: some, down }) => some.map((c, i) => ({ ...c, berth, down, last: i === some.length - 1 })));
    // Near the trains, as large numbers are too coarse on the graphics card
    this.centre = toScene(...placeOn(cars[0].berth, cars[0].s)).round();
    this.group.position.copy(this.centre);
    const node = new THREE.Object3D();
    /** A place that looks along the rails to another one */
    const facing = (at: THREE.Vector3, to: THREE.Vector3) => {
      node.position.copy(at);
      node.lookAt(to);
      node.updateMatrix();
      return node.matrix.clone();
    };
    const placed = cars.map(({ berth, s, way, loco, down, last }) => {
      const offset = (loco ? models.loco : models.coach).trucks[0].position.z;
      const on = (d: number) => toScene(...placeOn(berth, s + way * d)).sub(this.centre);
      const [front, back] = [on(offset), on(-offset)];
      return { loco, down, last, body: facing(back.clone().lerp(front, 0.5), front), trucks: [facing(front, on(offset + 1.3)), facing(back, on(-offset + 1.3))] };
    });
    const add = (shape: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], shadow: boolean, at: THREE.Matrix4[]) => {
      if (!at.length) return;
      const mesh = new THREE.InstancedMesh(shape, material, at.length);
      at.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.copies.push(mesh);
      this.group.add(mesh);
    };
    for (const loco of [true, false]) {
      const some = placed.filter((p) => p.loco === loco);
      const all = pieces(loco ? models.loco : models.coach);
      // The lamps at its front are part of one of its two materials. They are off.
      const dark = all.find((p) => p.at[0].truck !== undefined)?.material;
      for (const { shape, material, shadow, at } of all) {
        // Only what has the pantograph differs where that is down.
        const tall = loco && shadow && high(shape);
        for (const down of tall ? [true, false] : [false]) {
          add(down ? lowered(shape) : shape, loco && dark ? dark : material, shadow && !trains[0].below,
            some.filter((p) => !tall || p.down === down).flatMap((p) => at.map(({ place, truck }) => (truck === undefined ? p.body : p.trucks[truck]).clone().multiply(place))));
        }
      }
    }
    add(TAIL.disc, TAIL.material, false, placed.filter((p) => p.last && !p.loco).flatMap(({ body }) => TAIL.at.map(([x, y, z]) => body.clone().multiply(new THREE.Matrix4().setPosition(x, y, z)))));
    this.group.updateMatrixWorld(true);
    this.group.traverse((o) => { o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; });
  }

  update(eye: THREE.Vector3) { this.group.visible = this.centre.distanceTo(eye) < REACH; }

  /** Gives back the places only: the shapes are the models'. */
  dispose() { for (const c of this.copies) c.dispose(); }
}
