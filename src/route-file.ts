/** Shape of the files written by tools/route/build.py. */
import { Route, type RouteData, type SignalSite, type Station } from './sim/route';

export interface TrackFile {
  x: number[]; y: number[]; z: number[];
  grade: number[]; curvature: number[];
  speedLimits: { s: number; mph: number }[];
}
export interface RouteFile {
  name: string;
  attribution: string;
  step: number;
  playerTrack: string;
  tracks: Record<string, TrackFile>;
  stations: Station[];
  mileposts: { mile: number; s: number }[];
  signals: SignalSite[];
  terrain: {
    chunk: number;
    keys: [number, number][];
    /** Grid spacing of each chunk, m */
    cells: number[];
    /** Area covered by the coarse aerial photo */
    photo: { x0: number; y0: number; x1: number; y1: number };
    far: { x0: number; y0: number; cell: number; nx: number; ny: number };
  };
}
export interface SceneryFile {
  buildings: Building[];
  platforms: Platform[];
  decks: Deck[];
  /** Abutments and piers: x, y, angle of the thin side, thickness, width, bottom, top */
  blocks: [number, number, number, number, number, number, number][];
  /** Overhead line supports: chainage, x, y, direction x and y, rail height, then offsets to the left of
   *  the player track: right pole, left pole, and each track */
  supports: number[][];
  /** Stretches of the player track with something overhead */
  under: [number, number][];
  /** Ground points along each fence */
  fences: [number, number, number][][];
  /** Chunk x, chunk y and number of trees, in the order of trees.bin */
  trees: [number, number, number][];
}
/** Prism from height z to top */
export interface Building {
  p: [number, number][];
  z: number;
  top: number;
  kind: 'house' | 'commercial' | 'industrial' | 'shed';
  /** Pitched roof: centre x and y, ridge direction x and y, length, width */
  ridge?: [number, number, number, number, number, number];
}
export interface Platform {
  p: [number, number][];
  z: number;
  name: string;
  /** Centre line every 4 m: x, y, width, and 1 if the nearest track is on the left */
  axis: [number, number, number, number][];
  /** Outlines of the warning strips */
  strip: [number, number][][];
}
export interface Deck {
  kind: 'road' | 'foot' | 'ramp' | 'rail';
  depth: number;
  /** Left x, y, right x, y, top height */
  sections: [number, number, number, number, number][];
  lanes?: number;
  oneway?: boolean;
  /** Whether a rail bridge has a girder on its left and right */
  walls?: [number, number];
}

export function playerRoute(f: RouteFile): Route {
  const t = f.tracks[f.playerTrack];
  const data: RouteData = {
    name: f.name, attribution: f.attribution, step: f.step,
    ...t, stations: f.stations, mileposts: f.mileposts, signals: f.signals,
  };
  return new Route(data);
}
