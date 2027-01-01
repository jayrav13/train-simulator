import * as THREE from 'three';
import { BELL, HORN, KNOBS, PLATES } from './plan';
import { DIALS, SHEET, SPOTS, type Box, type Dial } from './sheet';

type Pen = CanvasRenderingContext2D;
const FONT = 'system-ui, "Helvetica Neue", Arial, sans-serif';

/** A keyed frame around a screen, as on the real desk, with keys along the sides given. */
function frame(c: Pen, [x, y, w, h]: Box, inset: [left: number, top: number, right: number, bottom: number]) {
  c.fillStyle = '#4a4c4f';
  c.fillRect(x, y, w, h);
  c.fillStyle = '#5b5d60';
  c.fillRect(x, y, w, 3);
  const [l, t, r, b] = inset;
  c.fillStyle = '#04070a';
  c.fillRect(x + l, y + t, w - l - r, h - t - b);
  const key = (kx: number, ky: number, s: number) => {
    c.fillStyle = '#2b2d30';
    c.fillRect(kx - s / 2, ky - s / 2, s, s);
    c.fillStyle = '#8d9296';
    c.fillRect(kx - s * 0.18, ky - s * 0.06, s * 0.36, s * 0.12);
  };
  const across = Math.floor((w - 50) / 38);
  for (let i = 0; i < across; i++) for (const [size, ky] of [[t, y + t / 2], [b, y + h - b / 2]]) if (size > 20) key(x + 25 + ((w - 50) * (i + 0.5)) / across, ky, size * 0.62);
  if (r > 20) for (let i = 0; i < 6; i++) key(x + w - r / 2, y + t + ((h - t - b) * (i + 0.5)) / 6, r * 0.6);
}

/** The scale of a round gauge, with a number at every `step`. */
function scale(c: Pen, [bx, by]: Box, { x, y, radius, most, step, fine, name }: Dial) {
  // Small gauges have no figures, as they would be too small to read; what they show is written below them.
  const figured = radius > 100;
  const figures = Math.max(radius * 0.17, 20);
  c.save();
  c.translate(bx + x, by + y);
  c.strokeStyle = '#46525c';
  c.lineWidth = 1.5;
  c.beginPath();
  c.arc(0, 0, radius, 0, 7);
  c.stroke();
  c.fillStyle = '#e8eef2';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let v = 0; v <= most + 0.01; v += fine) {
    const a = DIALS.from + (v / most) * DIALS.sweep;
    const main = Math.abs(v / step - Math.round(v / step)) < 0.01;
    const [s, k] = [Math.sin(a), -Math.cos(a)];
    c.strokeStyle = main ? '#f2f6f8' : '#93a1ab';
    c.lineWidth = main ? 2.6 : 1.3;
    c.beginPath();
    c.moveTo(s * radius * 0.97, k * radius * 0.97);
    c.lineTo(s * radius * (main ? 0.83 : 0.9), k * radius * (main ? 0.83 : 0.9));
    c.stroke();
    if (main && figured) {
      c.font = `600 ${figures}px ${FONT}`;
      c.fillText(String(v), s * radius * 0.67, k * radius * 0.67);
    }
  }
  c.fillStyle = '#9fb0bb';
  c.font = `600 ${figures * 0.9}px ${FONT}`;
  c.fillText(name, 0, radius * 0.6);
  c.restore();
}

const label = (c: Pen, text: string, x: number, y: number, size: number, color = '#9fb0bb', align: CanvasTextAlign = 'left') => {
  c.font = `600 ${size}px ${FONT}`;
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'alphabetic';
  c.fillText(text, x, y);
};

