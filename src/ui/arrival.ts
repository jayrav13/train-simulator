/** What the screen that ends a trip says, worked out from the trip and from those saved before. No drawing here, so that it can be tested. */
import { between, type Journey, type Network } from '../network';
import { SCORE } from '../sim/config';
import { stopPoints, timePoints, type Drive, type Result, type Stop } from '../sim/score';
import { isPast, type Career, type Look, type Run } from './career';
import { dayOf, kindOf, nameOf } from './career-side';
import { gradeOf, type Grade } from './stop-marks';
import { distance, duration, lateness, offMark } from './units';

/** Below this share of what could be had, points are shown in amber */
export const LOW = 0.6;
/** Past scores drawn at most, beside this one */
export const DRAWN = 11;

/** How a stop went: against the timetable, and against the mark. */
export const stopNotes = ({ late, off }: Stop) => (off === null ? ['', 'Missed'] : [lateness(late), offMark(off)]);

const kWh = (joules: number) => `${Math.round(joules / 3.6e6)} kWh`;
/** Speeding, automatic stops and energy, in a few words each. */
export const driveNotes = ({ over, stopped, used, returned }: Drive) => [
  over < 1 ? 'No speeding' : `${duration(over)} over the track limit`,
  stopped === 0 ? 'No automatic stops' : stopped === 1 ? '1 automatic stop' : `${stopped} automatic stops`,
  `${kWh(used)} used, ${kWh(returned)} returned by braking`,
];

/** 1st, 2nd, 11th, 22nd */
export const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

export interface Standing {
  /** The other trips that count, oldest first */
  others: Run[];
  /** The top score among them, or null without any */
  best: number | null;
  /** 1 is the top; equal scores share a place */
  place: number;
  /** Whether another trip has the same score */
  shared: boolean;
  /** Trips ranked, this one included */
  of: number;
}

/**
 * Where a trip stands among those of the same line, direction and pattern that count under the present rules.
 * `id` is the trip's own if it is saved, so that it is never counted twice.
 */
export function standing(look: Look, journey: Journey, total: number, id: string | null): Standing {
  const others = look.on(journey).filter((r) => r.id !== id && look.counts(r));
  const scores = others.map((r) => r.result.total);
  return {
    others, best: scores.length ? scores.reduce((a, b) => Math.max(a, b)) : null,
    place: 1 + scores.filter((s) => s > total).length, shared: scores.includes(total), of: others.length + 1,
  };
}

/** Points for one stop, and whether they are few */
interface Got { value: number; low: boolean }
export interface Place {
  name: string;
  /** Null where the train started or ran past as planned */
  stop: { grade: Grade; off: string; time: Got; ride: Got; stop: Got } | null;
  passed: boolean;
}
export interface Part { name: string; got: number; of: number; note: string }
export interface Arrival {
  title: string;
  about: string;
  total: number;
  /** A 100 that counts */
  full: boolean;
  rank: string;
  note: string;
  /** Why it will not last, if so */
  warning: string;
  /** Along the line, in the order the train met them */
  places: Place[];
  parts: Part[];
  tip: string;
  drive: string;
  /** Past scores by date, the last `DRAWN` of them */
  past: { day: string; total: number }[];
  /** What to call them */
  heading: string;
  best: number | null;
  day: string;
  /** Whether it counts */
  ranked: boolean;
}

const got = (value: number, of: number): Got => ({ value, low: value < of * LOW });

/** What cost the most, and where */
export function tipOf(r: Result, name: (id: string) => string): string {
  const lost = { stop: SCORE.stop - r.stop, time: SCORE.time - r.time, smooth: SCORE.smooth - r.smooth };
  const n = r.stops.length;
  const missed = r.stops.filter((s) => s.off === null);
  const each = (SCORE.time + SCORE.stop) / n;
  const share = missed.length / n;
  // Only if nothing else cost more: on a long trip, one stop is a small part.
  if (missed.length && missed.length * each >= Math.max(lost.time - SCORE.time * share, lost.stop - SCORE.stop * share, lost.smooth)) {
    const what = missed.length === 1 ? `The missed stop at ${name(missed[0].station)}` : `${missed.length} missed stops`;
    return `${what} cost the most: about ${points(Math.round(missed.length * each))}`;
  }
  const words = { stop: n > 1 ? 'stops' : 'the stop', time: 'time', smooth: 'the ride' };
  const most = Math.max(...Object.values(lost));
  if (most === 0) return 'Full points for time, ride and stop';
  const top = (['stop', 'time', 'smooth'] as const).filter((p) => lost[p] === most);
  const upper = (s: string) => s[0].toUpperCase() + s.slice(1);
  if (top.length === 3) return `Time, ride and ${n > 1 ? 'stops' : 'stop'} cost ${points(most)} each`;
  if (top.length === 2) return `${upper(words[top[0]])} and ${words[top[1]]} cost the most: ${points(most)} each`;
  const [part] = top;
  const said = `${upper(words[part])} cost the most: ${points(most)}`;
  if (n === 1) return said;
  // Where it was worst, if one place stands out. What a missed stop was like is not known.
  const cost = (s: Stop) => ({ stop: Math.abs(s.off ?? 0), time: s.late, smooth: -(s.smooth ?? 0) })[part];
  const made = r.stops.filter((s) => part === 'smooth' || s.off !== null).sort((a, b) => cost(b) - cost(a));
  if (made.length < 2 || cost(made[0]) === cost(made[1])) return said;
  return `${said}. ${{ stop: 'Furthest off at', time: 'Latest at', smooth: 'Roughest on the way to' }[part]} ${name(made[0].station)}`;
}

