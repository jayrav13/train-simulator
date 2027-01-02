import { routeFor, type Direction } from '../src/route-file';
import { ADVICE, SCORE } from '../src/sim/config';
import { trainOf } from '../src/sim/plan';
import { patienceAt, Safety } from '../src/sim/safety';
import { Score, stopPoints } from '../src/sim/score';
import { Signals } from '../src/sim/signals';
import { DT, Train } from '../src/sim/train';
import { clamp, MPH } from '../src/sim/units';
import { Coach } from '../src/ui/coach';
import { setSpeed } from './helpers';
import { routeFile } from './route-files';

const files = new Map<string, ReturnType<typeof routeFile>>();
const fileOf = (id: string) => files.get(id) ?? files.set(id, routeFile(id)).get(id)!;

export interface Stop { region: string; way: Direction; station: string; mph: number }
export interface Habit {
  rail?: Train['rail'];
  rate?: number;
  /** Seconds to read a note */
  reads?: number;
  /** How far from each number the lever ends up, as a share of the whole lever */
  miss?: number;
  /** Seconds for which the first notes go unheeded */
  deaf?: number;
  /** Brake that the driver holds already, and how far out */
  held?: number;
  from?: number;
  /** With the limits of the line: the driver does first what the panel about a limit says, and lets go of the brake when neither says anything */
  limits?: boolean;
  lastCall?: boolean;
}

/**
 * Comes to a station with a driver who does what the note says: reads for a moment, moves the lever as fast as the key does,
 * then leaves it. Says how far short of the mark the train stands, what it is worth, and each note with when it came, s.
 */
export function obey({ region, way, station, mph, rail = 'dry', rate = 1, reads = 1.5, miss = 0, deaf = 0, held = 0, from, limits = false, lastCall = true }: Stop & Habit, coach: Pick<Coach, 'next'> = new Coach()) {
  const route = routeFor(fileOf(region), way);
  const next = route.data.stations.find((s) => s.id === station)!;
  const v = mph * MPH;
  const train = new Train(route, trainOf(7), next.mark - (from ?? Math.min((v * v) / (2 * ADVICE.furthest) + v * 14, next.mark - 400)));
  setSpeed(train, mph);
  train.rail = rail;
  const { controls: c } = train;
  c.brake = held;
  // Only the ride counts here. Its stop is a little further on, as the way to it is worked out again and again.
  const score = new Score(train, [{ station, mark: next.mark + 300, arrive: 0 }]);
  // It was under way before the first look.
  Object.assign(score, { speed: v });
  const signals = new Signals(route);
  signals.update([]);
  const real = limits ? new Safety(train, signals) : null;
  const safety = real ?? { penalty: null, advice: null, limit: 125 };
  const sim = { train, next, lastCall, trip: { open: false }, doors: null, score: null, autopilot: null, safety, signals: { nextStop: () => null } } as unknown as Parameters<Coach['next']>[0];
  /** A lower limit before the mark that the train is still too fast for */
  const ahead = () => limits && route.data.speedLimits.some((l) => l.s > train.front && l.s < next.mark && train.speed > l.mph * MPH);
  const notes: { at: number; says: string }[] = [];
  let [says, verb, read, heard, wanted, idle, drowsy] = ['', '', 0, Infinity, held, 0, 0];
  let early = 0;
  let i = 0;
  // Past the mark the notes end, and the driver holds the brake.
  for (; i * DT < 600 && !(i > 1440 && Math.abs(train.speed) < 1e-3); i++) {
    const t = i * DT;
    if (i % 24 === 0) {
      real?.step(DT * 24);
      real?.acknowledge();
      score.step(DT * 24, train.time, false);
    }
    // Ten times a second is as good as at every picture.
    if (i % 48 === 0) {
      const was = says;
      says = coach.next(sim, false, rate);
      if (says && heard === Infinity) [heard, idle] = [t, 0];
      if (says !== was) notes.push({ at: t, says });
      if (/^(Ease|Release)/.test(says) && ahead()) early++;
      // A number that changes while the hand is on its way is followed.
      if (says.split(' ')[0] !== verb) [verb, read] = [says.split(' ')[0], t];
      const ready = t - read >= reads * rate && t - heard >= deaf * rate;
      const { advice } = safety;
      if (advice && !advice.enough) wanted = Math.max(c.brake, advice.brake);
      else if (says && ready) {
        const number = /(\d+)%/.exec(says);
        if (verb === 'Release') wanted = 0;
        else if (says.includes('fully')) wanted = 1;
        else if (number) wanted = clamp(Number(number[1]) / 100 + miss, 0, 1);
      } else if (limits && !says && !advice && train.front < next.mark - 1 && train.speed > 1 && !ahead()) wanted = 0;
    }
    const move = Math.min(Math.abs(wanted - c.brake), (0.5 * DT) / rate);
    c.brake += Math.sign(wanted - c.brake) * move;
    idle = move > 1e-6 ? 0 : idle + DT;
    if (heard < Infinity) drowsy = Math.max(drowsy, idle - patienceAt(train.speed / MPH));
    train.step();
  }
  const off = next.mark - train.front;
  /** Texts that were gone again within a second, for which nobody can read them */
  const flicker = notes.filter((n, k) => n.says && k + 1 < notes.length && notes[k + 1].at - n.at < rate).length;
  // `early`: how often it said to let go of the brake while such a limit was ahead.
  return { early, off, points: stopPoints(off), lost: SCORE.smooth - score.points.smooth, notes, flicker, drowsy, penalty: safety.penalty };
}

