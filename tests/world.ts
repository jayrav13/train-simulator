import { readFileSync } from 'node:fs';
import type { LineFile, RouteFile } from '../src/route-file';
import { readSquare } from '../src/render/world-file';

/** A region as built, with every square of its world. */
export function readRegion(id: string) {
  const at = `public/route/${id}`;
  const file: RouteFile = JSON.parse(readFileSync(`${at}/route.json`, 'utf8'));
  const line: LineFile = JSON.parse(readFileSync(`${at}/line.json`, 'utf8'));
  const squares = file.world.squares.map(([kx, ky]) => readSquare(file, kx, ky, readFileSync(`${at}/world/${kx}_${ky}.bin`)));
  const main = file.tracks[file.directions.north.track];
  const hidden = line.tunnels.flatMap(([a, b]) => main.x.flatMap((x, i): [number, number][] => (i * file.step > a - 4 && i * file.step < b + 4 ? [[x, main.y[i]]] : [])));
  /** Whether a point of a track is in a tunnel, below whatever stands on the land there */
  const buried = (x: number, y: number) => hidden.some(([u, v]) => Math.abs(u - x) < 8 && Math.abs(v - y) < 8);
  return { file, line, squares, buried };
}
