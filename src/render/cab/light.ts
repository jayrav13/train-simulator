import * as THREE from 'three';
import { BLIND, CONTROLS, EYE, glass, LEAN, PANE, SIDE, SWEEP } from './plan';
import { place } from './shape';

/**
 * The cab has light of its own instead of the world's: it stands inside the locomotive, where the shadow map has only
 * shadow. The sun comes in where the line towards it passes through a window, worked out for each point; so the patches
 * of sun on the desk move as the track turns, at the price of a few sums.
 */
export const light = {
  /** Towards the sun, in the locomotive's own directions, and its light, which is black under a roof */
  sun: { value: new THREE.Vector3(0, 1, 0) },
  sunlight: { value: new THREE.Color() },
  /** Light from the sky through the windows */
  sky: { value: new THREE.Color() },
  /** A small lamp above the desk, which is on where it is dark outside */
  lamp: { value: 0 },
  eye: { value: place(EYE) },
  /** How bright the screens are: turned down in the dark, as drivers do */
  screens: { value: 1 },
};

const f = (n: number) => n.toFixed(4);

const LIGHT = `
  uniform vec3 sun, sunlight, sky, eye;
  uniform float lamp;
  float within(float x, float a, float b) { return smoothstep(a - 0.006, a + 0.006, x) * (1.0 - smoothstep(b - 0.006, b + 0.006, x)); }
  // Through one half of the windscreen. x is to the right.
  float pane(vec3 p, vec3 s, float side) {
    vec3 n = vec3(side * ${f(SWEEP)}, ${f(LEAN)}, 1.0);
    float along = dot(n, s);
    if (along < 0.02) return 0.0;
    vec3 h = p + s * max((${f(glass(0, 0))} - dot(n, p)) / along, 0.0);
    float outer = mix(${f(PANE.low)}, ${f(PANE.high)}, (h.y - ${f(PANE.bottom)}) / ${f(PANE.top - PANE.bottom)});
    return within(h.x * side, ${f(PANE.post)}, outer) * within(h.y, ${f(PANE.bottom)}, ${f(BLIND)});
  }
  float sunny(vec3 p) {
    vec3 q = vec3(-p.x, p.yz);
    vec3 s = vec3(-sun.x, sun.yz);
    float through = pane(q, s, 1.0) + pane(q, s, -1.0);
    if (abs(s.x) > 0.02) {
      vec3 h = q + s * ((sign(s.x) * ${f(SIDE.at)} - q.x) / s.x);
      through += within(h.z, ${f(SIDE.from)}, ${f(SIDE.to)}) * within(h.y, ${f(SIDE.bottom)}, ${f(SIDE.top)});
    }
    return min(through, 1.0);
  }
  // What a surface mirrors: the bright windscreen ahead, and little else. Rough ones see it blurred.
  vec3 mirrored(vec3 r, float rough) {
    float window = smoothstep(-rough, rough, r.z - 0.2) * smoothstep(-rough, rough, r.y + 0.12) * (1.0 - smoothstep(-rough, rough, r.y - 0.5));
    return sky * (window + 0.1 + 0.15 * max(r.y, 0.0));
  }
  float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.11369, 0.13787)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
  // Uneven by a few hundredths, as paint and plastic are after some years
  float worn(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec2 o = vec2(0.0, 1.0);
    return mix(mix(mix(hash(i), hash(i + o.yxx), f.x), mix(hash(i + o.xyx), hash(i + o.yyx), f.x), f.y),
      mix(mix(hash(i + o.xxy), hash(i + o.yxy), f.x), mix(hash(i + o.xyy), hash(i + 1.0), f.x), f.y), f.z);
  }
  vec3 lit(vec3 p, vec3 n, vec3 hue, float open, float gloss, float metal) {
    vec3 v = normalize(eye - p);
    float window = 0.5 + 0.5 * dot(n, vec3(0.0, 0.5, 0.866));
    vec3 day = sunlight.r > 0.0 ? sunlight * sunny(p) : vec3(0.0);
    vec3 r = reflect(-v, n);
    float edge = pow(1.0 - max(dot(n, v), 0.0), 5.0) * (0.15 + 0.6 * gloss);
    // The lamp shines on the desk and the controls from above and behind, and hardly on the walls
    vec3 to = vec3(-0.68, 3.5, 8.25) - p;
    float reach = length(to);
    to /= reach;
    vec3 warm = lamp * vec3(1.0, 0.86, 0.68) * smoothstep(0.75, 0.97, to.y) / (reach * reach);
    vec3 mirror = mix(vec3(0.055), hue, metal);
    mirror += (1.0 - mirror) * edge;
    return hue * (1.0 - metal) * (sky * open * mix(0.42, 1.0, window * window) + 0.007 + day * max(dot(n, sun), 0.0) * 0.318 + warm * open * max(dot(n, to), 0.0))
      + mirror * (warm * open * mix(0.4, 3.0, gloss) * pow(max(dot(r, to), 0.0), mix(6.0, 50.0, gloss)) + open * mirrored(r, mix(0.6, 0.1, gloss)) + day * mix(0.4, 3.0, gloss) * pow(max(dot(r, sun), 0.0), mix(8.0, 90.0, gloss)));
  }`;

