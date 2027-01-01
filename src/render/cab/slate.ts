import * as THREE from 'three';
import { AIR, TRACTION } from '../../sim/config';
import { BLOCKS, edge, FACE, PANELS, PLATES, TILT, type P } from './plan';
import type { Readings } from './readings';
import { place } from './shape';
import { DIALS, SHEET, SPOTS, type Box, type Dial } from './sheet';

type Panel = keyof typeof PANELS;
type Plate = keyof typeof PLATES;
type Name = Panel | Plate;
/** The upper left corner of a panel, and one pixel to the right, down, and towards the driver */
interface Frame { at: THREE.Vector3; x: THREE.Vector3; y: THREE.Vector3; out: THREE.Vector3 }

/** Where a panel lies: flat against the desk, which bends behind it. */
export function frameOf(name: Panel): Frame {
  const { u, width, top } = PANELS[name];
  const [a, b] = [place(edge(u - width / 2)), place(edge(u + width / 2))];
  const x = b.clone().sub(a).normalize();
  const y = place([0, -FACE.down, -FACE.near] as P);
  y.addScaledVector(x, -y.dot(x)).normalize();
  // The model's right is -x, so this points up and back.
  const out = y.clone().cross(x).normalize();
  const middle = place(edge(u)).addScaledVector(y, top).addScaledVector(out, 0.012);
  const pixel = width / SPOTS[name][2];
  return { at: middle.addScaledVector(x, -width / 2), x: x.multiplyScalar(pixel), y: y.multiplyScalar(pixel), out };
}

/** The same for the plate that a lever comes out of, whose upper end is the one ahead. */
function plateOf(name: Plate): Frame {
  const { on, off, width } = PLATES[name];
  const [u, v, w] = BLOCKS[on].at;
  const [, , across, along] = SPOTS[name];
  const pixel = width / across;
  const [x, y, out] = [place([1, 0, 0]), place([0, -Math.sin(TILT), -Math.cos(TILT)]), place([0, Math.cos(TILT), -Math.sin(TILT)])];
  const at = place([u + off, v, w]).addScaledVector(out, 0.0012).addScaledVector(x, -width / 2).addScaledVector(y, (-along * pixel) / 2);
  return { at, x: x.multiplyScalar(pixel), y: y.multiplyScalar(pixel), out };
}

const WHITE = 0xf4f8fa;
const COLOR = { clear: 0x3fe08a, caution: 0xffb52e, stop: 0xff4a3d } as const;
const ORDER = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** Flat pieces cut from the sheet and laid on the panels, all drawn as one. */
export class Slate {
  readonly geometry = new THREE.BufferGeometry();
  private readonly parts: Record<'position' | 'normal' | 'color' | 'uv' | 'glow', THREE.BufferAttribute>;
  private count = 0;
  private readonly frames = Object.fromEntries([
    ...(Object.keys(PANELS) as Panel[]).map((n) => [n, frameOf(n)]), ...(Object.keys(PLATES) as Plate[]).map((n) => [n, plateOf(n)]),
  ]) as Record<Name, Frame>;
  private readonly ink = new THREE.Color();

  constructor(private readonly most: number) {
    const part = (size: number) => new THREE.BufferAttribute(new Float32Array(most * 4 * size), size).setUsage(THREE.DynamicDrawUsage);
    this.parts = { position: part(3), normal: part(3), color: part(3), uv: part(2), glow: part(1) };
    for (const [name, a] of Object.entries(this.parts)) this.geometry.setAttribute(name, a);
    this.geometry.setIndex(Array.from({ length: most }, (_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)).flat());
  }

  /** A piece of the sheet around (x, y) in the pixels of a panel, `w` by `h`, turned by `angle` clockwise about that point after being moved up by `rise`. */
  piece(name: Name, x: number, y: number, w: number, h: number, [sx, sy, sw, sh]: Box, color: number, glow = 1, angle = 0, rise = 0, lift = 0.0015) {
    if (this.count >= this.most) return;
    const { position, normal, color: hue, uv, glow: shine } = this.parts;
    const { at, x: right, y: down, out } = this.frames[name];
    const [s, c] = [Math.sin(angle), Math.cos(angle)];
    this.ink.setHex(color);
    for (const [k, [i, j]] of ORDER.entries()) {
      const n = this.count * 4 + k;
      const [a, b] = [(i - 0.5) * w, (j - 0.5) * h - rise];
      const [px, py] = [x + a * c - b * s, y + a * s + b * c];
      position.setXYZ(n, at.x + right.x * px + down.x * py + out.x * lift, at.y + right.y * px + down.y * py + out.y * lift, at.z + right.z * px + down.z * py + out.z * lift);
      normal.setXYZ(n, out.x, out.y, out.z);
      hue.setXYZ(n, this.ink.r, this.ink.g, this.ink.b);
      uv.setXY(n, (sx + i * sw) / SHEET.size, 1 - (sy + j * sh) / SHEET.size);
      shine.setX(n, glow);
    }
    this.count++;
  }

  /** The whole face of a panel */
  face(name: Name, glow: number) {
    const [, , w, h] = SPOTS[name];
    this.piece(name, w / 2, h / 2, w, h, SPOTS[name], 0xffffff, glow, 0, 0, 0);
  }

  /** Text of a height, with its right or left end, or its middle, at x. */
  text(name: Name, words: string, x: number, y: number, size: number, color: number, align: -1 | 0 | 1 = -1) {
    const [w, h] = SHEET.letter;
    const scale = size / h;
    const step = w * scale * 0.68;
    let at = x - ((align + 1) / 2) * step * words.length + step / 2;
    for (const l of words) {
      const i = SHEET.letters.indexOf(l);
      if (i > 0) this.piece(name, at, y, w * scale, size, [SPOTS.letters[0] + (i % SHEET.across) * w, SPOTS.letters[1] + Math.floor(i / SHEET.across) * h, w, h], color);
      at += step;
    }
  }