/** A dark plate, screwed down at its corners */
function sheet(c: Pen, [x, y, w, h]: Box) {
  c.fillStyle = '#2b2c2e';
  c.fillRect(x, y, w, h);
  c.strokeStyle = '#47494c';
  c.lineWidth = 3;
  c.strokeRect(x + 3, y + 3, w - 6, h - 6);
  for (const [sx, sy] of [[11, 12], [w - 11, 12], [11, h - 12], [w - 11, h - 12]]) {
    c.fillStyle = '#0c0c0d';
    c.beginPath(); c.arc(x + sx, y + sy, 6, 0, 7); c.fill();
    c.fillStyle = '#85878a';
    c.beginPath(); c.arc(x + sx, y + sy, 4.6, 0, 7); c.fill();
    c.fillStyle = '#2c2d2f';
    c.fillRect(x + sx - 3.6, y + sy - 0.8, 7.2, 1.6);
  }
}

/** The plate that a lever comes out of: a slot with marks beside it. */
function slot(c: Pen, box: Box, name: string) {
  const [x, y, w] = box;
  sheet(c, box);
  hole(c, x + w / 2, y + 50, 34);
  c.fillStyle = PRINT;
  for (let i = 0; i <= 10; i++) c.fillRect(x + w / 2 + 23, y + 53 + i * 9.4, i % 5 ? 7 : 12, 2);
  label(c, name, x + w / 2, y + 22, 13, PRINT, 'center');
}

const PRINT = '#c4c6c2';
/** A slot around x, for a drum to close */
function hole(c: Pen, x: number, y: number, wide: number) {
  c.fillStyle = '#050506';
  c.fillRect(x - wide / 2, y, wide, 100);
  c.strokeStyle = '#5a5c5f';
  c.lineWidth = 2;
  c.strokeRect(x - wide / 2 - 1, y - 1, wide + 2, 102);
}
/** A short line outwards from a place, at an angle from straight ahead to the right */
function mark(c: Pen, x: number, y: number, angle: number, from: number, to: number) {
  const [s, k] = [Math.sin(angle), -Math.cos(angle)];
  c.strokeStyle = PRINT;
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(x + s * from, y + k * from);
  c.lineTo(x + s * to, y + k * to);
  c.stroke();
}

/** The plates of what turns instead: the reverser, and the bell with the slot of the horn beside it. Angles are as in `KNOBS`. */
function turning(c: Pen) {
  const pixel = (name: 'reverser' | 'calls') => SPOTS[name][2] / PLATES[name].width;
  const { reverser, calls } = SPOTS;
  sheet(c, reverser);
  const [x, y] = [reverser[0] + reverser[2] / 2 + 0.009 * pixel('reverser'), reverser[1] + reverser[3] / 2];
  for (const a of [KNOBS.reverser.from, (KNOBS.reverser.from + KNOBS.reverser.to) / 2, KNOBS.reverser.to]) mark(c, x, y, -a, 20, 27);
  label(c, 'FWD', reverser[0] + reverser[2] / 2 - 4, reverser[1] + 20, 13, PRINT, 'center');
  label(c, 'REV', reverser[0] + reverser[2] / 2, reverser[1] + reverser[3] - 11, 13, PRINT, 'center');

  sheet(c, calls);
  const middle = calls[0] + calls[2] / 2;
  const [hx, bx, by] = [middle + HORN.off * pixel('calls'), middle + BELL.off * pixel('calls'), calls[1] + calls[3] / 2 - BELL.along * pixel('calls')];
  hole(c, hx, calls[1] + 44, 24);
  label(c, 'HORN', hx, calls[1] + 164, 13, PRINT, 'center');
  label(c, 'BELL', bx, by - 42, 13, PRINT, 'center');
  for (const a of [KNOBS.bell.from, KNOBS.bell.to]) mark(c, bx, by, -a, 26, 33);
}

