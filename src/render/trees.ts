import * as THREE from 'three';
import { share } from './free';
import type { Making } from './geometry';
import { SUN } from './haze';
import { leaves, random } from './textures';
import { TREE_FIELDS as FIELDS, type Square } from './world-file';

/** Full trees stand within this distance of the camera, m; beyond it each is a single picture. */
const NEAR = 130;
const BLEND = 18;
const SHAPES = 3;
const MOST = 2600; // full trees of each shape
const GRID = 40;

/** Crowns `width` across for every metre of height. */
const FORMS = [{ width: 0.74, base: 0.08 }, { width: 0.6, base: 0.05 }, { width: 0.86, base: 0.12 }];

/** A tree 1 m tall: sprays of leaves around a crown, with normals that shade it as one round mass. */
function crown(shape: number) {
  const { width, base } = FORMS[shape];
  const r = random(shape * 977 + 5);
  const [pos, normal, uv, color]: number[][] = [[], [], [], []];
  const middle = new THREE.Vector3(0, base + (1 - base) / 2, 0);
  const size = new THREE.Vector3(width / 2, (1 - base) / 2, width / 2);
  const m = new THREE.Matrix4();
  const e = new THREE.Euler();
  // A few lobes make the outline uneven.
  const lobes = Array.from({ length: 7 }, () => new THREE.Vector3(r() - 0.5, r() * 0.9 - 0.4, r() - 0.5).multiplyScalar(0.9));
  for (let i = 0; i < 100; i++) {
    const lobe = lobes[i % lobes.length];
    const d = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(0.3 + 0.28 * r()).add(lobe);
    if (d.length() > 0.86) d.setLength(0.86);
    const depth = d.length();
    const c = d.clone().multiply(size).add(middle);
    const half = 0.085 + 0.055 * r();
    m.makeRotationFromEuler(e.set(r() * 6.28, r() * 6.28, r() * 6.28));
    const out = d.clone().normalize().multiplyScalar(0.85).add(new THREE.Vector3(0, 0.35, 0)).normalize();
    // Darker inside and underneath.
    const shade = 0.5 + 0.38 * depth + 0.22 * d.y;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector3(x * half, y * half, 0).applyMatrix4(m).add(c));
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(corners[k].x, corners[k].y, corners[k].z);
      normal.push(out.x, out.y, out.z);
      uv.push(k === 1 || k === 2 ? 1 : 0, k > 1 ? 1 : 0);
      color.push(shade, shade, shade);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g;
}

/** How far away the camera's subject is, m. Trees in front of it dissolve; 0 leaves them all. */
const subject = { value: 0 };
/** Where the camera is; the shadow pass has no other way to know. */
const viewer = { value: new THREE.Vector3() };
/** Shared by both versions: hides leaves right in front of the lens or between it and its subject. */
const SEE_THROUGH = `
  if (subject > 0.0) {
    float deep = max(vViewPosition.z, 0.01);
    float hide = (1.0 - smoothstep(0.25, 0.5, length(vViewPosition.xy) / deep)) * (1.0 - smoothstep(0.75, 0.95, deep / subject));
    if (max(hide, 1.0 - smoothstep(3.0, 8.0, deep)) > DITHER) discard;
  }`;
/** Same threshold pattern for both versions, so one dissolves into the other. */
const DITHER = 'fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))';

/** Pictures of the full trees, side by side, for use in the distance. */
function pictures(renderer: THREE.WebGLRenderer, crowns: THREE.BufferGeometry[], trunk: THREE.BufferGeometry, map: THREE.Texture) {
  const size = 256;
  const target = new THREE.WebGLRenderTarget(size * SHAPES, size, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, type: THREE.HalfFloatType });
  target.texture.anisotropy = 4;
  const scene = new THREE.Scene();
  const leaf = new THREE.MeshBasicMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide });
  // The tint multiplies leaves and bark alike, so the trunk is only darkened.
  const bark = new THREE.MeshBasicMaterial({ color: 0x4a4540 });
  crowns.forEach((c, i) => {
    for (const mesh of [new THREE.Mesh(c, leaf), new THREE.Mesh(trunk, bark)]) {
      mesh.position.x = i;
      scene.add(mesh);
    }
  });
  const camera = new THREE.OrthographicCamera(-0.5, SHAPES - 0.5, 1, 0, 0, 10);
  camera.position.z = 5;
  const color = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  renderer.setClearColor(0x6a6a5c, 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.setClearColor(color, alpha);
  leaf.dispose();
  bark.dispose();
  return target;
}

/** Trees of one square, with those in each small area listed together so that near ones are found quickly. */
interface Wood { list: Float32Array; cells: Map<string, number[]> }

export class Trees {
  /** The full trees, which follow the camera */
  readonly group = new THREE.Group();
  private readonly woods = new Map<Square, Wood>();
  private readonly crowns: THREE.InstancedMesh[] = [];
  private readonly trunks: THREE.InstancedMesh[] = [];
  private readonly drawn = new THREE.Vector3(Infinity, 0, 0);
  private readonly quad: THREE.BufferGeometry;
  private readonly material: THREE.Material;
  private readonly shadow: THREE.MeshDepthMaterial;
  private readonly pictures: THREE.WebGLRenderTarget;

