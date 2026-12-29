import { SAFETY } from '../sim/config';
import type { Alarm } from '../sim/safety';
import type { Simulation } from '../sim/simulation';

/** Every sound there is. All are short; nothing plays in the background. */
export type Cue =
  | 'notch' | 'end' | 'switch' | 'emergency' | 'vent'
  | 'drop' | 'clear' | 'over' | 'attention' | 'tick' | 'hurry' | 'answered' | 'penalty'
  | 'arrive';

/** The parts of a simulation that can be heard */
export interface Heard {
  time: number;
  autopilot: unknown;
  train: Pick<Simulation['train'], 'rail'> & {
    controls: Pick<Simulation['train']['controls'], 'throttle' | 'brake' | 'independent' | 'emergency' | 'reverser'>;
  };
  safety: Pick<Simulation['safety'], 'cab' | 'alarm' | 'penalty' | 'pending' | 'slowing'>;
  score: { result: unknown };
}

const TOO_FAST: (Alarm | null)[] = ['cab-speed', 'track-speed', 'curve', 'stop'];
/** Seconds between reminders to brake */
const REMIND = 2;
const LEVERS = ['throttle', 'brake', 'independent'] as const;

/** Levers click on leaving 0, at every 10%, and at the ends. */
const notch = (x: number) => (x <= 0 ? -1 : Math.floor(x * 10 + 1e-6));
/** Countdowns tick every second, then twice a second at the end. */
const beat = (left: number) => (left < 2 ? Math.ceil(left * 2) / 2 : Math.ceil(left));

const look = ({ train, safety, score }: Heard) => {
  const { controls: c } = train;
  const left = Math.min(safety.pending?.left ?? Infinity, safety.slowing?.left ?? Infinity);
  return {
    levers: LEVERS.map((k) => notch(c[k])),
    emergency: c.emergency, reverser: c.reverser, rail: train.rail,
    mph: safety.cab.mph, alarm: safety.alarm, penalty: safety.penalty,
    waiting: safety.pending !== null, beat: beat(left), done: score.result !== null,
  };
};

/** Listens to one trip and says which sounds are due. At most one system and one train sound at a time. */
export class Cues {
  private was: ReturnType<typeof look>;
  private warned = -Infinity;

  constructor(private readonly sim: Heard) { this.was = look(sim); }

  /** Call after each picture. */
  next(): Cue[] {
    const { was, sim } = this;
    const is = this.was = look(sim);
    return [this.system(was, is), this.vehicle(was, is)].filter((c) => c !== null);
  }

  private system(was: typeof this.was, is: typeof this.was): Cue | null {
    const { time, train: { controls: c } } = this.sim;
    if (is.done) return was.done ? null : 'arrive';
    if (is.penalty) return was.penalty ? null : 'penalty';
    if (is.mph < was.mph) return 'drop';
    if (TOO_FAST.includes(is.alarm)) {
      const fresh = is.alarm !== was.alarm;
      // The signal limit has its own countdown, and a driver who is braking has understood.
      const remind = is.alarm !== 'cab-speed' && c.brake < SAFETY.suppression && !c.emergency;
      if ((fresh || remind) && time - this.warned >= REMIND) {
        this.warned = time;
        return 'over';
      }
    }
    if (is.alarm === 'alerter' && was.alarm !== 'alerter') return 'attention';
    if (is.beat < was.beat && was.beat < Infinity) return is.beat < 2 ? 'hurry' : 'tick';
    if (is.mph > was.mph) return 'clear';
    return (was.waiting && !is.waiting) || was.penalty ? 'answered' : null;
  }

  private vehicle(was: typeof this.was, is: typeof this.was): Cue | null {
    if (is.emergency && !was.emergency) return 'emergency';
    if (is.penalty && !was.penalty) return 'vent';
    if (is.reverser !== was.reverser || is.rail !== was.rail || is.emergency !== was.emergency) return 'switch';
    // The scripted driver moves the levers all the time.
    if (this.sim.autopilot || is.penalty || was.penalty) return null;
    const moved = is.levers.filter((x, i) => x !== was.levers[i]);
    if (!moved.length) return null;
    return moved.some((x) => x === -1 || x === 10) ? 'end' : 'notch';
  }
}
