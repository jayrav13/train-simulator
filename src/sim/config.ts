/**
 * Vehicle data. Each value is tagged:
 *   [sourced]   from a published source, named beside it or in this list
 *   [estimated] engineering estimate, tune freely
 *
 * Sources (see issue #13 for what was found where):
 *   Siemens    "ACS-64 Amtrak Cities Sprinter" data sheet
 *   AMT-3      Amtrak, Air Brake and Train Handling Rules, 2022 (released under FOIA)
 *   S-603      Amtrak, signal braking distance standard (released under FOIA)
 *   ORD-96/01  FRA, Design Data on Suspension Systems of Selected Rail Passenger Cars
 *   ORD-78/33  FRA, Passenger Vehicle Braking Study, 1978
 *
 * The brake forces are estimates, but the braking they add up to is checked against Amtrak's
 * car specification and ORD-78/33 in tests/train.test.ts.
 */
import { LB, MPH } from './units';

export interface VehicleSpec {
  name: string;
  /** kg */
  mass: number;
  /** Extra effective mass from rotating parts, as a fraction of mass. */
  rotating: number;
  /** Length over couplers, m */
  length: number;
  /** Distance between truck centres, m */
  truckSpacing: number;
  axles: number;
  /** Running resistance R = a + b v + c v^2, in N with v in m/s */
  davis: { a: number; b: number; c: number };
  /** Full-service friction brake force at the wheel, N */
  serviceBrake: number;
}

export const ACS64: VehicleSpec = {
  name: 'ACS-64',
  mass: 217_000 * LB, // [sourced] Siemens
  rotating: 0.12, // [estimated]
  length: 20.69, // [sourced] Siemens
  truckSpacing: 9.7, // [sourced] Siemens
  axles: 4, // [sourced]
  davis: { a: 1300, b: 20, c: 4.2 }, // [estimated] leading vehicle carries nose drag
  serviceBrake: 95_000, // [estimated]
};

export const AMFLEET: VehicleSpec = {
  name: 'Amfleet I',
  mass: 106_000 * LB + 5_000, // tare [sourced] Wikipedia, about 106,000 lb; passengers [estimated]
  rotating: 0.05, // [estimated]
  length: 25.98, // [sourced] ORD-96/01, 85 ft 4 in
  truckSpacing: 18.14, // [sourced] ORD-96/01, 59 ft 6 in
  axles: 4,
  davis: { a: 700, b: 8, c: 0.55 }, // [estimated]
  serviceBrake: 53_000, // [estimated] about 1 m/s^2
};

export const TRACTION = {
  maxEffort: 320_000, // N at standstill [sourced]
  /** Effort falls in a line to this point, then follows constant power. */
  corner: { effort: 270_000, speed: 53.5 * MPH }, // [sourced]
  peakPower: 6_400_000, // W at the wheel [sourced]
  continuousPower: 5_000_000, // W [sourced]
  /** Seconds at peak power before motors are limited to continuous power. */
  thermalTime: 600, // [estimated]
  maxSpeed: 125, // mph [sourced]
  /** Seconds from zero to full effort. */
  rampTime: 4, // [estimated]
  /** Electric brake */
  maxElectricBrake: 150_000, // N [estimated]
  electricBrakePower: 5_000_000, // W [estimated]
  /** Electric braking fades out between these speeds, m/s */
  electricFade: [1.5, 4] as const, // [estimated]
  /** Drive and line efficiency for energy accounting */
  efficiency: 0.86, // [estimated]
  /** Train heating, lighting and cooling, W */
  headEndPower: 400_000, // [estimated], supply is rated 1,000 kVA [sourced]
  /** Centre of gravity height for weight transfer, m */
  drawHeight: 0.9, // [estimated]
};

