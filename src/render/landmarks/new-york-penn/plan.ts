/**
 * New York Penn Station at track level, described by hand, as it was in 2026. Places are in the station's own
 * coordinates (see site.ts). Platform outlines are those of OpenStreetMap; walls follow the width of the
 * excavation of 1910; stairs, lifts and rooms are read off Amtrak's plan of the platform level, which gives
 * their places but not their kind, size or direction. Heights, the grid of columns and all colours are ours.
 */

/** Heights above the rails, m */
export const H = {
  /** The ground between the tracks, as in the tunnels */
  floor: -0.72,
  platform: 1.22,
  /** Below the platforms: the old concourse floor, and the lowest of the beams that carry it */
  slab: 5.3,
  beam: 4.85,
  /** Over our own two tracks the beams leave room for the wires, which hang at the height of the train's raised pantograph */
  slot: 6.9,
  /** West of Ninth Avenue, below the decks of the buildings and the post office's yard */
  deck: 7.4,
  girder: 6.85,
  /** The lamps along the platform edges */
  tube: 4.25,
};

/** Along the station: where the two tunnels open into the fan of tracks (Tenth Avenue), where the low ceiling begins (Ninth), and the wall at the east end */
export const FAN = -822;
export const LOW = -510;
export const EAST = 114;
/** From the middle of our tracks to the sides of the slot for their wires, and of the tunnel before the fan, m */
export const SLOT = 2.2;
export const BOX = 2.9;

/** The walls of the wide room, clockwise from the south-west corner of the fan. Between Tenth and Ninth Avenues it is 65 m wide, from there 155 m. */
export const WALLS: [u: number, v: number][] = [
  [FAN, -11.6], [-760, -25], [-584, -25], [-584, -68.8], [35, -68.8], [35, -20], [EAST, 2.8], [EAST, 86.6], [-527, 86.6], [-527, 40.8], [FAN, 40.8],
];
/** The tunnels to Long Island leave through the east wall: from and to, north */
export const PORTALS: [number, number][] = [[3.4, 20.4], [60.4, 86.2]];

export type Railroad = 'amtrak' | 'njt' | 'lirr';

export interface Platform {
  name: string;
  /** Tracks on its south and north side */
  tracks: [string, string];
  /** Who it belongs to in the eyes of a passenger: floor, lamps and signs differ */
  owner: Railroad;
  outline: [u: number, v: number][];
}

/** From south (31st Street) to north (33rd Street). Platforms 3 to 8 were renewed in 2020: grey floor, new lamps and signs. */
export const PLATFORMS: Platform[] = [
  { name: '1', tracks: ['1', '2'], owner: 'njt', outline: [[-223.1, -57.7], [14.6, -57.9], [14.5, -63.9], [-183.3, -64.0], [-194.6, -63.6], [-223.1, -60.2]] },
  { name: '2', tracks: ['3', '4'], owner: 'njt', outline: [[-223.4, -44.4], [9.7, -44.5], [14.7, -44.8], [14.8, -50.0], [-199.9, -50.3], [-206.6, -49.9], [-223.4, -47.2]] },
  { name: '3', tracks: ['5', '6'], owner: 'amtrak', outline: [[-317.2, -33.0], [-317.0, -29.4], [-60.8, -29.3], [-45.0, -29.3], [-44.8, -33.1], [-73.3, -35.4], [-239.2, -35.6], [-299.1, -35.5], [-301.8, -35.3]] },
  { name: '4', tracks: ['7', '8'], owner: 'amtrak', outline: [[-376.4, -19.1], [-376.3, -16.1], [-105.2, -15.8], [-33.8, -15.8], [-23.7, -15.7], [-23.4, -19.4], [-49.9, -21.7], [-348.5, -22.3]] },
  { name: '5', tracks: ['9', '10'], owner: 'amtrak', outline: [[-462.9, 0.7], [-414.8, -1.1], [-403.9, -1.9], [-383.9, -1.9], [-360.0, -2.2], [-325.0, -2.3], [-250.0, -2.0], [1.2, -2.1], [1.5, -5.4], [-4.5, -6.3], [-14.6, -7.2], [-19.2, -7.6], [-29.1, -8.0], [-397.3, -7.7], [-419.9, -5.9], [-452.6, -1.1]] },
  { name: '6', tracks: ['11', '12'], owner: 'amtrak', outline: [[-448.3, 8.3], [-448.2, 9.1], [-417.1, 10.7], [-370.2, 11.2], [12.5, 11.0], [12.5, 5.9], [-375.7, 5.7], [-410.6, 6.4], [-435.6, 7.8]] },
  { name: '7', tracks: ['13', '14'], owner: 'amtrak', outline: [[-463.8, 16.8], [-463.8, 17.4], [-436.1, 21.1], [-426.9, 22.5], [-414.3, 23.9], [-399.4, 24.8], [-374.5, 25.2], [-48.9, 25.1], [-24.0, 25.0], [-13.2, 24.7], [1.3, 22.9], [1.4, 19.4], [-61.0, 19.7], [-90.0, 19.3], [-128.6, 19.8], [-230.7, 19.4], [-398.1, 19.3], [-416.5, 18.9], [-446.4, 16.9], [-456.4, 16.7]] },
  { name: '8', tracks: ['15', '16'], owner: 'amtrak', outline: [[-376.8, 33.3], [-376.5, 35.9], [-358.0, 38.0], [-349.7, 38.7], [-340.3, 38.8], [-39.4, 38.6], [-16.4, 34.1], [-16.3, 33.3], [-46.1, 33.5], [-221.3, 33.2]] },
  { name: '9', tracks: ['17', '18'], owner: 'lirr', outline: [[-307.6, 50.3], [-299.8, 51.3], [-289.8, 52.1], [-274.9, 53.0], [-34.3, 52.8], [-11.8, 53.0], [25.3, 57.1], [25.7, 55.2], [20.2, 54.1], [-20.6, 47.8], [-32.5, 47.2], [-279.6, 47.4], [-307.6, 48.9]] },
  { name: '10', tracks: ['18', '19'], owner: 'lirr', outline: [[-289.3, 57.7], [-243.5, 66.5], [-67.3, 67.7], [46.3, 67.7], [45.8, 65.3], [45.2, 65.2], [-19.1, 56.6], [-24.3, 56.4], [-289.2, 56.3]] },
  { name: '11', tracks: ['20', '21'], owner: 'lirr', outline: [[-228.3, 77.2], [-227.9, 81.3], [-217.6, 81.6], [69.8, 81.7], [69.8, 80.1], [38.7, 76.7], [-203.7, 76.4]] },
];

