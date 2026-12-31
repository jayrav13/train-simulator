import { SAFETY } from '../sim/config';
import type { Alarm } from '../sim/safety';
import type { Simulation } from '../sim/simulation';
import type { Mix } from './mix';

/** Every short sound. What the train sounds like as it runs is in `mix.ts`. */
export type Cue =
  | 'notch' | 'end' | 'switch' | 'emergency' | 'vent'
  | 'soon' | 'drop' | 'clear' | 'over' | 'attention' | 'tick' | 'hurry' | 'answered' | 'penalty'
  | 'open' | 'close' | 'arrive';

/** The parts of a simulation that can be heard */
export interface Heard {
  time: number;
  autopilot: unknown;
  train: Pick<Simulation['train'], 'rail'> & {
    controls: Pick<Simulation['train']['controls'], 'throttle' | 'brake' | 'independent' | 'emergency' | 'reverser'>;
  };
  safety: Pick<Simulation['safety'], 'cab' | 'alarm' | 'penalty' | 'pending' | 'advice'>;
  score: { result: unknown } | null;
  doors: number | null;
}

const TOO_FAST: (Alarm | null)[] = ['cab-speed', 'track-speed', 'curve', 'stop'];
/** The countdown to start braking ticks only for this long. This and what follows is in real seconds, however fast the trip runs. */
const TICKS = 8;
/** Seconds between reminders to brake */
const REMIND = 2;
const LEVERS = ['throttle', 'brake', 'independent'] as const;

/** Levers click on leaving 0, at every 10%, and at the ends. */
const notch = (x: number) => (x <= 0 ? -1 : Math.floor(x * 10 + 1e-6));
/** Countdowns tick every second, then twice a second at the end. */
const beat = (left: number) => (left < 2 ? Math.ceil(left * 2) / 2 : Math.ceil(left));

const look = ({ train, safety, score, doors }: Heard, rate = 1) => {
  const { controls: c } = train;
  const advice = safety.penalty ? null : safety.advice;
  const brakeIn = advice && advice.cause !== 'track' && advice.left !== null && advice.left / rate <= TICKS ? advice.left : Infinity;
  const left = Math.min(safety.pending?.left ?? Infinity, brakeIn) / rate;
  return {
    levers: LEVERS.map((k) => notch(c[k])),
    emergency: c.emergency, reverser: c.reverser, rail: train.rail,
    mph: safety.cab.mph, alarm: safety.alarm, penalty: safety.penalty,
    advised: advice !== null && !advice.enough, waiting: safety.pending !== null, beat: beat(left), done: !!score?.result, doors: doors !== null,
  };
};

/** Listens to one trip and says which sounds are due. At most one system and one train sound at a time. */
export class Cues {
  private was: ReturnType<typeof look>;
  private warned = -Infinity;

  constructor(private readonly sim: Heard) { this.was = look(sim); }

  /** Call after each picture. `rate`: how much faster than life the trip runs. */
  next(rate = 1): Cue[] {
    const { was, sim } = this;
    const is = this.was = look(sim, rate);
    return [this.system(was, is, rate), this.vehicle(was, is)].filter((c) => c !== null);
  }

  private system(was: typeof this.was, is: typeof this.was, rate: number): Cue | null {
    const { time, train: { controls: c } } = this.sim;
    // Alarms go on afterwards, for driving on.
    if (is.done && !was.done) return 'arrive';
    if (is.penalty) return was.penalty ? null : 'penalty';
    if (is.doors !== was.doors) return is.doors ? 'open' : 'close';
    if (is.mph < was.mph) return 'drop';
    if (TOO_FAST.includes(is.alarm)) {
      const fresh = is.alarm !== was.alarm;
      // The others have a countdown, and a driver who is braking has understood.
      const remind = is.alarm === 'track-speed' && c.brake < SAFETY.suppression && !c.emergency;
      if ((fresh || remind) && time - this.warned >= REMIND * rate) {
        this.warned = time;
        return 'over';
      }
    }
    if (is.alarm === 'alerter' && was.alarm !== 'alerter') return 'attention';
    if (is.beat < was.beat && was.beat < Infinity) return is.beat < 2 ? 'hurry' : 'tick';
    if (is.advised && !was.advised) return 'soon';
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

/**
 * The sounds of one frame. Each part is tried on its own: a cue that fails must not keep the train
 * from falling silent in a pause, nor may the last horn go on when the train's own sounds fail.
 */
export function sound(
  attempt: (name: string, act: () => void) => void,
  to: { play(cue: Cue): void; run(mix: Mix | null): void },
  cues: () => Cue[],
  mix: () => Mix | null,
) {
  attempt('cues', () => cues().forEach((c) => to.play(c)));
  let ran = false;
  attempt('train sounds', () => {
    to.run(mix());
    ran = true;
  });
  if (!ran) attempt('silence', () => to.run(null));
}
