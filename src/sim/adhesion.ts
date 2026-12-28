/**
 * Wheel/rail contact. Each axle has its own rim speed; the difference from train
 * speed (creep) produces the force. Force rises to a peak at a small creep, then
 * falls away, which is what makes a slipping wheel run away.
 */
import { ADHESION } from './config';

export type RailCondition = 'dry' | 'wet' | 'leaves';

/** Peak friction coefficient. Curtius-Kniffler speed curve scaled for rail condition. */
export function peakAdhesion(v: number, rail: RailCondition, sanded: boolean): number {
  const curve = 0.161 + 7.5 / (44 + 3.6 * Math.abs(v));
  const mu = curve * ADHESION.condition[rail];
  if (!sanded) return mu;
  const best = curve * ADHESION.condition.dry;
  return mu + (best - mu) * ADHESION.sandRecovery;
}

/**
 * Rail force on the vehicle, and its slope with rim speed (never negative, for the
 * implicit wheel update). `limit` is peak friction times axle load.
 */
export function creepForce(rim: number, v: number, limit: number): [force: number, slope: number] {
  const scale = ADHESION.peakCreep * Math.max(Math.abs(v), ADHESION.minSpeed);
  const x = (rim - v) / scale;
  const f = (2 * x) / (1 + x * x);
  if (Math.abs(x) <= 1) return [limit * f, (limit * 2 * (1 - x * x)) / ((1 + x * x) ** 2 * scale)];
  const k = ADHESION.slidingRatio;
  return [limit * (Math.sign(x) * k + (1 - k) * f), 0];
}