/** Stations in every region, each way, and speeds to come to them at */
export const STOPS: [string, Direction, string, number[]][] = [
  ['new-jersey', 'north', 'hamilton', [30, 60, 110]], ['new-jersey', 'south', 'secaucus', [30, 80]], ['new-jersey', 'north', 'metropark', [45, 100]],
  ['new-jersey', 'north', 'new-york-penn', [20, 40]], ['maryland', 'north', 'odenton', [40, 110]], ['maryland', 'south', 'new-carrollton', [40, 100]],
  ['bay-area', 'south', 'burlingame', [30, 79]], ['bay-area', 'north', 'hayward-park', [30, 79]],
];
/** Where the line has a lower limit less than two and a half kilometres before the mark, the limit before that one, and how far out to begin, m */
export const LIMITED: [string, Direction, string, number, number][] = [
  ['new-jersey', 'north', 'rahway', 90, 3000], ['new-jersey', 'north', 'elizabeth', 75, 3000], ['new-jersey', 'north', 'trenton', 80, 3000], ['new-jersey', 'south', 'edison', 110, 4500], ['new-jersey', 'south', 'newark-penn', 60, 3000],
  ['maryland', 'north', 'odenton', 110, 3500], ['bay-area', 'north', 'lawrence', 79, 3000], ['bay-area', 'south', 'san-bruno', 79, 3000],
];
export const all = STOPS.flatMap(([region, way, station, speeds]) => speeds.map((mph): Stop => ({ region, way, station, mph })));
export const limited = LIMITED.map(([region, way, station, mph, from]): Stop & Habit => ({ region, way, station, mph, from, limits: true }));

/** Every text it showed, in order */
export const texts = (r: ReturnType<typeof obey>) => r.notes.map((n) => `${n.at.toFixed(1)} ${n.says}`).join(' | ');

/** The train stands at most `off` metres from the mark, and the note changed at most so many times */
export function good(stop: Stop & Habit, off: number, changes: number) {
  const r = obey(stop);
  if (Math.abs(r.off) >= off || r.notes.length > changes) throw new Error(`${r.off.toFixed(1)} m off, ${r.notes.length} changes: ${JSON.stringify(stop)} ${texts(r)}`);
  return r;
}
