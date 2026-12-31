import * as THREE from 'three';
import type { Rails } from '../route-file';
import { Builder, toScene, type Stretch } from './geometry';
import type { WorldData } from './load';

/** Tracks beside a terminal end this near to where the main ones do, m */
const BESIDE = 90;

/** Whether the line ends at buffers: its last signal stands behind them. */
export const terminal = ({ signals, length }: { signals: { kind: string; s: number }[]; length: number }) =>
  signals.some((s) => s.kind === 'end' && s.s > length);

/** Buffer stops with a red lamp where the tracks of a terminal end. */
export function buffers({ file, line }: Pick<WorldData, 'file' | 'line'>): Stretch[] {
  const main = Object.values(file.tracks);
  const last = main[0].x.length - 1;
  if (!terminal({ signals: file.directions.north.signals, length: last * file.step })) return [];
  if (line.hall) return []; // the tracks go on, only not for us
  const [x, y] = [main[0].x[last], main[0].y[last]];
  const joined = (t: Rails, i: number) => [...main, ...line.sides].some((o) => o !== t && o.x.some((ox, k) => Math.hypot(ox - t.x[i], o.y[k] - t.y[i]) < 3));
  const ends = [
    ...main.map((t) => ({ t, i: t.x.length - 1, j: t.x.length - 2 })),
    ...line.sides.flatMap((t) => [{ t, i: 0, j: 1 }, { t, i: t.x.length - 1, j: t.x.length - 2 }])
      .filter(({ t, i }) => Math.hypot(t.x[i] - x, t.y[i] - y) < BESIDE && !joined(t, i)),
  ];
  const paint = new THREE.MeshStandardMaterial({ color: 0xb03a2a, roughness: 0.6 });
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.3, 0.2) });
  return [{
    centre: toScene(x, y, main[0].z[last]),
    *make() {
      const [frame, lights] = [new Builder(), new Builder()];
      for (const { t, i, j } of ends) {
        const angle = Math.atan2(t.y[i] - t.y[j], t.x[i] - t.x[j]);
        const at = (ahead: number, left: number) => [t.x[i] + Math.cos(angle) * ahead - Math.sin(angle) * left, t.y[i] + Math.sin(angle) * ahead + Math.cos(angle) * left] as const;
        const z = t.z[i];
        for (const side of [-0.75, 0.75]) {
          frame.post(...at(0.2, side), angle, 0.25, 0.2, z - 0.3, z + 1.25);
          frame.post(...at(1.1, side), angle, 1.8, 0.15, z + 0.35, z + 0.55);
        }
        frame.post(...at(0.1, 0), angle, 0.3, 2.6, z + 0.85, z + 1.3);
        lights.post(...at(0, 0), angle, 0.2, 0.25, z + 1.35, z + 1.6);
      }
      yield frame.mesh(paint);
      yield lights.mesh(lamp, false);
    },
  }];
}
