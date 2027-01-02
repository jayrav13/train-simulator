import type { Flat } from '../new-brunswick/site';

/**
 * Where things are, in the station's measure, m: `u` along track 1 towards New York from the station's point on the map,
 * `o` to the left of that track (towards Route 27), heights above its rails. Outlines come from OpenStreetMap, which has every
 * roof, stair and waiting room here, and from the public aerial photo of the USDA, with a few metres of lean taken out.
 * Heights and the parts of a roof are read from photographs, or follow from the steps of a stair. [ours] has no source.
 */

/** The station's point on track 1, in route coordinates */
export const ANCHOR = [35707.3, 38931.8];
export type { Flat };

/** Track 4 lies this far to the left of track 1, all along the platforms */
export const FOUR = 12.45;
/** From the middle of a track to the edge of a platform, and to its strip */
export const [EDGE, STRIP] = [1.75, 2.42];
/** Top of the platforms above the rails, as everywhere on the line */
export const TOP = 1.22;
/** From column to column: 20 ft, half a waiting room */
export const BAY = 6.1;

/** A waiting room stands out behind the glass wall, from and to */
export type Room = Flat;
export interface Side {
  from: number; to: number;
  /** From the middle of its own track: the glass wall, the back of the floor, of the roof, and of the waiting rooms */
  glass: number; back: number; rear: number; room: number;
  roof: Flat;
  rooms: Room[];
  /** Where a stair or a bridge begins, and there is no glass */
  doors: Flat[];
  /** Where the roof makes way for a pole of the wires */
  notches: Flat[];
}
/** The platform towards New York, and the one towards Trenton, each seen from its own track */
export const ONE: Side = {
  from: 0, to: 319.4, glass: 5.35, back: 6.25, rear: 6.75, room: 9.7,
  roof: [0.1, 319.4],
  rooms: [[10, 22.2], [54.2, 66.5], [129.7, 142], [172.3, 184.6], [224.3, 236.7], [254.8, 267]],
  doors: [[5.7, 8.3], [81, 83.5], [93.8, 97.4], [112.9, 116.3], [123.6, 127.7], [191.7, 194.4], [212.2, 216]],
  notches: [[73.1, 79.2], [155.2, 161.2], [235.9, 242]],
};
export const TWO: Side = {
  from: -23.3, to: 319.7, glass: 4.45, back: 5, rear: 5.45, room: 8.2,
  roof: [-1.8, 156],
  rooms: [[7, 19], [51.2, 63.2], [97.9, 114.9], [133.3, 145]],
  doors: [],
  notches: [[73.1, 79.2]],
};
/** The hall of the stair and the lift down to the tunnel under the tracks: open in front, no waiting room */
export const HALL = { room: 2, well: [105.4, 112.4] as Flat, lift: [99, 102] as Flat };
/** Behind the open part of the platform towards Trenton the floor is narrower */
export const NARROW = 4.55;

/** Undersides of the roof at its front and back, its depth, and how far from the middle of the track it begins: normally, and beside a pole */
export const ROOF = { front: TOP + 3.42, back: TOP + 3.12, deep: 0.26, out: 2.95, notch: 3.75 };
/** Top of the glass walls, and the heights of the bars in them, above the platform */
export const GLASS = { top: 3.02, bars: [0.07, 1, 2.06, 3.02], feet: 0.48 };

/** Poles of the wires, which stand on the platforms: along, and how far from the middle of the outer tracks; painted yellow up to a height */
export const POLES = [-6.3, 76.1, 158.4, 240.6, 322.4];
export const POLE = { out: 2.72, high: 20.5, half: 0.15, yellow: TOP + 3.25, arms: [20.1, 17.7] };

/** Flat, towards the bus stands: the land at the foot of the bank */
export const FOOT = -6.15;

/** The covered stairs: along, half the width, and how they go down: how far out, and how high. The first is the edge of the platform; the landings lie just above the bank as the game has it */
export const STAIRS: { u: number; half: number; path: Flat[] }[] = [
  { u: 7, half: 1.15, path: [[-6.2, TOP], [-10.1, -0.85], [-11.8, -0.85], [-15.8, -2.75], [-18.4, -2.75], [-23.7, -6.1]] },
  { u: 82.25, half: 1.15, path: [[-6.2, TOP], [-10.2, -0.72], [-12, -0.72], [-15.7, -2.45], [-18.2, -2.45], [-23.2, -5.4]] },
  { u: 193, half: 1.25, path: [[-6.2, TOP], [-10.4, -0.9], [-12, -0.9], [-16, -3.1], [-18, -3.1], [-22.7, -5.5]] },
];
/** The stair beside the clock tower goes down, along the platform, and down again. In the middle it passes below the bridge to the lift, so its roof is lower there */
export const TURN = { down: 114.6, half: 1.5, first: [-6.2, -10.5] as Flat, half1: -1.05, along: [116.4, 119.9] as Flat, middle: -12, half2: -1.45, to: 133, last: [-13.6, -19.3] as Flat, at: 131.35, foot: -5.65 };

/** The long bridge to the west garage: the middle of its ends, half the width, and its floor there */
export const BRIDGE = { from: [95.6, -6.3] as Flat, to: [93.6, -49.8] as Flat, half: 1.75, floor: [TOP, 0.05] as Flat, posts: [-34.6, -46.5] };
/** And the short one to the east garage */
export const LINK = { from: [214.1, -6.3] as Flat, to: [214.2, -24.6] as Flat, half: 1.75, floor: [TOP, 1] as Flat, posts: [-22.6] };
/** The glass bridge to the lift, and the clock tower that it is in: 3.5 by 3.1 m, its brick and the steel cage with the clocks */
export const LIFT = { u: [123.7, 127.7] as Flat, o: [-6.2, -18] as Flat };
export const TOWER = { u: [123.9, 127.2] as Flat, o: [-21, -17.9] as Flat, brick: 3.3, cage: 6.25, face: 0.92 };

