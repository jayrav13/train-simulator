/** Works out everything about a trip from where it goes: the timetable, held signals and the train ahead. */
import { ACS64, AMFLEET, PLAN, type VehicleSpec } from './config';
import { runTime } from './pace';
import type { Route } from './route';

/** A stop on the way or at the end. Times are seconds from the start. */
export interface Call { station: string; arrive: number; depart: number }

/** One run: where it starts, where it calls, and what is in its way. */
export interface Trip {
  /** Driving freely: the stops are only places where the doors can open, and their times mean nothing */
  open: boolean;
  from: string;
  /** In order; the last is the destination */
  calls: Call[];
  coaches: number;
  /** Controlled signals kept at stop at first */
  held: { name: string; clearAt: number }[];
  /** A train ahead that calls at the same stations. It left the first one this many seconds before you start. */
  traffic: { ahead: number } | null;
}

export const trainOf = (coaches: number): VehicleSpec[] => [ACS64, ...Array<VehicleSpec>(coaches).fill(AMFLEET)];

export interface Wish { from: string; calls: string[]; coaches: number; holds?: { signal: string; seconds: number }; open?: boolean }

const round = (seconds: number) => Math.ceil(seconds / PLAN.round) * PLAN.round;

export function planTrip(route: Route, { from, calls, coaches, holds, open = false }: Wish): Trip {
  const mark = (id: string) => {
    const s = route.data.stations.find((x) => x.id === id);
    if (!s) throw new Error(`Trip names an unknown station: ${id}`);
    return s.mark;
  };
  const vehicles = trainOf(coaches);
  let at = mark(from);
  let time = (holds?.seconds ?? 0) + PLAN.start;
  const list = calls.map((station): Call => {
    const to = mark(station);
    if (to <= at) throw new Error(`${station} is not further along`);
    const arrive = round(time + runTime(route, vehicles, at, to) * (1 + PLAN.slack) + PLAN.spare);
    at = to;
    time = arrive + PLAN.dwell;
    return { station, arrive, depart: time };
  });
  return {
    open, from, calls: list, coaches,
    held: holds ? [{ name: holds.signal, clearAt: holds.seconds }] : [],
    traffic: { ahead: PLAN.ahead },
  };
}
