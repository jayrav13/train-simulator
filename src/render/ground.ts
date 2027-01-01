import * as THREE from 'three';
import type { RouteFile } from '../route-file';
import { bytesOf, Outdated } from '../files';
import { photoAt, type WorldData } from './load';
import { keepOnCard, share } from './free';
import { toScene, type Making } from './geometry';
import { corners, EDGE, paint, PLACE, split } from './streets';
import { HOLE, mouthsOf } from './tunnels';
import type { Square } from './world-file';

/** Sharp photos load within this distance of the camera, and unload beyond the second, m. */
const LOAD = 1300;
const UNLOAD = 1700;
export const AT_ONCE = 4;
/** Beyond that a small photo stands in for the sharp one, out to here, m. */
const SMALL = [4200, 4800];
/** A photo that did not arrive is asked for again after so many seconds, each time later, and then no more until the camera comes back here or the browser is online again. */
const AGAIN = [3, 10, 30, 90, 270];
/** Drawn streets give way to those in the photo between these distances, as cars and shadows matter less there, m */
const STREETS = [260, 600];
/** Their pictures go to the graphics card when the edge of their chunk is this near, m: about 2 s before the first can be seen, at 125 mph and 2x */
const PAVE = 800;

interface Chunk {
  key: string;
  centre: THREE.Vector3;
  material: THREE.MeshStandardMaterial;
  /** Grid spacing, m */
  cell: number;
  /** The coarse photo, shown until the sharp one arrives */
  base: THREE.Texture;
  photo: THREE.Texture | null;
  small: THREE.Texture | null;
  /** Where the streets are, once the camera is near and while the square it belongs to is loaded */
  streets: { value: THREE.Texture };
  /** The picture for that, until the camera is near */
  painted: THREE.Texture | null;
  /** The sharp one is on its way, and the small one */
  loading: boolean;
  fetching?: boolean;
  /** Those that did not arrive: how often, and when to ask again, ms */
  lost: { [kind in 'photo' | 'small']?: { times: number; again: number } };
}

/** Regular grids of the same size share their triangles and texture coordinates. */
type Layouts = Map<string, { index: THREE.BufferAttribute; uv: THREE.BufferAttribute }>;
function triangles(nx: number, ny: number) {
  const index = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let t = 0;
  for (let j = 0, i = 0; j < ny; j++) {
    for (let k = 0; k < nx; k++, i++) {
      if (j === ny - 1 || k === nx - 1) continue;
      index.set([i, i + 1, i + nx, i + 1, i + nx + 1, i + nx], t);
      t += 6;
    }
  }
  return index;
}

/** Texture coordinates that run from 0 to 1 over the grid */
function spread(nx: number, ny: number) {
  const uv = new Float32Array(nx * ny * 2);
  for (let j = 0, i = 0; j < ny; j++) {
    for (let k = 0; k < nx; k++, i += 2) { uv[i] = k / (nx - 1); uv[i + 1] = j / (ny - 1); }
  }
  return uv;
}

