import { ease } from '../ease';
import { LOOK } from './plan';

/** How far the head turns for each pixel of a drag, rad */
const TURN = 0.0035;
/** How quickly it follows the hand, and how quickly it turns back ahead, per second */
const [FOLLOW, RETURN] = [18, 2.2];
/** While the train moves, it turns back so long after the hand let go, s */
export const AFTER = 4;
/** Closer to where it goes than this it is there, rad: a small part of a pixel */
const THERE = 1e-4;

const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);

/** How far a view turns: see `LOOK`, which is for the driver in the seat */
export type Limits = Readonly<Record<keyof typeof LOOK, number>>;

/**
 * The nearest turn of the head, to the left and up from straight ahead, that `limits` allow: for a seated driver, one
 * that shows only what is there. `tilt` is how far up the view straight ahead looks; `high` and `wide` are half the height and
 * half the width of the picture at 1 m. Straight ahead is always allowed.
 */
export function within(yaw: number, pitch: number, tilt: number, high: number, wide: number, limits: Limits = LOOK): [yaw: number, pitch: number] {
  const p = clamp(pitch, Math.min(limits.down - tilt, 0), Math.max(limits.up - tilt, 0));
  // The corner of the picture that reaches furthest back: the lower ones looking down, the upper ones looking up
  const reach = Math.atan2(wide, Math.cos(tilt + p) - high * Math.abs(Math.sin(tilt + p)));
  const most = (back: number) => clamp(back - reach, 0, limits.head);
  return [clamp(yaw, -most(limits.right), most(limits.left)), p];
}

/** Where the driver looks, or the camera at the front of the train: turned by a drag, and ahead again by itself. It is all in the time of the player, not of the trip. */
export class Look {
  /** How far the head is turned now, to the left and up from straight ahead, rad */
  yaw = 0;
  pitch = 0;
  private wanted: [yaw: number, pitch: number] = [0, 0];
  private speed: [yaw: number, pitch: number] = [0, 0];
  private held = false;
  private returning = false;
  /** Since when nobody has dragged, s */
  private idle = 0;
  private stood = true;

  get turned() { return this.yaw !== 0 || this.pitch !== 0; }

  /** The player holds the picture, or lets go of it. */
  hold(on: boolean) { this.held = on; }

  /** The picture goes with the hand, by so many pixels to the right and down. */
  drag(x: number, y: number) {
    // From where it is on its way back, not from where it was.
    if (this.returning) this.wanted = [this.yaw, this.pitch];
    this.returning = false;
    this.idle = 0;
    this.wanted = [this.wanted[0] + x * TURN, this.wanted[1] + y * TURN];
  }

  /** Turn back ahead, unless the player holds on. */
  ahead() {
    if (this.held) return;
    this.returning = true;
    this.wanted = [0, 0];
  }

  /** Look ahead at once, as when one comes from another camera. */
  reset() {
    this.yaw = this.pitch = this.idle = 0;
    this.wanted = [0, 0];
    this.speed = [0, 0];
    this.returning = false;
    this.stood = true;
  }

  /** `stands`: the train does not move, or the trip is paused. The rest is as in `within`. */
  update(dt: number, stands: boolean, tilt: number, high: number, wide: number, limits: Limits = LOOK) {
    const off = this.stood && !stands;
    this.stood = stands;
    if (!this.turned && !this.wanted[0] && !this.wanted[1]) return;
    this.idle = this.held || stands ? 0 : this.idle + dt;
    if (off || this.idle > AFTER) this.ahead();
    this.wanted = within(...this.wanted, tilt, high, wide, limits);
    const rate = this.returning ? RETURN : FOLLOW;
    const step = (value: number, i: 0 | 1) => {
      const [next, speed] = ease(value, this.speed[i], this.wanted[i], dt, rate);
      const there = Math.abs(next - this.wanted[i]) < THERE && Math.abs(speed) < THERE * rate;
      this.speed[i] = there ? 0 : speed;
      return there ? this.wanted[i] : next;
    };
    // Also on its way, and when the window changes, it shows nothing else.
    [this.yaw, this.pitch] = within(step(this.yaw, 0), step(this.pitch, 1), tilt, high, wide, limits);
  }
}
