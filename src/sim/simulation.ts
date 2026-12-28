import { ACS64, AMFLEET } from './config';
import { Driver } from './driver';
import type { Route } from './route';
import { Safety } from './safety';
import { Signals } from './signals';
import { DT, Train } from './train';

export interface Scenario {
  held: { name: string; clearAt: number }[];
  traffic: { station: string; departAt: number; callsAt: string; dwell: number } | null;
}

/** Signals and the safety system run at this multiple of DT. */
const SLOW = 24;

/** Everything that moves: the player's train, the train ahead, signals and protection. */
export class Simulation {
  readonly train: Train;
  readonly signals: Signals;
  readonly safety: Safety;
  /** The train ahead, until it leaves the route */
  traffic: Train | null = null;
  /** Set to let the scripted driver take the player's train */
  autopilot: Driver | null = null;
  time = 0;

  private trafficDriver: Driver | null = null;
  private trafficLeaves = Infinity;
  private tick = 0;

  constructor(readonly route: Route, private readonly scenario: Scenario) {
    const find = (name: string) => {
      const st = route.data.stations.find((x) => x.name === name);
      if (!st) throw new Error(`Scenario names an unknown station: ${name}`);
      return st;
    };
    this.train = new Train(route, [ACS64, ...Array(7).fill(AMFLEET)], route.data.stations[0].mark);
    this.signals = new Signals(route);
    for (const h of scenario.held) this.signals.held.add(h.name);
    if (scenario.traffic) {
      const { station, callsAt } = scenario.traffic;
      this.traffic = new Train(route, [ACS64, ...Array(6).fill(AMFLEET)], find(station).mark);
      this.trafficDriver = new Driver(this.traffic, find(callsAt));
    }
    this.signals.update(this.traffic ? [this.traffic] : []);
    this.safety = new Safety(this.train, this.signals);
  }

  step() {
    if (this.tick % SLOW === 0) this.slow(DT * SLOW);
    this.tick++;
    this.autopilot?.update();
    this.train.step();
    if (this.traffic && this.time >= this.scenario.traffic!.departAt) {
      this.trafficDriver!.update();
      this.traffic.step();
    }
    this.time += DT;
  }

  private slow(dt: number) {
    const { signals, traffic, autopilot, train, safety, scenario, time } = this;
    for (const h of scenario.held) if (time >= h.clearAt) signals.held.delete(h.name);

    if (traffic) {
      const d = this.trafficDriver!;
      if (d.stop.mark - traffic.front < 5 && traffic.speed < 0.01) {
        if (this.trafficLeaves === Infinity) this.trafficLeaves = time + scenario.traffic!.dwell;
        // Then run off the end of the modelled line.
        if (time >= this.trafficLeaves) d.stop = { mark: Infinity };
      }
      if (traffic.rear > this.route.length) this.traffic = null;
    }
    signals.update(this.traffic ? [this.traffic] : []);
    safety.step(dt);

    if (autopilot) {
      autopilot.cabLimit = safety.cab.mph;
      const stop = signals.nextStop(train.front);
      autopilot.stopSignal = stop ? stop.s - 40 : Infinity;
      safety.acknowledge();
    }
  }
}