/** Air brake pressures in psi, volumes in litres, rates per second. */
export const AIR = {
  pipe: 110, // [sourced] AMT-3
  mainMin: 130, // [sourced] AMT-3: the least that allows a 110 psi pipe
  mainMax: 140, // [estimated]
  minReduction: 6, // [sourced] AMT-3: 6 to 8
  fullReduction: 26, // [sourced] AMT-3: the least a penalty application makes
  /** Reduction the control valves ignore */
  dead: 2, // [estimated]
  fullCylinder: 65, // [estimated] figures found run from 59 to 68
  emergencyCylinder: 85, // [estimated] figures found run from 77 to 93
  emergencyBelow: 45, // [estimated]
  reduceRate: 8, // [estimated] equalizing reservoir
  chargeRate: 12, // [estimated]
  /** Flow between neighbouring vehicles, per psi of difference */
  pipeConductance: 25, // [estimated]
  relayGain: 40, // [estimated]
  relayFeed: 70, // [estimated] psi/s for one vehicle's pipe
  relayExhaust: 120, // [estimated]
  /** Pipe drop that trips a vent valve, psi/s */
  ventTrip: 30, // [estimated]
  ventRate: 12, // [estimated]
  ventReset: 8, // [estimated]
  applyRate: 22, // [estimated] cylinder fill
  emergencyRate: 45, // [estimated]
  releaseRate: 12, // [estimated]
  pipeVolume: 20, // [estimated] per vehicle
  cylinderVolume: 20, // [estimated] per vehicle
  supplyVolume: 200, // [estimated] per vehicle
  supplyConductance: 0.15, // [estimated]
  mainVolume: 1000, // [estimated]
  compressorRate: 0.7, // [estimated]
};

export const ADHESION = {
  /** Multipliers on the Curtius-Kniffler curve */
  condition: { dry: 1.4, wet: 0.5, leaves: 0.25 }, // [estimated] dry assumes modern slip control
  /** Share of the gap to dry adhesion that sand recovers */
  sandRecovery: 0.7, // [estimated]
  /** Creep at peak force */
  peakCreep: 0.015, // [estimated]
  /** Force left when fully sliding, relative to peak */
  slidingRatio: 0.55, // [estimated]
  /** Creep is measured against at least this speed, m/s */
  minSpeed: 2,
  /** Slip and slide protection acts beyond this creep */
  protectAt: 0.03, // [estimated]
  reduceRate: 4, // [estimated] per second
  restoreRate: 0.5, // [estimated] per second
};

/** Friction brakes lose this share of their force at 125 mph. */
export const BRAKE_FADE = 0.12; // [estimated]

/** Resistance of a curve, as a share of the weight: this many metres divided by the radius. */
export const CURVE_DRAG = 0.7; // [estimated]

export const SAFETY = {
  /** Seconds to acknowledge a more restrictive cab signal */
  acknowledge: 8, // [sourced] AMT-3
  /** Speeding tolerances over a cab signal or civil limit, mph */
  alarmOver: 3, // [sourced] FRA's Northeast Corridor signal specification, 1980, for cab signals
  penaltyOver: 5, // [estimated]
  /** Time allowed to start braking for a cab signal */
  brakeWithin: 8, // [sourced] AMT-3
  /** Brake handle position that counts as responding */
  suppression: 0.5, // [estimated]
  /** Braking curves: deceleration in m/s^2, and delays in s */
  curve: 0.75, // [sourced] full service, 0.93 here, with the 25% margin of S-603
  /** Before a signal at stop, the share of the rail's grip to count on where that is less. A sliding
   *  wheel does not get all of it. Knowing the grip is a choice made for this simulator. */
  usableGrip: 0.8, // [estimated]
  penaltyDelay: 3, // [estimated]
  alarmDelay: 8, // [sourced] S-603
  /** Seconds of warning, at least, before an automatic stop for a track limit. A choice made for this simulator:
   *  a driver of a real train knows the line. Stop signals come first, so for them the warning starts sooner instead. */
  notice: 5, // [estimated]
  /** Positive stop point before a signal, m */
  stopMargin: 15, // [estimated]
  /** Speed allowed over the curve to a stop, m/s */
  stopOver: 0.2, // [estimated]
  /** Alerter: seconds without a control movement, then seconds of warning. Railroads choose the
   *  time for passenger trains (49 CFR 238.237). The rule for other locomotives (229.140) is 2400 / mph, and about
   *  120 below 20 mph: ours follows it where that is longer, so that one brake setting can be held down to a stop. */
  alerter: 40, // [estimated]
  alerterSlow: 120, // [sourced] 49 CFR 229.140
  alerterBySpeed: 2400, // [sourced] 49 CFR 229.140, s times mph
  alerterWarning: 10, // [estimated]
};

