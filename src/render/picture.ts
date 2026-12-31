import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { Guard, type Fault } from './guard';

/** Corners and gaps within this distance darken each other, m. */
const REACH = 1.8;
const BLOOM_LEVELS = 6;

const VERTEX = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms: Record<string, unknown>, fragmentShader: string) => new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
  vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false,
}));
const uniforms = (q: FullScreenQuad) => (q.material as THREE.ShaderMaterial).uniforms;

/** Distance in front of the camera from a depth sample, m. */
const AWAY = `
  uniform sampler2D depth;
  uniform vec2 range; // near, far
  float away(vec2 uv) {
    float z = texture2D(depth, uv).r;
    return range.x * range.y / (range.y - z * (range.y - range.x));
  }`;

const OCCLUSION = `
  varying vec2 vUv;
  ${AWAY}
  uniform vec2 slope; // half the view at 1 m
  uniform vec2 texel;
  const int COUNT = 12;
  vec3 at(vec2 uv) { float d = away(uv); return vec3((uv * 2.0 - 1.0) * slope * d, -d); }
  // Of the two neighbours, the one on the same surface.
  vec3 step2(vec3 p, vec2 by) {
    vec3 a = at(vUv + by) - p;
    vec3 b = p - at(vUv - by);
    return abs(a.z) < abs(b.z) ? a : b;
  }
  void main() {
    vec3 p = at(vUv);
    float d = -p.z;
    if (d > 260.0) { gl_FragColor = vec4(1.0); return; }
    vec3 n = normalize(cross(step2(p, vec2(texel.x, 0.0)), step2(p, vec2(0.0, texel.y))));
    // No wider than a tenth of the picture, or near things would be all noise.
    float size = min(${REACH.toFixed(2)} / (d * slope.y * 2.0), 0.12);
    float r = size * d * slope.y * 2.0;
    float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float sum = 0.0;
    for (int i = 0; i < COUNT; i++) {
      float u = (float(i) + 0.5) / float(COUNT);
      float a = turn + u * 6.2831853 * 5.0;
      vec3 v = at(vUv + vec2(cos(a) * slope.y / slope.x, sin(a)) * u * size) - p;
      float vv = dot(v, v);
      float f = max(1.0 - vv / (r * r), 0.0);
      sum += f * f * max(dot(v, n) - 0.012 - 0.0015 * d, 0.0) / (vv + 0.01) * r;
    }
    float open = clamp(1.0 - 1.1 * sum / float(COUNT), 0.0, 1.0);
    gl_FragColor = vec4(mix(open, 1.0, smoothstep(90.0, 260.0, d)));
  }`;

/** Smooths the noise without crossing the edges of things. */
const SMOOTH = `
  varying vec2 vUv;
  ${AWAY}
  uniform sampler2D map;
  uniform vec2 by;
  void main() {
    float d = away(vUv);
    float sum = 0.0;
    float total = 0.0;
    for (int i = -3; i <= 3; i++) {
      vec2 uv = vUv + by * float(i);
      float w = exp(-0.12 * float(i * i)) * max(0.0, 1.0 - abs(away(uv) - d) / (0.15 + 0.03 * d));
      sum += w * texture2D(map, uv).r;
      total += w;
    }
    gl_FragColor = vec4(sum / max(total, 0.001));
  }`;

/** Half size, 13 samples; the first level also tames single very bright pixels. */
const SHRINK = `
  varying vec2 vUv;
  uniform sampler2D map;
  uniform vec2 texel;
  uniform float first;
  vec4 tap(float x, float y) {
    vec3 c = texture2D(map, vUv + vec2(x, y) * texel).rgb;
    if (first < 0.5) return vec4(c, 1.0);
    c = min(c, vec3(40.0));
    // Only what is brighter than a white surface in the sun glows.
    float l = max(c.r, max(c.g, c.b));
    c *= max(l - 1.6, 0.0) / max(l, 0.001);
    return vec4(c, 1.0) / (1.0 + l);
  }
  void main() {
    vec4 s = 0.125 * tap(0.0, 0.0)
      + 0.125 * (tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0))
      + 0.0625 * (tap(-2.0, 0.0) + tap(2.0, 0.0) + tap(0.0, -2.0) + tap(0.0, 2.0))
      + 0.03125 * (tap(-2.0, -2.0) + tap(2.0, -2.0) + tap(-2.0, 2.0) + tap(2.0, 2.0));
    gl_FragColor = vec4(s.rgb / s.a, 1.0);
  }`;

const GROW = `
  varying vec2 vUv;
  uniform sampler2D map;
  uniform vec2 texel;
  vec3 tap(float x, float y) { return texture2D(map, vUv + vec2(x, y) * texel).rgb; }
  void main() {
    gl_FragColor = vec4(0.25 * tap(0.0, 0.0)
      + 0.125 * (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0))
      + 0.0625 * (tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0)), 1.0);
  }`;

