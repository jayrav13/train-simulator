import type { Flat } from './site';

/**
 * Where things are, in the station's measure (site.ts), m. The outlines come from OpenStreetMap and the site plan of
 * 1979 in the National Register nomination; heights are read from photographs, or follow the land of the simulator.
 * What is [estimated] has no source.
 */

/** From the middle of a track to the edge of a platform, and to anything that stands on one */
export const [EDGE, CLEAR] = [1.75, 1.9];
/** Top of the platforms above the rails, as everywhere on the line */
export const TOP = 1.22;
/** From one pier of a platform to the next, and from post to post: 16 ft in 1979 */
export const BAY = 4.9;
/** Track 4, on the other side, lies this far to the left of track 1 */
export const FOUR = 11;

/** The platform towards New York, by the house: from, to, back. */
export const ONE = { from: -113, to: 95, back: -6.9 };
/** The platform towards Trenton, on top of the stone wall */
export const TWO = { from: -103, to: 113, back: 17.45 };

/** The roofs cover the middle of each platform; both ends, where a locomotive stops, are open to the sky. Their ends are [estimated]. */
export const ROOF = {
  one: { from: -101, to: -101 + BAY * 28 },
  two: { from: -71, to: -71 + BAY * 15 },
  /** Underside at the front, how deep the band along it is, and how much lower the back is */
  low: TOP + 3.2, deep: 0.42, fall: 0.3,
  /** From the middle of the track to the front of the roof, and to the posts */
  front: 2.15, posts: 4.15,
};

/** The house of 1903: 24.4 m by 10.7 m (80 by 35 ft), its middle along the line, the walls to the tracks and to the street */
export const HOUSE = {
  middle: -87, half: 12.2, track: -9.2, street: -19.9,
  /** The street, the top of the walls, the edge of the roof and its ridge */
  foot: -8.6, walls: 5.1, eaves: 5.95, ridge: 10.2, over: 0.8,
  /** The porch: how far it stands out, and its roof at the wall and at its edge */
  porch: 3.2, porchHigh: -2.7, porchLow: -3.8, street0: -7.75,
};
/** The small house of a lift at its south-west corner */
export const ANNEX = { u: [-108.6, -103.4] as Flat, o: [-13.9, -8.7] as Flat, walls: 4.9, ridge: 7.1 };
/** And the one behind the platform towards Trenton */
export const LIFT = { u: [-63, -57.4] as Flat, o: [17.7, 21.1] as Flat, walls: 5, ridge: 7.3 };

/** The wall below the platform towards Trenton: a little outside the one that the land of the simulator ends at */
export const WALL: Flat[] = [[-98, 21.75], [-85, 21.9], [-66, 21.8], [-51, 21.1], [-37, 20.4], [-17, 19.5], [0, 18.75], [16, 18.2], [50, 18], [62, 18.4], [80, 18.4], [98, 18.4]];
export const WALL_FOOT = -6.2;

/** Easton Avenue goes below the south-west end of the platforms in a tunnel of stone, its middle and half the width of the opening */
export const EASTON = { middle: -116.5, half: 8, from: -129, to: -104.5, north: 18.5, south: -6.95, spring: -5, crown: -1.75, foot: -8 };

/** The car park beside the platform, as tall as the line, and the white office block that stands on it */
export const PARK: Flat[] = [[84, -8.1], [84, -23], [29, -89], [25, -85], [19, -86], [20, -93], [7, -94], [6, -87], [0, -88], [-3, -92], [-47, -55], [-44, -52], [-46, -50], [-47, -41], [-45, -39], [-48, -36], [-36, -22], [-36, -8.1]];
export const PARK_TOP = 0.6;
export const OFFICE = { u: 43, o: -41, along: [0.64, 0.768] as Flat, storey: 3.9, /** storeys, half the length and half the depth of each step */ steps: [[2, 23, 18], [2, 21.4, 16.8], [2, 19.4, 15.4], [2, 17, 14], [1, 14.2, 12.4], [1, 9, 7]] };

/** The church: the middle of its front, the way its nave runs from there towards the tracks, and its measures */
export const CHURCH = { u: -2, o: 75, along: [-0.516, -0.856] as Flat, foot: -4.4, half: 8.8, long: 40, eaves: 7.4, ridge: 15.4, tower: 24.5 };

/** Other buildings that differ from the map in the simulator, which gives most of them 10 m: outline, foot, and the tops of their parts */
export type Look3 = 'pink' | 'glass' | 'works' | 'park';
export const TOWN: { p: Flat[]; h: [number, number]; look: Look3; bay: number; storey: number; tint: number }[] = [
  // The student flats over a car park, 12 storeys (OpenStreetMap has no number; counted on a photograph).
  { p: [[-126, 34.5], [-144, 35.5], [-141, 121], [-122, 129]], h: [6, 37], look: 'pink', bay: 4, storey: 3.1, tint: 0xffffff },
  { p: [[-191, 139], [-198, 62], [-191, 54], [-162, 53], [-163, 35], [-125.7, 34], [-121.7, 130], [-146, 137]], h: [-7, 6], look: 'park', bay: 6.4, storey: 3.25, tint: 0xa06a62 },
  { p: [[-191, 118], [-191, 104], [-141, 98], [-141, 112]], h: [6, 37], look: 'pink', bay: 4, storey: 3.1, tint: 0xffffff },
  // The tower beside the foot bridge: a car park towards the tracks, brick behind it, and 23 storeys on top.
  { p: [[-105, 35], [-75, 34], [-68, 45], [-68, 59], [-104, 61]], h: [-6.5, 22.5], look: 'park', bay: 6.4, storey: 3.2, tint: 0xd8d6d0 },
  { p: [[-104, 61], [-68, 59], [-57, 68], [-41, 99], [-96, 129], [-101, 127]], h: [-6.5, 24.5], look: 'works', bay: 5, storey: 4.4, tint: 0xa8604e },
  { p: [[-99, 64], [-77, 63], [-76, 108], [-97, 112]], h: [24.5, 67.9], look: 'pink', bay: 4, storey: 3.1, tint: 0xd8a088 },
  // The new laboratories on the corner of French Street, 13 storeys, opened in 2026.
  { p: [[-195, -22], [-152, -37], [-151, -47], [-203, -107], [-241, -75]], h: [-9, 8], look: 'works', bay: 5, storey: 5.6, tint: 0xd2cec4 },
  { p: [[-192, -25], [-155, -38], [-154, -46], [-203, -102], [-236, -75]], h: [8, 56], look: 'glass', bay: 6, storey: 4.4, tint: 0xffffff },
  { p: [[-196, -40], [-170, -50], [-203, -88], [-222, -73]], h: [56, 61], look: 'glass', bay: 6, storey: 5, tint: 0xa8b2ba },
  // The orange brick offices on Albany Street, 7 storeys.
  { p: [[-19, -157], [-10, -146], [-6, -140], [-7, -128], [-71, -75], [-76, -76], [-89, -90], [-48, -124]], h: [-10, 17.3], look: 'works', bay: 5, storey: 3.9, tint: 0xc07a58 },
];
/** Which buildings of the map these take the place of, by a point inside each, and those of the station itself */
export const REPLACED: Flat[] = [[-87, -14], [-81, 19], [43, -41], [-12, 58], [-85, 80], [-135, 60], [-190, -60], [-46, -115]];

/** Where a thing in one of the skewed buildings is */
export const skew = ({ u, o, along: [a, b] }: { u: number; o: number; along: Flat }) => (x: number, y: number): Flat => [u + a * x - b * y, o + b * x + a * y];
