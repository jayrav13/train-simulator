/**
 * 22nd Street in numbers, all in the station's own measure (`site.ts`): metres towards San Francisco along track 1
 * from the station's point, metres to the left (west) of it, and above its rails. The freeway alone has heights of
 * the map, as its roadways do not follow the rails. What is read from the plans is told apart from our own in #185.
 */

/** A value along the line: from place to place, and straight between them */
export type Along = readonly (readonly [u: number, value: number])[];
export function at(list: Along, u: number) {
  let i = 1;
  while (i < list.length - 1 && list[i][0] < u) i++;
  const [[a, x], [b, y]] = [list[i - 1], list[i]];
  return x + (y - x) * Math.min(Math.max((u - a) / (b - a), 0), 1);
}

/** The station's point on track 1, in route coordinates */
export const ANCHOR = [-43704.8, 46967.8];

/** Columns stand in rows across the line, this far apart */
export const BAY = 28.66;
/** From where to where the freeway is the station's own. The rule's pieces end up to 6 m further in, within ours. */
export const OVER = { from: -121, to: 173 } as const;
/** Its roadways: how thick, how high the walls along their edges, and the slot between the two, half of it */
export const DECK = { deep: 1.6, edge: 0.8, lean: 2.4, wall: 0.85, slot: 1.5, above: 0.03 } as const;

/** Edges of the roadways. They hold all of those on the map, and reach over the outer columns. */
export const WEST: Along = [[-121, 11.3], [-117.4, 11.5], [-88.7, 14.5], [-60, 19.4], [-31.2, 20.8], [-2.6, 22.1], [26.3, 20.8], [54.9, 19.8], [83.4, 17.4], [112, 14.4], [141, 11.8], [169.5, 9.2], [173, 8.7]];
export const SLOT: Along = [[-121, -15.5], [-103.5, -11.8], [-88.7, -9.2], [-74.5, -6.8], [-60, -4.9], [-46, -3.3], [-31.2, -2], [-17, -1], [-2.6, -0.5], [11.7, -0.4], [26.3, -0.7], [40.6, -1.1], [54.9, -1.9], [69, -2.6], [83.4, -3.4], [97, -4.3], [112, -5.4], [126, -6.5], [141, -7.7], [155, -8.8], [173, -10.3]];
export const EAST: Along = [[-121, -35.9], [-88.7, -29.5], [-60, -24.9], [-31.2, -21.7], [-2.6, -20.5], [20, -20.8], [40, -24.2], [54.9, -26.2], [83.4, -27.6], [112, -26.8], [141, -26.9], [169.5, -28.8], [173, -29.1]];
/** Heights of the two roadways above the sea, as on the map */
export const SOUTHBOUND: Along = [[-121, 22.32], [-75, 22.63], [-32, 22.92], [0, 23.13], [54, 23.46], [97, 23.73], [154, 24.1], [173, 24.24]];
export const NORTHBOUND: Along = [[-121, 23.6], [-75, 23.79], [-32, 23.98], [0, 24.1], [54, 24.31], [97, 24.46], [154, 24.69], [173, 24.78]];
/** The way off it, on the east side, which climbs until it is part of the northbound one */
export const RAMP = {
  to: 58, deep: 1.3,
  west: [[-121, -36.6], [-89, -29.7], [-60, -24.7], [-31.2, -21.2], [-2.6, -18.9], [27, -15.2], [58, -10.8]] as Along,
  east: [[-121, -43.6], [-89, -36.7], [-60, -31.7], [-31.2, -28.1], [-2.6, -26.1], [27, -25], [58, -25.5]] as Along,
  top: [[-121, 20.1], [-89, 20.84], [-60, 21.52], [-32, 22.2], [0, 22.95], [25, 23.42], [40, 23.74], [58, 24.14]] as Along,
};

/** Kinds of columns: those between the tracks and Iowa Street are painted at the foot, the slimmer ones in the west are not */
export type Kind = 'painted' | 'bare';
export interface Column { u: number; o: number; r: number; kind: Kind; /** Whose underside it reaches */ under: 'south' | 'north' | 'ramp'; /** Where it comes out of the ground */ foot: number }
const row = (u: number, street: number, far: [number, 'north' | 'ramp'], near: number, sf: number, sj: number, outer?: number, more: [number, 'north' | 'ramp'][] = []): Column[] => [
  ...[far, ...more].map(([o, under]): Column => ({ u, o, r: 1.2, kind: 'painted', under, foot: street })),
  { u, o: near, r: 1.25, kind: 'painted', under: 'north', foot: street },
  { u, o: sf, r: 1.25, kind: 'painted', under: o2(u, sf), foot: 0 },
  { u, o: sj, r: 1.25, kind: 'painted', under: 'south', foot: 0 },
  ...(outer === undefined ? [] : [{ u, o: outer, r: 1, kind: 'bare', under: 'south', foot: -0.8 } as Column]),
];
const o2 = (u: number, o: number) => (o < at(SLOT, u) ? 'north' : 'south');
/** By the plan from u -60 to 83.4; beyond it, where the plan ends, they go on in the same way as far as the freeway is ours */
export const COLUMNS: Column[] = [
  ...row(-117.4, 2, [-32, 'north'], -21, -7.5, 8.6, undefined, [[-39.8, 'ramp']]),
  ...row(-88.7, 2.5, [-26.5, 'north'], -16.5, -5.6, 9, undefined, [[-33.2, 'ramp']]),
  ...row(-60, 3, [-28.7, 'ramp'], -17.5, -4.1, 8.8, 18.1),
  ...row(-31.2, 3.5, [-26.3, 'ramp'], -17.2, -4.1, 8.5, 19.3),
  ...row(-2.6, 3.8, [-24.5, 'ramp'], -17, -4.2, 8.8, 20.9),
  ...row(26.3, 4, [-23.5, 'ramp'], -15.2, -4.2, 9.5, 19.1),
  ...row(54.9, 4.2, [-24.9, 'north'], -14.3, -4.3, 9.8, 18.4),
  ...row(83.4, 4.2, [-26.3, 'north'], -13.6, -4.4, 9.8, 15.8),
  ...row(112, 4.2, [-24.8, 'north'], -14.2, -4.6, 9.4),
  ...row(141, 4.5, [-25, 'north'], -15.5, -5, 8.6),
  ...row(169.5, 5, [-27, 'north'], -17.5, -6, 7.5),
];

