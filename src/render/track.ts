import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Rails } from '../route-file';
import { share } from './free';
import { along, toScene, type Making, type Stretch } from './geometry';
import type { WorldData } from './load';
import { concrete, stones } from './textures';

const GAUGE = 1.435;
const TIE_SPACING = 0.6;
/** Length of track per mesh, so off-screen track is culled. */
const PIECE = 500;

/** Cross-section point: left offset, height above the rail top, color. */
type Point = [number, number, THREE.Color];

/** Sweep a cross-section along part of a track. Texture coordinates are in metres / 2. */
function sweep(t: Rails, from: number, to: number, step: number, section: Point[], origin: THREE.Vector3) {
  const [pos, uv, color, index]: number[][] = [[], [], [], []];
  const m = section.length;
  for (let i = from; i <= to; i++) {
    const a = Math.max(i - 1, 0);
    const b = Math.min(i + 1, t.x.length - 1);
    const dx = t.x[b] - t.x[a];
    const dy = t.y[b] - t.y[a];
    const l = Math.hypot(dx, dy);
    for (const [o, h, c] of section) {
      pos.push(t.x[i] - (dy / l) * o - origin.x, t.z[i] + h - origin.y, -(t.y[i] + (dx / l) * o) - origin.z);
      uv.push(o / 2, (i * step) / 2);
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

/** Rails, ties and ballast for every track, in stretches that share materials. */
export function track({ file, line }: Pick<WorldData, 'file' | 'line'>): Stretch[] {
  const stone = stones();
  const ballast = new THREE.MeshStandardMaterial({ ...stone, vertexColors: true, roughness: 1, normalScale: new THREE.Vector2(1.2, 1.2) });
  const rust = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.2 });
  const shine = new THREE.MeshStandardMaterial({ color: 0xaeb0b2, roughness: 0.28, metalness: 0.75 });
  const cast = new THREE.MeshStandardMaterial({ map: concrete(), color: 0xb9b3a6, roughness: 0.95 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x453d37, roughness: 0.8, metalness: 0.3 });
  const shapes = tieShapes();
  const piece = PIECE / file.step;
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const tracks = Object.values(file.tracks);
  const longest = Math.max(...tracks.map((t) => t.x.length)) - 1;

  /** Stretches of track drawn together */
  const groups: { t: Rails; from: number; to: number }[][] = [];
  const cut = (t: Rails, from: number) => ({ t, from, to: Math.min(from + piece, t.x.length - 1) });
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
    const swept = (sections: Point[][], material: THREE.Material) => {
      const all = parts.flatMap(({ t, from, to }) => sections.map((s) => sweep(t, from, to, file.step, s, origin)));
      return add(new THREE.Mesh(mergeGeometries(all), material));
    };
    const rails = [1, -1].map((k) => k * (GAUGE / 2 + 0.036));
    function* make(): Making {
      yield swept([BALLAST], ballast);
      yield swept(rails.flatMap((r) => [shift(SIDES, r), shift(mirrored(SIDES), r)]), rust);
      yield swept(rails.map((r) => shift(HEAD, r)), shine);

      const places = parts.flatMap(({ t, from, to }) => {
        const count = Math.floor(((to - from) * file.step) / TIE_SPACING);
        return Array.from({ length: count }, (_, k) => {
          const p = along(t, from * file.step + k * TIE_SPACING, file.step);
          const q = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(p.dy, p.dx) - Math.PI / 2);
          return new THREE.Matrix4().compose(toScene(p.x, p.y, p.z - 0.274).sub(origin), q, one);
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
    }
    return { centre, make };
  });
}