/** The Mail Platform below the post office, closed to passengers and dark */
export const MAIL: [u: number, v: number][] = [[-518.9, -23.4], [-512.3, -23.3], [-489.6, -24.4], [-377.6, -36.2], [-346.8, -43.1], [-320.8, -46.2], [-320.9, -55.3], [-337.2, -53.9], [-440.4, -37.3], [-518.8, -24.4]];

/** Eighth Avenue, from which Amtrak's plan is measured */
const EIGHTH = -235;

export type Way = 'stairs' | 'escalator';
export interface Fixture {
  /** Its middle along the platform */
  u: number;
  kind: Way | 'lift' | 'room';
  /** Stairs and escalators: 1 if they rise towards the east. Rooms: their length, m */
  to: number;
}

/**
 * What stands on each platform, in metres east of Eighth Avenue as on the plan: stairs and escalators with the way they rise
 * (`>` east, `<` west; `e` an escalator), lifts, and closed rooms with their length. Kind and direction are ours: pairs lead
 * to the concourses that cross above them.
 */
const ON: Record<string, { ways: string; lifts: number[]; rooms: [at: number, long: number][] }> = {
  1: { ways: '51> 81<e 132> 183> 210<', lifts: [69, 168], rooms: [[27, 9], [228, 8]] },
  2: { ways: '51> 80<e 90> 132> 183> 210<', lifts: [69, 168], rooms: [[24, 6], [228, 8]] },
  3: { ways: '-70< -36> 39>e 51< 80<e 90> 170>', lifts: [-57, 69, 150], rooms: [[24, 6]] },
  4: { ways: '-102>e -84< -36> 39>e 51< 80<e 90> 183>', lifts: [-57, 69, 168], rooms: [[-116, 6], [24, 6]] },
  5: { ways: '-102>e -84< -36> 39>e 51< 79.5<e 88.5> 183>', lifts: [-57, 70, 168], rooms: [[-116, 6], [24, 6], [118, 3]] },
  6: { ways: '-102>e -84< -36> 39>e 51< 79.5<e 88.5> 137> 192>e 210<', lifts: [-57, 69, 153], rooms: [[-116, 6], [24, 6], [64, 4]] },
  7: { ways: '-102>e -84< -36> 39>e 51< 80<e 90> 137> 180>', lifts: [-57, 123], rooms: [[-116, 6], [24, 6], [151, 5], [168, 5]] },
  8: { ways: '-102>e -84< -36> 39>e 51< 80<e 90> 137> 180>', lifts: [-57, 123], rooms: [[-116, 6], [24, 6]] },
  9: { ways: '-36> 39>e 51< 81< 137> 180>', lifts: [-57, 123], rooms: [[97, 6]] },
  10: { ways: '-36> 51<e 81< 137>e 180> 213< 240<', lifts: [123], rooms: [[2, 20], [26, 20], [193, 24]] },
  11: { ways: '-33> 48> 96< 137> 165< 186> 252<', lifts: [120], rooms: [[276, 8]] },
};

export const fixtures = (platform: string): Fixture[] => {
  const { ways, lifts, rooms } = ON[platform];
  return [
    ...ways.split(' ').map((w): Fixture => {
      const [, at, way, e] = /^(-?[\d.]+)([<>])(e?)$/.exec(w)!;
      return { u: EIGHTH + Number(at), kind: e ? 'escalator' : 'stairs', to: way === '>' ? 1 : -1 };
    }),
    ...lifts.map((at): Fixture => ({ u: EIGHTH + at, kind: 'lift', to: 0 })),
    ...rooms.map(([at, long]): Fixture => ({ u: EIGHTH + at, kind: 'room', to: long })),
  ].sort((a, b) => a.u - b.u);
};

/** Sizes of what stands on a platform: along it and across, m */
export const SIZE: Record<Fixture['kind'], [number, number]> = { stairs: [8.2, 1.7], escalator: [8.2, 1.5], lift: [2.4, 2.1], room: [6, 2.4] };

/** Columns stand in rows across the station this far apart: 25 ft, the bay of 1910 */
export const BAY = 7.62;
