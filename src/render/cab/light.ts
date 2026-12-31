import * as THREE from 'three';
import { BLIND, EYE, glass, LEAN, PANE, SIDE, SWEEP } from './plan';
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
  eye: { value: place(EYE) },
  /** How bright the screens are: turned down in the dark, as drivers do */
  screens: { value: 1 },
};

const f = (n: number) => n.toFixed(4);

const LIGHT = `
  uniform vec3 sun, sunlight, sky, eye;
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
  vec3 lit(vec3 p, vec3 n, vec3 hue, float open, float gloss) {
    vec3 v = normalize(eye - p);
    float window = 0.5 + 0.5 * dot(n, vec3(0.0, 0.5, 0.866));
    vec3 day = sunlight.r > 0.0 ? sunlight * sunny(p) : vec3(0.0);
    vec3 r = reflect(-v, n);
    float facing = 1.0 - max(dot(n, v), 0.0);
    float mirror = gloss * (0.05 + 0.25 * facing * facing * facing * facing);
    return hue * (sky * open * mix(0.42, 1.0, window * window) + 0.007 + day * max(dot(n, sun), 0.0) * 0.318)
      + mirror * open * sky * smoothstep(0.0, 0.6, r.z)
      + gloss * day * 0.5 * pow(max(dot(r, sun), 0.0), 40.0);
  }`;

const uniforms = light as unknown as Record<string, THREE.IUniform>;

/** Paint, rubber and metal */
export const paint = () => new THREE.ShaderMaterial({
  name: 'cab paint', uniforms: { ...uniforms, lever: { value: new THREE.Matrix4() } }, side: THREE.DoubleSide,
  vertexShader: `
    attribute vec3 color;
    attribute vec2 light;
    uniform mat4 lever; // where a lever stands in the cab; nothing for what does not move
    varying vec3 vAt, vNormal, vHue;
    varying vec2 vLight;
    void main() {
      vHue = color;
      vLight = light;
      vec4 p = lever * vec4(position, 1.0);
      vAt = p.xyz;
      vNormal = mat3(lever) * normal;
      gl_Position = projectionMatrix * modelViewMatrix * p;
    }`,
  fragmentShader: `
    ${LIGHT}
    varying vec3 vAt, vNormal, vHue;
    varying vec2 vLight;
    void main() {
      vec3 n = normalize(vNormal);
      if (dot(n, eye - vAt) < 0.0) n = -n;
      gl_FragColor = vec4(lit(vAt, n, vHue, vLight.x, vLight.y), 1.0);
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
      vec3 room = lit(vAt, n, mix(c.rgb, vec3(0.012), vGlow), 0.8, 0.25 * vGlow + 0.05);
      gl_FragColor = vec4(room + c.rgb * vGlow * screens, c.a);
    }`,
});
