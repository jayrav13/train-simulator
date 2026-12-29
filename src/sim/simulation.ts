import { ACS64, AMFLEET, SCORE } from './config';
import { Driver } from './driver';
import type { Route, Station } from './route';
import { Safety } from './safety';
import { Score } from './score';
import { Signals } from './signals';
import { DT, Train } from './train';

/** One run: where it starts and ends, and what is in its way. Times are seconds from the start. */
export interface Trip {
  from: string;
  to: string;
  /** Timetabled running time, s */
  schedule: number;
  /** Coaches behind the locomotive, as many as the platforms have room for */
  coaches: number;
  /** Controlled signals kept at stop at first */
  held: { name: string; clearAt: number }[];
  /** A train ahead. It has already left if `departAt` is negative. */
  traffic: { station: string; departAt: number; callsAt: string; dwell: number } | null;
}

/** Signals and the safety system run at this multiple of DT. */
const SLOW = 24;

/** Everything that moves: the player's train, the train ahead, signals and protection. */
export class Simulation {
  readonly train: Train;
  readonly signals: Signals;
  readonly safety: Safety;
  readonly score: Score;
  /** Whether the scripted driver has driven any of it */
  assisted = false;
  /** The train ahead, until it leaves the route */
  traffic: Train | null = null;
  /** Set to let the scripted driver take the player's train */
  autopilot: Driver | null = null;
  time = 0;
  readonly origin: Station;
  readonly destination: Station;
  private moved = false;

  private trafficDriver: Driver | null = null;
  private trafficLeaves = Infinity;
  private tick = 0;

  constructor(readonly route: Route, readonly trip: Trip) {
    const find = (name: string) => {
      const st = route.data.stations.find((x) => x.name === name);
      if (!st) throw new Error(`Trip names an unknown station: ${name}`);
      return st;
    };
    this.origin = find(trip.from);
    this.destination = find(trip.to);
    if (this.destination.mark <= this.origin.mark) throw new Error(`${trip.to} is not ahead of ${trip.from}`);
    this.train = new Train(route, [ACS64, ...Array(trip.coaches).fill(AMFLEET)], this.origin.mark);
    this.score = new Score(this.train, this.destination.mark, trip.schedule);
    this.signals = new Signals(route);
    for (const h of trip.held) this.signals.held.add(h.name);
    if (trip.traffic) {
      const { station, callsAt, departAt } = trip.traffic;
      this.traffic = new Train(route, [ACS64, ...Array(trip.coaches - 1).fill(AMFLEET)], find(station).mark);
      this.trafficDriver = new Driver(this.traffic, find(callsAt));
      for (let t = departAt; t < 0; t += DT) {
        this.trafficDriver.update();
        this.traffic.step();
      }
    }
    this.signals.update(this.traffic ? [this.traffic] : []);
    this.safety = new Safety(this.train, this.signals);
  }

  /** Standing near enough to the destination to end the trip there, having run to it. */
  get canFinish() {
    return this.moved && Math.abs(this.train.speed) < 0.01
      && Math.abs(this.destination.mark - this.train.front) <= SCORE.finishWithin;
  }

  /** The driver has also put the brake fully on. Until then they may still be moving up to the mark. */
  get arrived() {
    const { brake, emergency } = this.train.controls;
    return this.canFinish && (brake >= 1 || emergency);
  }

  step() {
    if (this.tick % SLOW === 0) this.slow(DT * SLOW);
    this.tick++;
    this.autopilot?.update();
    this.train.step();
    if (this.traffic && this.time >= this.trip.traffic!.departAt) {
      this.trafficDriver!.update();
      this.traffic.step();
    }
    this.time += DT;
  }

  private slow(dt: number) {
    const { signals, traffic, autopilot, train, safety, trip, time } = this;
    for (const h of trip.held) if (time >= h.clearAt) signals.held.delete(h.name);

    if (traffic) {
      const d = this.trafficDriver!;
      if (d.stop.mark - traffic.front < 5 && traffic.speed < 0.01) {
        if (this.trafficLeaves === Infinity) this.trafficLeaves = time + trip.traffic!.dwell;
        // Then run off the end of the modelled line.
        if (time >= this.trafficLeaves) d.stop = { mark: Infinity };
      }
      if (traffic.rear > this.route.length) this.traffic = null;
    }
    signals.update(this.traffic ? [this.traffic] : []);
    this.moved ||= train.speed > 1;
    safety.step(dt);
    this.score.step(dt, time, this.arrived);

    if (autopilot) {
      this.assisted = true;
      autopilot.cabLimit = safety.cab.mph;
      const stop = signals.nextStop(train.front);
      autopilot.stopSignal = stop ? stop.s - 40 : Infinity;
      safety.acknowledge();
    }
  }
}
