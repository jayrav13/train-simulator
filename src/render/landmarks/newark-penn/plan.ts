import type { Close } from '../../sight';
import { BAY, FRAMES, NORTH, SOUTH, type Frame } from './frame';

/**
 * Where things are, in the station's measure (see frame.ts). Lengths and positions along the hall are from
 * OpenStreetMap and the plans of 1977; heights are from the cross section of 1977, raised where the wires
 * of the simulator need the room.
 */

/** A line given at a few places along the hall, straight in between. */
const line = (points: [number, number][]) => (s: number) => {
  const found = points.findIndex(([at]) => at >= s);
  const i = Math.max(found < 0 ? points.length - 1 : found, 1);
  const [[a, u], [b, v]] = [points[i - 1], points[i]];
  return u + (v - u) * Math.min(Math.max((s - a) / (b - a), 0), 1);
};

/**
 * The long walls. The map has them about 6 m further in, but in the simulator the bank under the tracks
 * ends there, and a wall with street arches has to stand at its foot.
 */
export const WEST = line([[SOUTH, 30.5], [-215, 30.8], [-134, 33.9], [-68, 35], [22.7, 35.7], [80, 33.5], [NORTH, 31.2]]);
export const EAST = line([[SOUTH, -44], [-181, -46], [-123, -47.6], [-74, -49.2], [-41, -50.6], [31, -52.3], [NORTH, -53]]);
/** The streets beside them, about, as heights from the rails */
export const STREET = {
  west: line([[SOUTH, -3.2], [-130, -3.8], [-70, -3.1], [0, -2.9], [30, -3.3], [90, -3.7], [105, -4.4], [NORTH, -5]]),
  east: line([[SOUTH, -4.1], [-150, -4.2], [-60, -4], [0, -4.4], [90, -5.1], [NORTH, -5.2]]),
};

/** Heights above the rails, m */
export const H = {
  /** Walls and piers reach down to here, below any street */
  foot: -7,
  /** Underside and top of the girders of the low roof. The wires need 6.5; the real roof is about half a metre lower. */
  beam: 6.6, deck: 7.3,
  /** Top of the roofing, and of the walls around it */
  roof: 7.5, parapet: 8.3,
  /** Bells: where the round arch springs, the shoulder where the glass begins, and the top */
  spring: 6.6, shoulder: 8.3, peak: 10.3,
  /** Platform H: underside, top of the girders at its sides, eaves, ridge, and the top of its lantern */
  under: 4.9, girder: 6.5, eaves: 11, ridge: 12.6, lantern: 13.4,
  /** The lobby from Platform H to the station house */
  lobby: 11,
  /** The station house: its roof, and the gables over the two arches */
  house: 15.7, gable: 17.6,
};

/** Half the width of a bell where it meets the flat roof, and at its shoulder; half the distance between its two columns */
export const BELL = { foot: 4.2, shoulder: 2.25, columns: 1.75 };

/** Platform H stands above platform C: its two rows of columns, and its sides. The west one leaves room for the view from behind the train. */
export const UPPER = { east: -13.8, west: -2.95, columns: [-13.3, -3.45] as const };
/** PATH's track M runs in a slot between platforms B and C */
export const SLOT = { east: -17.65, west: -14.55, middle: -16.1 };

/** The lobby crosses over tracks 2 to 5, three bays wide: no bell stands there */
export const LOBBY: [number, number] = [FRAMES[25], FRAMES[28]];
/** The station house along the west wall, and how far out its front stands */
export const HOUSE = { from: -67, to: 22.7, front: 54.5 };

/** From a track's middle to the edge of a platform, and to anything that stands on one, m */
export const [EDGE, CLEAR] = [1.7, 2.45];

/** What lies across the hall at one place: tracks, the middles of the island platforms, and the bands of glass in the roof. */
export function section(f: Frame, s: number) {
  const t = { A: f.track('A', s), 1: f.track('1', s), 3: f.track('3', s), 4: f.track('4', s), 5: f.track('5', s) };
  const [west, east] = [WEST(s), EAST(s)];
  const b = (t[1] + EDGE + SLOT.east) / 2;
  const d = (t[3] + t[4]) / 2;
  // Bands of glass over the two outer pairs of tracks, kept clear of the bells.
  const glass = (a: number, c: number, from: number, to: number): [number, number] => {
    const m = (a + c) / 2;
    return [Math.max(m - 2.6, from + 0.5), Math.min(m + 2.6, to - 0.5)];
  };
  return {
    s, t, west, east, b, d,
    /** Rows of columns: on platform A, the pairs under the two bells, and on platform E */
    rows: { a: t.A - 2.7, b: [b - BELL.columns, b + BELL.columns], d: [d - BELL.columns, d + BELL.columns], e: t[5] + 2.7 },
    glass: { east: glass(t.A, t[1], east + 2, b - BELL.foot), west: glass(t[4], t[5], d + BELL.foot, west - 2) },
  };
}
export type Section = ReturnType<typeof section>;

