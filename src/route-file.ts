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
  /** Prisms from height z to top */
  buildings: { p: [number, number][]; z: number; top: number }[];
  platforms: { p: [number, number][]; z: number }[];
}

export function playerRoute(f: RouteFile): Route {
  const t = f.tracks[f.playerTrack];
  const data: RouteData = {
    name: f.name, attribution: f.attribution, step: f.step,
    ...t, stations: f.stations, mileposts: f.mileposts, signals: f.signals,
  };
  return new Route(data);
}
