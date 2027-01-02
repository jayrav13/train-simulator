import * as THREE from 'three';
import { SCORE, zoneOf } from '../sim/config';
import type { Route } from '../sim/route';
import type { Simulation } from '../sim/simulation';
import { at } from './train-view';

/** It appears this far before the mark, m */
const FROM = 1500;
/** Height of the arrow's point over the rails, clear of the wires, m */
const POINT = 8;
/** The zone is drawn on both sides of the train, this far from the middle of the track and this high, m */
const SIDE = 1.66;
const HIGH = 5.8;
const LOW = 2.4;
const STEP = 2.5;
/** How much of the light is left at the top of the walls */
const TOP = 0.15;
/** Green where a stop is good, amber where it only counts */
const GOOD = new THREE.Color(0x00d45a);
const FAIR = new THREE.Color(0xff8a00);

const still = matchMedia('(prefers-reduced-motion: reduce)');

// Shared by every trip. Four-sided, so that turning can be seen; its point is at the origin.
const tip = new THREE.ConeGeometry(1.25, 1.7, 4).rotateX(Math.PI).translate(0, 0.85, 0);
const shaft = new THREE.BoxGeometry(0.75, 1.3, 0.75).rotateY(Math.PI / 4).translate(0, 2.35, 0);
// One of its own for each trip would have its program made anew each time the arrow comes into view.
const paint = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.6, emissiveIntensity: 0.5, fog: false });
const glow = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
// Clear close to the eye, or the walls would colour the driver's whole view.
glow.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vEye;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvEye = mvPosition.xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vEye;')
    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= smoothstep(6.0, 28.0, length(vEye));');
};

/** Shows where to stop: an arrow over the mark, and the stretch of track in which a stop counts. */
export class StopMarker {
  readonly group = new THREE.Group();
  private readonly arrow = new THREE.Group().add(new THREE.Mesh(tip, paint), new THREE.Mesh(shaft, paint));
  private zone: THREE.Mesh | null = null;
  private readonly foot = new THREE.Vector3();
  private shown: string | null = null;

  constructor(private readonly route: Route) {
    this.group.add(this.arrow);
    this.group.visible = false;
  }

  update({ next, trip, score, train }: Simulation, eye: THREE.Vector3) {
    const left = next.mark - train.front;
    this.group.visible = next.id !== 'end' && !score?.result && left < FROM;
    // Made before it is in view, so that its programs can be too.
    if (next.id !== 'end' && this.shown !== next.id) {
      this.shown = next.id;
      this.draw(next.mark, zoneOf(trip.open));
    }
    if (!this.group.visible) return;
    const color = Math.abs(left) <= SCORE.stopNone ? GOOD : FAIR;
    paint.color.copy(color).multiplyScalar(0.3);
    paint.emissive.copy(color);
    // Far away it is drawn larger, so that it can still be seen.
    const size = THREE.MathUtils.clamp(eye.distanceTo(this.foot) / 42, 1.2, 8);
    const t = still.matches ? 0 : train.time;
    this.arrow.position.copy(this.foot).y += POINT + (0.5 + 0.5 * Math.sin(t * 3.4)) * 0.9 * size;
    this.arrow.rotation.y = t * 1.8;
    this.arrow.scale.setScalar(size);
  }

  /** Walls of light beside the track, taller than the train where a stop is good, and a line across it at the mark and at each end. */
  private draw(mark: number, zone: number) {
    this.zone?.geometry.dispose();
    this.zone?.removeFromParent();
    this.foot.copy(at(this.route, mark));
    const pos: number[] = [];
    const color: number[] = [];
    const corner = (s: number, side: number, up: number, c: THREE.Color, alpha: number) => {
      const p = at(this.route, s);
      const d = at(this.route, s + 2).sub(at(this.route, s - 2)).setY(0).normalize();
      pos.push(p.x - d.z * side - this.foot.x, p.y + up - this.foot.y, p.z + d.x * side - this.foot.z);
      color.push(c.r * 1.3, c.g * 1.3, c.b * 1.3, alpha);
    };
    /** From four corners, in order around it */
    const quad = (...corners: Parameters<typeof corner>[]) => { for (const i of [0, 1, 2, 0, 2, 3]) corner(...corners[i]); };
    for (let off = -zone; off < zone; off += STEP) {
      const good = Math.abs(off + STEP / 2) < SCORE.stopNone;
      const [c, alpha, high] = good ? [GOOD, 0.6, HIGH] : [FAIR, 0.45, LOW];
      const [a, b] = [mark + off, mark + off + STEP];
      for (const side of [-SIDE, SIDE]) quad([a, side, 0.1, c, alpha], [b, side, 0.1, c, alpha], [b, side, high, c, alpha * TOP], [a, side, high, c, alpha * TOP]);
    }
    const line = (s: number, half: number, c: THREE.Color, alpha: number) =>
      quad([s - half, -SIDE, 0.25, c, alpha], [s - half, SIDE, 0.25, c, alpha], [s + half, SIDE, 0.25, c, alpha], [s + half, -SIDE, 0.25, c, alpha]);
    line(mark, 0.3, GOOD, 0.95);
    const [edge, top] = zone > SCORE.stopNone ? [FAIR, LOW] : [GOOD, HIGH];
    for (const end of [mark - zone, mark + zone]) {
      line(end, 0.15, edge, 0.7);
      // Fainter than the sides, as the driver looks through them.
      quad([end, -SIDE, 0.1, edge, 0.35], [end, SIDE, 0.1, edge, 0.35], [end, SIDE, top, edge, 0.35 * TOP], [end, -SIDE, top, edge, 0.35 * TOP]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
    this.zone = new THREE.Mesh(g, glow);
    this.zone.position.copy(this.foot);
    this.group.add(this.zone);
  }

  dispose() { this.zone?.geometry.dispose(); }
}
