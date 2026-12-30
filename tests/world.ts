import { readFileSync } from 'node:fs';
import type { LineFile, RouteFile } from '../src/route-file';
import { readSquare } from '../src/render/world-file';

/** A region as built, with every square of its world. */
export function readRegion(id: string) {
  const at = `public/route/${id}`;
  const file: RouteFile = JSON.parse(readFileSync(`${at}/route.json`, 'utf8'));
  const line: LineFile = JSON.parse(readFileSync(`${at}/line.json`, 'utf8'));
  const squares = file.world.squares.map(([kx, ky]) => readSquare(file, kx, ky, readFileSync(`${at}/world/${kx}_${ky}.bin`)));
  return { file, line, squares };
}
