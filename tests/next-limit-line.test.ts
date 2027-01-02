import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { routeFor } from '../src/route-file';
import { AIR } from '../src/sim/config';
import { nextLimit } from '../src/sim/next-limit';
import { trainOf } from '../src/sim/plan';
import { Route } from '../src/sim/route';
import { Safety } from '../src/sim/safety';
import { Signals } from '../src/sim/signals';
import { Train } from '../src/sim/train';
import { approach, MPH } from '../src/sim/units';
import { setSpeed } from './helpers';
import { routeFile } from './route-files';

/** How often the driver looks, s */
const LOOK = 0.25;
/** What full braking gives, and how quickly the brake comes on, for a train that is moved by hand, m/s^2 and share per second */
const FULL = 0.95;
const MOVE = 0.4;

/** Clear signals beyond the end, so that only the limits matter */
const CLEAR = [500, 501, 502, 503].map((k) => ({ s: k * 1000, name: '', kind: 'block' as const }));

/**
 * Along a whole line as a driver who runs at the limit times `share` plus `over`, and brakes only when told to, as much as
 * asked for or, if `hard`, fully. The train is moved without its physics, which would take minutes. What the panel and the note say at each look.
 */
function drive(route: Route, coaches: number, share: number, over: number, hard: boolean) {
  const train = new Train(route, trainOf(coaches), 0);
  const place = (front: number) => { const by = front - train.front; for (const u of train.vehicles) u.s += by; };
  place(train.length + 1);
  const signals = new Signals(route);
  signals.update([]);
  const safety = new Safety(train, signals);
  const seen: { front: number; panel: string; names: number | undefined; force: number; note: number | undefined }[] = [];
  let v = 5;
  setSpeed(train, v / MPH);
  const c = train.controls;
  c.brake = 0;
  while (train.front < route.length) {
    safety.step(LOOK);
    safety.acknowledge();
    const { advice, penalty } = safety;
    if (penalty) throw new Error(`penalty: ${penalty} at ${train.front}`);
    const next = nextLimit(route, train.rear, train.front, { at: safety.brakeFor });
    seen.push({
      front: train.front, names: next?.mph, force: route.limitOver(train.rear, train.front), note: advice?.cause === 'limit' ? advice.mph : undefined,
      panel: next ? `${next.mph} at ${Math.round(train.front + next.away)}` : '',
    });
    const top = Math.max(route.limitOver(train.rear, train.front) * share + over, 5) * MPH;
    c.brake = approach(c.brake, advice ? (hard ? 1 : Math.max(c.brake, advice.brake)) : 0, LOOK * 0.5);
    train.brakes.cylinder.fill(approach(train.brakes.cylinder[0], c.brake * AIR.fullCylinder, AIR.fullCylinder * MOVE * LOOK));
    v = c.brake > 0 ? Math.max(v - (train.brakes.cylinder[0] / AIR.fullCylinder) * FULL * LOOK, 1) : approach(v, top, 0.5 * LOOK);
    for (const u of train.vehicles) u.v = v;
    place(train.front + v * LOOK);
  }
  return seen;
}

describe.each(REGIONS.flatMap(({ id, coaches }) => (['north', 'south'] as const).map((way) => ({ id, way, coaches }))))('$id $way', ({ id, way, coaches }) => {
  const route = new Route({ ...routeFor(routeFile(id), way).data, signals: CLEAR });
  it.each([
    [1, 0, false], [1, 4, false], [0.8, 0, false], [1, 0, true],
  ])('the panel names the limit of the note, never the one in force, and never goes back to one it left, at %f of the limit and %i mph more, braking fully: %s', (share, over, hard) => {
    const seen = drive(route, coaches, share, over, hard);
    const notes = seen.filter((x) => x.note !== undefined);
    if (share === 1) expect(notes.length).toBeGreaterThan(20);
    expect(notes.filter((x) => x.names !== x.note).map((x) => `${Math.round(x.front)}: panel ${x.names}, note ${x.note}`)).toEqual([]);
    expect(seen.filter((x) => x.names === x.force).map((x) => `${Math.round(x.front)}: panel ${x.names}, in force already`)).toEqual([]);
    const said = seen.map((x) => x.panel).filter((x, i, all) => x !== all[i - 1]);
    expect(said.filter((x, i) => said.indexOf(x) !== i)).toEqual([]);
  });
});
