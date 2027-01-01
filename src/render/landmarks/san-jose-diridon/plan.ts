/**
 * All measures of the station, in metres: `u` north along the platforms from the station's point, `v` to the left
 * of that, away from the depot, `h` above the rails beside. Outlines are from OpenStreetMap, sizes of depot and
 * water tank from the surveys of 1992 and 2001; what is marked (ours) is not known. See #152.
 */
export type Span = [from: number, to: number];

/** Surface of a platform above the rails, and its edge from the middle of a track */
export const TOP = 0.2;
export const EDGE = 1.65;

/** From the depot outwards: which tracks run along it, how far it reaches */
export const PLATFORMS: { u: Span; tracks: [right: number, left: number] }[] = [
  { u: [-144, 205], tracks: [0, 1] },
  { u: [-130, 93.8], tracks: [2, 3] },
  { u: [-272.5, 92.8], tracks: [4, 5] },
  { u: [-300, 82.4], tracks: [6, 7] },
  { u: [-300, 82.4], tracks: [8, 9] },
];

/** The side of the first platform away from the track: along the depot, and bent with the track beyond it */
export const BACK: [u: number, v: number][] = [
  [-144, 28.8], [-138.6, 26.7], [-106, 24.1], [-105.9, 18], [-94.3, 18.28], [53.7, 18.28], [53.8, 20.9], [84.4, 20.2], [114.3, 24.4], [129.8, 26.7], [196.4, 37.3], [205, 42.4],
];

/** Roofs: high at both edges and low in the middle, or sloping down to the depot. `every`: from column to column (ours) */
export const ROOFS: { platform: number; u: Span; every: number; /** edges, if not as wide as the tracks allow */ v?: Span; lean?: true }[] = [
  { platform: 1, u: [-97.1, 52.5], every: 6.1, v: [36.9, 42.85] },
  { platform: 2, u: [-97.2, 52.6], every: 6.1, v: [50, 56.6] },
  { platform: 3, u: [-79, -20.3], every: 7.3, v: [67.7, 73.3] },
  { platform: 3, u: [-17.8, 41], every: 7.3, v: [66.9, 72.5] },
  { platform: 4, u: [-70.5, -21.2], every: 7.3, v: [81.7, 87.2] },
  { platform: 4, u: [-18, 40.8], every: 7.3, v: [81.6, 87.2] },
  { platform: 0, u: [-96.2, -83.4], every: 6.1, v: [21.5, 27.2], lean: true },
  { platform: 0, u: [-70.9, -10], every: 6.1, v: [21.5, 27.2], lean: true },
  { platform: 0, u: [2.4, 51.3], every: 6.1, v: [21.5, 27.2], lean: true },
];
/** Free from the middle of a track to a roof's edge; its underside there and in the valley; half a column's width */
export const ROOF = { clear: 1.78, edge: 4.66, valley: 4.1, column: 0.11 };

/** Ways down to the subway, in the middle of each platform: open at the far ends, deepest at the middle */
export const WAYS: { platform: number; north: number; south: number; steps: boolean }[] = [
  { platform: 1, north: -2.5, south: -37, steps: false },
  { platform: 2, north: -2.8, south: -29.1, steps: true },
  { platform: 3, north: -3.2, south: -29.3, steps: true },
  { platform: 4, north: -3.3, south: -29.5, steps: true },
];
/** The opening's half width with its walls, their thickness and height, where they end above the subway, and how deep the floor can be before the land (ours) */
export const WAY = { half: 1.38, wall: 0.16, high: 1.14, deep: [-21.4, -18] as Span, floor: -0.58 };

