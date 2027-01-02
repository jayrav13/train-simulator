import { PLAN, SCORE, zoneOf } from './config';
import { Driver } from './driver';
import { trainOf, type Trip } from './plan';
import type { Route, Station } from './route';
import { Safety } from './safety';
import { Score } from './score';
import { Signals, shortOf } from './signals';
import { DT, Train } from './train';

/** Signals and the safety system run at this multiple of DT. */
const SLOW = 24;

/** Everything that moves: the player's train, the train ahead, signals and protection. */
export class Simulation {
  readonly train: Train;
  readonly signals: Signals;
  readonly safety: Safety;
  /** None in open mode */
  readonly score: Score | null;
  /** Whether the scripted driver has driven any of it */
  assisted = false;
  /** The train ahead, until it leaves the route */
  traffic: Train | null = null;
  /** Set to let the scripted driver take the player's train */
  autopilot: Driver | null = null;
  time = 0;
  readonly origin: Station;
  /** Where the train stops, in order; the last is the destination */
  readonly calls: Station[];
  /** Seconds until the doors close at a stop on the way, or null if they are shut */
  doors: number | null = null;
  /** Stops made or missed */
  private made = 0;
  private moved = false;
  /** Seconds stood at a stop, in open mode */
  private standing = 0;
  /** In open mode, whether the train has come to rest at the end of the line, until it moves again */
  atEnd = false;
  /** The last signal of the modelled line, which stays red */
  private readonly end: Station;

  private trafficDriver: Driver | null = null;
  private trafficLeaves = Infinity;
  private trafficNext = 0;
  private tick = 0;

  constructor(readonly route: Route, readonly trip: Trip) {
    const find = (name: string) => {
      const st = route.data.stations.find((x) => x.id === name);
      if (!st) throw new Error(`Trip names an unknown station: ${name}`);
      return st;
    };
    this.origin = find(trip.from);
    this.calls = trip.calls.map((c) => find(c.station));
    this.train = new Train(route, trainOf(trip.coaches), this.origin.mark);
    this.score = trip.open ? null : new Score(this.train, trip.calls.map(({ station, arrive }, i) => ({ station, arrive, mark: this.calls[i].mark })));
    const s = route.data.signals.find((x) => x.kind === 'end')?.s ?? route.length;
    this.end = { id: 'end', name: 'the end of the line', s, mark: s, platform: [s, s] };
    this.signals = new Signals(route);
    for (const h of trip.held) this.signals.held.add(h.name);
    if (trip.traffic) {
      this.traffic = new Train(route, trainOf(trip.coaches - 1), this.origin.mark);
      this.trafficDriver = new Driver(this.traffic, this.calls[0], true);
      for (let i = 0; i < trip.traffic.ahead / DT; i++) {
        if (i % SLOW === 0) this.leadOn(i * DT - trip.traffic.ahead);
        this.trafficDriver.update();
        this.traffic.step();
      }
    }
    this.signals.update(this.traffic ? [this.traffic] : []);
    this.safety = new Safety(this.train, this.signals);
  }

  get destination() { return this.calls[this.calls.length - 1]; }
  /** Where the train stops next, or is standing with its doors open */
  get next() { return this.calls[this.made] ?? this.end; }
  /** How far the front of the train may go and still finish the trip, m. There is no such place in open mode, or once it is finished. */
  get furthest() { return this.trip.open || this.score?.result ? Infinity : this.destination.mark + zoneOf(false); }
  /** Whether that is the end of the trip */
  get lastCall() { return !this.trip.open && this.made >= this.calls.length - 1; }

  /** Standing near enough to the next stop to call there, having run to it. */
  get canFinish() {
    return this.moved && this.next !== this.end && Math.abs(this.train.speed) < 0.01
      && Math.abs(this.next.mark - this.train.front) <= zoneOf(this.trip.open);
  }

  /** The driver has also put the brake fully on. Until then they may still be moving up to the mark. */
  get arrived() {
    const { brake, emergency } = this.train.controls;
    return this.canFinish && (brake >= 1 || emergency);
  }

