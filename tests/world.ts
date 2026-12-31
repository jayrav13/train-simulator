import { readFileSync } from 'node:fs';
import type { LineFile, RouteFile } from '../src/route-file';
import { readSquare } from '../src/render/world-file';

/** A region as built, with every square of its world. */
export function readRegion(id: string) {
  const at = `public/route/${id}`;
  const file: RouteFile = JSON.parse(readFileSync(`${at}/route.json`, 'utf8'));
  const line: LineFile = JSON.parse(readFileSync(`${at}/line.json`, 'utf8'));
  const squares = file.world.squares.map(([kx, ky]) => readSquare(file, kx, ky, readFileSync(`${at}/world/${kx}_${ky}.bin`)));
  const main = file.tracks[file.main];
  // Up to New York Penn each track has its own tunnel, 12 m from the other, and the station is wide.
  const near = (s: number) => (!line.hall ? 8 : s > line.hall[0] ? 130 : 18);
  const hidden = line.tunnels.flatMap(([a, b]) => main.x.flatMap((x, i): [number, number, number][] => (i * file.step > a - 4 && i * file.step < b + 4 ? [[x, main.y[i], near(i * file.step)]] : [])));
  /** Whether a point of a track is in a tunnel, below whatever stands on the land there */
  const buried = (x: number, y: number) => hidden.some(([u, v, r]) => Math.abs(u - x) < r && Math.abs(v - y) < r);
  return { file, line, squares, buried };
}
