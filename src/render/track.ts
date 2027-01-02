import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Rails, Side } from '../route-file';
import { share } from './free';
import { along, Builder, toScene, type Making, type Stretch } from './geometry';
import type { WorldData } from './load';
import { concrete, stones } from './textures';

const GAUGE = 1.435;
const TIE_SPACING = 0.6;
/** Length of track per mesh, so off-screen track is culled. */
const PIECE = 500;

/** Cross-section point: left offset, height above the rail top, color. */
type Point = [number, number, THREE.Color];

/** Sweep a cross-section along part of a track. Texture coordinates are in metres / 2, across along the section itself: a steep side would be stretched otherwise. */
function sweep(t: Rails, from: number, to: number, step: number, section: Point[], origin: THREE.Vector3) {
  const [pos, uv, color, index]: number[][] = [[], [], [], []];
  const m = section.length;
  const across = [section[0][0]];
  for (let k = 1; k < m; k++) across.push(across[k - 1] - Math.hypot(section[k][0] - section[k - 1][0], section[k][1] - section[k - 1][1]));
  for (let i = from; i <= to; i++) {
    const a = Math.max(i - 1, 0);
    const b = Math.min(i + 1, t.x.length - 1);
    const dx = t.x[b] - t.x[a];
    const dy = t.y[b] - t.y[a];
    const l = Math.hypot(dx, dy);
    for (const [k, [o, h, c]] of section.entries()) {
      pos.push(t.x[i] - (dy / l) * o - origin.x, t.z[i] + h - origin.y, -(t.y[i] + (dx / l) * o) - origin.z);
      uv.push(across[k] / 2, (i * step) / 2);
      color.push(c.r, c.g, c.b);
    }
    if (i > from) {
      const r = (i - from) * m;
      for (let k = 0; k < m - 1; k++) index.push(r - m + k, r - m + k + 1, r + k, r - m + k + 1, r + k + 1, r + k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const [CLEAN, OILY, EDGE] = [0xf2efe9, 0xb5a795, 0xd8d2c6].map((c) => new THREE.Color(c));
/** Left to right. Stones inside the rails are darkened by brake dust and oil. */
const BALLAST: Point[] = [
  [3.3, -0.97, EDGE], [2.05, -0.27, CLEAN], [1.7, -0.215, CLEAN], [0.8, -0.215, CLEAN], [0.6, -0.225, OILY],
  [-0.6, -0.225, OILY], [-0.8, -0.215, CLEAN], [-1.7, -0.215, CLEAN], [-2.05, -0.27, CLEAN], [-3.3, -0.97, EDGE],
];
/** That of another railway ends within the edges of its viaducts */
const NARROW: Point[] = [[2.02, -0.86, EDGE], [1.9, -0.26, CLEAN], ...BALLAST.slice(2, -2), [-1.9, -0.26, CLEAN], [-2.02, -0.86, EDGE]];
const RUST = new THREE.Color(0x584a40);
/** Foot, web and head of a rail, without its running surface. */
const SIDES: Point[] = ([
  [0.07, -0.172], [0.07, -0.16], [0.012, -0.135], [0.009, -0.05], [0.036, -0.036], [0.036, -0.006],
] as const).map(([o, h]) => [o, h, RUST]);
const mirrored = (p: Point[]): Point[] => p.map(([o, h, c]): Point => [-o, h, c]).reverse();
const WHITE = new THREE.Color(1, 1, 1);
const HEAD: Point[] = [[0.036, -0.006, WHITE], [0.027, 0, WHITE], [-0.027, 0, WHITE], [-0.036, -0.006, WHITE]];
const shift = (p: Point[], by: number): Point[] => p.map(([o, h, c]) => [o + by, h, c]);

function tieShapes() {
  const tie = new THREE.BoxGeometry(2.6, 0.2, 0.26);
  // Narrower at the top, as cast.
  const p = tie.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.8);
  tie.computeVertexNormals();
  const clips = [-1, 1].flatMap((rail) => [-1, 1].map((side) =>
    new THREE.BoxGeometry(0.1, 0.05, 0.12).translate(rail * (GAUGE / 2 + 0.036) + side * 0.105, 0.115, 0)));
  return { tie: share(tie), clips: share(mergeGeometries(clips)) };
}

const [STEEL, RED] = [0x4a4038, 0xa8322a].map((c) => new THREE.Color(c));
/** Buffers across the end of a track, that face -z: a beam on two posts at the height of couplers, each with a strut behind it. */
function bufferShape() {
  const part = (g: THREE.BufferGeometry, c: THREE.Color) => {
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => c.toArray()).flat(), 3));
    return g;
  };
  const strut = () => new THREE.BoxGeometry(0.16, 1.75, 0.16).rotateX(-0.75).translate(0, 0.35, 0.65);
  return share(mergeGeometries([
    ...[-1, 1].flatMap((k) => [new THREE.BoxGeometry(0.2, 1.5, 0.24).translate(0, 0.45, 0), strut()].map((g) => part(g.translate((k * GAUGE) / 2, 0, 0), STEEL))),
    part(new THREE.BoxGeometry(2.3, 0.36, 0.2).translate(0, 0.95, -0.2), RED),
  ]));
}

