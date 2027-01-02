import * as THREE from 'three';
import type { Train } from '../sim/train';
import { Look, type Limits } from './cab/look';
import { closest, EYE, SIGHT } from './cab/plan';
import { place as inCab } from './cab/shape';
import { ease } from './ease';
import { barred, barsNear, clearOrbit, clearWires, lens, LESS, orbitPlace, poleBefore, ROW, runsThrough, screenedAt, sees, shows, trackside, WALLED, walledAt, type Beam, type Offset, type Orbit, type Place, type Room, type Sight, type Spot } from './sight';
import type { TrainView } from './train-view';

/** A train that leaves comes this close to camera 3 at the edge of its track before that takes another place, m */
const ARM = 25;
/** Nothing closer to the camera than this is drawn, m. The less, the worse far things are told apart. */
export const NEAR = 0.5;
/** And nothing that lies further ahead than this, m. What tools/route/horizon.py leaves out of the far land depends on it */
export const DRAWN = 12_000;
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

/** The chase view moves away from a building this long before it would get in the way, once that has lasted for so
 *  long, and goes back when its own has been free for longer, so that it does not change at every gap, s */
const [FORESEEN, LASTS, BACK] = [2, 0.5, 3];
/** Roofs over platforms count from when the train is this slow, as it stops there, until it is this fast again. For one that only passes, and on the way in, the view would swing round and back at every station, m/s */
const [HALT, AWAY] = [3, 12];
/** Buildings close to the camera may take up this share of its picture beside a standing train. If it is more, and on the other side of the train it is less by `GAIN`, the view is from there, unless poles and beams of the wires take up more than `BARS` of it */
const [COVERED, GAIN, BARS] = [0.14, 0.08, 0.01];
/** How far up a view may be, rad, and how far away, m, on which horizon.py depends too */
export const [PITCH, DISTANCE]: [number, number][] = [[0.03, 1.5], [12, 600]];
/** The most of a turn around the train it makes for at once, which keeps a turn to the other side slow, rad */
const WIDE = 0.8;

/** A place for camera 3 that is far ahead from the start is kept until the train has moved on by this, and so is the side of camera 1 that was chosen for a roof, m */
const AGAIN = 50;
/** Where no other side was chosen, it is asked again at a stand this far from the last, as a train that stopped short rolls up to the mark, m */
const ROLLED = 3;
/** A train slower than this stands, m/s */
const STILL = 0.05;
/** A train has stood for this long before the view moves aside for the wires, s, and how quickly it does, per second */
const [SETTLED, ASIDE_RATE] = [0.5, 1.2];
/** And goes back once the train is this fast. Sooner, it would back into the beam that it went past, and then pass it again with the train, m/s */
const LEAVES = 4;
/** Further down than this a turn hardly moves the camera */
const HALF_DOWN = 0.6;

/** Air wanted between the low camera and a column or girder beside it, m */
const AIR = 0.6;
/** And below ground, where walls go on for long, so that one does not fill a third of the picture: with less, the other side is the better one. Not among the columns of a station, where it would only change sides more often, m */
const VIEW = 1.2;
/** How far on it looks for the better side of the train, m */
const VISTA = 150;
/** What having to come in towards the track by a metre costs at once, against 1 for each further `BEND` of track; how
 *  much better the other side must be to change; and at how little its own counts as free, to go back to */
const [NOW, CHANGE, FREE] = [4, 9, 0.1];
/** How quickly it changes sides or turns to another view, per second, and how long before it has to be there it sets off, s */
const [SWING, SOON] = [3, 2.5];
/** How quickly it comes down for a bridge and goes up again, per second, and how much of `SOON` ahead it looks for one */
const [DIP, LEAD] = [4, 0.4];
/** How far apart the places are at which the bend of the track is looked up, m */
const BEND = 10;

