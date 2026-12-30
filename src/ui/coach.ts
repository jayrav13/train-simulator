import type { Simulation } from '../sim/simulation';
import { stationBrake } from '../sim/advice';
import { ADVICE } from '../sim/config';

/** What a driver who has never been here needs to be told: how to start, how to leave emergency, and when to brake for a stop. */
export class Coach {
  /** Whether the train has moved on this trip */
  private moved = false;
  /** Whether it is telling the driver to brake for the next stop */
  private braking = false;

  begin() { this.moved = this.braking = false; }

  /** `held`: the train waits at a red signal */
  next({ train, trip, next, doors, score, safety, autopilot }: Pick<Simulation, 'train' | 'trip' | 'next' | 'doors' | 'score' | 'safety' | 'autopilot'>, held: boolean): string {
    const { controls: c } = train;
    const v = Math.abs(train.speed);
    if (v > 0.5) this.moved = true;
    if (autopilot || safety.penalty || doors !== null || score?.result) { this.braking = false; return ''; }
    if (c.emergency) return v < 0.01 ? 'Emergency brake: press Space to reset it' : 'Emergency brake: wait for the train to stop, then press Space';
    if (!this.moved) return held || c.throttle > 0 ? '' : c.brake > 0 ? 'Hold A to release the brake' : 'Hold W for power';
    return trip.open || c.reverser === -1 ? '' : this.stop(stationBrake(train, next.mark - train.front), c.brake, next.name);
  }

  private stop(need: number, brake: number, name: string): string {
    // Once the brake is enough, it says no more unless the need grows well beyond it.
    if (need <= brake) this.braking = false;
    else if (need >= Math.max(ADVICE.from, brake + 0.15)) this.braking = true;
    if (!this.braking) return '';
    return `${need >= 1 ? 'Brake fully' : `Brake to ${Math.round(need * 100)}%`} for ${name}`;
  }
}