/** Platforms: how high, and how far their edges stay from the middle of the track beside them */
export const TOP = 0.2;
export const EDGE = 1.72;
/** The east one from where to where, up to the wall; the west one up to where its paving ends */
export const NORTH = { from: -57, to: 102, back: -9.4 } as const;
export const SOUTH = { from: -78, to: 89, back: 10.5 } as const;
/** Width of what runs along the edge: concrete, the yellow line, the worn white one */
export const STRIP = 3;

/** The wall between the platform and Iowa Street. It stands a metre nearer to the track than the real one, where the land of the map build may have its own. Its height is that of the street in the game, a little lower than the real one. */
export const WALL = { face: -9.4, from: -57.3, to: 107.5, thick: 0.4, kerb: -18.6, street: 93, fence: 1.8 } as const;
export const STREET: Along = [[-57.3, 3.5], [-50, 3.55], [-40, 3.62], [-20, 3.84], [0, 4], [20, 4.17], [40, 4.37], [60, 4.45], [70, 4.54], [80, 4.46], [94, 4.44], [107.5, 4.44]];
/** Two rows of pipes on it */
export const PIPES = { from: -22, to: 93, h: [1.55, 1.95] } as const;
export const MURAL = { u: [-37, -30.5], h: [0.45, 3.25] } as const;

/** The stairs to Iowa Street, along the wall: from the foot up to a landing, and on to the gate at the top */
export const EAST_STAIR = { o: -8.25, half: 1.06, foot: 62.2, landing: [66, 67.4], head: 71.4, gate: 73.6 } as const;
/** The stairs up the slope: straight up, then turned half to the left, and a level way to the street behind */
export const WEST_STAIR = { half: 1.06, foot: [63, 14.4], landing: [[63, 20], [63, 22]], rest: [[65.5, 24.5], [66.6, 25.6]], head: [69.4, 28.4], end: [74.6, 33.6], h: [TOP, 3.15, 5, 6.55] } as const;
/** A shed of ribbed sheet for the pumps, at the foot of the western stairs */
export const PUMPS = { u: [67.6, 71.8], o: [13.4, 17.4], h: 2.9 } as const;

/** 22nd Street crosses on a bridge of the map, which stays. These are its edges, a little outside, and heights above the sea. */
export const BRIDGE = { from: -14.6, to: 20.9, south: [[-24.1, 95.3], [21, 94.4]] as Along, north: [[-23.9, 106.8], [21.2, 106.1]] as Along, low: 14.27, wall: 16.34, mesh: 18 } as const;

/** The mouth of the tunnel to the north: the face, the middle and half the width of the opening, where its arch begins and ends, and the wall around it */
export const MOUTH = { u: 183.78, o: 2.08, half: 4.78, spring: 3.9, crown: 7.2, wide: 8.3, top: 11.5 } as const;

/** Poles for the wires, one at a time, as since 2024: along the line, where, and which track they hold */
export const POLES = [
  ...[81, 19, -36].map((u) => ({ u, o: -3.8, track: 1 })),
  ...[81, 20, -35, -74].map((u) => ({ u, o: 8.3, track: 2 })),
] as const;
export const POLE = { wide: 0.3, high: 8.4 } as const;

/** What stands on the platforms, by `u` */
export const SHELTERS = [{ u: [32, 36.4], ticket: false }, { u: [37, 41.4], ticket: false }, { u: [45.4, 48.6], ticket: true }] as const;
export const SHELTER = { o: [8.6, 10.3], h: 2.5 } as const;
export const BENCHES = { east: [44, 12, -12, -44], west: [14, 2, -14, -42] } as const;
/** Boards with amber letters, hung from an arm across the platform */
export const AMBER = [{ u: 40, o: -7.4 }, { u: -20, o: -7.4 }, { u: 62, o: 9.3 }, { u: -16, o: 9.3 }] as const;
/** Our own boards with the name, across the platform, where a driver sees them: in reality there are only the small plates */
export const NAMES = [{ u: 88, o: -7.6 }, { u: -45, o: -7.6 }, { u: 74, o: 8.6 }, { u: -64, o: 8.6 }] as const;
export const LAMPS = [70, 42.8, 10, -18, -46, -72] as const;
/** Lamps over Iowa Street, with a curved arm */
export const STREET_LAMPS = [-46, -10, 34, 68] as const;