/** Help with avoiding an automatic stop. Real trains show less; all of it is a choice made for this simulator. */
export const ADVICE = {
  /** It appears once this much brake is needed */
  from: 0.4,
  /** Seconds to read it and move the lever, then for the brakes to respond */
  react: 1.5,
  lag: 0.8,
  /** Longest countdown, s */
  longest: 20,
  /** Kept below the speed that triggers the stop, m/s */
  spareSpeed: MPH,
  /** Nothing is worked out while braking this gently would do, m/s^2 */
  furthest: 0.3,
  /** Brake asked for when over the track limit */
  overTrack: 0.3,
};

/** How a trip is timetabled. Game rules, tuned so that a careful driver arrives a little early. */
export const PLAN = {
  /** Extra running time as a share of the quickest sensible run, seconds added for each stretch, and more for
   *  the first, where the brakes have to release and the train ahead is closest */
  slack: 0.03,
  spare: 15,
  start: 35,
  /** Times are rounded up to this, s */
  round: 5,
  /** Doors stay open this long at a stop on the way, s, and the timetable allows this much for the stop */
  doors: 30,
  dwell: 40,
  /** The train ahead starts this long before you, s. Any less, and where two stops lie close together it stands at
   *  the second while you come to the first, which its signals then make you late for (Metropark to Rahway) */
  ahead: 280,
  /** Running this far past a stop on the way misses it, m */
  missed: 400,
  /** In open mode, passing a station faster than this is running through it, m/s */
  through: 4.5,
  /** In open mode, standing this close to the last signal is the end of the line, m */
  end: 800,
};

/** How a trip is scored. All of it is a game rule, not a railway standard. */
export const SCORE = {
  /** Raise this when old scores can no longer be compared with new ones */
  rules: 1,
  /** Most points for each part; together 100 */
  time: 40,
  smooth: 30,
  stop: 30,
  /** Each point for time lasts this many seconds of lateness */
  secondsPerPoint: 3,
  /** Full points for stopping this close to the mark, and none from here, m */
  stopFull: 1,
  stopNone: 10,
  /** Acceleration or braking (m/s^2) and jerk (m/s^3) that passengers do not mind */
  push: 0.7,
  jerk: 0.6,
  /** Points lost per second for each unit above those */
  pushCost: 2,
  jerkCost: 30,
  /** Bumps shorter than about this are not felt, s */
  evenOut: 0.5,
  /** Standing this close to the mark, either side, with the brake fully on ends a scored trip, m.
   *  All but the first few metres of the coaches are then at the platform. */
  finishWithin: 50,
  /** For this long, s */
  settle: 2,
};

/** Slower than this, m/s, the train is as good as standing */
export const CREEP = 0.25;

/** How far from the mark a stop counts, either side, m. Open mode has no points to lose, so it asks for a good stop. */
export const zoneOf = (open: boolean) => (open ? SCORE.stopNone : SCORE.finishWithin);

export const COUPLER = {
  stiffness: 2e7, // N/m [estimated]
  damping: 3e5, // N s/m [estimated]
  /** Free play each side of centre, m */
  slack: 0.01, // [estimated] tightlock couplers have very little
  /** Draft gear friction: extra force when loading, less when unloading */
  friction: 0.35, // [estimated]
};
