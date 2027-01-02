/**
 * On-board protection: cab signals with speed control, civil speed and positive stop
 * enforcement (as ACSES does), and an alerter. It can only warn or apply the brakes.
 */
import { advise, curveSpeed, hardest, overTrack, penaltySpeed, slopeTo, stopRate, urgent, willExceed, type Advice } from './advice';
import { SAFETY } from './config';
import type { Limit } from './route';
import { CAB, type CabAspect, type Signals } from './signals';
import type { Train } from './train';
import { clamp, MPH } from './units';

/** Seconds */
export interface Countdown { left: number; total: number }

export type Alarm = 'signal' | 'cab-speed' | 'track-speed' | 'curve' | 'stop' | 'alerter';

/** How long the alerter waits for a movement of a control, s */
export const patienceAt = (mph: number) => clamp(SAFETY.alerterBySpeed / Math.max(mph, 1), SAFETY.alerter, SAFETY.alerterSlow);

export class Safety {
  cab: CabAspect = CAB.restricting;
  alarm: Alarm | null = null;
  /** Why the penalty brake applied; null when released */
  penalty: Alarm | null = null;
  /** The track limit under the train, mph */
  track = 0;
  /** The lower of cab and track speed now in force, mph, and which one it is */
  limit = 0;
  limitedBy: 'signal' | 'track' = 'track';

  /** Seconds spent far enough over the track limit to be warned, and automatic stops, since the start */
  over = 0;
  stopped = 0;

  /** What Z must answer and the seconds left before the penalty brake; null if nothing is waiting */
  pending: (Countdown & { alarm: 'signal' | 'alerter' }) | null = null;
  /** Time left to slow down for the cab signal; null if not speeding or already braking hard */
  slowing: Countdown | null = null;
  /** How to avoid the automatic stop that is nearest; after a penalty, what would have */
  advice: Advice | null = null;

  /** Where the lower limit begins that is coming too fast, as the alarm says, also if the brake is enough and there is no advice */
  private soon: number | undefined;
  /** Where the limit begins that the driver is told to brake for, if any, m */
  get brakeFor(): number | undefined { return this.advice?.at ?? this.soon; }

  private unacknowledged = false;
  private sinceDowngrade = 0;
  private speeding = 0;
  private idle = 0;
  /** How long the alerter waits before it sounds, s, at this speed. Once it sounds, that stays. */
  private patience: number = SAFETY.alerter;
  private lastControls = 0;
  private lastBrake: number;
  private lastSpeed = 0;
  /** Smoothed acceleration, m/s^2 */
  private rising = 0;
  /** Advice being given, by what it is for */
  private given = new Map<string, Advice>();
  /** For each track limit being warned about: for how long, and whether the driver braked in time */
  private warned = new Map<number, { time: number; braking: boolean }>();

  constructor(private readonly train: Train, private readonly signals: Signals) {
    this.cab = signals.cab(train.front);
    this.lastBrake = train.controls.brake;
  }

  acknowledge() {
    this.unacknowledged = false;
    this.idle = 0;
    this.pending = null;
    if (this.penalty && Math.abs(this.train.speed) < 0.05) {
      this.penalty = null;
      this.train.penalty = false;
      this.advice = null;
      this.speeding = 0;
      // Leave the train secured: the driver releases it deliberately.
      Object.assign(this.train.controls, { brake: 1, throttle: 0 });
    }
  }