/** Single poles of the wires: where, and the tracks each holds. Between tracks they stand in the middle; `out`: beside the track, so far to the left. */
export const POLES: { u: number; tracks: number[]; out?: number; end?: true }[] = [
  ...[-89.1, -9.2].flatMap((u) => [{ u, tracks: [1, 2] }, { u, tracks: [3, 4] }, { u, tracks: [5, 6] }, { u, tracks: [7, 8] }, { u, tracks: [9], out: 2.5 }]),
  ...[{ tracks: [1, 2] }, { tracks: [3, 4] }, { tracks: [5, 6] }, { tracks: [7, 8] }, { tracks: [9], out: 2.5 }].map((p) => ({ u: -168.8, ...p })),
  ...[{ tracks: [1], out: -2.6 }, { tracks: [2, 3] }, { tracks: [4, 5] }, { tracks: [6, 7] }, { tracks: [8, 9] }].map((p) => ({ u: 70.8, ...p })),
  // Where the wires of the side tracks end (ours).
  { u: 110, tracks: [1], out: -2.4, end: true }, { u: 110, tracks: [4], out: 2.8, end: true }, { u: 110, tracks: [6, 7], end: true }, { u: 110, tracks: [8, 9], end: true },
  { u: -243, tracks: [1], out: -2.4, end: true }, { u: -243, tracks: [4, 5], end: true }, { u: -243, tracks: [6, 7], end: true }, { u: -243, tracks: [8, 9], end: true },
];
export const POLE = { half: 0.115, high: 8.9 };
/** Supports of the route between these are the station's */
export const HELD: Span = [-200, 90];

/** The depot of 1935, level, above the rails at its middle. Heights from the survey and the map, the annex and the low building (ours) */
export const DEPOT = {
  foot: -1.7,
  hall: { u: [-11.3, 14.7] as Span, v: [-5.9, 6.6] as Span, eaves: 10.3 },
  wings: [{ u: [14.7, 25.7] as Span, v: [-5.3, 6.4] as Span }, { u: [-22.3, -11.3] as Span, v: [-5.3, 5.3] as Span }], wing: 7.1,
  annex: { u: [-94.3, -21.9] as Span, v: [5.1, 18.2] as Span, eaves: 4.9 },
  concourse: { u: [-21.9, 19.9] as Span, v: [5.5, 18.1] as Span, top: 4.5 },
};

/** Two old huts of wood by the yard, yellow, by the map and a photograph of 2018 */
export const HUTS: { u: Span; v: Span; eaves: number; ridge: number }[] = [{ u: [-131.3, -113], v: [10.4, 16.3], eaves: 2.7, ridge: 4.45 }, { u: [-125, -120.7], v: [18.7, 21.6], eaves: 2.3, ridge: 3.1 }];

/** The water tank of the railroad's engines: its place is worked out from a plan of 2000, its sizes measured in 2001 */
export const TANK = { u: -371, v: 101, legs: 8.55, high: 5.95, radius: 3.66, inner: 1.22, outer: 3.05, /** The land there above the rails of the nearest track, as built today */ ground: 0.35 };

/** Lamps with two arms on the newer platforms, and with one on the first (ours) */
export const LAMPS: { platform: number; u: number[] }[] = [
  { platform: 0, u: [64, 90, 116, 142, 168, 194, -118] },
  { platform: 2, u: [-250, -222, -194, -140, -112] },
  { platform: 3, u: [-280, -250, -220, -190, -140, -110, 54] },
  { platform: 4, u: [-280, -250, -220, -190, -140, -110, 54] },
];
export const LAMP = { high: 5.4 };

/** Boards with the name: below the roofs, and on posts where the trains stop (places ours) */
export const NAMES = { hung: [{ platform: 1, u: 46 }, { platform: 1, u: -91 }, { platform: 2, u: 46 }], posts: [{ platform: 1, u: 90.5 }, { platform: 1, u: -125.5 }, { platform: 2, u: 89.5 }, { platform: 3, u: 79 }, { platform: 4, u: 79 }] };
/** Boards with amber letters, below the roofs */
export const AMBER = [{ platform: 1, u: 28 }, { platform: 1, u: -58 }, { platform: 2, u: 28 }, { platform: 2, u: -58 }];
export const SHELTERS = [{ platform: 3, u: 66 }, { platform: 4, u: 66 }];