/** Whether the bell over platform D stands at a frame, and between it and the next. */
export const belled = (s: number) => s < LOBBY[0] - 1 || s > LOBBY[1] - 1;

/** A board hung from above: from and to along the hall and across it, its underside and top above the rails, and what is on it */
export interface Board { s: [number, number]; o: [number, number]; h: [number, number]; from: number; says: string }

/** The boards with the station's name and the numbers of the tracks. Those across a platform are read from its ends, those along it from the trains. */
export function boards(f: Frame): Board[] {
  return FRAMES.flatMap((s, k): Board[] => {
    if (k % 2) return [];
    const c = section(f, s);
    const m = section(f, s + BAY / 2);
    const name = (o: [number, number], h: [number, number], from: number): Board => ({ s: [s, s], o, h, from, says: 'name' });
    const plate = (o: number, says: string, from: number, h = 3.75): Board => ({ s: [s + 0.5, s + 0.5], o: [o - 0.31, o + 0.31], h: [h, h + 0.62], from, says });
    const along = (o: number, h: number, from: number): Board => ({ s: [s + 2.1, s + 5.9], o: [o, o], h: [h, h + 0.56], from, says: 'name' });
    // Between them, the name again along the platform, for those who look out of a window
    if (k % 4) return s < 110 ? [along(UPPER.columns[1], 3.5, H.under - 0.5), along(m.rows.d[0], 3.9, H.beam)] : [];
    // Platform B is narrower towards the south, and so is the board there: a train passes on track 1.
    const b = Math.max(c.rows.b[0] - 4.3, c.t[1] + 1.85);
    return [
      // The name, over platforms C and D beside the tracks the trains of the simulator use, and over the others further off
      name([UPPER.columns[1] - 4.4, UPPER.columns[1] - 0.2], [3.45, 4.07], H.under),
      name([c.t[3] + 1.85, c.t[3] + 6.05], [3.75, 4.37], H.beam),
      name([c.rows.e - 0.4, c.rows.e + 3.8], [3.75, 4.37], H.beam),
      name([b, c.rows.b[0] - 0.1], [4.37 - (0.62 * (c.rows.b[0] - 0.1 - b)) / 4.2, 4.37], H.beam),
      // And the number of each track at the edge it belongs to
      plate(UPPER.west + 0.55, '2', H.under, 2.75),
      plate(c.t[3] + 2.2, '3', H.beam, 3.05),
      plate(c.t[4] - 2.2, '4', H.beam),
      plate(c.t[5] + 2.2, '5', H.beam),
      plate(c.t[1] + 2.2, '1', H.beam),
      plate(c.t.A - 2.2, 'A', H.beam),
    ];
  });
}

/** The openings in an end wall, from east to west: where trains pass, and how high. */
export function mouths(f: Frame, s: number): { from: number; to: number; top: number }[] {
  const { t } = section(f, s);
  return [
    { from: t.A - 2.4, to: t[1] + 2.4, top: H.beam },
    { from: SLOT.east - 0.15, to: SLOT.west + 0.15, top: 4.5 },
    { from: -2.4, to: t[3] + 2.4, top: H.beam },
    { from: t[4] - 2.4, to: t[5] + 2.4, top: H.beam },
  ];
}

/** The brick piers of an end wall: what its openings leave, from east to west */
const piers = (f: Frame, s: number) => {
  const open = mouths(f, s);
  return [EAST(s), ...open.map((m) => m.to)].map((from, i): [number, number] => [from, open[i]?.from ?? WEST(s)]).filter(([from, to]) => to > from);
};

/** What the chase camera keeps away from: the columns, the girders along both sides of Platform H, which hang at its height, and the boards. */
export function close(f: Frame): Close[] {
  const rail = f.route(0, 0, 0)[2];
  const spot = (s: number, o: number) => f.route(s, o, 0).slice(0, 2) as [number, number];
  const hung = boards(f).map(({ s, o, h }): Close => ({ from: spot(s[0], o[0]), to: spot(s[1], o[1]), half: 0.07, z: rail + h[0], top: rail + h[1] }));
  return FRAMES.flatMap((s, i) => {
    const { rows } = section(f, s);
    const column = (o: number, top: number): Close => ({ from: spot(s, o), to: spot(s, o), half: 0.2, z: rail - 1, top: rail + top });
    return [
      ...[rows.a, ...rows.b, ...rows.d, rows.e].map((o) => column(o, H.beam)), ...UPPER.columns.map((o) => column(o, H.under)),
      ...(i ? [UPPER.east, UPPER.west].map((o): Close => ({ from: spot(FRAMES[i - 1], o), to: spot(s, o), half: 0.1, z: rail + H.under - 0.5, top: rail + H.girder })) : []),
    ];
  }).concat(hung, [SOUTH + 0.4, NORTH - 0.4].flatMap((s) => piers(f, s).map(([from, to]): Close => ({ from: spot(s, from), to: spot(s, to), half: 0.4, z: rail + H.foot, top: rail + H.parapet }))));
}

export { BAY };
