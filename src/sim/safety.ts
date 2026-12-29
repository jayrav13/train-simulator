/**
 * On-board protection: cab signals with speed control, civil speed and positive stop
 * enforcement (as ACSES does), and an alerter. It can only warn or apply the brakes.
 */
import { SAFETY } from './config';
import { CAB, type CabAspect, type Signals } from './signals';
import type { Train } from './train';
import { MPH } from './units';

/** Seconds */
export interface Countdown { left: number; total: number }

export type Alarm = 'signal' | 'cab-speed' | 'track-speed' | 'curve' | 'stop' | 'alerter';

/** Highest speed (m/s) from which `target` can be reached in `distance` after a delay. */
export function curveSpeed(target: number, distance: number, delay: number): number {
  const a = SAFETY.curve;
  // Close to the limit the delay alone would ask for less than the target, but a train at the target need not brake.
  return Math.max(target, -a * delay + Math.sqrt((a * delay) ** 2 + target * target + 2 * a * Math.max(distance, 0)));
}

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

  /** What Z must answer and the seconds left before the penalty brake; null if nothing is waiting */
  pending: Countdown | null = null;
  /** Time left to slow down for the cab signal; null if not speeding or already braking hard */
  slowing: Countdown | null = null;

  private unacknowledged = false;
  private sinceDowngrade = 0;
  private speeding = 0;
  private idle = 0;
  private lastControls = 0;

  constructor(private readonly train: Train, private readonly signals: Signals) {
    this.cab = signals.cab(train.front);
  }

  acknowledge() {
    this.unacknowledged = false;
    this.idle = 0;
    this.pending = null;
    if (this.penalty && Math.abs(this.train.speed) < 0.05) {
      this.penalty = null;
      this.train.penalty = false;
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

    // Cab signal: acknowledge every downgrade, and brake if over its speed.
    const cab = signals.cab(front);
    if (cab.mph < this.cab.mph) {
      this.unacknowledged = true;
      this.sinceDowngrade = 0;
    } else if (cab.mph > this.cab.mph) this.unacknowledged = false;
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
    this.track = civil;
    this.limit = Math.min(civil, cab.mph);
    this.limitedBy = cab.mph < civil ? 'signal' : 'track';
    if (v > (civil + SAFETY.alarmOver) * MPH) speed = 'track-speed';
    if (v > (civil + SAFETY.penaltyOver) * MPH) penalty ??= 'track-speed';
    for (const l of route.data.speedLimits) {
      if (l.s <= front || l.mph >= civil) continue;
      const target = l.mph * MPH;
      if (v > curveSpeed(target, l.s - front, SAFETY.alarmDelay) + SAFETY.alarmOver * MPH) speed ??= 'curve';
      if (v > curveSpeed(target, l.s - front, SAFETY.penaltyDelay) + SAFETY.alarmOver * MPH) penalty ??= 'curve';
    }

    alarm = speed ?? alarm;

    // Positive stop at home signals.
    const stop = signals.nextStop(front, true);
    if (stop) {
      const room = stop.s - front - SAFETY.stopMargin;
      if (v > 0.2 && v > curveSpeed(0, room, SAFETY.alarmDelay) + 0.2) alarm = 'stop';
      if (v > curveSpeed(0, room, SAFETY.penaltyDelay) + 0.2) penalty = 'stop';
    }

    // Alerter: any control movement counts as attention.
    const controls = c.throttle + 2 * c.brake + 4 * c.independent + 8 * Number(c.emergency) + 16 * Number(c.sand);
    this.idle = v < 0.5 || Math.abs(controls - this.lastControls) > 1e-3 ? 0 : this.idle + dt;
    this.lastControls = controls;
    if (this.idle > SAFETY.alerter) alarm ??= 'alerter';
    if (this.idle > SAFETY.alerter + SAFETY.alerterWarning) penalty ??= 'alerter';

    if (penalty && !this.penalty) {
      this.penalty = penalty;
      train.penalty = true;
    }
    this.alarm = this.penalty ?? alarm;

    // Reported apart from the alarm, because a more urgent one can hide the request.
    this.pending = null;
    this.slowing = !this.penalty && this.speeding > 0
      ? { left: Math.max(SAFETY.brakeWithin - this.speeding, 0), total: SAFETY.brakeWithin } : null;
    if (!this.penalty) {
      const signalLeft = this.unacknowledged ? SAFETY.acknowledge - this.sinceDowngrade : Infinity;
      const alerterLeft = this.idle > SAFETY.alerter ? SAFETY.alerter + SAFETY.alerterWarning - this.idle : Infinity;
      if (signalLeft <= alerterLeft && this.unacknowledged) this.pending = { left: Math.max(signalLeft, 0), total: SAFETY.acknowledge };
      else if (alerterLeft < Infinity) this.pending = { left: Math.max(alerterLeft, 0), total: SAFETY.alerterWarning };
    }
  }
}
