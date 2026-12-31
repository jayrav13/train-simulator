import * as THREE from 'three';
import type { Train } from '../sim/train';
import { clearOrbit, orbitPlace, runsThrough, trackside, type Offset, type Orbit, type Place, type Room, type Sight } from './sight';
import type { TrainView } from './train-view';

/** Beyond this the chase view is an overview, and is left where the player put it, m. */
const FAR = 120;
/** At a bridge the camera comes in behind the train to here: distance behind or ahead of the middle of the
 *  locomotive, and to the side, which clears both the coaches and the bridge supports, m */
const [BEHIND, AHEAD, ASIDE] = [16, 18, 2.4];
/** Its height there above the focus, which is under every deck, m */
const UNDER = 2.9;
/** And at least this far below the ceiling of a low hall, m */
const HEADROOM = 0.55;
/** About how far the middle of the locomotive is behind its nose, m */
const MIDDLE = 10;
/** A view this far above the focus, and looking down steeply or from beyond FAR, passes over instead, m */
const HIGH = 17.5;

/** The chase view moves away from a building this long before it would get in the way, s */
const FORESEEN = 1.5;

/** Air wanted between the low camera and a column or girder beside it, and how much more the other side must have to go there, m */
const [AIR, BETTER] = [0.6, 0.9];
/** It returns only once its own side is free for this much further, either way, so that it does not change at every gap, m */
const LASTING = 40;
/** How quickly it changes sides, per second */
const SWING = 3;

export type CameraMode = 'chase' | 'front' | 'trackside';

export class Cameras {
  mode: CameraMode = 'chase';
  /** Distance to the train that must stay in view, m; 0 when looking along the line */
  subject = 0;
  /** The chase view the player chose, the one in use while something is in the way, and the one drawn */
  private readonly wanted: Orbit = { yaw: 0.35, pitch: 0.22, distance: 38 };
  private target = this.wanted;
  private shown = { ...this.wanted };
  private changeAt = Infinity;
  private last = 0;
  /** Take the first view of a trip at once */
  private fresh = true;
  /** How far down the view is for a bridge (less than 0: not known), where it goes then, and whether it passes over */
  private low = -1;
  private lowAhead = -BEHIND;
  private lowSide = 0;
  /** How fast that changes, m/s, and which side of the train it is on: 1 for left, -1 for right */
  private drift = 0;
  private way = 1;
  private lowUp = UNDER;
  private over = false;
  private spot: { s: number; position: THREE.Vector3 } | null = null;
  private readonly focus = new THREE.Vector3();

  /** Chainages of the wire supports, in order */
  private masts: number[] = [];
  private sight: Sight | null = null;
  /** Where this trip runs through steel bridges, by their outline, as chainages */
  private runs = new WeakMap<object, [number, number] | null>();
  private toTrack: (x: number, y: number) => number = () => Infinity;

