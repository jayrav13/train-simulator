/**
 * Where things are at San Francisco (#237), in the station's own measure (see site.ts): `u` metres along the
 * platforms, 0 at the row of buffers and growing towards 4th Street; `v` metres across, growing towards Townsend
 * Street, which is on the left of a train that arrives; heights above the rails. Lengths are from OpenStreetMap,
 * heights are read from photographs. Tracks are never written down here: the route has them.
 */

/** From a track's middle to the edge of a platform, m */
export const EDGE = 1.63;
/** Top of the platforms and of every floor, 8 inches */
export const TOP = 0.2;
/** The foot of walls, below any ground around */
export const FOOT = -1.8;

/** The six platforms begin here, and end at the paving before the doors. Each lies between two tracks, 1 and 2 to 11 and 12. */
export const PLATFORM = { from: -176.4, ramp: 2.5, strip: 0.95 };

/** Buffers stand beyond the end of their rails, and the paving begins behind them */
export const HEAD = { buffer: 1.7, paving: 1.8, drain: 3.6 };

/** Roofs over the platforms: a short one on five, a long one on the first. Hipped, of ribbed sheet on a row of round columns. */
export const ROOF = {
  from: [-92.4, -31.6, -31.6, -31.6, -31.6, -31.6],
  half: 1.65, eaves: 3.5, ridge: 4.1, bay: 6.1, column: 0.135, band: 0.2,
};

/** The station. Its front of glass towards the platforms, the part behind it, and the old part of 1975 on the Townsend half. */
export const HOUSE = {
  front: 5.4, back: 14.2, v: [-34.2, 37.1] as [number, number],
  /** The wall of glass, the beam over it, and the roof of sheet that falls towards the platforms */
  glass: 4.0, beam: 4.4, roof: [4.45, 4.85] as [number, number], over: 0.9,
  old: { u: [14.2, 37.2] as [number, number], v: [-5.5, 37.1] as [number, number], wall: 4.9, top: 5.7, out: 2.5 },
  bays: 12,
};

/** The name on the edge of the roof over the glass: its middle, how far it stands clear of the roof, and the height and depth of its letters */
export const NAME = { v: 1.45, clear: 0.2, high: 1.15, deep: 0.1, tint: 0xb3332b };

/** Poles for the wires stand in the middle of the platforms, joined by a beam: at each support of the route under the station's part of the line, and here */
export const WIRES = { own: [-48], from: -140, pole: 9, beam: 7.8, end: 2.9, high: 8.2 };

/** Lamps on the open part of the platforms */
export const LAMPS = { every: 25, first: -168, high: 7.5 };

/** The block of flats across 4th Street, as boxes: along, across, and up to */
export const BLOCK: { u: [number, number]; v: [number, number]; top: number; kind: 'white' | 'glass' | 'beige' }[] = [
  { u: [64, 86], v: [-14, 45.4], top: 28, kind: 'white' },
  { u: [64, 100], v: [-36, -14], top: 36, kind: 'glass' },
  { u: [100, 176.6], v: [-36, -14], top: 28, kind: 'white' },
  { u: [86, 112], v: [25, 45.4], top: 28, kind: 'white' },
  { u: [112, 176.6], v: [13, 45.4], top: 52, kind: 'beige' },
  { u: [150, 176.6], v: [-14, 13], top: 28, kind: 'white' },
];
/** What the map has there, which the block takes the place of: a place inside it */
export const BLOCK_AT: [number, number] = [120, 5];

/** The yard tower beside the throat and the long office at its foot */
export const TOWER = { u: [-295.2, -288.6] as [number, number], v: [16.9, 23.5] as [number, number], shaft: 6.0, sill: 6.9, glass: 8.2, roof: 8.7, out: 0.9 };
export const OFFICE = { u: [-295.2, -260.6] as [number, number], v: [25.6, 45.9] as [number, number], top: 4.2 };

/**
 * The tram stop in the middle of King Street, by the map: its platform and its three shelters. The platform is a high one, about 0.9 m above
 * the street, which lies about 1 m below the rails at the buffers; a little more here, as the survey saw trams and shelters as ground.
 */
export const TRAM = { u: [-85, 11.9] as [number, number], v: [-61.3, -56.9] as [number, number], top: 0.1, shelters: [[-71.9, -61.1], [-49.5, -39.1], [-33.1, -0.1]] as [number, number][], roof: 2.9 };

/** Places inside what the map has and the station makes itself */
export const REPLACED: [number, number][] = [[20, 10], [25, 42.5], [30, -34], BLOCK_AT, [-292, 20], [-278, 35], ...TRAM.shelters.map(([a, b]): [number, number] => [(a + b) / 2, -59.1])];
