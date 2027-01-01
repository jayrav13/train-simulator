/** One step towards a target that sets off and arrives gently, from a value and how fast it changes. `rate` is how quickly, per second. */
export function ease(value: number, speed: number, target: number, dt: number, rate: number): [value: number, speed: number] {
  // Long steps, at a low frame rate or when the trip runs faster, would overshoot, and quick ones swing ever wider.
  if (dt > 0.05 || rate * dt > 0.35) return ease(...ease(value, speed, target, dt / 2, rate), target, dt / 2, rate);
  const next = speed + ((target - value) * rate - 2 * speed) * rate * dt;
  return [value + next * dt, next];
}
