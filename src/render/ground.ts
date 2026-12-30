import * as THREE from 'three';
import type { WorldData } from './load';
import { share } from './free';
import { toScene, type Making } from './geometry';
import type { Square } from './world-file';

/** Sharp photos load within this distance of the camera, and unload beyond the second, m. */
const LOAD = 1300;
const UNLOAD = 1700;
const AT_ONCE = 4;

interface Chunk {
  key: string;
  centre: THREE.Vector3;
  material: THREE.MeshStandardMaterial;
  /** Grid spacing, m */
  cell: number;
  /** The coarse photo, shown until the sharp one arrives */
  base: THREE.Texture;
  photo: THREE.Texture | null;
  loading: boolean;
  failed?: boolean;
}

/** Regular grids of the same size share their triangles and texture coordinates. */
type Layouts = Map<string, { index: THREE.BufferAttribute; uv: THREE.BufferAttribute }>;
function layout(shared: Layouts, nx: number, ny: number) {
  const key = `${nx},${ny}`;
  let l = shared.get(key);
  if (!l) {
    const index = new Uint32Array((nx - 1) * (ny - 1) * 6);
    const uv = new Float32Array(nx * ny * 2);
    let t = 0;
    for (let j = 0, i = 0; j < ny; j++) {
      for (let k = 0; k < nx; k++, i++) {
        uv.set([k / (nx - 1), j / (ny - 1)], i * 2);
        if (j === ny - 1 || k === nx - 1) continue;
        index.set([i, i + 1, i + nx, i + 1, i + nx + 1, i + nx], t);
        t += 6;
      }
    }
    l = { index: share(new THREE.BufferAttribute(index, 1)), uv: share(new THREE.BufferAttribute(uv, 2)) };
    shared.set(key, l);
  }
  return l;
}

/** Heights run west to east, then south to north. */
function grid(shared: Layouts, nx: number, ny: number, cell: number, heights: Float32Array) {
  const [pos, normal] = [new Float32Array(nx * ny * 3), new Float32Array(nx * ny * 3)];
  for (let j = 0, i = 0; j < ny; j++) {
    for (let k = 0; k < nx; k++, i++) {
      const [w, e] = [k ? 1 : 0, k < nx - 1 ? 1 : 0];
      const [s, n] = [j ? nx : 0, j < ny - 1 ? nx : 0];
      const east = (heights[i + e] - heights[i - w]) / ((e + w) * cell);
      const north = (heights[i + n] - heights[i - s]) / (((n + s) / nx) * cell);
      const l = Math.sqrt(east * east + north * north + 1);
      const p = i * 3;
      pos[p] = k * cell; pos[p + 1] = heights[i]; pos[p + 2] = -j * cell;
      normal[p] = -east / l; normal[p + 1] = 1 / l; normal[p + 2] = north / l;
    }
  }
  const { index, uv } = layout(shared, nx, ny);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('uv', uv);
  g.setIndex(index);
  return g;
}

/** Part of a polygon where `inside` is not negative. */
function clip(poly: THREE.Vector3[], inside: (p: THREE.Vector3) => number) {
  return poly.flatMap((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const [da, db] = [inside(a), inside(b)];
    const out = da >= 0 ? [a] : [];
    if (da * db < 0) out.push(a.clone().lerp(b, da / (da - db)));
    return out;
  });
}

