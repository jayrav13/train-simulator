import * as THREE from 'three';

/** Direction to the sun: south-east, about 38 degrees up, a summer morning. */
export const SUN = new THREE.Vector3(0.66, 0.62, 0.43).normalize();

/**
 * Replace three.js's fog with haze that thickens gradually and glows towards the sun. It goes
 * through scene.fog so that every material gets it: `near` is the strength of the glow and
 * `far` the distance at which about two thirds of the view is lost, m.
 */
export function installHaze() {
  const glsl = (v: THREE.Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(5)).join(', ')})`;
  THREE.ShaderChunk.fog_pars_vertex = `
    #ifdef USE_FOG
      varying vec3 vHaze;
    #endif`;
  THREE.ShaderChunk.fog_vertex = `
    #ifdef USE_FOG
      vHaze = mvPosition.xyz * mat3(viewMatrix); // from the eye, in world axes
    #endif`;
  THREE.ShaderChunk.fog_pars_fragment = `
    #ifdef USE_FOG
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying vec3 vHaze;
    #endif`;
  THREE.ShaderChunk.fog_fragment = `
    #ifdef USE_FOG
      float hazeAway = length(vHaze);
      float hazeSun = pow(max(dot(vHaze / max(hazeAway, 0.01), ${glsl(SUN)}), 0.0), 6.0);
      vec3 hazeColor = fogColor * (1.0 + fogNear * hazeSun * vec3(1.0, 0.86, 0.62));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, 1.0 - exp(-pow(hazeAway / fogFar, 1.3)));
    #endif`;
}