  step(dt: number) {
    const { train, signals } = this;
    const { route, front, rear, controls: c } = train;
    const v = Math.max(train.speed, 0);
    let alarm: Alarm | null = null;
    let penalty: Alarm | null = null;

    // Cab signal: acknowledge every downgrade, and brake if over its speed. Moving the brake up shows it was seen.
    const braked = c.brake > this.lastBrake || c.emergency;
    this.lastBrake = c.brake;
    const cab = signals.cab(front);
    if (cab.mph < this.cab.mph) {
      this.unacknowledged = true;
      this.sinceDowngrade = 0;
    } else if (cab.mph > this.cab.mph || (braked && !this.penalty)) this.unacknowledged = false;
    this.cab = cab;
    if (this.unacknowledged) {
      // The time runs only while moving, and starts afresh after a stop.
      this.sinceDowngrade = v > 0.1 ? this.sinceDowngrade + dt : 0;
      alarm = 'signal';
      if (this.sinceDowngrade > SAFETY.acknowledge) penalty = 'signal';
    }
    const over = v / MPH - cab.mph;
    this.speeding = over > SAFETY.alarmOver && c.brake < SAFETY.suppression && !c.emergency ? this.speeding + dt : 0;
    if (over > SAFETY.alarmOver) alarm ??= 'cab-speed';
    if (this.speeding > SAFETY.brakeWithin) penalty ??= 'cab-speed';

    // Civil speed: the limit under the train, and braking curves to lower ones ahead.
    // These come before the cab signal's alarms, which have countdowns of their own on screen.
    const civil = route.limitOver(rear, front);
    let speed: Alarm | null = null;
    const given = new Map<string, Advice>();
    const advised = (key: string, make: (was: Advice | null) => Advice | null) => {
      const was = this.given.get(key) ?? null;
      const a = make(was);
      if (!a) return;
      // The forecast is a little uneven, so let the time run down evenly and follow it slowly.
      if (a.left !== null && was?.left != null) {
        const even = was.left - dt;
        if (Math.abs(a.left - even) < 0.5) a.left = Math.max(even + (a.left - even) * 0.05, 0);
      }
      given.set(key, a);
    };
    this.rising += ((train.speed - this.lastSpeed) / dt - this.rising) * 0.2;
    this.lastSpeed = train.speed;
    this.track = civil;
    this.limit = Math.min(civil, cab.mph);
    this.limitedBy = cab.mph < civil ? 'signal' : 'track';
    // Whether the driver has been warned for long enough about a limit, and has not answered by braking.
    const firm = c.brake >= SAFETY.suppression || c.emergency;
    const warned = new Map<number, { time: number; braking: boolean }>();
    const warn = (mph: number) => {
      const w = warned.get(mph) ?? this.warned.get(mph) ?? { time: 0, braking: false };
      if (!warned.has(mph)) {
        w.time += dt;
        w.braking = firm && (w.braking || w.time <= SAFETY.notice);
        warned.set(mph, w);
      }
      return { left: Math.max(SAFETY.notice - w.time, 0), over: w.time > SAFETY.notice && !w.braking };
    };
    /** The countdown never promises less time than there is. */
    const allow = (a: Advice | null, left: number) => {
      if (a?.left != null && a.left < left) Object.assign(a, { left, total: Math.max(a.total, left) });
      return a;
    };
    if (v > (civil + SAFETY.alarmOver) * MPH) {
      speed = 'track-speed';
      this.over += dt;
      const { left, over: late } = warn(civil);
      const beyond = v > (civil + SAFETY.penaltyOver) * MPH;
      advised('track', (was) => {
        const a = overTrack(train, civil, this.rising, was);
        return allow(beyond && !a.enough ? { ...a, left: 0 } : a, left);
      });
      if (beyond && late) penalty ??= 'track-speed';
    }
    const coming: Limit[] = [];
    for (const l of route.data.speedLimits) {
      if (l.s <= front || l.mph >= civil) continue;
      const target = l.mph * MPH;
      const room = l.s - front;
      const early = willExceed(target, room, v, this.rising, SAFETY.notice);
      const soon = v > target && (early || v > curveSpeed(target, room, SAFETY.alarmDelay) + SAFETY.alarmOver * MPH);
      if (soon) {
        speed ??= 'curve';
        coming.push(l);
      }
      advised(`limit ${l.s}`, (was) => {
        const a = advise(train, 'limit', target, room, was, early);
        if (a) a.at = l.s;
        return a && !a.enough ? allow(a, warn(l.mph).left) : a;
      });
      if (soon || v > penaltySpeed(target, room)) {
        const { over: late } = warn(l.mph);
        if (v > penaltySpeed(target, room) && late) penalty ??= 'curve';
      }
    }

    this.soon = hardest(coming, front, civil)?.s;
    this.warned = warned;
    alarm = speed ?? alarm;

    // Positive stop at home signals.
    const stop = signals.nextStop(front, true);
    if (stop) {
      const room = stop.s - front - SAFETY.stopMargin;
      const rate = stopRate(train.rail, v, slopeTo(train, room));
      const early = v > 0.2 && willExceed(0, room, v, this.rising, SAFETY.notice + 1, rate);
      if (early || (v > 0.2 && v > curveSpeed(0, room, SAFETY.alarmDelay, rate) + SAFETY.stopOver)) alarm = 'stop';
      if (v > SAFETY.stopOver && v > penaltySpeed(0, room, rate)) penalty = 'stop';
      advised(`stop ${stop.s}`, (was) => advise(train, 'stop', 0, room, was, early));
    }

    // Alerter: any control movement counts as attention.
    const controls = c.throttle + 2 * c.brake + 4 * c.independent + 8 * Number(c.emergency) + 16 * Number(c.sand);
    this.idle = v < 0.5 || Math.abs(controls - this.lastControls) > 1e-3 ? 0 : this.idle + dt;
    this.lastControls = controls;
    if (this.idle <= this.patience) this.patience = patienceAt(v / MPH);
    if (this.idle > this.patience) alarm ??= 'alerter';
    if (this.idle > this.patience + SAFETY.alerterWarning) penalty ??= 'alerter';

    if (over > SAFETY.alarmOver) {
      const left = this.speeding > 0 ? Math.max(SAFETY.brakeWithin - this.speeding, 0) : null;
      given.set('signal', { cause: 'signal', mph: cab.mph, brake: SAFETY.suppression, left, total: SAFETY.brakeWithin, enough: left === null });
    }
    this.given = given;
    if (!this.penalty) this.advice = urgent([...given.values()]);

    if (penalty && !this.penalty) {
      this.penalty = penalty;
      this.stopped++;
      train.penalty = true;
    }
    this.alarm = this.penalty ?? alarm;

    // Reported apart from the alarm, because a more urgent one can hide the request.
    this.pending = null;
    this.slowing = !this.penalty && this.speeding > 0
      ? { left: Math.max(SAFETY.brakeWithin - this.speeding, 0), total: SAFETY.brakeWithin } : null;
    if (!this.penalty) {
      const signalLeft = this.unacknowledged ? SAFETY.acknowledge - this.sinceDowngrade : Infinity;
      const alerterLeft = this.idle > this.patience ? this.patience + SAFETY.alerterWarning - this.idle : Infinity;
      if (signalLeft <= alerterLeft && this.unacknowledged) this.pending = { left: Math.max(signalLeft, 0), total: SAFETY.acknowledge, alarm: 'signal' };
      else if (alerterLeft < Infinity) this.pending = { left: Math.max(alerterLeft, 0), total: SAFETY.alerterWarning, alarm: 'alerter' };
    }
  }
}
