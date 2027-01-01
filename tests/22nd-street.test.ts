import { expect, it } from 'vitest';
import { routeFor } from '../src/route-file';
import { readRegion } from './world';

// The survey sees nothing below the freeway, and the map has the platforms 45 m too far north (#210).
it('has the rails level and the platforms where the plan has them at 22nd Street', () => {
  const { file } = readRegion('bay-area');
  const north = routeFor(file, 'north');
  for (let s = 76330; s <= 76720; s += 10) expect(Math.abs(north.position(s).z - 7.7), `rails at ${s}`).toBeLessThan(0.15);
  // Along the track to San Francisco, from the south, in steps of 5 m
  const along = (direction: 'north' | 'south') => {
    const [a, b] = file.directions[direction].stations.find((v) => v.id === '22nd-street')!.platform;
    const route = routeFor(file, direction);
    return [a, b].map((s) => { const { x, y } = route.position(s); return north.locate([[x, y]])[0]; }).sort((p, q) => p - q);
  };
  for (const [direction, plan] of [['north', [76489, 76648]], ['south', [76467, 76634]]] as const) {
    along(direction).forEach((s, i) => expect(Math.abs(s - plan[i]), `${direction} ${i}: ${s}`).toBeLessThan(6));
  }
});