  constructor(renderer: THREE.WebGLRenderer) {
    const map = leaves();
    const shapes = Array.from({ length: SHAPES }, (_, i) => crown(i));
    const trunk = new THREE.CylinderGeometry(0.008, 0.02, 0.62, 6).translate(0, 0.27, 0);
    this.near(shapes, trunk, map);
    this.pictures = pictures(renderer, shapes, trunk, map);
    ({ quad: this.quad, material: this.material, shadow: this.shadow } = this.far(this.pictures.texture));
  }

  private near(shapes: THREE.BufferGeometry[], trunk: THREE.BufferGeometry, map: THREE.Texture) {
    // Matte: leaves point every way, so they never mirror the sky, and there are many to draw.
    const leaf = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide });
    const bark = new THREE.MeshLambertMaterial({ color: 0x48443d });
    for (const m of [leaf, bark]) {
      m.onBeforeCompile = (s) => {
        s.uniforms.subject = subject;
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vAway;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAway = distance((modelMatrix * instanceMatrix[3]).xz, cameraPosition.xz);');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vAway;\nuniform float subject;')
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
            if (smoothstep(${(NEAR - BLEND).toFixed(1)}, ${NEAR.toFixed(1)}, vAway) > ${DITHER}) discard;
            ${SEE_THROUGH.replace('DITHER', DITHER)}`)
          // Both faces of a leaf use the crown's own normal.
          .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
      };
    }
    for (const shape of shapes) {
      for (const [g, m, to] of [[shape, leaf, this.crowns], [trunk, bark, this.trunks]] as const) {
        const mesh = new THREE.InstancedMesh(g, m, MOST);
        mesh.count = 0;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false; // they always surround the camera
        to.push(mesh);
        this.group.add(mesh);
      }
    }
    for (const c of this.crowns) c.setColorAt(0, new THREE.Color());
  }

  /** What distant trees are drawn with */
  private far(map: THREE.Texture) {
    // Lit like a round crown: normals lean out towards the edges.
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    for (const a of [quad.index!, ...Object.values(quad.attributes)]) share(a as THREE.BufferAttribute);
    // By default only the backs of things cast shadows, and the shadow picture always faces the sun.
    const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.4, shadowSide: THREE.DoubleSide });
    material.onBeforeCompile = (s) => {
      s.uniforms.subject = subject;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 spot;\nattribute vec3 tint;\nattribute float shape;\nvarying float vAway;\nvarying vec3 vTint;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((uv.x + shape) / ${SHAPES.toFixed(1)}, uv.y);\nvTint = tint;`)
        .replace('#include <beginnormal_vertex>', `
          vec3 root = (modelMatrix * vec4(spot.xyz, 1.0)).xyz;
          vec2 view = cameraPosition.xz - root.xz;
          vAway = length(view);
          vec3 toEye = vec3(view.x, 0.0, view.y) / max(vAway, 0.01);
          vec3 side = vec3(toEye.z, 0.0, -toEye.x);
          vec3 objectNormal = normalize(toEye * 0.55 + side * position.x * 1.1 + vec3(0.0, position.y + 0.05, 0.0));`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = spot.xyz + (side * position.x + vec3(0.0, position.y, 0.0)) * spot.w;
          if (vAway < ${(NEAR - BLEND).toFixed(1)}) transformed = spot.xyz;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAway;\nvarying vec3 vTint;\nuniform float subject;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vTint;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (smoothstep(${(NEAR - BLEND).toFixed(1)}, ${NEAR.toFixed(1)}, vAway) <= ${DITHER}) discard;
          ${SEE_THROUGH.replace('DITHER', DITHER)}`);
    };
    // Shadows come from the same picture, turned to the sun. Full trees cast their own.
    const shadow = new THREE.MeshDepthMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide });
    shadow.onBeforeCompile = (s) => {
      s.uniforms.viewer = viewer;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 spot;\nattribute float shape;\nuniform vec3 viewer;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((uv.x + shape) / ${SHAPES.toFixed(1)}, uv.y);`)
        .replace('#include <begin_vertex>', `
          vec3 side = normalize(vec3(${SUN.z.toFixed(4)}, 0.0, ${(-SUN.x).toFixed(4)}));
          vec3 transformed = spot.xyz + (side * position.x + vec3(0.0, position.y, 0.0)) * spot.w;
          if (distance((modelMatrix * vec4(spot.xyz, 1.0)).xz, viewer.xz) < ${NEAR.toFixed(1)}) transformed = spot.xyz;`);
    };
    return { quad, material, shadow };
  }

  *make(square: Square): Making {
    const { trees: list, woods } = square;
    const cells = new Map<string, number[]>();
    for (let i = 0; i < list.length; i += FIELDS) {
      const key = `${Math.floor(list[i] / GRID)},${Math.floor(list[i + 1] / GRID)}`;
      const cell = cells.get(key);
      if (cell) cell.push(i); else cells.set(key, [i]);
    }
    this.woods.set(square, { list, cells });
    this.drawn.x = Infinity;
    yield;
    const { quad, material, shadow } = this;
    let start = 0;
    const c = new THREE.Color();
    for (const count of woods) {
      const [spot, tint, shape] = [new Float32Array(count * 4), new Float32Array(count * 3), new Float32Array(count)];
      const box = new THREE.Box3();
      const origin = new THREE.Vector3(list[start], list[start + 2], -list[start + 1]).round();
      const p = new THREE.Vector3();
      for (let k = 0; k < count; k++) {
        const i = start + k * FIELDS;
        const h = list[i + 3];
        p.set(list[i], list[i + 2] - 0.15, -list[i + 1]).sub(origin);
        box.expandByPoint(p);
        spot.set([p.x, p.y, p.z, h], k * 4);
        shape[k] = shapeOf(i);
        colorOf(list[i + 4], c).toArray(tint, k * 3);
      }
      start += count * FIELDS;
      const g = new THREE.InstancedBufferGeometry();
      g.index = quad.index;
      for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, quad.getAttribute(name));
      g.setAttribute('spot', new THREE.InstancedBufferAttribute(spot, 4));
      g.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 3));
      g.setAttribute('shape', new THREE.InstancedBufferAttribute(shape, 1));
      g.instanceCount = count;
      g.boundingSphere = box.expandByScalar(22).getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, material);
      m.castShadow = true;
      m.customDepthMaterial = shadow;
      m.position.copy(origin);
      yield m;
    }
  }

  leave(square: Square) {
    this.woods.delete(square);
    this.drawn.x = Infinity;
  }

  dispose() { this.pictures.dispose(); }

  /** Whether in use now or not */
  get materials() { return [this.material, this.shadow]; }

  /** Move the full trees along with the camera, and clear those between it and its subject. */
  update(eye: THREE.Vector3, distance: number) {
    subject.value = distance;
    viewer.value.copy(eye);
    if (Math.hypot(eye.x - this.drawn.x, eye.z - this.drawn.z) < 6) return;
    this.drawn.copy(eye);
    const counts = this.crowns.map(() => 0);
    const reach = NEAR + 8;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const [p, s] = [new THREE.Vector3(), new THREE.Vector3()];
    const c = new THREE.Color();
    const cell = (v: number) => Math.floor(v / GRID);
    for (let a = cell(eye.x - reach); a <= cell(eye.x + reach); a++) {
      for (let b = cell(-eye.z - reach); b <= cell(-eye.z + reach); b++) {
        for (const { list, cells } of this.woods.values()) for (const i of cells.get(`${a},${b}`) ?? []) {
          const [x, y, z, h] = list.subarray(i, i + 4);
          const k = shapeOf(i);
          if (Math.hypot(x - eye.x, -y - eye.z) > reach || counts[k] === MOST) continue;
          m.compose(p.set(x, z - 0.15, -y), q.setFromAxisAngle(up, i % 6.283), s.setScalar(h));
          this.crowns[k].setMatrixAt(counts[k], m);
          this.trunks[k].setMatrixAt(counts[k], m);
          this.crowns[k].setColorAt(counts[k], colorOf(list[i + 4], c));
          counts[k]++;
        }
      }
    }
    this.crowns.forEach((mesh, k) => {
      mesh.count = this.trunks[k].count = counts[k];
      mesh.instanceMatrix.needsUpdate = this.trunks[k].instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    });
  }
}