  box(name: Name, x: number, y: number, w: number, h: number, color: number) {
    this.piece(name, x + w / 2, y + h / 2, w, h, SPOTS.plain, color, 1, 0, 0, 0.001);
  }

  needle({ x, y, radius, most }: Dial, value: number, color: number, long: number, wide: number) {
    const angle = DIALS.from + Math.min(Math.max(value / most, 0), 1.02) * DIALS.sweep;
    this.piece('main', x, y, wide, radius * (long + 0.12), SPOTS.plain, color, 1, angle, radius * (long - 0.12) * 0.5);
  }

  clear() { this.count = 0; }

  /** Hand what was laid to the graphics card. */
  done() {
    for (const a of Object.values(this.parts)) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * 4 * a.itemSize);
      a.needsUpdate = true;
    }
    this.geometry.setDrawRange(0, this.count * 6);
  }
}

/** Soft shade on the desk around what stands on it. It never changes, but is see-through like the readings and so drawn with them. */
function shade(slate: Slate) {
  for (const name of Object.keys(PANELS) as Panel[]) {
    const [, , w, h] = SPOTS[name];
    slate.piece(name, w / 2, h / 2 + 8, (w + 24) * 1.6, (h + 24) * 1.6, SPOTS.soft, 0, 0, 0, 0, -0.0105);
  }
  {
    // Behind each block, in the pixels of a screen that lies nearly in the same plane
    const { main } = PANELS;
    const { at: [u], width } = BLOCKS.power;
    slate.piece('main', (u - main.u + main.width / 2) * 2000, 60, width * 2000 * 2.2, 330, SPOTS.soft, 0, 0, 0, 0, -0.0095);
  }
  const { brakes, calls } = BLOCKS;
  const [l, r] = [brakes.at[0] - brakes.width / 2, calls.at[0] + calls.width / 2];
  slate.piece('rear', ((l + r) / 2 - PANELS.rear.u + PANELS.rear.width / 2) * 2000, 60, (r - l) * 2000 * 1.7, 330, SPOTS.soft, 0, 0, 0, 0, -0.0095);
}

/** Everything on the screens that changes. */
export function show(slate: Slate, r: Readings) {
  slate.clear();
  shade(slate);
  const { speed, pipe, cylinder } = DIALS.all;
  slate.needle(pipe, r.equalizing, 0xe04a3a, 0.62, 5);
  slate.needle(pipe, r.pipe, WHITE, 0.8, 4);
  slate.needle(cylinder, r.cylinder, WHITE, 0.8, 4);
  slate.needle(speed, r.mph, WHITE, 0.86, 7);
  slate.text('main', r.mph.toFixed(0), speed.x, speed.y + 48, 54, WHITE, 0);
  slate.text('main', r.pipe.toFixed(0), pipe.x, 186, 40, WHITE, 0);
  slate.text('main', r.cylinder.toFixed(0), cylinder.x, 186, 40, WHITE, 0);
  if (r.warning) {
    const red = r.warning === 'PENALTY' || r.warning === 'EMERGENCY';
    slate.box('main', 136, 0, 260, 34, red ? 0xe0382b : 0xf2c22a);
    slate.text('main', r.warning, 266, 18, 33, red ? 0xffffff : 0x14100a, 0);
  }

  const color = COLOR[r.level];
  const words = r.aspect.split(' ');
  // Two words are written one below the other.
  const [first, second] = [words.slice(0, -1).join(' ') || words[0], words.length > 1 ? words[words.length - 1] : ''];
  // Lit words on black with a lamp beside them: a field in full colour looked like a toy
  slate.piece('signal', 27, 28, 26, 26, SPOTS.dot, color);
  if (second) {
    slate.text('signal', first, 44, 28, Math.min(34, 228 / first.length), color);
    slate.text('signal', second, 44, 58, Math.min(34, 228 / second.length), color);
  } else slate.text('signal', first, 44, 28, Math.min(38, 228 / first.length), color);
  slate.text('signal', String(r.signal), 196, 114, 48, r.by === 'signal' ? color : 0x7f8a92, 1);
  slate.text('signal', String(r.track), 196, 176, 48, r.by === 'track' ? WHITE : 0x7f8a92, 1);
  slate.text('signal', r.mph.toFixed(0), 196, 238, 48, r.mph > Math.min(r.signal, r.track) + 1 ? COLOR.stop : WHITE, 1);

  const rows: [text: string, share: number, color: number][] = [
    r.braking > 0.5 ? [`${r.braking.toFixed(0)}`, r.braking / (TRACTION.maxElectricBrake / 1000), COLOR.caution] : [`${r.pull.toFixed(0)}`, r.pull / (TRACTION.maxEffort / 1000), COLOR.clear],
    [r.main.toFixed(0), r.main / AIR.mainMax, 0x6fb6ea],
    [r.last.toFixed(0), r.last / AIR.pipe, 0x6fb6ea],
    [r.heat.toFixed(0), r.heat / 100, r.heat > 90 ? COLOR.stop : 0x6fb6ea],
  ];
  rows.forEach(([text, share, hue], i) => {
    const y = SHEET.rows[0] + i * SHEET.rows[1];
    slate.text('data', text, 32 + SHEET.bar, y - 7, 34, WHITE, 1);
    slate.box('data', 32, y + 9, Math.max(SHEET.bar * Math.min(share, 1), 1), 8, hue);
  });
  slate.done();
}