const FINISH = `
  #include <common>
  varying vec2 vUv;
  uniform sampler2D map;
  uniform sampler2D open;
  uniform sampler2D glow;
  void main() {
    vec3 c = texture2D(map, vUv).rgb * mix(0.25, 1.0, texture2D(open, vUv).r) + texture2D(glow, vUv).rgb * 0.22;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Hides banding in the sky.
    gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  }`;

/** Draws the scene in high dynamic range, then adds contact shadows, glow and tone mapping. */
export class Picture {
  private readonly hdr: THREE.WebGLRenderTarget;
  private readonly open: THREE.WebGLRenderTarget[];
  private readonly levels: THREE.WebGLRenderTarget[];
  private readonly occlusion = pass({ depth: null, range: new THREE.Vector2(), slope: new THREE.Vector2(), texel: new THREE.Vector2() }, OCCLUSION);
  private readonly smooth = pass({ depth: null, range: new THREE.Vector2(), map: null, by: new THREE.Vector2() }, SMOOTH);
  private readonly shrink = pass({ map: null, texel: new THREE.Vector2(), first: 0 }, SHRINK);
  private readonly grow = pass({ map: null, texel: new THREE.Vector2() }, GROW);
  private readonly finish = pass({ map: null, open: null, glow: null }, FINISH);

  private readonly guard: Guard;

  /** `tell` hears of what could not be drawn. */
  constructor(private readonly renderer: THREE.WebGLRenderer, tell: (fault: Fault) => void) {
    this.guard = new Guard(tell);
    const target = (o: THREE.RenderTargetOptions) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.hdr = target({ depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) });
    this.open = [0, 1].map(() => target({ type: THREE.UnsignedByteType, format: THREE.RedFormat }));
    this.levels = Array.from({ length: BLOOM_LEVELS }, () => target({}));
    // The glow is added up level by level.
    Object.assign(this.grow.material, { blending: THREE.AdditiveBlending, transparent: true });
    for (const q of [this.occlusion, this.smooth]) uniforms(q).depth.value = this.hdr.depthTexture;
    Object.assign(uniforms(this.finish).map, { value: this.hdr.texture });
    uniforms(this.finish).open.value = this.open[0].texture;
    uniforms(this.finish).glow.value = this.levels[0].texture;
    renderer.info.autoReset = false;
  }

  /** A new trip begins. */
  begin() { this.guard.begin(); }

  /** Make the programs that draw something, before it is in the scene. The promise is kept when they are ready. */
  compile(object: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera): Promise<unknown> {
    const { renderer } = this;
    const before = renderer.getRenderTarget();
    // They differ by where the picture goes.
    renderer.setRenderTarget(this.hdr);
    try {
      return renderer.compileAsync(object, camera, scene);
    } catch {
      return Promise.resolve(); // Drawing it will fail too, and says which object it is.
    } finally {
      renderer.setRenderTarget(before);
    }
  }

  /** Match the canvas. */
  resize() {
    const { width, height } = this.renderer.domElement;
    this.hdr.setSize(width, height);
    const half = (n: number, k: number) => Math.max(1, Math.round(n / 2 ** k));
    for (const t of this.open) t.setSize(half(width, 1), half(height, 1));
    this.levels.forEach((t, i) => t.setSize(half(width, i + 1), half(height, i + 1)));
  }

  /** Says whether it worked. If not, the last picture stays on the screen. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): boolean {
    const { renderer, hdr, open: [a, b], levels } = this;
    const draw = (quad: FullScreenQuad, to: THREE.WebGLRenderTarget | null) => {
      renderer.setRenderTarget(to);
      quad.render(renderer);
    };
    renderer.info.reset();
    renderer.autoClear = true;
    const drawn = this.guard.run(scene, () => {
      renderer.setRenderTarget(hdr);
      renderer.render(scene, camera);
    });
    renderer.autoClear = false;
    if (!drawn) return false;

    const o = uniforms(this.occlusion);
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    o.slope.value.set(tan * camera.aspect, tan);
    o.texel.value.set(1 / a.width, 1 / a.height);
    const s = uniforms(this.smooth);
    for (const u of [o, s]) u.range.value.set(camera.near, camera.far);
    draw(this.occlusion, a);
    s.map.value = a.texture;
    s.by.value.set(1 / a.width, 0);
    draw(this.smooth, b);
    s.map.value = b.texture;
    s.by.value.set(0, 1 / a.height);
    draw(this.smooth, a);

    const d = uniforms(this.shrink);
    levels.forEach((to, i) => {
      const from = i ? levels[i - 1] : hdr;
      d.map.value = from.texture;
      d.texel.value.set(1 / from.width, 1 / from.height);
      d.first.value = i ? 0 : 1;
      draw(this.shrink, to);
    });
    const g = uniforms(this.grow);
    for (let i = levels.length - 1; i > 0; i--) {
      g.map.value = levels[i].texture;
      g.texel.value.set(1 / levels[i].width, 1 / levels[i].height);
      draw(this.grow, levels[i - 1]);
    }
    draw(this.finish, null);
    renderer.autoClear = true;
    return true;
  }
}