/** The station house of 1971, one storey under a deep red band */
export const HOUSE = { u: [98.4, 118.8] as Flat, o: [-32, -13.3] as Flat, band: -2.95, top: -1.85, over: 1.3 };

/** The garages: outlines, foot, number of floors above the ground, and the towers with their stairs in dark glass */
export interface Garage { p: Flat[]; floors: number; foot: number; towers: { u: Flat; o: Flat; glass: 'track' | 'all' | 'none' }[] }
export const FLOOR = 3.12;
/** Top of the wall around the highest floor above it */
export const PARAPET = 1.1;
export const GARAGES: Garage[] = [
  { p: [[61.5, -50], [95.6, -50], [116.6, -51.2], [178, -52.6], [177.8, -124], [57.9, -120]], floors: 6, foot: FOOT,
    towers: [{ u: [77.6, 89.3], o: [-55, -47.6], glass: 'track' }, { u: [171.5, 178.3], o: [-59, -52.2], glass: 'none' }, { u: [57.5, 64], o: [-120.4, -113], glass: 'none' }] },
  { p: [[205, -25.4], [294.6, -23.4], [299.5, -105.5], [295.2, -121], [205.5, -123.6]], floors: 4, foot: FOOT,
    towers: [{ u: [203.2, 211], o: [-37.3, -24.8], glass: 'all' }, { u: [289.5, 296], o: [-30, -22.6], glass: 'none' }] },
];
/** Storeys that join them over the way in: along, across, the first floor and how many */
export const JOINS: { u: Flat; o: Flat; from: number; floors: number }[] = [{ u: [177.6, 205.4], o: [-66.4, -52.5], from: 2, floors: 2 }, { u: [177.6, 205.6], o: [-119.6, -109.6], from: 2, floors: 2 }];

/** The white offices on the far side of Route 27 */
export const OFFICE = { u: [155, 184.3] as Flat, o: [55.5, 85.3] as Flat, foot: 1.2, top: 14.6, band: 11.4, base: 4.3 };

/** Low platforms of planks beyond the south-west ends, for the tracks in the middle: along, and across */
export const LOW = { top: 0.2, one: { u: [-41, -2.9] as Flat, o: [-5, -1.66] as Flat }, two: { u: [-63, -28] as Flat, o: [14.11, 17.1] as Flat } };

/** The ramp from the south-west end of the platform towards Trenton up to the pavement of Route 27, and the way to it near the traffic lights */
export const RAMP = { o: [17.35, 18.95] as Flat, u: [-37, -14] as Flat, street: -0.22, out: 22.2 };
export const LINKWAY = { u: [201.6, 204.4] as Flat, to: 22.1, street: 0.88 };

/** Which buildings of the map these take the place of, by a point inside each. Those of the station lie between the tracks and the street. */
export const REPLACED: Flat[] = [[120, -80], [250, -80], [191, -59], [191, -115], [170, 70]];
/** What lies here is the station's: stairs, bridges, house and tower, each drawn as a building by the map */
export const OWN = { u: [-7, 222] as Flat, o: [-50.2, -4] as Flat };

/** Boulders on the bank between the stair and the bridge */
export const ROCKS = { u: [84.2, 97.6] as Flat, o: [-27.3, -7.4] as Flat };

/** One name board across each platform, a few metres ahead of where a locomotive stops, and one along it: where exactly is [ours]. */
export const NAMES = { across: { one: 313.3, two: -17.2 }, along: { one: 250, two: 30.2 } };
/** Which way an arrow points on a sign */
export type Turn = 'up' | 'left' | 'right';
export type Guide = 'lift' | 'garage' | 'buses' | 'down';
/** Signs that show the way, across the platform: where, what who looks back towards Trenton reads, and who looks on towards New York */
export const SIGNS: Record<'one' | 'two', [u: number, back: [Guide, Turn], on: [Guide, Turn]][]> = {
  one: [[207, ['garage', 'left'], ['garage', 'right']], [149, ['lift', 'up'], ['garage', 'up']], [91, ['garage', 'left'], ['garage', 'right']], [27.5, ['buses', 'up'], ['buses', 'up']]],
  two: [[121, ['down', 'right'], ['down', 'left']], [86, ['down', 'right'], ['down', 'left']]],
};
/** Shelters at the bus stands, and where tickets were sold to those who leave their car: along, across, and the underside of their roofs */
export const SHELTERS: { u: Flat; o: Flat; h: number }[] = [{ u: [-5, -1.6], o: [-26.4, -24.4], h: -3.9 }, { u: [38, 41.4], o: [-26.4, -24.4], h: -3.4 }, { u: [76.6, 80], o: [-26.4, -24.4], h: -3.2 }];
export const TICKETS = { u: [134.2, 141] as Flat, o: [-24.6, -18.4] as Flat, h: -2.9 };
/** Lamps on posts along the open part of the platform towards Trenton */
export const LAMPS = { from: 161, to: 318, every: 12.2 };
/** Supports of the route between these places make way for the poles on the platforms */
export const HELD: Flat = [0, 360];
