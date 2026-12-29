import * as THREE from 'three';
import type { TrackFile } from '../route-file';
import type { WorldData } from './load';

const GAUGE = 1.435;
const TIE_SPACING = 0.6;
const MAST_SPACING = 80;
/** Length of track per mesh, so off-screen track is culled. */
const PIECE = 500;

export const toScene = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.95, ...extra });

/** Regular height grid. Heights run west to east, then south to north. */
function gridGeometry(nx: number, ny: number, cell: number, h: (i: number) => number, skip?: (x: number, y: number) => boolean) {
  const pos = new Float32Array(nx * ny * 3);
  for (let j = 0, i = 0; j < ny; j++) for (let k = 0; k < nx; k++, i++) pos.set([k * cell, h(i), -j * cell], i * 3);
  const index: number[] = [];
  for (let j = 0; j < ny - 1; j++) {
    for (let k = 0; k < nx - 1; k++) {
      if (skip?.(k, j)) continue;
      const a = j * nx + k;
      index.push(a, a + 1, a + nx, a + 1, a + nx + 1, a + nx);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function terrain({ file, near, far }: WorldData): THREE.Group {
  const group = new THREE.Group();
  const { chunk, cell, keys, far: f } = file.terrain;
  const n = chunk / cell + 1;
  const material = mat(0x6f7f4f);
  keys.forEach(([kx, ky], c) => {
    const m = new THREE.Mesh(gridGeometry(n, n, cell, (i) => near[c * n * n + i]), material);
    m.position.copy(toScene(kx * chunk, ky * chunk, 0));
    m.receiveShadow = true;
    group.add(m);
  });
  const covered = new Set(keys.map((k) => k.join()));
  const farMesh = new THREE.Mesh(
    gridGeometry(f.nx, f.ny, f.cell, (i) => far[i], (k, j) => covered.has(
      [Math.floor((f.x0 + (k + 0.5) * f.cell) / chunk), Math.floor((f.y0 + (j + 0.5) * f.cell) / chunk)].join())),
    material);
  // Slightly low, so small mismatches along the seam stay hidden.
  farMesh.position.copy(toScene(f.x0, f.y0, -0.3));
  group.add(farMesh);
  return group;
}

/** Sweep a cross-section of (left offset, height) points along part of a track. */
function sweep(t: TrackFile, from: number, to: number, section: [number, number][], origin: THREE.Vector3) {
  const pos: number[] = [];
  const index: number[] = [];
  const m = section.length;
  for (let i = from; i <= to; i++) {
    const a = Math.max(i - 1, 0);
    const b = Math.min(i + 1, t.x.length - 1);
    const dx = t.x[b] - t.x[a];
    const dy = t.y[b] - t.y[a];
    const l = Math.hypot(dx, dy);
    for (const [o, h] of section) {
      pos.push(t.x[i] - (dy / l) * o - origin.x, t.z[i] + h - origin.y, -(t.y[i] + (dx / l) * o) - origin.z);
    }
    if (i > from) {
      const r = (i - from) * m;
      for (let k = 0; k < m - 1; k++) index.push(r - m + k, r - m + k + 1, r + k, r - m + k + 1, r + k + 1, r + k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  // Flat shading comes from the material; normals still matter for shadows.
  g.computeVertexNormals();
  return g;
}

const rail = (centre: number): [number, number][] => [
  [centre + 0.07, -0.17], [centre + 0.036, -0.02], [centre + 0.036, 0], [centre - 0.036, 0], [centre - 0.036, -0.02], [centre - 0.07, -0.17],
];

function track({ file }: WorldData): THREE.Group {
  const group = new THREE.Group();
  const side = THREE.DoubleSide;
  const steel = mat(0x8d8a86, { metalness: 0.7, roughness: 0.35, flatShading: true, side });
  const ballast = mat(0x77726b, { flatShading: true, side });
  const concrete = mat(0xa7a297);
  const pole = mat(0x5d645f);
  const tieShape = new THREE.BoxGeometry(2.6, 0.2, 0.26);
  const mastShape = new THREE.BoxGeometry(0.3, 9, 0.3).translate(0, 4, 0);
  const beamShape = new THREE.BoxGeometry(1, 0.35, 0.3);
  const piece = PIECE / file.step;
  const one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);

  for (const t of Object.values(file.tracks)) {
    const last = t.x.length - 1;
    for (let from = 0; from < last; from += piece) {
      const to = Math.min(from + piece, last);
      const origin = toScene(t.x[from], t.y[from], t.z[from]);
      const add = (section: [number, number][], material: THREE.Material) => {
        const m = new THREE.Mesh(sweep(t, from, to, section, origin), material);
        m.position.copy(origin);
        m.receiveShadow = true;
        group.add(m);
      };
      add([[2.7, -0.85], [1.7, -0.24], [-1.7, -0.24], [-2.7, -0.85]], ballast);
      add(rail(GAUGE / 2 + 0.036), steel);
      add(rail(-GAUGE / 2 - 0.036), steel);

      const count = Math.floor(((to - from) * file.step) / TIE_SPACING);
      const ties = new THREE.InstancedMesh(tieShape, concrete, count);
      const q = new THREE.Quaternion();
      const m = new THREE.Matrix4();
      const p = new THREE.Vector3();
      for (let k = 0; k < count; k++) {
        const f = from + (k * TIE_SPACING) / file.step;
        const i = Math.min(Math.floor(f), last - 1);
        const w = f - i;
        const [dx, dy] = [t.x[i + 1] - t.x[i], t.y[i + 1] - t.y[i]];
        p.set(t.x[i] + dx * w, t.z[i] + (t.z[i + 1] - t.z[i]) * w - 0.27, -(t.y[i] + dy * w)).sub(origin);
        q.setFromAxisAngle(up, Math.atan2(dy, dx) - Math.PI / 2);
        ties.setMatrixAt(k, m.compose(p, q, one));
      }
      ties.position.copy(origin);
      ties.receiveShadow = true;
      ties.computeBoundingSphere();
      ties.userData.detail = true;
      group.add(ties);
    }
  }

  // Portal catenary structures spanning the outer tracks.
  const tracks = Object.values(file.tracks);
  const lead = tracks[0];
  const masts: THREE.Matrix4[] = [];
  const beams: THREE.Matrix4[] = [];
  for (let i = 4; i < lead.x.length - 4; i += MAST_SPACING / file.step) {
    const dir = new THREE.Vector2(lead.x[i + 1] - lead.x[i], lead.y[i + 1] - lead.y[i]).normalize();
    // Offsets to the left of the lead track where each track crosses this section.
    const offsets = tracks.map((t) => {
      let best = Infinity;
      let off = 0;
      for (let k = Math.max(0, i - 12); k < Math.min(t.x.length, i + 12); k++) {
        const [ax, ay] = [t.x[k] - lead.x[i], t.y[k] - lead.y[i]];
        const along = Math.abs(ax * dir.x + ay * dir.y);
        if (along < best) { best = along; off = ay * dir.x - ax * dir.y; }
      }
      return off;
    });
    // Station platforms sit just outside the outer tracks, so stand clear of them.
    const s = i * file.step;
    const clear = file.stations.some((st) => s > st.platform[0] - 20 && s < st.platform[1] + 20) ? 9 : 3.6;
    const [lo, hi] = [Math.min(...offsets) - clear, Math.max(...offsets) + clear];
    const q = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(dir.y, dir.x) - Math.PI / 2);
    const at = (o: number, h: number) => toScene(lead.x[i] - dir.y * o, lead.y[i] + dir.x * o, lead.z[i] + h);
    masts.push(new THREE.Matrix4().compose(at(lo, 0), q, one), new THREE.Matrix4().compose(at(hi, 0), q, one));
    beams.push(new THREE.Matrix4().compose(at((lo + hi) / 2, 7.6), q, new THREE.Vector3(hi - lo, 1, 1)));
  }
  for (const [shape, list] of [[mastShape, masts], [beamShape, beams]] as const) {
    const m = new THREE.InstancedMesh(shape, pole, list.length);
    list.forEach((x, i) => m.setMatrixAt(i, x));
    m.computeBoundingSphere();
    group.add(m);
  }
  return group;
}

/** Upright prism from a footprint, appended to shared arrays. */
function prism(p: [number, number][], base: number, top: number, pos: number[]) {
  const pts = p.map(([x, y]) => new THREE.Vector2(x, y));
  if (pts.length > 1 && pts[0].equals(pts[pts.length - 1])) pts.pop();
  if (pts.length < 3) return;
  if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    pos.push(a.x, base, -a.y, b.x, base, -b.y, b.x, top, -b.y, a.x, base, -a.y, b.x, top, -b.y, a.x, top, -a.y);
  });
  for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
    for (const i of f) pos.push(pts[i].x, top, -pts[i].y);
    // Undersides show on overpasses.
    for (const i of f.toReversed()) pos.push(pts[i].x, base, -pts[i].y);
  }
}

function solids(pos: number[], material: THREE.Material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.castShadow = m.receiveShadow = true;
  return m;
}

function buildings({ scenery }: WorldData): THREE.Group {
  const group = new THREE.Group();
  const cells = new Map<string, number[]>();
  for (const b of scenery.buildings) {
    const key = `${Math.floor(b.p[0][0] / 1000)},${Math.floor(b.p[0][1] / 1000)}`;
    if (!cells.has(key)) cells.set(key, []);
    prism(b.p, b.z, b.top, cells.get(key)!);
  }
  const material = mat(0xb3a898);
  for (const pos of cells.values()) group.add(solids(pos, material));
  const slabs: number[] = [];
  // High-level platforms are 1.22 m above the rail.
  for (const p of scenery.platforms) prism(p.p, p.z - 1, p.z + 1.22, slabs);
  group.add(solids(slabs, mat(0xc4c1ba)));
  return group;
}

export function buildWorld(data: WorldData): THREE.Group {
  const world = new THREE.Group();
  world.add(terrain(data), track(data), buildings(data));
  world.updateMatrixWorld(true);
  world.traverse((o) => { o.matrixAutoUpdate = false; });
  return world;
}

/** Hide fine detail that is too far away to see. */
export function updateDetail(world: THREE.Group, eye: THREE.Vector3) {
  world.traverse((o) => { if (o.userData.detail) o.visible = o.position.distanceTo(eye) < 1300; });
}
