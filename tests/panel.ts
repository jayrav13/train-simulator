import { readFileSync } from 'node:fs';

export const css = readFileSync('src/ui/style.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** From the upper edge of the desk to the bottom of a window at least 900 px wide, px, as the style sheet has it */
export function panel(width: number): number {
  let desk = NaN;
  // Every place that sets it: for all windows first, then those for wide and for narrow ones, of which the last that applies counts.
  for (const [, query = '', height] of css.matchAll(/(?:@media \(([^{]*)\) \{\s*)?:root \{ --desk: (\d+)px/g)) {
    const [, kind, limit] = query.match(/^(min|max)-width: (\d+)px$/) ?? [];
    if (query && !kind) throw new Error(`the height of the desk depends on "${query}", which is not read here`);
    if (!kind || (kind === 'min' ? width >= +limit : width <= +limit)) desk = +height;
  }
  const below = css.match(/#bottom \{[^}]*\bbottom: (\d+)px/);
  return desk + +below![1];
}