/** Camera 4: how far ahead of the nose it is, and how high above the rails, m. Nothing of the train is in front of it. */
export const [NOSE, EYES] = [0.4, 2.9];
/** It looks a little down, rad, and further in a low window, so that the rails show above the panel of the game from this far ahead of the nose, m */
const [LEVEL, CLOSE] = [-0.01, 8];
/**
 * How far it turns, rad, as `LOOK` is for the cab: no part of the picture looks further back than `left` and `right`
 * from straight ahead, where the front of the locomotive begins.
 */
export const OPEN: Limits = (({ degToRad: rad }) => ({ head: rad(80), left: rad(110), right: rad(110), down: rad(-35), up: rad(25) }))(THREE.MathUtils);
/** How far up camera 4 looks straight ahead, rad: `free` is the share of the height above the panel, `slope` half the height of the picture at 1 m */
export const level = (free: number, slope: number) => Math.min(LEVEL, Math.atan((2 * free - 1) * slope) - Math.atan2(EYES, CLOSE - NOSE));

/** Camera 2 is `front`, from the cab, and 4 is `nose`, with nothing around it. */
export type CameraMode = 'chase' | 'front' | 'trackside' | 'nose';

/** What a view is made of, and one that is not moved */
const PARTS = ['yaw', 'pitch', 'distance'] as const;
const STRAIGHT: Readonly<Orbit> = { yaw: 0, pitch: 0, distance: 0 };

export class Cameras {
  mode: CameraMode = 'chase';
  /** Distance to the train that must stay in view, m; 0 when looking along the line */
  subject = 0;
  /** Whether there is a cab to sit in, and which share of the screen's height is above the panel of the game */
  cab = false;
  free = 0.8;
  /** Whether the trip is paused or covered. The driver then looks where the player left it, as at a stand. */
  paused = false;
  /** Where the driver in the cab looks, or camera 4, and which camera that was last for */
  private readonly look = new Look();
  private looking: CameraMode = 'chase';
  /** The chase view the player chose, the one in use while something is in the way, and the one drawn */
  private readonly wanted: Orbit = { yaw: 0.35, pitch: 0.22, distance: 38 };
  private target = this.wanted;
  private shown = { ...this.wanted };
  /** How fast the drawn view changes, per second */
  private readonly turning: Orbit = { yaw: 0, pitch: 0, distance: 0 };
  private changeAt = Infinity;
  /** Whether the roofs over platforms count as in the way */
  private roofs = false;
  /** Whether the view of a standing train is from its other side, as a roof fills the picture on the player's; nothing before that was asked. Once the train moves it can only become false */
  private other: boolean | null = null;
  /** Whether the view in use is that one */
  private round = false;
  /** Where the train stood then, east and north */
  private seenAt: [number, number] = [0, 0];
  private last = 0;
  /** Take the first view of a trip at once */
  private fresh = true;
  /** How far down the view is for a bridge, where it goes then, and whether it passes over */
  private low = 0;
  /** The place where it goes then */
  private down: Place = [0, 0, 0];
  /** How far down the bridges around the train bring a view, 0 to 1 */
  private need: (wanted: Offset) => number = () => 0;
  private lowAhead = -BEHIND;
  private lowSide = 0;
  /** How fast that changes, m/s, and which side of the train it is on: 1 for left, -1 for right */
  private drift = 0;
  private way = 1;
  /** The side the player chose */
  private own = 1;
  /** The room on both sides further on, which way that is, and where it was looked up */
  private vista: { at: number; on: number; rooms: Room[] } = { at: 0, on: 1, rooms: [] };
  /** How fast its height changes, m/s */
  private rise = 0;
  private lowUp = UNDER;
  private over = false;
  /** How fast it goes down, per second, and past the train, m/s */
  private sink = 0;
  private stride = 0;
  /** Whether the train stood in the last picture of camera 3 */
  private stood = false;
  /** The place of camera 3, as a chainage and a position, and where the train was when it was picked */
  private spot: { s: number; from: number; edge?: boolean; position: THREE.Vector3 } | null = null;
  private readonly focus = new THREE.Vector3();

