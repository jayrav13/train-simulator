import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { Sky as Dome } from 'three/addons/objects/Sky.js';
import type { RailCondition } from '../sim/adhesion';
import { SUN } from './haze';
import { wetness } from './wet';

/** Shadows are drawn up to this distance from the camera, m. */
const SHADOWS = 550;

interface Weather {
  /** Share of the sky covered by cloud, and how thick it is */
  cover: number; density: number;
  /** Dust and moisture in the air; 1 is a clear day */
  dust: number;
  /** Brightness of the dome, the sun, and the light from the sky */
  dome: number; sun: number; ambient: number;
  /** 0 keeps the sky's own colours, 1 makes it grey */
  grey: number;
  /** See installHaze */
  haze: number; glow: number;
  wet: number;
}

/** The weather that goes with each rail condition. */
const WEATHER: Record<RailCondition, Weather> = {
  dry: { cover: 0.42, density: 0.45, dust: 1, dome: 0.2, sun: 3.5, ambient: 1.35, grey: 0.15, haze: 9000, glow: 0.3, wet: 0 },
  wet: { cover: 1, density: 0.9, dust: 1.5, dome: 0.36, sun: 0.25, ambient: 1, grey: 0.85, haze: 2300, glow: 0, wet: 1 },
  leaves: { cover: 0.66, density: 0.6, dust: 2, dome: 0.2, sun: 2.2, ambient: 1.15, grey: 0.35, haze: 3600, glow: 0.35, wet: 0.35 },
};

/**
 * The map that three.js would make itself, but with one byte of colour for each point instead of four. Nothing reads
 * the colour, as shadows are told by depth alone, and at this size it took 134 MB of the graphics card.
 */
function shadowMap(shadow: SunLight['shadow']) {
  const { x, y } = shadow.getFrameExtents().clone().multiply(shadow.mapSize);
  const depthTexture = new THREE.DepthTexture(x, y, THREE.UnsignedIntType);
  depthTexture.compareFunction = THREE.LessEqualCompare;
  depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
  return new THREE.WebGLRenderTarget(x, y, { format: THREE.RedFormat, depthTexture });
}

/** The sky, the sun and its shadows, the light that comes from all around, and the haze. */
export class Sky {
  /** Change these from the console, then set `rail` to null, to try other weather. */
  readonly weather = WEATHER;
  private readonly dome = new Dome();
  private readonly sun = new SunLight(0xffeed6, 1);
  private readonly look = { dome: { value: 1 }, grey: { value: 0 } };
  private readonly fog = new THREE.Fog(0xffffff, 0, 5000);
  /** The dome over plain ground: what the world reflects and is lit by */
  private readonly around = new THREE.Scene();
  private readonly ground = new THREE.MeshBasicMaterial();
  private light: THREE.WebGLRenderTarget | null = null;
  private rail: RailCondition | null = null;

  constructor(private readonly scene: THREE.Scene, private readonly renderer: THREE.WebGLRenderer) {
    const { dome, sun } = this;
    const { material } = dome;
    material.uniforms.sunPosition.value.copy(SUN);
    material.uniforms.cloudElevation.value = 0.6;
    Object.assign(material.uniforms, { look: this.look.dome, grey: this.look.grey });
    material.fragmentShader = material.fragmentShader
      .replace('void main() {', 'uniform float look;\nuniform float grey;\nvoid main() {')
      .replace('gl_FragColor = vec4( texColor, 1.0 );', `
        texColor = mix(texColor, vec3(dot(texColor, vec3(0.2126, 0.7152, 0.0722))), grey) * look;
        gl_FragColor = vec4(min(texColor, vec3(60.0)), 1.0);`);
    dome.scale.setScalar(5000);
    dome.frustumCulled = false;
    dome.renderOrder = 1; // after everything solid, so hidden parts cost nothing

    sun.position.copy(SUN);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.camera.far = SHADOWS;
    sun.shadow.normalBias = 0.12;
    sun.shadow.map = shadowMap(sun.shadow);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(90, 48).rotateX(-Math.PI / 2), this.ground);
    floor.position.y = -1.5;
    this.around.add(floor);
    scene.fog = this.fog;
    scene.add(dome, sun);
  }

  update(rail: RailCondition, eye: THREE.Vector3, seconds: number, deep = 0) {
    if (rail !== this.rail) this.change(rail);
    // Little light from the sky reaches into a tunnel.
    this.scene.environmentIntensity = this.weather[rail].ambient * (1 - 0.88 * deep);
    this.outside.sun.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    this.outside.sky.copy(this.fog.color).lerp(this.white.setScalar(this.fog.color.g), 0.6).multiplyScalar(this.scene.environmentIntensity);
    this.outside.deep = deep;
    this.dome.position.copy(eye);
    this.dome.material.uniforms.time.value = seconds;
  }

  /** The light of the sun, and of the sky near the horizon, as the driver's cab gets it through its windows */
  readonly outside = { sun: new THREE.Color(), sky: new THREE.Color(), deep: 0 };

  private readonly white = new THREE.Color();

  private change(rail: RailCondition) {
    this.rail = rail;
    const w = this.weather[rail];
    const { uniforms } = this.dome.material;
    uniforms.cloudCoverage.value = w.cover;
    uniforms.cloudDensity.value = w.density;
    uniforms.mieCoefficient.value = 0.005 * w.dust;
    // Thick cloud hides the sun itself.
    uniforms.showSunDisc.value = 0;
    this.look.dome.value = w.dome;
    this.sun.intensity = w.sun;
    wetness.value = w.wet;

    const { around, dome, fog, ground, renderer, scene } = this;
    dome.position.set(0, 0, 0);
    around.add(dome);
    this.look.grey.value = w.grey;
    const horizon = this.horizon();
    fog.color.copy(horizon);
    fog.near = w.glow;
    fog.far = w.haze;
    // Gravel, concrete and dry grass lit by the sun and sky.
    ground.color.setRGB(0.1, 0.1, 0.08).multiplyScalar(w.sun * SUN.y + horizon.g * 2);
    // Shade is less blue to the eye than to a camera.
    this.look.grey.value = Math.min(w.grey + 0.35, 1);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const light = pmrem.fromScene(around, 0, 0.1, 6000);
    pmrem.dispose();
    this.light?.dispose();
    this.light = light;
    scene.environment = light.texture;
    scene.environmentIntensity = w.ambient;
    scene.add(dome);
    this.look.grey.value = w.grey;
    uniforms.showSunDisc.value = w.sun > 1 ? 1 : 0;
  }

  /** Average colour of the sky just above the horizon, away from the sun. */
  private horizon() {
    const { renderer } = this;
    const size = 8;
    const target = new THREE.WebGLRenderTarget(size, size, { type: THREE.FloatType });
    const camera = new THREE.PerspectiveCamera(3, 12, 0.1, 6000);
    const sum = new THREE.Color(0, 0, 0);
    const pixels = new Float32Array(size * size * 4);
    const turns = [2, 3, 4]; // eighths of a turn from the sun
    for (const t of turns) {
      const a = Math.atan2(SUN.z, SUN.x) + (t * Math.PI) / 4;
      camera.lookAt(Math.cos(a), 0.035, Math.sin(a));
      camera.updateMatrixWorld();
      renderer.setRenderTarget(target);
      renderer.render(this.around, camera);
      renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
      for (let i = 0; i < pixels.length; i += 4) sum.add(new THREE.Color(pixels[i], pixels[i + 1], pixels[i + 2]));
    }
    renderer.setRenderTarget(null);
    target.dispose();
    return sum.multiplyScalar(1 / (turns.length * size * size));
  }
}
