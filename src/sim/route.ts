export interface Station {
  /** Permanent, unlike the name; unique in its region */
  id: string;
  name: string;
  s: number;
  /** Platform extent beside the player track */
  platform: [number, number];
  /** Where the front of the train should stop */
  mark: number;
}

export interface SignalSite {
  s: number;
  name: string;
  /** home: controlled by the dispatcher. block: automatic. end: always at stop. */
  kind: 'home' | 'block' | 'end';
}

/** Applies from `s` until the next one */
export interface Limit { s: number; mph: number }

/** Route geometry: a single main track sampled at even spacing, addressed by chainage in metres. */
export interface RouteData {
  name: string;
  attribution: string;
  /** Number of the track, or of those that a trip uses in turn */
  track: string;
  /** Sample spacing, m */
  step: number;
  /** Local metres: x east, y north, z up. */
  x: number[];
  y: number[];
  z: number[];
  /** Rise over run, positive uphill in the direction of travel. */
  grade: number[];
  /** 1/m, positive for a left-hand curve. */
  curvature: number[];
  speedLimits: Limit[];
  stations: Station[];
  mileposts: { mile: number; s: number }[];
  /** Signals facing the player, in order */
  signals: SignalSite[];
}

export class Route {
  readonly length: number;

  constructor(readonly data: RouteData) {
    this.length = (data.x.length - 1) * data.step;
  }

  private sample(a: number[], s: number): number {
    const f = Math.min(Math.max(s / this.data.step, 0), a.length - 1);
    const i = Math.min(Math.floor(f), a.length - 2);
    return a[i] + (a[i + 1] - a[i]) * (f - i);
  }

  grade(s: number) { return this.sample(this.data.grade, s); }
  curvature(s: number) { return this.sample(this.data.curvature, s); }
  position(s: number) {
    return { x: this.sample(this.data.x, s), y: this.sample(this.data.y, s), z: this.sample(this.data.z, s) };
  }

  /** Chainages of the track points nearest to some places, in order. */
  locate(places: [number, number][]): number[] {
    const { x, y, step } = this.data;
    return places.map(([px, py]) => {
      let [best, at] = [Infinity, 0];
      for (let i = 0; i < x.length; i++) {
        const d = (x[i] - px) ** 2 + (y[i] - py) ** 2;
        if (d < best) [best, at] = [d, i];
      }
      return at * step;
    }).sort((a, b) => a - b);
  }

  /** Limit at a point, mph. */
  limitAt(s: number): number {
    let mph = this.data.speedLimits[0].mph;
    for (const l of this.data.speedLimits) {
      if (l.s > s) break;
      mph = l.mph;
    }
    return mph;
  }

  /** Most restrictive limit anywhere under the train. */
  limitOver(rear: number, front: number): number {
    let mph = this.limitAt(rear);
    for (const l of this.data.speedLimits) if (l.s > rear && l.s <= front) mph = Math.min(mph, l.mph);
    return mph;
  }

  nextLimitChange(s: number) { return this.data.speedLimits.find((l) => l.s > s); }
  /** Next station whose stop mark has not been passed by more than `tolerance`. */
  nextStation(front: number, tolerance = 0) {
    return this.data.stations.find((st) => st.mark + tolerance > front);
  }
}
