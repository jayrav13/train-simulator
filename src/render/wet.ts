import * as THREE from 'three';

/** How wet everything is, 0 to 1; shared by every material. */
export const wetness = { value: 0 };

/** Materials already prepared, since trains share theirs from trip to trip */
const seen = new WeakSet<THREE.Material>();

/**
 * Let rain darken and polish the upward faces of everything in a scene. A material can set
 * `userData.polish` (0 to 1) for how smooth a film of water makes it, and `userData.gloss`
 * for how much it mirrors the sky at a glancing angle: little, for grass.
 */
export function soak(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.Material[]) {
      if (!(m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial) || seen.has(m)) continue;
      seen.add(m);
      const before = m.onBeforeCompile.bind(m);
      const key = `wet ${m.onBeforeCompile.toString()}`;
      const polish = { value: (m.userData.polish as number | undefined) ?? 0.6 };
      const gloss = { value: (m.userData.gloss as number | undefined) ?? 1 };
      m.customProgramCacheKey = () => key;
      m.onBeforeCompile = (s, renderer) => {
        before(s, renderer);
        s.uniforms.wetness = wetness;
        s.uniforms.polish = polish;
        s.uniforms.gloss = gloss;
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float wetness;\nuniform float polish;\nuniform float gloss;')
          .replace('#include <lights_physical_fragment>', `
            float soaked = wetness * (0.35 + 0.65 * smoothstep(0.2, 0.9, (vec4(normal, 0.0) * viewMatrix).y));
            diffuseColor.rgb *= 1.0 - 0.42 * soaked * (1.0 - metalnessFactor);
            roughnessFactor *= 1.0 - polish * soaked;
            #include <lights_physical_fragment>
            material.specularF90 *= gloss;`)
          // Leaves and bark only get darker.
          .replace('#include <lights_lambert_fragment>', `
            diffuseColor.rgb *= 1.0 - 0.3 * wetness;
            #include <lights_lambert_fragment>`);
      };
    }
  });
}