/** Tiling grain that stands in for grass and gravel too fine for the photos. */
function grain(): THREE.DataTexture {
  const n = 256;
  const data = new Uint8Array(n * n * 4);
  let seed = 1;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const layer = (size: number) => {
    const v = Float32Array.from({ length: size * size }, random);
    return (x: number, y: number) => {
      const [u, w] = [(x * size) / n, (y * size) / n];
      const [i, j] = [Math.floor(u), Math.floor(w)];
      const at = (a: number, b: number) => v[((j + b) % size) * size + ((i + a) % size)];
      const [p, q] = [u - i, w - j];
      return (at(0, 0) * (1 - p) + at(1, 0) * p) * (1 - q) + (at(0, 1) * (1 - p) + at(1, 1) * p) * q;
    };
  };
  const layers = [[256, 0.45], [128, 0.3], [32, 0.25]].map(([s, w]) => [layer(s), w] as const);
  for (let i = 0; i < n * n; i++) {
    const v = 255 * layers.reduce((t, [f, w]) => t + w * f(i % n, Math.floor(i / n)), 0);
    data.set([v, v, v, 255], i * 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function material(map: THREE.Texture, detail: THREE.Texture) {
  // Double-sided shadows are for the roofs, which wear these too.
  const m = new THREE.MeshStandardMaterial({ map, roughness: 1, shadowSide: THREE.DoubleSide });
  Object.assign(m.userData, { polish: 0.35, gloss: 0.4 });
  m.onBeforeCompile = (s) => {
    s.uniforms.detail = { value: detail };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;\nuniform sampler2D detail;')
      .replace('#include <map_fragment>', `
        diffuseColor.rgb *= sRGBTransferEOTF(texture2D(map, vMapUv)).rgb;
        float away = distance(vGround, cameraPosition);
        float close = texture2D(detail, vGround.xz / 5.0).r - 0.5;
        float wide = texture2D(detail, vGround.zx / 37.0).r - 0.5;
        diffuseColor.rgb *= 1.0 + 1.5 * close * (1.0 - smoothstep(20.0, 140.0, away))
          + 0.7 * wide * (1.0 - smoothstep(100.0, 500.0, away));`);
  };
  return m;
}

const loader = new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY' });

async function load(url: string, anisotropy: number) {
  const t = new THREE.Texture(await loader.loadAsync(url));
  t.flipY = false; // the loader has already flipped it
  // Not marked as sRGB: copying one of these to the graphics card in that format takes about
  // 29 ms, against 3 ms like this. The shader converts the colours instead.
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

export class Ground {
  /** The land out to the horizon, coarse, which also fills in for chunks that are not there */
  readonly far: THREE.Mesh;
  private readonly chunks: Chunk[] = [];
  private readonly photos: string;
  private readonly detail = grain();
  private busy = 0;
  private closed = false;
  /** Whether every chunk near the camera has its sharp photo */
  sharp = false;
  private readonly size: number;
  private readonly byKey = new Map<string, Chunk>();
  private readonly layouts: Layouts = new Map();
  /** For each chunk, the triangles of the coarse land that it replaces, and where they are in its index */
  private readonly stopgaps = new Map<string, { at: number; index: number[] }>();

  static async create(data: WorldData, renderer: THREE.WebGLRenderer) {
    const anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    const url = URL.createObjectURL(data.photo);
    const coarse = await load(url, anisotropy);
    URL.revokeObjectURL(url);
    return new Ground(data, coarse, anisotropy);
  }

  private constructor({ region, file, far }: WorldData, private readonly coarse: THREE.Texture, private readonly anisotropy: number) {
    this.photos = `${import.meta.env.BASE_URL}route/${region}/photo`;
    const { chunk, keys, cells, photo, far: f } = file.terrain;
    this.size = chunk;
    // The part of the coarse photo that covers a rectangle. Copies share one image on the GPU.
    const part = (x: number, y: number, w: number, h: number) => {
      const t = coarse.clone();
      t.repeat.set(w / (photo.x1 - photo.x0), h / (photo.y1 - photo.y0));
      t.offset.set((x - photo.x0) / (photo.x1 - photo.x0), (y - photo.y0) / (photo.y1 - photo.y0));
      return t;
    };
    keys.forEach(([kx, ky], i) => {
      const base = part(kx * chunk, ky * chunk, chunk, chunk);
      const centre = toScene((kx + 0.5) * chunk, (ky + 0.5) * chunk, 0);
      const entry: Chunk = { key: `${kx}_${ky}`, centre, material: material(base, this.detail), cell: cells[i], base, photo: null, loading: false };
      this.chunks.push(entry);
      this.byKey.set(entry.key, entry);
    });

    const g = grid(this.layouts, f.nx, f.ny, f.cell, far);
    const all = g.getIndex()!.array;
    const always: number[] = [];
    const under = new Map<string, number[]>();
    for (let i = 0; i < all.length; i += 6) {
      const [k, j] = [all[i] % f.nx, Math.floor(all[i] / f.nx)];
      const key = `${Math.floor((f.x0 + (k + 0.5) * f.cell) / chunk)}_${Math.floor((f.y0 + (j + 0.5) * f.cell) / chunk)}`;
      let list = always;
      if (this.byKey.has(key)) {
        if (!under.has(key)) under.set(key, []);
        list = under.get(key)!;
      }
      for (let a = 0; a < 6; a++) list.push(all[i + a]);
    }
    let at = always.length;
    for (const [key, index] of under) {
      this.stopgaps.set(key, { at, index });
      at += index.length;
    }
    const index = new Uint32Array(at);
    index.set(always);
    for (const s of this.stopgaps.values()) index.set(s.index, s.at);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.far = new THREE.Mesh(g, material(part(f.x0, f.y0, (f.nx - 1) * f.cell, (f.ny - 1) * f.cell), this.detail));
    // Slightly low, so small mismatches along the seam stay hidden.
    this.far.position.copy(toScene(f.x0, f.y0, -0.3));
  }

  /** Every material, whether in use now or not */
  get materials() { return this.chunks.map((c) => c.material); }

  /** Show or hide the coarse land where a chunk goes. */
  private fill(key: string, on: boolean) {
    const s = this.stopgaps.get(key);
    if (!s) return;
    const index = this.far.geometry.getIndex()!;
    if (on) (index.array as Uint32Array).set(s.index, s.at);
    else index.array.fill(0, s.at, s.at + s.index.length);
    index.addUpdateRange(s.at, s.index.length);
    index.needsUpdate = true;
  }

  *make(square: Square): Making {
    for (const { key, heights } of square.ground) {
      const c = this.byKey.get(key)!;
      const n = this.size / c.cell + 1;
      const mesh = new THREE.Mesh(grid(this.layouts, n, n, c.cell, heights), c.material);
      mesh.position.set(c.centre.x - this.size / 2, 0, c.centre.z + this.size / 2);
      mesh.receiveShadow = true;
      this.fill(key, false);
      yield mesh;
    }
  }

  /** The chunks of a square are going. */
  leave(square: Square) {
    for (const { key } of square.ground) this.fill(key, true);
  }

  dispose() {
    this.closed = true;
    this.detail.dispose();
    for (const c of this.chunks) {
      c.base.dispose();
      if (c.photo) this.unload(c.photo);
    }
    this.coarse.dispose();
    (this.coarse.image as ImageBitmap).close();
  }

  private unload(t: THREE.Texture) {
    t.dispose();
    (t.image as ImageBitmap).close();
  }

  /** Drape the photos over roofs: triangles in scene coordinates, cut where they cross between photos. */
  *roofs(points: THREE.Vector3[]): Making {
    const pieces = new Map<Chunk, { pos: number[]; uv: number[] }>();
    const { size } = this;
    for (let t = 0; t < points.length; t += 3) {
      if (t % 600 === 597) yield;
      const tri = points.slice(t, t + 3);
      const [xs, zs] = [tri.map((p) => p.x / size), tri.map((p) => -p.z / size)];
      for (let kx = Math.floor(Math.min(...xs)); kx <= Math.floor(Math.max(...xs)); kx++) {
        for (let ky = Math.floor(Math.min(...zs)); ky <= Math.floor(Math.max(...zs)); ky++) {
          const c = this.byKey.get(`${kx}_${ky}`);
          if (!c) continue;
          let part = clip(tri, (p) => p.x - kx * size);
          part = clip(part, (p) => (kx + 1) * size - p.x);
          part = clip(part, (p) => -p.z - ky * size);
          part = clip(part, (p) => (ky + 1) * size + p.z);
          if (!pieces.has(c)) pieces.set(c, { pos: [], uv: [] });
          const { pos, uv } = pieces.get(c)!;
          for (let i = 2; i < part.length; i++) {
            for (const p of [part[0], part[i - 1], part[i]]) {
              const [x, z] = [p.x - kx * size, p.z + ky * size];
              pos.push(x, p.y, z);
              uv.push(x / size, -z / size);
            }
          }
        }
      }
    }
    for (const [c, { pos, uv }] of pieces) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, c.material);
      m.position.set(c.centre.x - size / 2, 0, c.centre.z + size / 2);
      m.castShadow = m.receiveShadow = true;
      yield m;
    }
  }

  /** Load sharp photos around the camera, nearest first, and drop those left behind. */
  update(eye: THREE.Vector3) {
    let next: Chunk | null = null;
    let best = LOAD;
    let waiting = false;
    for (const c of this.chunks) {
      const d = Math.hypot(c.centre.x - eye.x, c.centre.z - eye.z);
      if (c.photo && d > UNLOAD) {
        c.material.map = c.base;
        this.unload(c.photo);
        c.photo = null;
      }
      if (!c.photo && !c.failed && d < LOAD) waiting = true;
      if (!c.photo && !c.loading && d < best) { best = d; next = c; }
    }
    this.sharp = !waiting;
    // One start per frame keeps uploads from bunching together.
    if (next && this.busy < AT_ONCE) void this.sharpen(next);
  }

  private async sharpen(c: Chunk) {
    c.loading = true;
    this.busy++;
    try {
      const photo = await load(`${this.photos}/${c.key}.webp`, this.anisotropy);
      if (this.closed) { this.unload(photo); return; }
      c.photo = photo;
      c.material.map = c.photo;
      c.loading = false;
    } catch (e) {
      // Leave it marked as loading so a missing file is not requested every frame.
      c.failed = true;
      console.error(`No aerial photo for ${c.key}`, e);
    } finally {
      this.busy--;
    }
  }
}