/** The third rail of another railway, on its left, below a cover that is open towards the track: from the back of the cover over it to the foot of
 *  the rail. From left to right, as all that is swept, or one sees it from inside. */
const [COVER, CONTACT] = [0xb9b3a2, 0x5d4c40].map((c) => new THREE.Color(c));
const THIRD: Point[] = [
  [1.66, -0.1, COVER], [1.66, 0.25, COVER], [1.36, 0.25, COVER], [1.36, 0.2, COVER],
  [1.55, 0.2, CONTACT], [1.55, 0.13, CONTACT], [1.43, 0.13, CONTACT], [1.43, -0.05, CONTACT],
];

/** The ballast slopes down to the ground beyond the end of a track. */
function heap(t: Side, last: boolean, step: number, origin: THREE.Vector3) {
  const [i, j] = last ? [t.x.length - 1, t.x.length - 2] : [0, 1];
  const far = 1.2 / Math.hypot(t.x[i] - t.x[j], t.y[i] - t.y[j]);
  const beyond = [t.x[i] + (t.x[i] - t.x[j]) * far, t.y[i] + (t.y[i] - t.y[j]) * far];
  const ends = last ? [[t.x[i], t.y[i]], beyond] : [beyond, [t.x[i], t.y[i]]];
  const section = t.gauge ? NARROW : BALLAST;
  const g = sweep({ x: ends.map(([x]) => x), y: ends.map(([, y]) => y), z: [t.z[i], t.z[i]] }, 0, 1, step, section, origin);
  const p = g.getAttribute('position');
  const m = section.length;
  for (let k = 0; k < m; k++) p.setY(k + (last ? m : 0), t.z[i] + section[0][1] - origin.y);
  g.computeVertexNormals();
  return g;
}

/** Where a track goes on below the line in a tunnel of its own: a wall of concrete across the end of its trench, as the land can be low on one side of it, and a dark
 *  opening in a frame before that. Nothing is drawn behind. */
function mouth(t: Side, last: boolean, frame: Builder, dark: Builder) {
  const [i, j] = last ? [t.x.length - 1, t.x.length - 2] : [0, 1];
  const angle = Math.atan2(t.y[i] - t.y[j], t.x[i] - t.x[j]);
  const block = (b: Builder, back: number, left: number, along: number, across: number, low: number, high: number) =>
    b.post(t.x[i] - Math.cos(angle) * back - Math.sin(angle) * left, t.y[i] - Math.sin(angle) * back + Math.cos(angle) * left, angle, along, across, t.z[i] + low, t.z[i] + high);
  for (const side of [-2, 2]) block(frame, 0.4, side, 0.5, 0.5, -1, 4);
  block(frame, 0.4, 0, 0.6, 4.6, 4, 4.6);
  block(frame, 0, 0, 0.4, 4.5, -1, 4.55);
  block(dark, 0.22, 0, 0.02, 3.6, -0.6, 4.1);
}

