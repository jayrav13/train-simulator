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
const HIGH = 2.4;
const STEP = 2.5;
/** Green where a stop is good, amber where it only counts */
const GOOD = new THREE.Color(0x00d45a);
const FAIR = new THREE.Color(0xff8a00);

const still = matchMedia('(prefers-reduced-motion: reduce)');

// Shared by every trip. Four-sided, so that turning can be seen; its point is at the origin.
const tip = new THREE.ConeGeometry(1.25, 1.7, 4).rotateX(Math.PI).translate(0, 0.85, 0);
const shaft = new THREE.BoxGeometry(0.75, 1.3, 0.75).rotateY(Math.PI / 4).translate(0, 2.35, 0);
const glow = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });

/** Shows where to stop: an arrow over the mark, and the stretch of track in which a stop counts. */
export class StopMarker {
  readonly group = new THREE.Group();
  private readonly paint = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.6, emissiveIntensity: 1.1, fog: false });
  private readonly arrow = new THREE.Group().add(new THREE.Mesh(tip, this.paint), new THREE.Mesh(shaft, this.paint));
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
    if (!this.group.visible) return;
    if (this.shown !== next.id) {
      this.shown = next.id;
      this.draw(next.mark, zoneOf(trip.open));
    }
    const color = Math.abs(left) <= SCORE.stopNone ? GOOD : FAIR;
    this.paint.color.copy(color).multiplyScalar(0.6);
    this.paint.emissive.copy(color);
    // Far away it is drawn larger, so that it can still be seen.
    const size = THREE.MathUtils.clamp(eye.distanceTo(this.foot) / 42, 1.2, 8);
    const t = still.matches ? 0 : train.time;
    this.arrow.position.copy(this.foot).y += POINT + (0.5 + 0.5 * Math.sin(t * 3.4)) * 0.9 * size;
    this.arrow.rotation.y = t * 1.8;
    this.arrow.scale.setScalar(size);
  }

  /** Two upright bands of light beside the track, fading upwards, and a line across it at the mark and at each end. */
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
      const [c, alpha] = good ? [GOOD, 0.85] : [FAIR, 0.6];
      const [a, b] = [mark + off, mark + off + STEP];
      for (const side of [-SIDE, SIDE]) quad([a, side, 0.1, c, alpha], [b, side, 0.1, c, alpha], [b, side, HIGH, c, 0], [a, side, HIGH, c, 0]);
    }
    const line = (s: number, half: number, c: THREE.Color, alpha: number) =>
      quad([s - half, -SIDE, 0.25, c, alpha], [s - half, SIDE, 0.25, c, alpha], [s + half, SIDE, 0.25, c, alpha], [s + half, -SIDE, 0.25, c, alpha]);
    line(mark, 0.3, GOOD, 0.95);
    for (const end of [-zone, zone]) line(mark + end, 0.15, zone > SCORE.stopNone ? FAIR : GOOD, 0.7);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
    this.zone = new THREE.Mesh(g, glow);
    this.zone.position.copy(this.foot);
    this.group.add(this.zone);
  }

  dispose() {
    this.zone?.geometry.dispose();
    this.paint.dispose();
  }
}