/** The least green in a leaf, as a share of all its light; and the least and most red and blue beside that green */
const [GREEN, RED, BLUE] = [0.34, [0.5, 1.5], [0.12, 0.62]];
/** Dry leaves have much red and little blue. What has much of both lay in the shadow, which the sky lights: the two together are at most this beside its green. */
const BOTH = 1.9;

/** Tint from the aerial photo, kept in the range of living leaves: its brightness, and its hue, as a photo of dark trees is blue or purple. */
export function colorOf(photo: number, c: THREE.Color) {
  const { clamp } = THREE.MathUtils;
  c.setHex(photo || 0x0c100a, THREE.SRGBColorSpace); // black has no hue: a dark leaf
  const light = c.r + c.g + c.b;
  const l = clamp(light * 1.9, 0.42, 0.85) / Math.max(light, 0.01);
  c.multiplyScalar(l * 1.15);
  c.setRGB(c.r * 0.95, c.g * 1.12, c.b * 0.62);
  const all = c.r + c.g + c.b;
  const g = Math.max(c.g, all * GREEN);
  const r = clamp(c.r, g * RED[0], g * clamp(BOTH - c.b / g, RED[0], RED[1]));
  // The bluer it is, the less of that is from the tree.
  const b = clamp(c.b, g * BLUE[0], g * BLUE[1] - clamp((c.b / g - BLUE[1]) * 0.35, 0, 0.2) * g);
  // Most are left as they are, and the others stay as bright.
  return r === c.r && g === c.g && b === c.b ? c : c.setRGB(r, g, b).multiplyScalar(all / (r + g + b));
}

const shapeOf = (i: number) => (i / FIELDS * 7919) % 101 % SHAPES;
