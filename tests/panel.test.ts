import { describe, expect, it } from 'vitest';
import { css, panel } from './panel';

/** What the style sheet says last about one property, for exactly this selector, outside of any condition */
const said = (selector: string, property: string) => css.split('\n').filter((l) => l.startsWith(`${selector} {`)).flatMap((l) => [...l.matchAll(new RegExp(`[{;] *${property}: ([^;}]+)`, 'g'))].map((m) => m[1].trim())).at(-1);

describe('the desk along the bottom', () => {
  it('has the height that the style sheet gives it for the window', () => {
    expect([900, 1160, 1200, 1319, 1320, 1440].map(panel)).toEqual([148, 148, 168, 168, 176, 176]);
  });

  // How a browser lays it out is not tried here: `sim.fit()` measures that.
  it('keeps its height beside the map, which alone gives way (#278)', () => {
    expect(said('#bottom > *', 'flex')).toBe('none');
    expect(said('#desk', 'flex')).toBeUndefined();
    expect(said('#line-map', 'flex')).toBe('1 1 0');
    // Of the two rules for the map, which weigh the same, the later one counts.
    expect(css.indexOf('\n#line-map {')).toBeGreaterThan(css.indexOf('\n#bottom > * {'));
  });
});
