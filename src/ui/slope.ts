/** How the grade on the desk is coloured: which way the track goes, and how strongly to show it, from 0 (as good as level) to 1. */
export interface Tint { way: 'up' | 'down'; strength: number }

/** Grades in percent: white up to `FROM`, in full colour from `FULL`. `CURVE` under 1 brings colour in soon, as most of the lines is under 0.4. */
export const TINT = { FROM: 0.05, FULL: 1, CURVE: 0.6, STEPS: 9 };

/** In steps, so that the page is only touched when the colour really changes. */
export function tint(percent: number): Tint {
  const part = (Math.abs(percent) - TINT.FROM) / (TINT.FULL - TINT.FROM);
  return { way: percent < 0 ? 'down' : 'up', strength: Math.round(Math.min(1, Math.max(0, part)) ** TINT.CURVE * TINT.STEPS) / TINT.STEPS };
}