export interface Trip {
  region: Network;
  journey: Journey;
  result: Result;
  /** Between the two marks */
  metres: number;
  /** When it finished, ISO 8601 */
  at: string;
  /** Its id in Career, or null if the autopilot helped and it is not kept */
  id: string | null;
}

export function arrivalOf({ region, journey, result: r, metres, at, id }: Trip, look: Look, problem: Career['problem']): Arrival {
  const name = (station: string) => nameOf(region, station);
  const ranked = id !== null;
  const { others, best, place, shared, of } = standing(look, journey, r.total, id);
  const full = ranked && r.total === SCORE.time + SCORE.smooth + SCORE.stop;
  const several = r.stops.length > 1;
  const passed = journey.pattern === 'local' ? [] : between(region, journey.from, journey.to);
  // One from the future, by a clock that was wrong, still counts but has no place in time.
  const dated = others.filter(isPast);
  const past = dated.slice(-DRAWN).map((x) => ({ day: dayOf(x.at), total: x.result.total }));
  const day = dayOf(at);
  return {
    title: `${name(journey.from)} to ${name(journey.to)}`,
    about: [kindOf(region, journey) || 'One stop', distance(metres), region.lines[0].name, day].join(' · '),
    total: r.total, full, ranked, best, past, day,
    rank: !ranked ? 'Not ranked' : best === null ? 'First trip' : `${shared ? 'Shared ' : ''}${nth(place)} of ${of}`,
    note: !ranked ? 'Not saved: the autopilot drove part of this trip'
      : best === null ? 'Your first score on this line'
        : full && best < r.total ? 'Your first 100'
          : r.total > best ? `New top score, up from ${best}`
            : r.total === best ? 'Equals your top score' : `${points(best - r.total)} below your top score`,
    warning: !ranked || !problem ? ''
      : `${problem === 'refused' ? 'This browser refused to save' : 'Your trips were saved by a newer version of the simulator'}, so this one lasts until you close the page`,
    places: [
      { name: name(journey.from), stop: null, passed: false },
      ...passed.map((s) => ({ name: s.name, stop: null, passed: true })),
      ...r.stops.map((s): Place => ({
        name: name(s.station), passed: false,
        stop: {
          grade: gradeOf(s.off), off: s.off === null ? '–' : Math.abs(s.off).toFixed(1),
          // A missed stop is saved as if it were on time.
          time: got(s.off === null ? 0 : timePoints(s.late), SCORE.time), ride: got(s.smooth ?? r.smooth, SCORE.smooth),
          stop: got(s.off === null ? 0 : stopPoints(s.off), SCORE.stop),
        },
      })),
    ],
    parts: [
      { name: 'Time', got: r.time, of: SCORE.time, note: `${duration(r.seconds)}, ${lateness(r.late).toLowerCase()}` },
      { name: 'Ride', got: r.smooth, of: SCORE.smooth, note: r.smooth >= SCORE.smooth * 0.9 ? 'A gentle ride' : r.smooth >= SCORE.smooth * LOW ? 'Some rough moments' : 'A rough ride' },
      { name: several ? 'Stops' : 'Stop', got: r.stop, of: SCORE.stop, note: several ? `Average of ${r.stops.length}` : offMark(r.off) },
    ],
    tip: tipOf(r, name),
    drive: r.drive ? driveNotes(r.drive).join(' · ') : '',
    heading: dated.length > DRAWN ? `Last ${DRAWN + 1} of ${dated.length + 1} scores` : 'Your scores by date',
  };
}
