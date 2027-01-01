import type { Simulation } from '../../sim/simulation';
import { MPH } from '../../sim/units';

/** What the screens of the cab show, all from the simulation and in the units of the real instruments. */
export interface Readings {
  mph: number;
  /** Speed that the cab signal and the track allow, mph, and which of them is in force */
  signal: number; track: number; by: 'signal' | 'track';
  aspect: string;
  level: 'clear' | 'caution' | 'stop';
  /** psi */
  pipe: number; equalizing: number; cylinder: number; main: number; last: number;
  /** Pull of the motors, or their braking, kN, and how hot they are, percent of the most they bear */
  pull: number; braking: number; heat: number;
  /** What the lamps below the gauges say, if anything */
  warning: '' | 'PENALTY' | 'EMERGENCY' | 'SLOW DOWN' | 'ACKNOWLEDGE';
}

export function readings({ train, safety }: Pick<Simulation, 'train' | 'safety'>): Readings {
  const { brakes, controls } = train;
  const { cab, alarm } = safety;
  const last = brakes.count - 1;
  return {
    mph: Math.abs(train.speed) / MPH,
    signal: cab.mph, track: safety.track, by: safety.limitedBy,
    aspect: cab.name.toUpperCase(),
    level: cab.mph >= 125 ? 'clear' : cab.mph > 20 ? 'caution' : 'stop',
    pipe: brakes.pipe[0], equalizing: brakes.equalizing, cylinder: brakes.cylinder[0], main: brakes.main, last: brakes.pipe[last],
    pull: Math.abs(train.deliveredEffort) / 1000, braking: train.electricBrake / 1000, heat: train.heat * 100,
    warning: controls.emergency ? 'EMERGENCY' : safety.penalty ? 'PENALTY'
      : safety.pending || alarm === 'alerter' ? 'ACKNOWLEDGE' : alarm ? 'SLOW DOWN' : '',
  };
}
