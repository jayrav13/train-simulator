import { gentleBrake } from '../sim/advice';
import type { Simulation } from '../sim/simulation';

/** Points that one cause must have cost since the stop before, if that stretch were a trip of its own, before it is worth a word */
const COST = 1.5;
/** Slower than this, m/s, the train is coming to a stand */
const STANDS = 0.5;
/** How long a note stays, and how long after one the next may come, s as the player has them */
export const READ = 6;
const GAP = 12;
/** The brake for the last metres that no passenger feels */
const LAST_BRAKE = 0.1;
/** A lever this little above the gentle brake is at it */
const AT = 0.02;

type Cause = 'brake' | 'power' | 'jolt';
type Seen = Pick<Simulation, 'train' | 'autopilot' | 'arrived' | 'lastCall' | 'calls'> & {
  score: Pick<NonNullable<Simulation['score']>, 'lost' | 'rough' | 'result' | 'stops'> | null;
  safety: Pick<Simulation['safety'], 'penalty' | 'alarm'>;
};

/**
 * Says why the ride is rough, that it costs points, and what would be better: once for each cause between two stops. It speaks
 * of the next time, as what the brake must do now is for the notes about stops, limits and signals to say.
 */
export class RideNotes {
  private lost = 0;
  private stops = 0;
  private readonly cost: Record<Cause, number> = { brake: 0, power: 0, jolt: 0 };
  private readonly told = new Set<Cause>();
  private last = -Infinity;

  begin() {
    this.lost = 0;
    this.last = -Infinity;
    this.fresh(0);
  }

  private fresh(stops: number) {
    this.stops = stops;
    this.told.clear();
    Object.assign(this.cost, { brake: 0, power: 0, jolt: 0 });
  }

  /** What to say from now on for `READ` seconds, or nothing. `rate`: how much faster than life the trip runs. */
  next(sim: Seen, rate = 1): string {
    const { train, score, safety, autopilot } = sim;
    if (!score || score.result) return '';
    const more = score.lost - this.lost;
    this.lost = score.lost;
    if (score.stops.length !== this.stops) this.fresh(score.stops.length);
    const cause = more > 0 && !autopilot ? this.cause(train) : null;
    if (cause) this.cost[cause] += more;
    // An alarm has the same place, and more to say.
    const free = !safety.penalty && !safety.alarm && train.time - this.last >= GAP * rate;
    for (const c of ['brake', 'power'] as const) if (free && cause === c && this.cost[c] >= COST && !this.told.has(c)) return this.say(c, sim);
    const { jolt } = this.cost;
    if (!jolt || score.rough) return '';
    // It is over in a moment, so it is told then or not at all. After the last stop the result has the screen.
    this.cost.jolt = 0;
    return free && jolt >= COST && !this.told.has('jolt') && !(sim.arrived && sim.lastCall) ? this.say('jolt', sim, jolt) : '';
  }

  private cause(train: Seen['train']): Cause | null {
    const { controls: c, speed, penalty } = train;
    if (c.emergency || penalty) return null;
    if (c.throttle > 0) return 'power';
    if (Math.abs(speed) < STANDS) return 'jolt';
    return c.brake > gentleBrake(train) + AT ? 'brake' : null;
  }

  private say(cause: Cause, { train, calls }: Seen, jolt = 0): string {
    this.told.add(cause);
    this.last = train.time;
    // The points lost are shared between the stops of a trip.
    const points = Math.round(jolt / calls.length);
    return {
      brake: `Braking above ${Math.round(gentleBrake(train) * 100)}% is rough and costs points. Next time, brake earlier`,
      power: 'Pulling this hard is rough and costs points. Ease the power a little',
      jolt: `That jolt cost ${points ? `${points} point${points === 1 ? '' : 's'}` : 'points'}. Next time, ease the brake to ${LAST_BRAKE * 100}% at the end`,
    }[cause];
  }
}
