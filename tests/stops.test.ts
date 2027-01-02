import { describe, expect, it } from 'vitest';
import { routeFor, type Direction } from '../src/route-file';
import { ADVICE, SCORE } from '../src/sim/config';
import { trainOf } from '../src/sim/plan';
import { patienceAt } from '../src/sim/safety';
import { Score, stopPoints } from '../src/sim/score';
import { DT, Train } from '../src/sim/train';
import { MPH } from '../src/sim/units';
import { Coach } from '../src/ui/coach';
import { setSpeed } from './helpers';
import { routeFile } from './route-files';

const files = new Map<string, ReturnType<typeof routeFile>>();
const fileOf = (id: string) => files.get(id) ?? files.set(id, routeFile(id)).get(id)!;

interface Way { region: string; way: Direction; station: string; mph: number; rail?: Train['rail']; rate?: number; /** Seconds to read a note */ reads?: number; /** Brake that the driver holds already, and how far out */ held?: number; from?: number }

/**
 * Comes to a station with a driver who does exactly what the note says: reads for a moment, moves the lever as fast as the key does,
 * then leaves it. Says how far short of the mark the train stands, what it is worth, and the notes.
 */
function obey({ region, way, station, mph, rail = 'dry', rate = 1, reads = 1.5, held = 0, from }: Way) {
  const route = routeFor(fileOf(region), way);
  const next = route.data.stations.find((s) => s.id === station)!;
  const v = mph * MPH;
  const train = new Train(route, trainOf(7), next.mark - (from ?? Math.min((v * v) / (2 * ADVICE.furthest) + v * 14, next.mark - 400)));
  setSpeed(train, mph);
  train.rail = rail;
  const { controls: c } = train;
  c.brake = held;
  const score = new Score(train, [{ station, mark: 1e6, arrive: 0 }]);
  // It was under way before the first look.
  Object.assign(score, { speed: v });
  const coach = new Coach();
  const sim = { train, next, trip: { open: false }, doors: null, score: null, autopilot: null, safety: { penalty: null, advice: null, limit: 125 }, signals: { nextStop: () => null } } as unknown as Parameters<Coach['next']>[0];
  const notes: string[] = [];
  let [verb, read, wanted, idle, drowsy] = ['', 0, held, 0, 0];
  for (let i = 0; i * DT < 400 && !(i > 1440 && train.speed < 1e-3); i++) {
    // Ten times a second is as good as at every picture.
    if (i % 48 === 0) {
      const says = coach.next(sim, false, rate);
      if (says && !notes.length) idle = 0;
      if (says && says !== notes.at(-1)) notes.push(says);
      // A number that changes while the hand is on its way is followed.
      if (says.split(' ')[0] !== verb) [verb, read] = [says.split(' ')[0], i * DT];
      if (says && i * DT - read >= reads * rate && verb !== 'Enough') wanted = verb === 'Release' ? 0 : says.includes('fully') ? 1 : Number(/(\d+)%/.exec(says)![1]) / 100;
    }
    const move = Math.min(Math.abs(wanted - c.brake), (0.5 * DT) / rate);
    c.brake += Math.sign(wanted - c.brake) * move;
    idle = move > 1e-6 ? 0 : idle + DT;
    if (notes.length) drowsy = Math.max(drowsy, idle - patienceAt(train.speed / MPH));
    train.step();
    if (i % 24 === 0) score.step(DT * 24, train.time, false);
  }
  const off = next.mark - train.front;
  return { off, points: stopPoints(off), lost: SCORE.smooth - score.points.smooth, notes, drowsy };
}

const STOPS: [string, Direction, string, number[]][] = [
  ['new-jersey', 'north', 'hamilton', [30, 60, 110]], ['new-jersey', 'south', 'secaucus', [30, 80]], ['new-jersey', 'north', 'metropark', [45, 100]],
  ['new-jersey', 'north', 'new-york-penn', [20, 40]], ['maryland', 'north', 'odenton', [40, 110]], ['maryland', 'south', 'new-carrollton', [40, 100]],
  ['bay-area', 'south', 'burlingame', [30, 79]], ['bay-area', 'north', 'hayward-park', [30, 79]],
];

describe('a driver who does what the note says', () => {
  it.each(STOPS.flatMap(([region, way, station, speeds]) => speeds.map((mph) => ({ region, way, station, mph }))))('stands at the mark of $station going $way, from $mph mph, at any speed of the trip', (stop) => {
    for (const more of [{}, { rate: 2 }, { rail: 'leaves' as const }]) {
      const { off, points, lost, notes, drowsy } = obey({ ...stop, ...more });
      expect(Math.abs(off), `${JSON.stringify(more)} ${notes.join(', ')}`).toBeLessThan(2.5);
      expect(points).toBeGreaterThanOrEqual(SCORE.stop - 5);
      expect(lost).toBeLessThanOrEqual(3);
      // Few enough to read, and never the whole brake.
      expect(notes.length).toBeLessThanOrEqual(13);
      expect(notes.join()).not.toContain('fully');
      // Holding the brake as told does not set off the alerter.
      expect(drowsy).toBe(0);
    }
  }, 120_000);

  it.each([0.7, 3])('is not far off when it takes them %s s to read', (reads) => {
    for (const [region, way, station, speeds] of STOPS) expect(Math.abs(obey({ region, way, station, mph: speeds[0], reads }).off), station).toBeLessThan(5);
  }, 120_000);

  it('hears when to ease a brake that they put on by themselves', () => {
    const { off, notes } = obey({ region: 'new-jersey', way: 'north', station: 'hamilton', mph: 60, held: 0.5, from: 1000 });
    expect(notes[0]).toMatch(/^(Ease|Enough|Release)/);
    expect(Math.abs(off)).toBeLessThan(2.5);
  }, 60_000);

  it.each([[5, 8], [7, 15], [9, 25]])('is never told to brake hard in the last metres: %s mph, %s m before the mark', (mph, from) => {
    const { notes, lost } = obey({ region: 'new-jersey', way: 'north', station: 'hamilton', mph, from });
    expect(notes[0]).toMatch(/^Brake to [2-5]0% for Hamilton$/);
    expect(notes.join()).not.toMatch(/fully|[6-9]0%/);
    expect(lost).toBeLessThanOrEqual(3);
  });
});