  /** Chainages of the wire supports, in order */
  private masts: number[] = [];
  private sight: Sight | null = null;
  /** Where this trip runs through steel bridges, by their outline, as chainages */
  private runs = new WeakMap<object, [number, number] | null>();
  private poles: [number, number][] = [];
  private bars: Beam[] = [];
  /** Whether the player has set a view of their own, which is left as it is */
  private mine = false;
  /** Since when the train stands, `Infinity` while it moves and `NaN` once that was looked at; how far the view moves then for poles and beams of the wires, how far it has, and how fast */
  private since = Infinity;
  private asideTo: Orbit = { ...STRAIGHT };
  /** The view that this was worked out for */
  private turned: Orbit | null = null;
  private readonly aside: Orbit = { ...STRAIGHT };
  private readonly asideSpeed: Orbit = { ...STRAIGHT };
  private toTrack: (x: number, y: number) => number = () => Infinity;

  constructor(readonly camera: THREE.PerspectiveCamera, el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); this.look.hold(true); });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(end, () => this.look.hold(false));
    el.addEventListener('pointermove', (e) => {
      if (!e.buttons) return this.look.hold(false);
      if (this.mode === 'front' || this.mode === 'nose') {
        if (this.cab || this.mode === 'nose') this.look.drag(e.movementX, e.movementY);
        return;
      }
      this.turn(({ yaw, pitch }) => ({ yaw: yaw - e.movementX * 0.005, pitch: pitch + e.movementY * 0.005 }));
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.turn(({ distance }) => ({ distance: distance * Math.exp(e.deltaY * 0.001) }));
    }, { passive: false });
  }

  /** The player asks for a camera. One that looks ahead does so again when asked for again. */
  choose(mode: CameraMode) {
    if (mode === this.mode) this.look.ahead();
    this.mode = mode;
  }

  /** The player moved the view: follow at once, unless it is being held clear of something. `change` says to where from the view that is theirs then. */
  private turn(change: (from: Orbit) => Partial<Orbit>) {
    this.mine = true;
    if (this.round) {
      // On the other side because of a roof, it goes on from there, and not from over that roof.
      Object.assign(this.wanted, this.shown);
      this.target = this.wanted;
      this.round = false;
    }
    if (this.target === this.wanted) {
      // What is now seen is what the player turns on from. Another view goes back slowly to where it was.
      for (const k of PARTS) {
        this.shown[k] += this.aside[k];
        this.wanted[k] += this.aside[k];
      }
      this.asideTo = STRAIGHT;
      Object.assign(this.aside, STRAIGHT);
      Object.assign(this.asideSpeed, STRAIGHT);
    }
    const { yaw, pitch, distance } = this.wanted;
    Object.assign(this.wanted, change(this.wanted));
    this.hold(this.wanted);
    if (this.target === this.wanted) {
      // By as much as the hand moved, as the view may still be on its way back.
      this.shown.yaw += this.wanted.yaw - yaw;
      this.shown.pitch += this.wanted.pitch - pitch;
      this.shown.distance *= this.wanted.distance / distance;
      this.hold(this.shown);
    } else this.changeAt = 0;
  }

  /** Keep a view within its limits, the player's own and the drawn one, also on its way from one to another: not in the train, nor over the top. */
  private hold(view: Orbit) {
    view.pitch = THREE.MathUtils.clamp(view.pitch, ...PITCH);
    view.distance = THREE.MathUtils.clamp(view.distance, ...DISTANCE);
  }

  /** Where the camera comes to rest beside a standing train for a view: a bridge may bring it down, by how much depends on the view */
  private rest(focus: Place, [bx, by]: [number, number], orbit: Orbit): Place {
    const place = orbitPlace(focus, [bx, by], orbit);
    const [x, y] = [place[0] - focus[0], place[1] - focus[1]];
    const low = this.need([-x * bx - y * by, x * by - y * bx, place[2] - focus[2]]);
    return place.map((v, i) => v + (this.down[i] - v) * low) as Place;
  }

  /** Poles and beams of the wires pass quickly while the train moves. Once it stands, the view moves a little if one is in front of the locomotive, or large in the picture. */
  private wires(focus: Place, behind: [number, number], orbit: Orbit, pace: number, dt: number, now: number): Orbit {
    const stands = pace < STILL;
    // Another view, as one that a building does not hide, is looked at anew.
    if (this.fresh || this.turned !== this.target) [this.since, this.asideTo, this.turned] = [now, STRAIGHT, this.target];
    if (this.mine || !this.sight) [this.since, this.asideTo] = [Infinity, STRAIGHT];
    else if (!stands) {
      this.since = Infinity;
      if (pace > LEAVES) this.asideTo = STRAIGHT;
    }
    else if (this.since === Infinity) this.since = now;
    // Once at each stand. At the start of a trip or back from another camera it is there at once.
    else if ((this.fresh || now - this.since > SETTLED) && this.low < HALF_DOWN) {
      this.asideTo = clearWires(this.sight, this.poles, this.bars, focus, behind, this.target, this.camera.aspect, (o) => this.rest(focus, behind, o));
      this.since = NaN;
    }
    const seen = { ...orbit };
    for (const k of PARTS) {
      if (this.fresh) [this.aside[k], this.asideSpeed[k]] = [this.asideTo[k], 0];
      else [this.aside[k], this.asideSpeed[k]] = ease(this.aside[k], this.asideSpeed[k], this.asideTo[k], dt, ASIDE_RATE);
      seen[k] += this.aside[k];
    }
    return seen;
  }

  /** Whether a building close to the camera takes up too much of its picture at one place, and the other is clearly better */
  private roofed(sight: Sight, focus: Place, here: Place, there: Place): boolean {
    const { aspect } = this.camera;
    const now = sight.covered(here, focus, aspect);
    if (now <= COVERED || sight.covered(there, focus, aspect, true) >= now - GAIN) return false;
    // Not behind the wires instead
    return !poleBefore(this.poles, focus, there) && barred(barsNear(this.bars, there), there, focus, aspect) < BARS;
  }

  /** Keep the locomotive in sight. Waits a moment, so passing under something at speed does not jolt the view. */
  private chase(focus: Place, behind: [number, number], ahead: number, speed: number, dt: number, now: number): Orbit {
    const pace = Math.abs(speed);
    if (this.fresh || pace < HALT || pace > AWAY) this.roofs = pace < HALT;
    let best = this.wanted.distance > FAR || !this.sight ? this.wanted : clearOrbit(this.sight, focus, behind, this.wanted, false, ahead, this.changeAt && this.target !== this.wanted ? this.target : undefined, this.roofs);
    const moved = Math.hypot(focus[0] - this.seenAt[0], focus[1] - this.seenAt[1]);
    if (this.fresh || this.mine || pace > AWAY || (pace < STILL && moved > (this.other ? AGAIN : ROLLED))) this.other = null;
    let across: Orbit | null = null;
    // Low under a bridge the view is not above a roof. That is known from the picture before.
    if (this.sight && !this.mine && this.wanted.distance <= FAR && best.yaw * this.wanted.yaw > 0 && (this.other ?? (pace < STILL && this.low < HALF_DOWN))) {
      const view = { ...best, yaw: -best.yaw };
      const free = shows(this.sight.around(focus, best.distance + Math.abs(ahead) + 20, false), focus, behind, view, ahead);
      // Once at each stand, as moving on by a little changes what the picture shows.
      if (this.other === null) {
        this.seenAt = [focus[0], focus[1]];
        this.other = free && this.roofed(this.sight, focus, this.rest(focus, behind, best), this.rest(focus, behind, view));
      }
      // Something is in the way there as the train leaves: back, and not to and fro.
      else if (!free) this.other = false;
      if (this.other) best = across = view;
    }
    const same = (Object.keys(best) as (keyof Orbit)[]).every((k) => best[k] === this.target[k]);
    if (same) this.changeAt = Infinity;
    else {
      // There is time to go back only while the view in use stays clear.
      const calm = best === this.wanted && (!this.sight || shows(this.sight.around(focus, this.target.distance + Math.abs(ahead) + 20, false, this.roofs), focus, behind, this.target, ahead));
      this.changeAt = Math.min(this.changeAt, now + (calm ? BACK : LASTS));
    }
    if (now >= this.changeAt || this.fresh) {
      this.target = best;
      this.round = best === across;
      this.changeAt = Infinity;
    }
    if (this.fresh) { Object.assign(this.shown, this.target); Object.assign(this.turning, { yaw: 0, pitch: 0, distance: 0 }); }
    for (const k of PARTS) {
      let far = this.target[k] - this.shown[k];
      // The short way round
      if (k === 'yaw') far = THREE.MathUtils.clamp(Math.atan2(Math.sin(far), Math.cos(far)), -WIDE, WIDE);
      [this.shown[k], this.turning[k]] = ease(this.shown[k], this.turning[k], this.shown[k] + far, dt, SWING);
    }
    this.hold(this.shown);
    return this.shown;
  }

  /**
   * Where to be beside the track while low, in metres to its left: on the side the player chose. Where a column or the
   * like stands close there it comes in towards the track, and where they go on for long it takes the other side, if
   * that is better all in all.
   */
  private beside(sight: Sight, focus: Place, [fx, fy]: [number, number], wish: number, train: Train, soon: number, anew: boolean): number {
    const own = wish < 0 ? -1 : 1;
    const here = train.front - MIDDLE;
    // All that the camera and what it looks past will come by in that time, whichever way the train runs
    const [from, to] = [Math.min(this.lowAhead, 0) - 4 + Math.min(soon, 0), Math.max(this.lowAhead, 0) + 8 + Math.max(Math.min(soon, train.route.length - here), 0)];
    /** The room at some stretches of track ahead of the train */
    const look = (stretches: [number, number][]) => {
      // How far left of straight ahead the track lies, at even steps
      const start = Math.min(...stretches.map(([a]) => a));
      const bends: number[] = [];
      for (let u = start; u < Math.max(...stretches.map(([, b]) => b)) + BEND; u += BEND) {
        const p = train.route.position(here + u);
        bends.push((p.y - focus[1]) * fx - (p.x - focus[0]) * fy);
      }
      return sight.room(focus, [fx, fy], stretches, this.lowUp, (u) => {
        const i = Math.min(Math.max((u - start) / BEND, 0), bends.length - 1.001);
        const k = Math.floor(i);
        return bends[k] + (bends[k + 1] - bends[k]) * (i - k);
      });
    };
    const [now] = look([[from, to]]);
    const on = soon < 0 ? -1 : 1;
    // Further on it is looked up piece by piece, and not in every picture.
    if (anew || on !== this.vista.on || Math.abs(here - this.vista.at) > BEND / 2) {
      const pieces = Array.from({ length: VISTA / BEND }, (_, i): [number, number] => (on > 0 ? [to + i * BEND, to + (i + 1) * BEND] : [from - (i + 1) * BEND, from - i * BEND]));
      // The train does not go past the end of the line.
      const rest = pieces.filter(([a, b]) => here + b > 0 && here + a < train.route.length);
      this.vista = { at: here, on, rooms: rest.length ? look(rest) : [] };
    }
    const reach = (way: number) => (way === own ? Math.abs(wish) : ASIDE);
    /** How far it has to come in at a stretch, m */
    const lack = (room: Room, way: number, air = AIR) => Math.max(reach(way) + air - (way > 0 ? room.left : room.right), 0);
    const air = sight.buried(focus) ? VIEW : AIR;
    // What is there now counts for as much as several further on.
    const cost = (way: number) => this.vista.rooms.reduce((sum, room) => sum + lack(room, way, air) ** 2, NOW * lack(now, way, air) ** 2);
    const [mine, others] = [cost(own), cost(-own)];
    // A new trip, or the player went round to the other side
    if (anew || own !== this.own) this.way = mine <= others + (anew ? 0 : CHANGE) ? own : -own;
    // Near the end of the line it stays, as there is little further on to judge by: where it is tight it comes in over the track.
    else if (this.vista.rooms.length === VISTA / BEND && (this.way === own ? mine > others + CHANGE : mine < FREE || others > mine + CHANGE)) this.way = -this.way;
    this.own = own;
    return this.way * Math.max(reach(this.way) - lack(now, this.way), 0);
  }

  /** Come in low behind the train while a bridge is near, so as to go under it with the train. All of it is in the time of the trip, `dt` too, so that its way past a bridge is the same however fast that runs. */
  private duck(focus: Place, behind: [number, number], orbit: Orbit, train: Train, soon: number, dt: number): Place {
    const place = orbitPlace(focus, behind, orbit);
    if (!this.sight) return place;
    const [fx, fy] = [-behind[0], -behind[1]];
    const [x, y] = [place[0] - focus[0], place[1] - focus[1]];
    const wanted: Offset = [x * fx + y * fy, y * fx - x * fy, place[2] - focus[2]];
    // A view from ahead stays ahead.
    const ahead = wanted[0] > 8 ? AHEAD : -BEHIND;
    const anew = this.fresh;
    if (anew) this.low = 0;
    if (anew) [this.lowAhead, this.stride] = [ahead, 0];
    else [this.lowAhead, this.stride] = ease(this.lowAhead, this.stride, ahead, dt, SWING);
    // Over the track itself, as on a curve straight back from the nose would stray into the supports.
    const rail = train.route.position(train.front - MIDDLE + this.lowAhead);
    const astray = (rail.y - focus[1]) * fx - (rail.x - focus[0]) * fy;
    // In a tunnel there is only room over the space between the tracks, and it is there before its mouth is.
    const here = train.front - MIDDLE;
    const middle = (s: number) => {
      const [p, q] = [train.route.position(s), train.route.position(s + 1)];
      const bore = this.sight!.bore([p.x, p.y, 0]);
      return bore && ((bore[1] - p.y) * (q.x - p.x) - (bore[0] - p.x) * (q.y - p.y)) / (Math.hypot(q.x - p.x, q.y - p.y) || 1);
    };
    const side = middle(here + this.lowAhead) ?? middle(here + this.lowAhead + soon / 2) ?? middle(here + this.lowAhead + soon)
      ?? this.beside(this.sight, focus, [fx, fy], THREE.MathUtils.clamp(wanted[1], -ASIDE, ASIDE), train, soon, anew);
    if (anew) [this.lowSide, this.drift] = [side, 0];
    else [this.lowSide, this.drift] = ease(this.lowSide, this.drift, side, dt, SWING);
    const at = ([u, v, w]: Offset): Place => [focus[0] + fx * u - fy * v, focus[1] + fy * u + fx * v, focus[2] + w];
    // Where a hall is low, at the train or where the camera is or soon will be, it keeps below the ceiling.
    const next = train.route.position(here + (soon < 0 ? this.lowAhead : 0) + soon);
    const roof = Math.min(...[focus, at([this.lowAhead, astray + this.lowSide, 0]), [next.x, next.y, 0] as Place].map((p) => this.sight!.ceiling(p) ?? Infinity));
    const under = Math.min(UNDER, roof - focus[2] - HEADROOM);
    if (anew) [this.lowUp, this.rise] = [under, 0];
    else [this.lowUp, this.rise] = ease(this.lowUp, this.rise, under, dt, SWING);
    const low: Offset = [this.lowAhead, astray + this.lowSide, Math.min(wanted[2], this.lowUp)];
    this.down = at(low);
    // Going between under and over is not begun while a bridge is straight above or below.
    const part = () => at([0, 1, 2].map((i) => wanted[i] + (low[i] - wanted[i]) * this.low) as Offset);
    const shown = part();
    if (anew || !this.sight.spanned(shown)) {
      this.over = wanted[2] > HIGH && (wanted[2] > 0.5 * Math.hypot(wanted[0], wanted[1]) || orbit.distance > FAR);
    }
    // An overview stays where the player put it: from there one looks through the bars of a steel bridge.
    const through = (on: number) => orbit.distance > FAR ? undefined : (outline: [number, number][]): [number, number] | null => {
      let runs = this.runs.get(outline);
      if (runs === undefined) this.runs.set(outline, runs = runsThrough(train.route, outline));
      return runs && [runs[0] - here - on, runs[1] - here - on];
    };
    // Also from where the train will be, looking the way it faces there: on a curve a bridge comes in from the side, all at once.
    const on = THREE.MathUtils.clamp(soon * LEAD, -here, Math.max(train.route.length - 30 - here, 0));
    const [then, beyond] = [train.route.position(here + on), train.route.position(here + on + 30)];
    const long = Math.hypot(beyond.x - then.x, beyond.y - then.y) || 1;
    this.need = (view) => this.sight!.duck(focus, [fx, fy], view, low, this.over, through(0));
    let need = this.need(wanted);
    if (on && need < 1) {
      const there: Place = [then.x, then.y, focus[2] + then.z - train.route.position(here).z];
      need = Math.max(need, this.sight.duck(there, [(beyond.x - then.x) / long, (beyond.y - then.y) / long], wanted, low, this.over, through(on)));
    }
    if (anew) [this.low, this.sink] = [need, 0];
    else [this.low, this.sink] = ease(this.low, this.sink, need, dt, DIP);
    return part();
  }

  /** Start again beside another train. */
  begin(masts: number[], sight: Sight, toTrack: (x: number, y: number) => number, poles: [number, number][] = [], bars: Beam[] = []) {
    this.poles = poles;
    this.bars = bars;
    this.sight = sight;
    this.runs = new WeakMap();
    this.toTrack = toTrack;
    this.mode = 'chase';
    this.look.reset();
    this.masts = masts;
    this.spot = null;
    this.stood = false;
    this.fresh = true;
  }

  /** Camera 3 goes to a place, picked with the train at `from` */
  private stand({ s, place: [x, y, z], edge }: Spot, from: number) {
    this.spot = { s, from, edge, position: new THREE.Vector3(x, z, -y) };
  }

  /** `rate`: how much faster than life the trip runs */
  update(train: Train, view: TrainView, ahead: number, rate = 1) {
    const { camera } = this;
    const nose = view.nose(ahead);
    const heading = nose.ahead.clone().sub(nose.position);
    // At the end of the line there is no track ahead to look along.
    if (heading.lengthSq() < 0.01) view.loco.getWorldDirection(heading);
    heading.normalize();
    const now = performance.now() / 1000;
    const dt = Math.min(now - this.last, 0.1);
    this.last = now;
    let fov = 50;
    let near = NEAR;
    this.subject = 0;
    // Coming back from another view, take the best one at once rather than from where it was left.
    if (this.mode !== 'chase') this.fresh = true;
    if (this.mode !== 'trackside') this.stood = false;
    if (this.mode !== this.looking) this.look.reset();
    this.looking = this.mode;
    const stopped = this.paused || Math.abs(train.speed) < STILL;
    if (this.mode === 'nose') {
      fov = 60;
      camera.position.copy(nose.position).addScaledVector(heading, NOSE).y += EYES;
      camera.lookAt(this.focus.copy(camera.position).add(heading));
      const slope = Math.tan(THREE.MathUtils.degToRad(fov / 2));
      const tilt = level(this.free, slope);
      this.look.update(dt, stopped, tilt, slope, slope * camera.aspect, OPEN);
      if (this.look.yaw) camera.rotateY(this.look.yaw);
      camera.rotateX(tilt + this.look.pitch);
    } else if (this.mode === 'front') {
      fov = 60;
      if (this.cab) {
        // From the seat, looking along the track. The head is lowered so far that the screens show just above the panel.
        camera.position.copy(view.loco.localToWorld(inCab(EYE)));
        camera.lookAt(this.focus.copy(camera.position).add(heading));
        const slope = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        const tilt = Math.atan((2 * this.free - 1) * slope) - SIGHT;
        this.look.update(dt, stopped, tilt, slope, slope * camera.aspect);
        if (this.look.yaw) camera.rotateY(this.look.yaw);
        camera.rotateX(tilt + this.look.pitch);
        near = Math.min(NEAR, closest(slope * camera.aspect, this.look.turned));
      } else {
        camera.position.copy(nose.position).addScaledVector(heading, 0.4).y += 2.9;
        this.focus.copy(nose.position).addScaledVector(heading, 30).y += 2.6;
        camera.lookAt(this.focus);
      }
    } else if (this.mode === 'chase') {
      view.centre(this.focus).y += 2.5;
      // Route coordinates: north is -z.
      const focus: Place = [this.focus.x, -this.focus.z, this.focus.y];
      const flat = Math.hypot(heading.x, heading.z);
      const behind: [number, number] = [-heading.x / flat, heading.z / flat];
      const speed = train.speed * rate;
      const stands = Math.abs(train.speed) < STILL;
      // How far down it is for a bridge is not known yet in the first picture.
      if (this.fresh && stands) this.duck(focus, behind, this.wanted, train, 0, 0);
      const orbit = this.chase(focus, behind, speed * FORESEEN, train.speed, dt, now);
      // How far to move for the wires depends on that, too, for the view that was chosen.
      if (this.fresh && stands) this.duck(focus, behind, orbit, train, 0, 0);
      const [x, y, z] = this.duck(focus, behind, this.wires(focus, behind, orbit, Math.abs(train.speed), dt, now), train, train.speed * SOON, dt * rate);
      this.fresh = false;
      camera.position.set(x, z, -y);
      camera.lookAt(this.focus);
      this.subject = camera.position.distanceTo(this.focus);
    } else {
      const s = train.front;
      const stands = Math.abs(train.speed) < STILL;
      // A train that has come to a stand behind something, or beside a wall that fills the picture, is looked at from elsewhere, once.
      const came = stands && !this.stood && this.spot ? [this.spot.position.x, -this.spot.position.z, this.spot.position.y] as Place : null;
      const lost = came && !sees(this.sight!, train.route, came, s);
      const shut = came && !lost ? walledAt(this.sight!, train.route, came, s) : 0;
      this.stood = stands;
      // Coaches at arm's length would fill the picture, so it leaves the edge of a track once before the train comes by.
      const passes = this.spot?.edge && !stands && s > this.spot.s - ARM;
      if (!this.spot || lost || passes || s > this.spot.s + train.length + 60 || (s < this.spot.s - 400 && Math.abs(s - this.spot.from) > AGAIN)) {
        this.stand(trackside(this.sight!, train.route, s + 180, this.masts, this.toTrack, stands ? s : undefined), s);
      } else if (came && (shut > WALLED || screenedAt(this.sight!, train.route, came, s) >= ROW)) {
        const other = trackside(this.sight!, train.route, s + 180, this.masts, this.toTrack, s);
        const [now, then] = [came, other.place].map((place) => screenedAt(this.sight!, train.route, place, s));
        const wall = walledAt(this.sight!, train.route, other.place, s);
        // Never to a view that is just as hidden: with less of a wall and no row of columns, or out from behind such a row
        const open = then <= now - 2;
        if (then <= now && sees(this.sight!, train.route, other.place, s) && ((shut > WALLED && wall <= shut - LESS && (then < ROW || open)) || (now >= ROW && open && wall <= WALLED))) this.stand(other, s);
      }
      camera.position.copy(this.spot!.position);
      view.centre(this.focus).y += 2;
      camera.lookAt(this.focus);
      fov = lens(camera.position.distanceTo(this.focus));
    }
    if (camera.fov !== fov || camera.near !== near) {
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    }
  }
}