const uniforms = light as unknown as Record<string, THREE.IUniform>;

/** Where each thing that moves stands in the cab. The first place is for all that does not. */
export const places = Array.from({ length: 1 + Object.keys(CONTROLS).length }, () => new THREE.Matrix4());

/** Paint, rubber and metal */
export const paint = () => new THREE.ShaderMaterial({
  name: 'cab paint', uniforms: { ...uniforms, places: { value: places } }, side: THREE.DoubleSide,
  vertexShader: `
    attribute vec3 color;
    attribute vec3 light;
    attribute float part;
    uniform mat4 places[${places.length}];
    varying vec3 vAt, vNormal, vHue;
    varying vec3 vLight;
    void main() {
      vHue = color;
      vLight = light;
      mat4 stands = places[int(part + 0.5)];
      vec4 p = stands * vec4(position, 1.0);
      vAt = p.xyz;
      vNormal = mat3(stands) * normal;
      gl_Position = projectionMatrix * modelViewMatrix * p;
    }`,
  fragmentShader: `
    ${LIGHT}
    varying vec3 vAt, vNormal, vHue;
    varying vec3 vLight;
    void main() {
      vec3 n = normalize(vNormal);
      if (dot(n, eye - vAt) < 0.0) n = -n;
      float w = worn(vAt * 70.0) - 0.5;
      gl_FragColor = vec4(lit(vAt, n, vHue * (1.0 + 0.1 * w), vLight.x, clamp(vLight.y + 0.25 * w * vLight.y, 0.0, 1.0), vLight.z), 1.0);
    }`,
});

/** What is drawn or printed: `glow` is 1 for what shines by itself and 0 for print. */
export const print = (map: THREE.Texture, over: boolean) => new THREE.ShaderMaterial({
  name: over ? 'cab readings' : 'cab screens', uniforms: { ...uniforms, map: { value: map } }, side: THREE.DoubleSide, transparent: over, depthWrite: !over,
  vertexShader: `
    attribute vec3 color;
    attribute float glow;
    varying vec3 vAt, vNormal, vHue;
    varying vec2 vUv;
    varying float vGlow;
    void main() {
      vHue = color;
      vUv = uv;
      vGlow = glow;
      vAt = position;
      vNormal = normal;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    ${LIGHT}
    uniform sampler2D map;
    uniform float screens;
    varying vec3 vAt, vNormal, vHue;
    varying vec2 vUv;
    varying float vGlow;
    void main() {
      vec4 c = texture2D(map, vUv);
      c.rgb *= vHue;
      vec3 n = normalize(vNormal);
      if (dot(n, eye - vAt) < 0.0) n = -n;
      // The face of a screen is dark glass, whatever it shows.
      vec3 room = lit(vAt, n, mix(c.rgb, vec3(0.012), vGlow), 0.8, 0.75 * vGlow + 0.12, 0.0);
      gl_FragColor = vec4(room + c.rgb * vGlow * screens, c.a);
    }`,
});
