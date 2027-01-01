import * as THREE from 'three';
import type { Rails } from '../route-file';
import { Builder, toScene, type Stretch } from './geometry';
import type { WorldData } from './load';
import { BEYOND } from './tunnels';

/** Tracks beside a terminal end this near to where the main ones do, m */
const BESIDE = 90;
/** Those in a hall are made in groups along this much of the line, m */
const TOGETHER = 300;

/** Whether the line ends at buffers: its last signal stands behind them. */
export const terminal = ({ signals, length }: { signals: { kind: string; s: number }[]; length: number }) =>
  signals.some((s) => s.kind === 'end' && s.s > length);

type Ends = { t: Rails; i: number; j: number }[];

/** The ends of side tracks from which no other track goes on: the end itself and the point before it. Two that meet there, as at a switch, count as one. */
function loose({ file, line }: Pick<WorldData, 'file' | 'line'>, within: (x: number, y: number, z: number) => boolean): Ends {
  const all = [...Object.values(file.tracks), ...line.sides];
  const out = (t: Rails, i: number) => { const j = i ? i - 1 : 1; return [t.x[i] - t.x[j], t.y[i] - t.y[j]]; };
  const goesOn = (t: Rails, i: number) => all.some((o) => o !== t && o.x.some((ox, k) => {
    if (Math.hypot(ox - t.x[i], o.y[k] - t.y[i]) >= 3) return false;
    if (k && k < o.x.length - 1) return true;
    const [a, b] = [out(t, i), out(o, k)];
    return a[0] * b[0] + a[1] * b[1] < 0;
  }));
  const found: Ends = [];
  for (const e of line.sides.flatMap((t) => [{ t, i: 0, j: 1 }, { t, i: t.x.length - 1, j: t.x.length - 2 }])) {
    if (e.t.stop?.[e.i ? 1 : 0]) continue; // src/render/track.ts makes those
    const [x, y] = [e.t.x[e.i], e.t.y[e.i]];
    if (within(x, y, e.t.z[e.i]) && !goesOn(e.t, e.i) && !found.some((f) => Math.hypot(f.t.x[f.i] - x, f.t.y[f.i] - y) < 3)) found.push(e);
  }
  return found;
}

/** Where buffers stand, in groups that are made together. */
export function endsOf({ file, line }: Pick<WorldData, 'file' | 'line'>): Ends[] {
  const main = Object.values(file.tracks);
  const last = main[0].x.length - 1;
  if (!terminal({ signals: file.directions.north.signals, length: last * file.step })) return [];
  if (!line.hall) {
    const [x, y] = [main[0].x[last], main[0].y[last]];
    return [[...main.map((t) => ({ t, i: t.x.length - 1, j: t.x.length - 2 })), ...loose({ file, line }, (a, b) => Math.hypot(a - x, b - y) < BESIDE)]];
  }
  // Below ground the main tracks go on, only not for us, and so do those that reach the wall at the end of the hall.
  const own = file.tracks[file.main];
  const first = Math.floor(line.hall[0] / file.step);
  const end = own.x.length - 1;
  const [dx, dy] = [(own.x[end] - own.x[end - 1]) / file.step, (own.y[end] - own.y[end - 1]) / file.step];
  const nearest = (x: number, y: number) => {
    let [best, at] = [Infinity, first];
    for (let k = first; k <= end; k++) {
      const d = Math.hypot(own.x[k] - x, own.y[k] - y);
      if (d < best) [best, at] = [d, k];
    }
    return at;
  };
  const inHall = (x: number, y: number, z: number) => {
    const k = nearest(x, y);
    return k > first && Math.abs(own.z[k] - z) < 0.5 && (x - own.x[end]) * dx + (y - own.y[end]) * dy < BEYOND - 8;
  };
  const groups = new Map<number, Ends>();
  for (const e of loose({ file, line }, inHall)) {
    const key = Math.floor((nearest(e.t.x[e.i], e.t.y[e.i]) * file.step) / TOGETHER);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()];
}

/** Buffer stops with a red lamp where the tracks of a terminal end, and side tracks in the hall of a station. */
export function buffers(world: Pick<WorldData, 'file' | 'line'>, own: (x: number, y: number) => boolean = () => false): Stretch[] {
  const paint = new THREE.MeshStandardMaterial({ color: 0xb03a2a, roughness: 0.6 });
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.3, 0.2) });
  // Without those that a station made by hand stands there itself.
  return endsOf(world).map((all) => all.filter(({ t, i }) => !own(t.x[i], t.y[i]))).filter((ends) => ends.length).map((ends) => ({
    centre: toScene(ends[0].t.x[ends[0].i], ends[0].t.y[ends[0].i], ends[0].t.z[ends[0].i]),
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
  }));
}