function layout(shared: Layouts, nx: number, ny: number) {
  const key = `${nx},${ny}`;
  let l = shared.get(key);
  if (!l) {
    l = { index: share(new THREE.BufferAttribute(triangles(nx, ny), 1)), uv: share(new THREE.BufferAttribute(spread(nx, ny), 2)) };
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

/** The ground with some of its squares replaced by pieces, which are low on one side of a wall and high on the other */
function* walled(g: THREE.BufferGeometry, n: number, cell: number, pieces: number[][]): Generator<undefined, THREE.BufferGeometry> {
  const whole = (a: string) => g.getAttribute(a).array as Float32Array;
  const heights = whole('position');
  // Triangles and texture coordinates are made anew, as those that chunks share are forgotten once the graphics card has them.
  const gone = new Set(pieces.map(([i, j]) => j * n + i));
  const all = triangles(n, n);
  // Slopes beside a wall are measured on its own side only.
  const beside = new Set<number>();
  for (const i of gone) for (const k of [i, i + 1, i + n, i + n + 1]) beside.add(k);
  const index: number[] = [];
  const near: number[] = [];
  let kept = 0;
  for (let i = 0; i < all.length; i += 6) {
    if (i % 90_000 === 0) yield;
    if (gone.has(all[i])) continue;
    all.copyWithin(kept, i, i + 6);
    kept += 6;
    const at = all[kept - 6];
    if (beside.has(at) || beside.has(at + 1) || beside.has(at + n) || beside.has(at + n + 1)) for (let k = kept - 6; k < kept; k++) near.push(all[k]);
  }
  const [pos, uv]: number[][] = [[], []];
  for (const [k, piece] of pieces.entries()) {
    // A chunk by a yard can have well over a thousand.
    if (k % 300 === 0) yield;
    const [i, j] = piece;
    const own = new Map<string, number>();
    const at = ([x, y, z]: [number, number, number]) => {
      // Its corners are those of the squares around it, so that light runs on without a seam.
      const [u, v] = [x / cell, y / cell];
      const corner = (j + v) * n + i + u;
      // A wall can end so close to one that they are the same to the centimetre.
      if (u % 1 === 0 && v % 1 === 0 && Math.abs(heights[corner * 3 + 1] - z) < 0.02) return corner;
      const key = `${x},${y}`;
      if (!own.has(key)) {
        own.set(key, n * n + pos.length / 3);
        pos.push(i * cell + x, z, -(j * cell + y));
        uv.push((i + u) / (n - 1), (j + v) / (n - 1));
      }
      return own.get(key)!;
    };
    for (const t of split(corners(piece))) index.push(...t.map(at));
  }
  yield;
  const joined = (a: Float32Array, more: ArrayLike<number>) => { const out = new Float32Array(a.length + more.length); out.set(a); out.set(more, a.length); return out; };
  const position = joined(heights, pos);
  const normal = joined(whole('normal'), new Float32Array(pos.length));
  for (const k of beside) normal.fill(0, k * 3, k * 3 + 3);
  const [a, b, c] = Array.from({ length: 3 }, () => new THREE.Vector3());
  for (const list of [near, index]) {
    for (let i = 0; i < list.length; i += 3) {
      [a, b, c].forEach((v, k) => v.fromArray(position, list[i + k] * 3));
      b.sub(a).cross(c.sub(a));
      for (let k = i; k < i + 3; k++) if (list[k] >= n * n || beside.has(list[k])) [b.x, b.y, b.z].forEach((v, o) => { normal[list[k] * 3 + o] += v; });
    }
  }
  const full = new Uint32Array(kept + index.length);
  full.set(all.subarray(0, kept));
  full.set(index, kept);
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(joined(spread(n, n), uv), 2));
  return out.setIndex(new THREE.BufferAttribute(full, 1));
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

/** Tiling patterns too fine for the photos: red for any ground, green for grass, blue for stones and dirt. */
function grain(): THREE.DataTexture {
  const n = 512;
  const data = new Uint8Array(n * n * 4);
  let seed = 1;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const layer = (w: number, h = w) => {
    const v = Float32Array.from({ length: w * h }, random);
    return (x: number, y: number) => {
      const [u, t] = [(x * w) / n, (y * h) / n];
      const [i, j] = [Math.floor(u), Math.floor(t)];
      const at = (a: number, b: number) => v[((j + b) % h) * w + ((i + a) % w)];
      const [p, q] = [u - i, t - j];
      return (at(0, 0) * (1 - p) + at(1, 0) * p) * (1 - q) + (at(0, 1) * (1 - p) + at(1, 1) * p) * q;
    };
  };
  const mixed = (parts: [ReturnType<typeof layer>, number][]) => (x: number, y: number) => parts.reduce((t, [f, w]) => t + w * f(x, y), 0);
  const plain = mixed([[layer(256), 0.45], [layer(128), 0.3], [layer(32), 0.25]]);
  // Tufts, and blades that lie a little across each other
  const grass = mixed([[layer(512, 128), 0.3], [layer(128, 512), 0.3], [layer(64), 0.25], [layer(20), 0.15]]);
  const dirt = mixed([[layer(512), 0.35], [layer(180), 0.4], [layer(24), 0.25]]);
  for (let i = 0; i < n * n; i++) {
    const [x, y] = [i % n, Math.floor(i / n)];
    // Pebbles stand out from finer dirt.
    const d = dirt(x, y);
    data.set([255 * plain(x, y), 255 * grass(x, y), 255 * (d > 0.58 ? Math.min(d + 0.18, 1) : d * 0.92), 255], i * 4);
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

/** Stands for a chunk without streets */
function nothing() {
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
}

function material(map: THREE.Texture, detail: THREE.Texture, streets: { value: THREE.Texture }, chunk: number) {
  // Double-sided shadows are for the roofs, which wear these too.
  const m = new THREE.MeshStandardMaterial({ map, roughness: 1, shadowSide: THREE.DoubleSide });
  Object.assign(m.userData, { polish: 0.35, gloss: 0.4 });
  const edge = (channel: string) => EDGE(chunk).replace('v', `paved.${channel}`);
  m.onBeforeCompile = (s) => {
    s.uniforms.detail = { value: detail };
    s.uniforms.streets = streets;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float roof;\nvarying float vRoof;\nvarying vec2 vPlain;\nvarying vec3 vGround;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPlain = uv;\nvRoof = roof;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGround;
        varying vec2 vPlain;
        varying float vRoof;
        uniform sampler2D detail;
        uniform sampler2D streets;
        // The photos were taken in sunlight. Lit again as they are, the land would look like snow.
        vec3 unlit(vec4 photo) {
          vec3 c = sRGBTransferEOTF(photo).rgb;
          return max(mix(vec3(dot(c, vec3(0.3, 0.6, 0.1))), c, 1.25), 0.0) * vec3(0.66, 0.63, 0.55);
        }
        float inside(float edge, float soft) { return smoothstep(-soft, soft, edge); }`)
      .replace('#include <map_fragment>', `
        vec3 color = unlit(texture2D(map, vMapUv));
        float away = distance(vGround, cameraPosition);
        float ground = 1.0 - vRoof;
        vec3 fine = texture2D(detail, vGround.xz / 2.6).rgb;
        float close = fine.r - 0.5;
        float wide = texture2D(detail, vGround.zx / 37.0).r - 0.5;
        float near = ground * (1.0 - smoothstep(25.0, 130.0, away));
        float drawn = ground * (1.0 - smoothstep(${STREETS[0].toFixed(1)}, ${STREETS[1].toFixed(1)}, away));
        // Slopes are taken outside the branches, where they are defined.
        vec2 mx = dFdx(vMapUv), my = dFdy(vMapUv), px = dFdx(vPlain), py = dFdy(vPlain);
        vec2 gx = dFdx(vGround.zx) / 11.0, gy = dFdy(vGround.zx) / 11.0;
        float soft = clamp(length(fwidth(vGround.xz)) * 0.6, 0.02, 2.0);
        // The photo without what is small: cars, painted lines, single bushes
        vec3 around = color;
        if (drawn > 0.0) around = unlit(textureGrad(map, vMapUv, mx * 22.0, my * 22.0));
        if (near > 0.0) {
          // Close by, a photo is only a blur: keep its color and draw what grows or lies there.
          color = mix(color, around, 0.35 * near);
          float green = smoothstep(0.0, 0.025, color.g - max(color.r, color.b * 1.05));
          vec3 more = textureGrad(detail, vGround.zx / 11.0, gx, gy).rgb;
          float blades = fine.g + 0.5 * more.g - 0.75;
          float stones = fine.b + 0.4 * more.b - 0.7;
          color *= 1.0 + near * mix(stones * 1.7, blades * 2.2, green);
        }
        color *= 1.0 + 1.5 * close * (1.0 - smoothstep(20.0, 140.0, away)) * (1.0 - near * 0.7)
          + 0.7 * wide * (1.0 - smoothstep(100.0, 500.0, away));

        if (drawn > 0.0) {
          vec3 paved = textureGrad(streets, ${PLACE('vPlain')}, px, py).rgb;
          if (paved.r + paved.g + paved.b > 0.0) {
            float road = ${edge('r')};
            float path = ${edge('g')};
            float lot = ${edge('b')};
            float light = clamp(dot(around, vec3(0.3333)) / 0.16, 0.75, 1.2);
            float rough = 1.0 + (0.5 * close + 0.35 * wide) * (1.0 - smoothstep(20.0, 160.0, away));
            vec3 asphalt = vec3(0.135, 0.134, 0.133) * mix(1.0, light, 0.35) * rough;
            vec3 concrete = vec3(0.34, 0.325, 0.295) * mix(1.0, light, 0.4) * rough;
            // The cars in the photo must not show through, as others stand there.
            float bays = drawn * inside(lot, max(soft, 0.35));
            color = mix(color, around, bays);
            color = mix(color, asphalt * 1.12, 0.88 * bays);
            color = mix(color, concrete, drawn * inside(path, soft));
            // A kerb a hand wide, with a gutter beside it
            color = mix(color, concrete * 1.08, drawn * inside(road + 0.32, soft) * (1.0 - inside(lot - 0.3, 0.2)) * (1.0 - smoothstep(60.0, 140.0, away)));
            color = mix(color, asphalt * mix(0.8, 1.0, smoothstep(0.0, 0.7, road)), drawn * inside(road, soft));
          }
        }
        diffuseColor.rgb *= color;`);
  };
  return m;
}

/** The chunks whose sharp photos belong around a place, nearest first */
export function photosNear({ terrain: { keys, chunk } }: RouteFile, x: number, z: number) {
  const all = keys.map(([kx, ky]) => {
    const c = toScene((kx + 0.5) * chunk, (ky + 0.5) * chunk, 0);
    return { key: `${kx}_${ky}`, d: Math.hypot(c.x - x, c.z - z) };
  });
  return all.filter(({ d }) => d < LOAD).sort((a, b) => a.d - b.d).map(({ key }) => key);
}

const decoded = (bytes: Uint8Array<ArrayBuffer>) => createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { imageOrientation: 'flipY', colorSpaceConversion: 'none' });

/** A photo, or the texture for one that is still to come */
function textureOf(photo: ImageBitmap | undefined, anisotropy: number) {
  const t = new THREE.Texture(photo);
  t.flipY = false; // it is flipped already
  // Not marked as sRGB: copying one of these to the graphics card in that format takes about
  // 29 ms, against 3 ms like this. The shader converts the colours instead.
  t.anisotropy = anisotropy;
  if (photo) t.needsUpdate = true;
  return t;
}

export class Ground {
  /** The land out to the horizon, coarse, which also fills in for chunks that are not there */
  readonly far: THREE.Mesh;
  private readonly chunks: Chunk[] = [];
  private readonly region: string;
  private readonly early: WorldData['early'];
  private readonly detail = grain();
  private readonly none = nothing();
  private readonly file: RouteFile;
  private readonly mouths: ReturnType<typeof mouthsOf>;
  private busy = 0;
  private closed = false;
  /** Whether something looks different since this was last set to false */
  changed = false;
  /** Whether every chunk near the camera has its sharp photo and its streets */
  sharp = false;
  private readonly size: number;
  private readonly byKey = new Map<string, Chunk>();
  private readonly layouts: Layouts = new Map();
  /** For each chunk, the triangles of the coarse land that it replaces, and where they are in the index of `gaps` */
  private readonly stopgaps = new Map<string, { at: number; index: number[] }>();
  /** The part of the coarse land where chunks come and go. It is apart from the rest because changing a short list was measured to hold up a frame less than changing the same few triangles in one of 52 MB. Why is not known for sure, as only what changed is sent either way. */
  private readonly gaps: THREE.Mesh;

  /** Settled once the coarse photo is on the graphics card, or cannot be: nothing may be drawn before. */
  whole: Promise<void> = Promise.resolve();

  /** The land is made while its coarse photo is still coming and being read, which takes about a second. */
  static create(data: WorldData, renderer: THREE.WebGLRenderer) {
    const anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    const ground = new Ground(data, textureOf(undefined, anisotropy), anisotropy, (t) => renderer.initTexture(t));
    ground.whole = ground.cover(data.photo!);
    // `settle` hears of an error.
    ground.whole.catch(() => {});
    delete data.photo; // the page needs it no more
    return ground;
  }

  private async cover(coming: Promise<Uint8Array<ArrayBuffer>>) {
    const photo = await decoded(await coming);
    if (this.closed) return photo.close();
    // All copies share it, and were made before: each new one would ask for the picture to be sent once more.
    this.coarse.image = photo;
    this.coarse.needsUpdate = true;
    this.give(this.coarse);
  }

  private constructor({ region, file, line, far, early }: WorldData, private readonly coarse: THREE.Texture, private readonly anisotropy: number, private readonly send: (t: THREE.Texture) => void = () => {}) {
    this.region = region;
    this.early = early;
    this.file = file;
    this.mouths = mouthsOf({ file, line });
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
      const streets = { value: this.none as THREE.Texture };
      const entry: Chunk = {
        key: `${kx}_${ky}`, centre, material: material(base, this.detail, streets, chunk), cell: cells[i], base, streets, painted: null, photo: null, small: null, loading: false, lost: {},
      };
      this.chunks.push(entry);
      this.byKey.set(entry.key, entry);
    });

    // Nothing else has a grid of this size to share.
    const g = grid(new Map(), f.nx, f.ny, f.cell, far);
    const all = g.getIndex()!.array as Uint32Array;
    let always = 0;
    let at = 0;
    for (let i = 0; i < all.length; i += 6) {
      const [k, j] = [all[i] % f.nx, Math.floor(all[i] / f.nx)];
      const key = `${Math.floor((f.x0 + (k + 0.5) * f.cell) / chunk)}_${Math.floor((f.y0 + (j + 0.5) * f.cell) / chunk)}`;
      if (!this.byKey.has(key)) {
        all.copyWithin(always, i, i + 6);
        always += 6;
        continue;
      }
      if (!this.stopgaps.has(key)) this.stopgaps.set(key, { at: 0, index: [] });
      this.stopgaps.get(key)!.index.push(...all.subarray(i, i + 6));
    }
    for (const s of this.stopgaps.values()) {
      s.at = at;
      at += s.index.length;
    }
    const index = new Uint32Array(at);
    for (const s of this.stopgaps.values()) index.set(s.index, s.at);
    g.setIndex(new THREE.BufferAttribute(all.slice(0, always), 1));
    this.far = new THREE.Mesh(g, material(part(f.x0, f.y0, (f.nx - 1) * f.cell, (f.ny - 1) * f.cell), this.detail, { value: this.none }, chunk));
    // Slightly low, so small mismatches along the seam stay hidden.
    this.far.position.copy(toScene(f.x0, f.y0, -0.3));
    const between = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) between.setAttribute(name, a);
    between.setIndex(new THREE.BufferAttribute(index, 1).setUsage(THREE.DynamicDrawUsage));
    this.gaps = new THREE.Mesh(between, this.far.material);
    this.far.add(this.gaps);
    keepOnCard(this.far);
    globalThis.addEventListener?.('online', this.online);
  }

  /** What was lost while the connection was down is worth asking for at once. */
  private readonly online = () => { for (const c of this.chunks) c.lost = {}; };

  /** Every material, whether in use now or not */
  get materials() { return this.chunks.map((c) => c.material); }

  /** Show or hide the coarse land where a chunk goes. */
  private fill(key: string, on: boolean) {
    const s = this.stopgaps.get(key);
    if (!s) return;
    const index = this.gaps.geometry.getIndex()!;
    if (on) (index.array as Uint32Array).set(s.index, s.at);
    else index.array.fill(0, s.at, s.at + s.index.length);
    index.addUpdateRange(s.at, s.index.length);
    index.needsUpdate = true;
  }

  /** The land rises from the track to the hill at the mouth of a tunnel. That step is left out, for the train to go in. */
  private opened(g: THREE.BufferGeometry, n: number, x0: number, y0: number) {
    const near = this.mouths.filter(({ x, y }) => x > x0 - 20 && x < x0 + this.size + 20 && y > y0 - 20 && y < y0 + this.size + 20);
    if (!near.length) return g;
    // Not from the shape: it shares its triangles, and those are forgotten once the graphics card has them.
    const [index, pos] = [g.getIndex() === this.layouts.get(`${n},${n}`)?.index ? triangles(n, n) : g.getIndex()!.array, g.getAttribute('position')];
    const kept: number[] = [];
    for (let i = 0; i < index.length; i += 3) {
      const three = [index[i], index[i + 1], index[i + 2]];
      const h = three.map((k) => pos.getY(k));
      const [x, y] = [0, 1].map((a) => three.reduce((t, k) => t + (a ? y0 - pos.getZ(k) : x0 + pos.getX(k)) / 3, 0));
      const gone = Math.max(...h) - Math.min(...h) > 1.5 && near.some((m) => {
        const [u, v] = [(x - m.x) * m.dx + (y - m.y) * m.dy, (y - m.y) * m.dx - (x - m.x) * m.dy];
        return Math.abs(u) < HOLE && Math.abs(v) < m.half + 1.5;
      });
      if (!gone) kept.push(...three);
    }
    return g.setIndex(kept);
  }

  *make(square: Square, at: [number, number]): Making {
    for (const { key, heights } of square.ground) {
      const c = this.byKey.get(key)!;
      const n = this.size / c.cell + 1;
      const [x0, y0] = [c.centre.x - this.size / 2, -c.centre.z - this.size / 2];
      const cut = square.cuts?.find(([x, y]) => `${x}_${y}` === key);
      const whole = grid(this.layouts, n, n, c.cell, heights);
      const mesh = new THREE.Mesh(this.opened(cut ? yield* walled(whole, n, c.cell, cut[2]) : whole, n, x0, y0), c.material);
      mesh.position.set(c.centre.x - this.size / 2, 0, c.centre.z + this.size / 2);
      mesh.receiveShadow = true;
      // Only once it is in the scene, as it may wait outside for its programs: there would be a hole until then.
      mesh.addEventListener('added', () => { this.fill(key, false); });
      yield mesh;
    }
    for (const done of paint(square, at, this.file)) {
      if (done) this.byKey.get(done.key)!.painted = done.texture;
      yield;
    }
  }

  /** The chunks of a square are going. */
  leave(square: Square) {
    for (const { key } of square.ground) {
      this.fill(key, true);
      this.unpave(this.byKey.get(key)!);
    }
  }

  private unpave(c: Chunk) {
    if (c.streets.value !== this.none) c.streets.value.dispose();
    c.streets.value = this.none;
    c.painted = null; // the graphics card never had it
  }

  dispose() {
    this.closed = true;
    globalThis.removeEventListener?.('online', this.online);
    this.detail.dispose();
    for (const c of this.chunks) {
      c.base.dispose();
      this.unpave(c);
      if (c.small) this.unload(c.small);
      if (c.photo) this.unload(c.photo);
    }
    this.none.dispose();
    this.unload(this.coarse);
  }

  /**
   * Put a photo on the graphics card and let go of the one in the page, which takes as much memory again. It cannot be
   * sent a second time: afterwards nothing may ask for that, as `needsUpdate`, `clone` and other filters or edges do.
   */
  private give(photo: THREE.Texture) {
    this.send(photo);
    (photo.image as ImageBitmap).close();
  }

  private unload(t: THREE.Texture) {
    t.dispose();
    // The coarse one may never have come.
    (t.image as ImageBitmap | undefined)?.close();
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
      g.setAttribute('roof', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(1), 1));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, c.material);
      m.position.set(c.centre.x - size / 2, 0, c.centre.z + size / 2);
      m.castShadow = m.receiveShadow = true;
      yield m;
    }
  }

  /** Send the picture of the streets of the nearest chunk that comes close, one in each frame. Tells whether one was left to send. */
  private pave(eye: THREE.Vector3) {
    let next: Chunk | null = null;
    let best = PAVE;
    for (const c of this.chunks) {
      if (!c.painted) continue;
      const [dx, dz] = [c.centre.x - eye.x, c.centre.z - eye.z].map((d) => Math.max(Math.abs(d) - this.size / 2, 0));
      const d = Math.hypot(dx, dz);
      if (d < best) { best = d; next = c; }
    }
    if (!next?.painted) return false;
    this.send(next.painted);
    next.streets.value = next.painted;
    next.painted = null;
    this.changed = true;
    return true;
  }

  private wear(c: Chunk, photo: THREE.Texture) {
    c.material.map = photo;
    this.changed = true;
  }

  private async photo(key: string) {
    const path = photoAt(this.region, key);
    return textureOf(await decoded(await (this.early?.take(path) ?? bytesOf(path))), this.anisotropy);
  }

  /** Load sharp photos around the camera, nearest first, and drop those left behind. `first` leaves out the small ones further away, which nothing waits for. */
  update(eye: THREE.Vector3, first = false) {
    let next: Chunk | null = null;
    let best = LOAD;
    let waiting = this.pave(eye);
    let blurred: Chunk | null = null;
    let rough = SMALL[0];
    const now = performance.now();
    const due = (lost?: { again: number }) => !lost || now >= lost.again;
    for (const c of this.chunks) {
      const d = Math.hypot(c.centre.x - eye.x, c.centre.z - eye.z);
      if (c.photo && d > UNLOAD) {
        this.wear(c, c.small ?? c.base);
        this.unload(c.photo);
        c.photo = null;
      }
      if (c.small && d > SMALL[1]) {
        this.wear(c, c.base);
        this.unload(c.small);
        c.small = null;
      }
      if (d > UNLOAD) delete c.lost.photo;
      if (d > SMALL[1]) delete c.lost.small;
      if (!c.small && !c.fetching && d < rough && due(c.lost.small)) { rough = d; blurred = c; }
      // A trip does not wait for what failed once.
      if (!c.photo && !c.lost.photo && d < LOAD) waiting = true;
      if (!c.photo && !c.loading && d < best && due(c.lost.photo)) { best = d; next = c; }
    }
    this.sharp = !waiting;
    // One start per frame keeps uploads from bunching together.
    if (this.busy >= AT_ONCE) return;
    if (next) void this.sharpen(next);
    else if (blurred && !first) void this.fetchSmall(blurred);
  }

  /** A photo did not arrive. A file that is not there at all looks the same, so the tries come to an end. */
  private miss(c: Chunk, kind: 'photo' | 'small', error: unknown) {
    if (this.closed) return;
    const times = (c.lost[kind]?.times ?? 0) + 1;
    // What this page is too old for does not come by asking again.
    const pause = error instanceof Outdated ? Infinity : AGAIN[times - 1] ?? Infinity;
    c.lost[kind] = { times, again: performance.now() + pause * 1000 };
    console.warn(`No ${kind === 'small' ? 'small' : 'aerial'} photo for ${c.key}, try ${times}. ${pause < Infinity ? `Again in ${pause} s` : 'Not asking again'}`, error);
  }

  private async fetchSmall(c: Chunk) {
    c.fetching = true;
    this.busy++;
    try {
      const small = await this.photo(`${c.key}.small`);
      if (this.closed) { this.unload(small); return; }
      this.give(small);
      c.small = small;
      if (!c.photo) this.wear(c, small);
      c.fetching = false;
    } catch (e) {
      c.fetching = false;
      this.miss(c, 'small', e);
    } finally {
      this.busy--;
    }
  }

  private async sharpen(c: Chunk) {
    c.loading = true;
    this.busy++;
    try {
      const photo = await this.photo(c.key);
      if (this.closed) { this.unload(photo); return; }
      this.give(photo);
      c.photo = photo;
      this.wear(c, photo);
      c.loading = false;
    } catch (e) {
      c.loading = false;
      this.miss(c, 'photo', e);
    } finally {
      this.busy--;
    }
  }
}
