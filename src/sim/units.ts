export const MPH = 0.44704; // m/s per mph
export const LBF = 4.4482216; // N per lbf
export const LB = 0.45359237; // kg per lb
export const G = 9.80665;

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Move `x` towards `target` by at most `maxStep`. */
export const approach = (x: number, target: number, maxStep: number) =>
  x + clamp(target - x, -maxStep, maxStep);