  /** Too far past the last stop to finish there, which only backing up can mend. The autopilot cannot. */
  get overshot() {
    return this.score !== null && !this.score.result && this.lastCall && this.pastNext;
  }
  private get pastNext() { return this.train.front - this.next.mark > zoneOf(this.trip.open); }

  /** Where the autopilot stops next: it goes on from a stop that it can no longer make, and from a finished trip. */
  private get ahead(): Station {
    if (this.score?.result) return this.end;
    return this.pastNext && !this.lastCall ? this.calls[this.made + 1] ?? this.end : this.next;
  }

  step() {
    if (this.tick % SLOW === 0) this.slow(DT * SLOW);
    this.tick++;
    this.autopilot?.update();
    this.train.step();
    // Buffers at the end of the track
    const over = this.train.front - this.route.length;
    if (over > 0) for (const u of this.train.vehicles) {
      u.s -= over;
      u.v = Math.min(u.v, 0);
      u.rim.fill(Math.min(u.rim[0], 0));
    }
    if (this.traffic) {
      this.trafficDriver!.update();
      this.traffic.step();
    }
    this.time += DT;
  }

  /** Whether the train has just finished stopping at a station, in open mode. */
  private stood(dt: number) {
    this.standing = this.arrived && this.doors === null ? this.standing + dt : 0;
    if (this.standing < SCORE.settle) return false;
    this.standing = 0;
    return true;
  }

  private ranPast() {
    if (this.next === this.end) return false;
    const past = this.train.front - this.next.mark;
    return past > PLAN.missed || (this.trip.open && past > zoneOf(true) && this.train.speed > PLAN.through);
  }

  private watchEnd() {
    const { train, end } = this;
    if (Math.abs(train.speed) > 1) this.atEnd = false;
    else if (this.doors !== null && this.next === this.destination) this.atEnd = true;
    else if (this.next === this.end && this.moved && Math.abs(train.speed) < 0.01 && end.s - train.front < PLAN.end) this.atEnd = true;
  }

  private goOn() {
    this.made++;
    this.moved = false;
  }

  /** Send the train ahead from stop to stop, and then off the end of the modelled line. */
  private leadOn(time: number) {
    const [d, t] = [this.trafficDriver!, this.traffic!];
    if (d.stop.mark - t.front > 5 || t.speed > 0.01) return;
    if (this.trafficLeaves === Infinity) this.trafficLeaves = time + PLAN.dwell;
    if (time < this.trafficLeaves) return;
    this.trafficLeaves = Infinity;
    d.stop = this.calls[++this.trafficNext] ?? { mark: Infinity };
  }

  private slow(dt: number) {
    const { signals, traffic, autopilot, train, safety, trip, time } = this;
    for (const h of trip.held) if (time >= h.clearAt) signals.held.delete(h.name);

    if (traffic) {
      this.leadOn(time);
      // Where the track ends at the last station, it is put away on another one.
      const parked = this.end.s > this.route.length && this.trafficNext >= this.calls.length;
      if (parked || traffic.rear > this.route.length) this.traffic = null;
    }
    signals.update(this.traffic ? [this.traffic] : []);
    this.moved ||= train.speed > 1;
    safety.step(dt);
    if (this.score ? this.score.step(dt, time, this.arrived, this.doors, safety.over) && !this.score.result : this.stood(dt)) {
      this.doors = PLAN.doors;
      train.doorsOpen = true;
    } else if (this.doors !== null) {
      this.doors -= dt;
      if (this.doors <= 0) {
        this.doors = null;
        train.doorsOpen = false;
        this.goOn();
      }
    } else if (!this.lastCall && this.ranPast()) {
      this.score?.miss(time, safety.over);
      this.goOn();
    }
    if (this.score?.result) {
      this.score.result.drive ??= { over: safety.over, stopped: safety.stopped, used: train.energyUsed, returned: train.energyReturned };
    }
    if (trip.open) this.watchEnd();

    if (autopilot) {
      this.assisted = true;
      autopilot.stop = this.ahead;
      autopilot.cabLimit = safety.cab.mph;
      autopilot.stopSignal = shortOf(signals.nextStop(train.front), this.route.length);
      safety.acknowledge();
    }
  }
}
