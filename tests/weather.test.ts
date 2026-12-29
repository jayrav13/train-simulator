import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { installHaze, SUN } from '../src/render/haze';
import { soak } from '../src/render/wet';

// These features replace parts of three.js's shaders by name, which an upgrade could break silently.
describe('changes to three.js shaders', () => {
  beforeAll(installHaze);

  it('finds every shader part that wetness replaces', () => {
    for (const [m, shader] of [
      [new THREE.MeshStandardMaterial(), THREE.ShaderLib.physical],
      [new THREE.MeshLambertMaterial(), THREE.ShaderLib.lambert],
    ] as const) {
      soak(new THREE.Mesh(new THREE.BufferGeometry(), m));
      const s = { uniforms: {}, vertexShader: shader.vertexShader, fragmentShader: shader.fragmentShader };
      m.onBeforeCompile(s as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
      expect(s.fragmentShader).toContain('uniform float wetness;');
      expect(s.fragmentShader).toMatch(/diffuseColor\.rgb \*= 1\.0 - 0\.\d+ \* (soaked|wetness)/);
    }
  });

  it('finds every shader part that the sky replaces', () => {
    const source = readFileSync('node_modules/three/examples/jsm/objects/Sky.js', 'utf8');
    expect(source).toContain('gl_FragColor = vec4( texColor, 1.0 );');
    expect(source).toContain('void main() {');
  });

  it('keeps the materials of different shaders apart', () => {
    const [a, b] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
    a.onBeforeCompile = (s) => { s.uniforms.a = { value: 1 }; };
    for (const m of [a, b]) soak(new THREE.Mesh(new THREE.BufferGeometry(), m));
    expect(a.customProgramCacheKey()).not.toBe(b.customProgramCacheKey());
  });

  it('has the sun up in the south-east', () => {
    expect(SUN.length()).toBeCloseTo(1);
    expect(SUN.y).toBeGreaterThan(0.3);
    expect(SUN.x).toBeGreaterThan(0); // east
    expect(SUN.z).toBeGreaterThan(0); // south
  });
});
