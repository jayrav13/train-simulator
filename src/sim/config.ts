/**
 * Vehicle data. Each value is tagged:
 *   [sourced]   Siemens data sheet / Wikipedia "Siemens ACS-64"
 *   [estimated] engineering estimate, tune freely
 */
import { LB } from './units';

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
  mass: 97_766, // [sourced]
  rotating: 0.12, // [estimated]
  length: 20.69, // [sourced]
  truckSpacing: 9.9, // [estimated]
  axles: 4, // [sourced]
  davis: { a: 1300, b: 20, c: 4.2 }, // [estimated] leading vehicle carries nose drag
  serviceBrake: 95_000, // [estimated]
};

export const AMFLEET: VehicleSpec = {
  name: 'Amfleet I',
  mass: 106_000 * LB + 5_000, // [estimated] tare plus passengers
  rotating: 0.05, // [estimated]
  length: 25.98, // 85 ft 4 in [estimated]
  truckSpacing: 18.14, // 59 ft 6 in [estimated]
  axles: 4,
  davis: { a: 700, b: 8, c: 0.55 }, // [estimated]
  serviceBrake: 53_000, // [estimated] about 1 m/s^2
};

export const TRACTION = {
  maxEffort: 320_000, // N [sourced]
  peakPower: 6_400_000, // W at the wheel [sourced]
  maxSpeed: 125, // mph [sourced]
  /** Seconds from zero to full effort. */
  rampTime: 4, // [estimated]
};

export const BRAKE = {
  /** Seconds for friction brakes to build to full service, and to release. */
  applyTime: 5, // [estimated]
  releaseTime: 8, // [estimated]
  /** Emergency force relative to full service, and its build-up time. */
  emergencyRatio: 1.3, // [estimated]
  emergencyTime: 2, // [estimated]
};

export const COUPLER = {
  stiffness: 2e7, // N/m [estimated]
  damping: 6e5, // N s/m [estimated]
  /** Free play each side of centre, m */
  slack: 0.01, // [estimated] tightlock couplers have very little
};