  constructor(readonly camera: THREE.PerspectiveCamera, el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => el.setPointerCapture(e.pointerId));
    el.addEventListener('pointermove', (e) => {
      if (!e.buttons) return;
      this.turn({ yaw: this.wanted.yaw - e.movementX * 0.005, pitch: THREE.MathUtils.clamp(this.wanted.pitch + e.movementY * 0.005, 0.03, 1.5) });
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.turn({ distance: THREE.MathUtils.clamp(this.wanted.distance * Math.exp(e.deltaY * 0.001), 12, 600) });
    }, { passive: false });
  }

  /** The player moved the view: follow at once, unless it is being held clear of something. */
  private turn(change: Partial<Orbit>) {
    Object.assign(this.wanted, change);
    if (this.target === this.wanted) Object.assign(this.shown, change);
    else this.changeAt = 0;
  }

  /** Keep the locomotive in sight. Waits a moment, so passing under something at speed does not jolt the view. */
  private chase(focus: Place, behind: [number, number], ahead: number, dt: number, now: number): Orbit {
    const best = this.wanted.distance > FAR || !this.sight ? this.wanted : clearOrbit(this.sight, focus, behind, this.wanted, false, ahead);
    const same = (Object.keys(best) as (keyof Orbit)[]).every((k) => best[k] === this.target[k]);
    if (same) this.changeAt = Infinity;
    else if (this.changeAt === Infinity) this.changeAt = now + 0.5;
    if (now >= this.changeAt || this.fresh) {
      this.target = best;
      this.changeAt = Infinity;
    }
    if (this.fresh) Object.assign(this.shown, this.target);
    const share = 1 - Math.exp(-4 * dt);
    for (const k of ['yaw', 'pitch', 'distance'] as const) this.shown[k] += (this.target[k] - this.shown[k]) * share;
    return this.shown;
  }

  /** Where to be beside the train while low: on the side the player chose, or on the other if something close to the track would fill the picture there. */
  private beside(sight: Sight, focus: Place, forward: [number, number], wish: number, astray: number, further: number, anew: boolean): number {
    const own = wish < 0 ? -1 : 1;
    const [from, to] = [Math.min(this.lowAhead, 0) - 4, Math.max(this.lowAhead, 0) + 8 + further];
    const [now, later] = sight.room(focus, forward, [[from, to], [from - LASTING, to + LASTING]], this.lowUp, this.lowAhead, astray);
    const air = (room: Room, way: number) => (way > 0 ? room.left : room.right) - (way === own ? Math.abs(wish) : ASIDE);
    if (anew) this.way = own;
    const [mine, others] = [air(now, own), air(now, -own)];
    if (this.way === own) {
      if (mine < AIR && others > mine + BETTER) this.way = -own;
    } else if (air(later, own) >= AIR || (others < AIR && mine > others + BETTER)) this.way = own;
    return this.way === own ? wish : this.way * ASIDE;
  }

  /** Come in low behind the train while a bridge is near, so as to go under it with the train. */
  private duck(focus: Place, behind: [number, number], orbit: Orbit, train: Train, further: number, dt: number): Place {
    const place = orbitPlace(focus, behind, orbit);
    if (!this.sight) return place;
    const [fx, fy] = [-behind[0], -behind[1]];
    const [x, y] = [place[0] - focus[0], place[1] - focus[1]];
    const wanted: Offset = [x * fx + y * fy, y * fx - x * fy, place[2] - focus[2]];
    // A view from ahead stays ahead.
    const ahead = wanted[0] > 8 ? AHEAD : -BEHIND;
    const anew = this.fresh || this.low < 0;
    this.lowAhead = anew ? ahead : this.lowAhead + (ahead - this.lowAhead) * (1 - Math.exp(-4 * dt));
    // Over the track itself, as on a curve straight back from the nose would stray into the supports.
    const rail = train.route.position(train.front - MIDDLE + this.lowAhead);
    const astray = (rail.y - focus[1]) * fx - (rail.x - focus[0]) * fy;
    // In a tunnel there is only room over the space between the tracks.
    const bore = this.sight.bore([rail.x, rail.y, 0]);
    const side = bore ? (bore[1] - rail.y) * fx - (bore[0] - rail.x) * fy : this.beside(this.sight, focus, [fx, fy], THREE.MathUtils.clamp(wanted[1], -ASIDE, ASIDE), astray, further, anew);
    if (anew) [this.lowSide, this.drift] = [side, 0];
    else {
      // It sets off and arrives gently.
      this.drift += ((side - this.lowSide) * SWING - 2 * this.drift) * SWING * dt;
      this.lowSide += this.drift * dt;
    }
    const at = ([u, v, w]: Offset): Place => [focus[0] + fx * u - fy * v, focus[1] + fy * u + fx * v, focus[2] + w];
    // Where a hall is low, at the train or where the camera will be, it keeps below the ceiling.
    const roof = Math.min(this.sight.ceiling(focus) ?? Infinity, this.sight.ceiling(at([this.lowAhead, astray + this.lowSide, 0])) ?? Infinity);
    const under = Math.min(UNDER, roof - focus[2] - HEADROOM);
    this.lowUp = anew ? under : this.lowUp + (under - this.lowUp) * (1 - Math.exp(-3 * dt));
    const low: Offset = [this.lowAhead, astray + this.lowSide, Math.min(wanted[2], this.lowUp)];
    // Going between under and over is not begun while a bridge is straight above or below.
    const part = () => at([0, 1, 2].map((i) => wanted[i] + (low[i] - wanted[i]) * Math.max(this.low, 0)) as Offset);
    const shown = part();
    if (anew || !this.sight.spanned(shown)) {
      this.over = wanted[2] > HIGH && (wanted[2] > 0.5 * Math.hypot(wanted[0], wanted[1]) || orbit.distance > FAR);
    }
    // An overview stays where the player put it: from there one looks through the bars of a steel bridge.
    const through = orbit.distance > FAR ? undefined : (outline: [number, number][]): [number, number] | null => {
      let runs = this.runs.get(outline);
      if (runs === undefined) this.runs.set(outline, runs = runsThrough(train.route, outline));
      const here = train.front - MIDDLE;
      return runs && [runs[0] - here, runs[1] - here];
    };
    const need = this.sight.duck(focus, [fx, fy], wanted, low, this.over, through);
    // The train reaches a bridge more slowly than this; it only softens a drag, a scroll or a curve.
    this.low = anew ? need : this.low + THREE.MathUtils.clamp(need - this.low, -2 * dt, 3 * dt);
    return part();
  }

  /** Start again beside another train. */
  begin(masts: number[], sight: Sight, toTrack: (x: number, y: number) => number) {
    this.sight = sight;
    this.runs = new WeakMap();
    this.toTrack = toTrack;
    this.mode = 'chase';
    this.masts = masts;
    this.spot = null;
    this.fresh = true;
  }

  /** `rate`: how much faster than life the trip runs */
  update(train: Train, view: TrainView, ahead: number, rate = 1) {
    const { camera } = this;
    const nose = view.nose(ahead);
    const heading = nose.ahead.clone().sub(nose.position).normalize();
    let fov = 50;
    this.subject = 0;
    // Coming back from another view, take the right height at once rather than from where it was left.
    if (this.mode !== 'chase') this.low = -1;
    if (this.mode === 'front') {
      camera.position.copy(nose.position).addScaledVector(heading, 0.4).y += 2.9;
      camera.lookAt(nose.ahead.setY(nose.ahead.y + 2.6));
      fov = 60;
    } else if (this.mode === 'chase') {
      view.centre(this.focus).y += 2.5;
      // Route coordinates: north is -z.
      const focus: Place = [this.focus.x, -this.focus.z, this.focus.y];
      const flat = Math.hypot(heading.x, heading.z);
      const behind: [number, number] = [-heading.x / flat, heading.z / flat];
      const now = performance.now() / 1000;
      const dt = Math.min(now - this.last, 0.1);
      this.last = now;
      const further = train.speed * rate * FORESEEN;
      const [x, y, z] = this.duck(focus, behind, this.chase(focus, behind, further, dt, now), train, further, dt);
      this.fresh = false;
      camera.position.set(x, z, -y);
      camera.lookAt(this.focus);
      this.subject = camera.position.distanceTo(this.focus);
    } else {
      const s = train.front;
      if (!this.spot || s > this.spot.s + train.length + 60 || s < this.spot.s - 400) {
        const { s: there, place: [x, y, z] } = trackside(this.sight!, train.route, s + 180, this.masts, this.toTrack);
        this.spot = { s: there, position: new THREE.Vector3(x, z, -y) };
      }
      camera.position.copy(this.spot.position);
      view.centre(this.focus).y += 2;
      camera.lookAt(this.focus);
      fov = THREE.MathUtils.clamp(2400 / camera.position.distanceTo(this.focus), 12, 55);
    }
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}