/** Rails, ties and ballast for every track, in stretches that share materials. */
export function track({ file, line }: Pick<WorldData, 'file' | 'line'>, own: (x: number, y: number) => boolean = () => false): Stretch[] {
  const stone = stones();
  const ballast = new THREE.MeshStandardMaterial({ ...stone, vertexColors: true, roughness: 1, normalScale: new THREE.Vector2(1.2, 1.2) });
  const rust = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.2 });
  const shine = new THREE.MeshStandardMaterial({ color: 0xaeb0b2, roughness: 0.28, metalness: 0.75 });
  const cast = new THREE.MeshStandardMaterial({ map: concrete(), color: 0xb9b3a6, roughness: 0.95 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x453d37, roughness: 0.8, metalness: 0.3 });
  const night = new THREE.MeshBasicMaterial({ color: 0x060607 });
  const shapes = tieShapes();
  const buffers = bufferShape();
  const piece = PIECE / file.step;
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  /** Ties, clips and buffers reach out as far as the rails do. */
  const wide = (t: Side) => (t.gauge ? new THREE.Vector3(t.gauge / GAUGE, 1, 1) : one);
  const tracks = Object.values(file.tracks);
  const longest = Math.max(...tracks.map((t) => t.x.length)) - 1;

  /** Stretches of track drawn together */
  const groups: { t: Side; from: number; to: number }[][] = [];
  const cut = (t: Side, from: number) => ({ t, from, to: Math.min(from + piece, t.x.length - 1) });
  for (let from = 0; from < longest; from += piece) {
    groups.push(tracks.filter((t) => t.x.length - 1 > from).map((t) => cut(t, from)));
  }
  // Side tracks are short and scattered, so they are gathered by area.
  const areas = new Map<string, (typeof groups)[number]>();
  for (const t of line.sides) {
    for (let from = 0; from < t.x.length - 1; from += piece) {
      const key = `${Math.floor(t.x[from] / PIECE)},${Math.floor(t.y[from] / PIECE)}`;
      if (!areas.has(key)) areas.set(key, []);
      areas.get(key)!.push(cut(t, from));
    }
  }

  return [...groups, ...areas.values()].map((parts): Stretch => {
    const { t: first, from: start, to: end } = parts[0];
    const origin = toScene(first.x[start], first.y[start], first.z[start]);
    const middle = Math.min(start + piece / 2, end);
    const centre = toScene(first.x[middle], first.y[middle], first.z[middle]);
    const add = (o: THREE.Object3D, reach?: number) => {
      o.position.copy(origin);
      o.receiveShadow = true;
      if (reach) Object.assign(o.userData, { reach, centre });
      return o;
    };
    const swept = (sections: (rails: number[]) => Point[][], material: THREE.Material, others = sections) => {
      const all = parts.flatMap(({ t, from, to }) => (t.gauge ? others : sections)([1, -1].map((k) => k * ((t.gauge ?? GAUGE) / 2 + 0.036))).map((s) => sweep(t, from, to, file.step, s, origin)));
      return add(new THREE.Mesh(mergeGeometries(all), material));
    };
    function* make(): Making {
      yield swept(() => [BALLAST], ballast, () => [NARROW]);
      yield swept((rails) => rails.flatMap((r) => [shift(SIDES, r), shift(mirrored(SIDES), r)]), rust);
      yield swept((rails) => rails.map((r) => shift(HEAD, r)), shine);

      const places = parts.flatMap(({ t, from, to }) => {
        const count = Math.floor(((to - from) * file.step) / TIE_SPACING);
        return Array.from({ length: count }, (_, k) => {
          const p = along(t, from * file.step + k * TIE_SPACING, file.step);
          const q = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(p.dy, p.dx) - Math.PI / 2);
          return new THREE.Matrix4().compose(toScene(p.x, p.y, p.z - 0.274).sub(origin), q, wide(t));
        });
      });
      const ties = new THREE.InstancedMesh(shapes.tie, cast, places.length);
      places.forEach((m, k) => ties.setMatrixAt(k, m));
      ties.computeBoundingSphere();
      yield add(ties, 1300);
      const clips = new THREE.InstancedMesh(shapes.clips, steel, places.length);
      clips.instanceMatrix = ties.instanceMatrix;
      clips.boundingSphere = ties.boundingSphere;
      yield add(clips, 330);

      const thirds = parts.flatMap(({ t, from, to }) => (t.third ?? []).flatMap(([a, b, side]) => {
        const [i, j] = [Math.max(Math.round(a / file.step), from), Math.min(Math.round(b / file.step), to)];
        return i < j ? [sweep(t, i, j, file.step, side > 0 ? THIRD : mirrored(THIRD), origin)] : [];
      }));
      if (thirds.length) yield add(new THREE.Mesh(mergeGeometries(thirds), rust), 900);

      const all = parts.flatMap(({ t, from, to }) => [...(from === 0 && t.stop?.[0] ? [{ t, last: false }] : []), ...(to === t.x.length - 1 && t.stop?.[1] ? [{ t, last: true }] : [])]);
      const below = all.filter(({ t, last }) => t.stop![last ? 1 : 0] === 2);
      if (below.length) {
        const [frame, dark] = [new Builder(), new Builder()];
        for (const { t, last } of below) mouth(t, last, frame, dark);
        yield frame.mesh(cast);
        yield dark.mesh(night, false);
      }
      const ended = all.filter((e) => !below.includes(e));
      if (!ended.length) return;
      yield add(new THREE.Mesh(mergeGeometries(ended.map(({ t, last }) => heap(t, last, file.step, origin))), ballast));
      // A station made by hand may stand its own buffers there.
      const stops = ended.filter(({ t, last }) => !own(t.x[last ? t.x.length - 1 : 0], t.y[last ? t.y.length - 1 : 0]));
      if (!stops.length) return;
      const ends = new THREE.InstancedMesh(buffers, rust, stops.length);
      stops.forEach(({ t, last }, k) => {
        // A little before the end of the rails, facing back along the track
        const s = last ? (t.x.length - 1) * file.step - 1.5 : 1.5;
        const p = along(t, s, file.step);
        const q = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(p.dy, p.dx) - Math.PI / 2 + (last ? Math.PI : 0));
        ends.setMatrixAt(k, new THREE.Matrix4().compose(toScene(p.x, p.y, p.z).sub(origin), q, wide(t)));
      });
      ends.computeBoundingSphere();
      ends.castShadow = true;
      yield add(ends, 1300);
    }
    return { centre, make };
  });
}
