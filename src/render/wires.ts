import * as THREE from 'three';
import type { Making } from './geometry';

/** How much is there of a wire, or of what hangs on one, so close to the camera: `at` is the place from it, m */
const there = (at: string) => `smoothstep(1.0, 5.0, length(${at}))`;

/**
 * Thin wires that never get narrower than about a pixel: they fade instead, so that they
 * neither flicker nor vanish in the distance. Each segment is a ribbon that faces the camera. They also fade
 * right in front of it: the chase camera follows a train through a tunnel at their height, where one looks like a blade.
 */
export function wireMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { color: { value: new THREE.Color(0x20241f) }, height: { value: 900 } }]),
    vertexShader: `
      #include <fog_pars_vertex>
      attribute vec3 along;
      attribute vec2 edge; // side, radius
      uniform float height;
      varying float vAlpha;
      varying vec3 vPlace;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vec3 across = normalize(cross(mat3(modelViewMatrix) * along, mvPosition.xyz));
        float pixel = max(-mvPosition.z, 0.1) * 2.0 / (projectionMatrix[1][1] * height);
        float w = max(edge.y, pixel * 0.7);
        vAlpha = clamp(pow(edge.y / w, 0.75), 0.0, 1.0);
        mvPosition.xyz += across * edge.x * w;
        vPlace = mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      uniform vec3 color;
      varying float vAlpha;
      varying vec3 vPlace;
      void main() {
        gl_FragColor = vec4(color, vAlpha * ${there('vPlace')});
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** Has insulators fade right in front of the camera as their wires do, or they would hang in the air there. They still hide what is behind them, so they need no order among themselves, until so little is left of them that wires behind would seem cut. */
export function fading<M extends THREE.MeshStandardMaterial>(material: M): M {
  material.transparent = true;
  material.alphaTest = 0.25;
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.a *= ${there('vViewPosition')};`);
  };
  return material;
}

/** Has what is made of a fading material drawn before glass and wires, which blend over it as over all that is solid */
export function* early(pieces: Making, material: THREE.Material): Making {
  for (const o of pieces) {
    if (o instanceof THREE.Mesh && o.material === material) o.renderOrder = -1;
    yield o;
  }
}

export class Wires {
  private readonly pos: number[] = [];
  private readonly dir: number[] = [];
  private readonly edge: number[] = [];
  private readonly index: number[] = [];
  constructor(private readonly origin: THREE.Vector3) {}

  segment(a: THREE.Vector3, b: THREE.Vector3, radius: number) {
    const n = this.pos.length / 3;
    const o = this.origin;
    for (const p of [a, b]) {
      for (const side of [-1, 1]) {
        this.pos.push(p.x - o.x, p.y - o.y, p.z - o.z);
        this.dir.push(b.x - a.x, b.y - a.y, b.z - a.z);
        this.edge.push(side, radius);
      }
    }
    this.index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
  }

  path(points: THREE.Vector3[], radius: number) {
    for (let i = 1; i < points.length; i++) this.segment(points[i - 1], points[i], radius);
  }

  /** A wire hanging between two points, `sag` below the straight line at mid-span. */
  hanging(a: THREE.Vector3, b: THREE.Vector3, sag: number, radius: number, pieces = 8) {
    this.path(Array.from({ length: pieces + 1 }, (_, i) => {
      const u = i / pieces;
      const p = a.clone().lerp(b, u);
      p.y -= 4 * sag * u * (1 - u);
      return p;
    }), radius);
  }

  mesh(material: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('along', new THREE.Float32BufferAttribute(this.dir, 3));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(this.edge, 2));
    g.setIndex(this.index);
    const m = new THREE.Mesh(g, material);
    m.position.copy(this.origin);
    // After everything solid, so that wires blend over it.
    m.renderOrder = 2;
    return m;
  }
}
