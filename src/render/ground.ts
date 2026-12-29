import * as THREE from 'three';
import type { WorldData } from './load';
import { toScene } from './world';

/** Sharp photos load within this distance of the camera, and unload beyond the second, m. */
const LOAD = 1300;
const UNLOAD = 1700;
const AT_ONCE = 4;

interface Chunk {
  key: string;
  centre: THREE.Vector3;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** The coarse photo, shown until the sharp one arrives */
  base: THREE.Texture;
  photo: THREE.Texture | null;
  loading: boolean;
}

/** Regular grids of the same size share their triangles and texture coordinates. */
const shared = new Map<string, { index: THREE.BufferAttribute; uv: THREE.BufferAttribute }>();
function layout(nx: number, ny: number) {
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
    l = { index: new THREE.BufferAttribute(index, 1), uv: new THREE.BufferAttribute(uv, 2) };
    shared.set(key, l);
  }
  return l;
}

/** Heights run west to east, then south to north. */
function grid(nx: number, ny: number, cell: number, heights: Float32Array) {
  const pos = new Float32Array(nx * ny * 3);
  for (let j = 0, i = 0; j < ny; j++) for (let k = 0; k < nx; k++, i++) pos.set([k * cell, heights[i], -j * cell], i * 3);
  const { index, uv } = layout(nx, ny);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', uv);
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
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
  const m = new THREE.MeshStandardMaterial({ map, roughness: 1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.detail = { value: detail };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;\nuniform sampler2D detail;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float away = distance(vGround, cameraPosition);
        float close = texture2D(detail, vGround.xz / 5.0).r - 0.5;
        float wide = texture2D(detail, vGround.zx / 37.0).r - 0.5;
        diffuseColor.rgb *= 1.0 + 1.5 * close * (1.0 - smoothstep(20.0, 140.0, away))
          + 0.7 * wide * (1.0 - smoothstep(100.0, 500.0, away));`);
  };
  return m;
}

export class Ground {
  readonly group = new THREE.Group();
  private readonly chunks: Chunk[] = [];
  private readonly loader = new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY' });
  private readonly anisotropy: number;
  private busy = 0;

  static async create(data: WorldData, renderer: THREE.WebGLRenderer) {
    const ground = new Ground(renderer);
    ground.build(data, await ground.load('far'));
    return ground;
  }

  private constructor(renderer: THREE.WebGLRenderer) {
    this.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  }

  private async load(name: string) {
    const t = new THREE.Texture(await this.loader.loadAsync(`/route/photo/${name}.jpg`));
    t.flipY = false; // the loader has already flipped it
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = this.anisotropy;
    t.needsUpdate = true;
    return t;
  }

  private build({ file, near, far }: WorldData, coarse: THREE.Texture) {
    const { chunk, keys, cells, photo, far: f } = file.terrain;
    const detail = grain();
    // The part of the coarse photo that covers a rectangle. Copies share one image on the GPU.
    const part = (x: number, y: number, w: number, h: number) => {
      const t = coarse.clone();
      t.repeat.set(w / (photo.x1 - photo.x0), h / (photo.y1 - photo.y0));
      t.offset.set((x - photo.x0) / (photo.x1 - photo.x0), (y - photo.y0) / (photo.y1 - photo.y0));
      return t;
    };
    let start = 0;
    keys.forEach(([kx, ky], c) => {
      const n = chunk / cells[c] + 1;
      const base = part(kx * chunk, ky * chunk, chunk, chunk);
      const mesh = new THREE.Mesh(grid(n, n, cells[c], near.subarray(start, start += n * n)), material(base, detail));
      mesh.position.copy(toScene(kx * chunk, ky * chunk, 0));
      mesh.receiveShadow = true;
      this.group.add(mesh);
      const centre = toScene((kx + 0.5) * chunk, (ky + 0.5) * chunk, 0);
      this.chunks.push({ key: `${kx}_${ky}`, centre, mesh, base, photo: null, loading: false });
    });

    const covered = new Set(keys.map((k) => k.join()));
    const g = grid(f.nx, f.ny, f.cell, far);
    const all = g.getIndex()!.array;
    const index: number[] = [];
    for (let i = 0; i < all.length; i += 6) {
      const [k, j] = [all[i] % f.nx, Math.floor(all[i] / f.nx)];
      const key = [Math.floor((f.x0 + (k + 0.5) * f.cell) / chunk), Math.floor((f.y0 + (j + 0.5) * f.cell) / chunk)].join();
      if (!covered.has(key)) for (let a = 0; a < 6; a++) index.push(all[i + a]);
    }
    g.setIndex(index);
    const mesh = new THREE.Mesh(g, material(part(f.x0, f.y0, (f.nx - 1) * f.cell, (f.ny - 1) * f.cell), detail));
    // Slightly low, so small mismatches along the seam stay hidden.
    mesh.position.copy(toScene(f.x0, f.y0, -0.3));
    this.group.add(mesh);
    this.group.updateMatrixWorld(true);
    this.group.traverse((o) => { o.matrixAutoUpdate = false; });
  }

  /** Load sharp photos around the camera, nearest first, and drop those left behind. */
  update(eye: THREE.Vector3) {
    let next: Chunk | null = null;
    let best = LOAD;
    for (const c of this.chunks) {
      const d = Math.hypot(c.centre.x - eye.x, c.centre.z - eye.z);
      if (c.photo && d > UNLOAD) {
        c.mesh.material.map = c.base;
        c.photo.dispose();
        (c.photo.image as ImageBitmap).close();
        c.photo = null;
      }
      if (!c.photo && !c.loading && d < best) { best = d; next = c; }
    }
    // One start per frame keeps uploads from bunching together.
    if (next && this.busy < AT_ONCE) void this.sharpen(next);
  }

  private async sharpen(c: Chunk) {
    c.loading = true;
    this.busy++;
    try {
      c.photo = await this.load(c.key);
      c.mesh.material.map = c.photo;
      c.loading = false;
    } catch (e) {
      // Leave it marked as loading so a missing file is not requested every frame.
      console.error(`No aerial photo for ${c.key}`, e);
    } finally {
      this.busy--;
    }
  }
}