/** One drawing for each step, as each takes a moment. */
export function* faces(): Generator<undefined, THREE.CanvasTexture> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SHEET.size;
  const c = canvas.getContext('2d')!;
  const { main, data, signal, rear, radio, plain, letters, throttle, brake, independent, soft, dot } = SPOTS;
  c.fillStyle = '#fff';
  c.fillRect(...plain);

  frame(c, main, [26, 34, 34, 34]);
  c.fillStyle = '#070c12';
  c.fillRect(main[0] + 26, main[1] + 34, main[2] - 60, main[3] - 68);
  for (const d of Object.values(DIALS.all)) { scale(c, main, d); yield; }

  frame(c, data, [22, 32, 32, 32]);
  c.fillStyle = '#17304c';
  c.fillRect(data[0] + 22, data[1] + 32, data[2] - 54, 27);
  label(c, 'LOCOMOTIVE', data[0] + 32, data[1] + 53, 20, '#e6f0f8');
  ['MOTORS', 'MAIN RES', 'LAST CAR', 'HEAT'].forEach((t, i) => {
    const y = data[1] + SHEET.rows[0] + i * SHEET.rows[1];
    label(c, t, data[0] + 32, y, 21);
    c.fillStyle = '#1d2f40';
    c.fillRect(data[0] + 32, y + 9, SHEET.bar, 8);
  });
  yield;

  c.fillStyle = '#17181b';
  c.fillRect(...signal);
  c.strokeStyle = '#3a3c40';
  c.lineWidth = 3;
  c.strokeRect(signal[0] + 5, signal[1] + 5, signal[2] - 10, signal[3] - 10);
  for (const [t, y] of [['SIGNAL', 122], ['TRACK', 184], ['SPEED', 246]] as const) {
    c.fillStyle = '#34363a';
    c.fillRect(signal[0] + 14, signal[1] + y - 39, signal[2] - 28, 2);
    label(c, t, signal[0] + 18, signal[1] + y, 22);
  }

  // The camera that looks back along the train is not on.
  frame(c, rear, [24, 24, 40, 24]);
  c.fillStyle = '#5a5c60';
  c.fillRect(...radio);
  c.fillStyle = '#26282b';
  c.fillRect(radio[0] + 10, radio[1] + 10, radio[2] - 20, radio[3] - 20);
  c.fillStyle = '#0d0e10';
  for (let i = 0; i < 7; i++) for (let k = 0; k < 7; k++) if (Math.hypot(i - 3, k - 3) < 3.5) c.fillRect(radio[0] + 36 + i * 14, radio[1] + 92 + k * 14, 9, 9);
  for (let i = 0; i < 12; i++) {
    c.fillStyle = '#3d5a4c';
    c.fillRect(radio[0] + 170 + (i % 3) * 46, radio[1] + 120 + Math.floor(i / 3) * 34, 34, 22);
  }
  c.fillStyle = '#081016';
  c.fillRect(radio[0] + 170, radio[1] + 34, 130, 62);
  yield;

  slot(c, throttle, 'POWER');
  slot(c, brake, 'BRAKE');
  slot(c, independent, 'LOCO');
  turning(c);
  c.clearRect(...dot);
  c.fillStyle = '#fff';
  c.beginPath();
  c.arc(dot[0] + 12, dot[1] + 12, 9, 0, 7);
  c.fill();
  // A soft dark patch, for the shade around what stands on the desk. Its hard-edged original is drawn outside the picture.
  c.clearRect(soft[0] - 4, soft[1] - 4, soft[2] + 8, soft[3] + 8);
  c.save();
  c.beginPath();
  c.rect(...soft);
  c.clip();
  [c.shadowColor, c.shadowBlur, c.shadowOffsetX] = ['#000', 34, 2000];
  c.fillStyle = '#000';
  c.fillRect(soft[0] + 30 - 2000, soft[1] + 30, soft[2] - 60, soft[3] - 60);
  c.restore();
  yield;

  // Letters and figures in white, to be laid on the screens in any colour.
  c.clearRect(...letters);
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.font = `700 ${SHEET.letter[1] * 0.74}px ${FONT}`;
  [...SHEET.letters].forEach((l, i) => {
    const [w, h] = SHEET.letter;
    c.fillText(l, letters[0] + ((i % SHEET.across) + 0.5) * w, letters[1] + (Math.floor(i / SHEET.across) + 0.8) * h, w - 4);
  });
  yield;

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  // The page lets go of its copy once the card has it.
  map.onUpdate = () => { map.onUpdate = null; canvas.width = canvas.height = 0; };
  return map;
}
