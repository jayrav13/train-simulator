import * as THREE from 'three';
import { canvas, random } from '../../textures';

/** A strip of the picture that repeats along its length: where it lies, and how many metres of the world one repeat covers */
export interface Band { v0: number; v1: number; tile: number }

const WIDE = 1024;
type Draw = (c: CanvasRenderingContext2D, high: number) => void;

/** Light and dark specks, `step` pixels wide. They are laid over the strip as one picture, as a rectangle for each takes far longer. */
const grain = (c: CanvasRenderingContext2D, high: number, amount: number, seed: number, step = 2) => {
  const r = random(seed);
  const [across, up] = [Math.ceil(WIDE / step), Math.ceil(high / step)];
  const specks = new ImageData(across, up);
  for (let i = 0; i < specks.data.length; i += 4) {
    const v = r();
    specks.data.fill(v > 0.5 ? 255 : 0, i, i + 3);
    specks.data[i + 3] = Math.abs(v - 0.5) * amount * 255;
  }
  const el = document.createElement('canvas');
  [el.width, el.height] = [across, up];
  el.getContext('2d')!.putImageData(specks, 0, 0);
  c.save();
  c.imageSmoothingEnabled = false;
  c.drawImage(el, 0, 0, across * step, up * step);
  c.restore();
};

const streaks = (c: CanvasRenderingContext2D, high: number, count: number, seed: number, colour = '20,16,10') => {
  const r = random(seed);
  for (let i = 0; i < count; i++) {
    const [x, w, top, len] = [r() * WIDE, 2 + r() * 14, r() * high * 0.5, high * (0.3 + 0.7 * r())];
    const g = c.createLinearGradient(0, top, 0, top + len);
    g.addColorStop(0, `rgba(${colour},${0.1 + 0.25 * r()})`);
    g.addColorStop(1, `rgba(${colour},0)`);
    c.fillStyle = g;
    c.fillRect(x, top, w, len);
  }
};

const rivet = (c: CanvasRenderingContext2D, x: number, y: number, size: number, [dark, body, light]: [string, string, string]) => {
  c.fillStyle = dark; c.beginPath(); c.arc(x + size * 0.3, y + size * 0.4, size * 1.2, 0, 7); c.fill();
  c.fillStyle = body; c.beginPath(); c.arc(x, y, size, 0, 7); c.fill();
  c.fillStyle = light; c.beginPath(); c.arc(x - size * 0.3, y - size * 0.3, size * 0.4, 0, 7); c.fill();
};

/** Each strip: its height in the picture, the metres one repeat covers, and how it is drawn. Up in the strip is up, or away, in the world. */
const BANDS = {
  /** The edge of a platform, 0.9 m: warning strip with studs at the bottom, a dark joint, and the yellow line with its words */
  edge: [72, 12.8, (c, h) => {
    c.fillStyle = '#7d8083';
    c.fillRect(0, 0, WIDE, h);
    c.fillStyle = '#e8ae0c';
    c.fillRect(0, h - 48, WIDE, 48);
    c.fillRect(0, 2, WIDE, 16);
    for (let x = 4; x < WIDE; x += 8) {
      for (let y = h - 44; y < h - 2; y += 8) {
        c.fillStyle = 'rgba(90,60,0,0.4)'; c.beginPath(); c.arc(x + 1.2, y + 2.4, 2, 0, 7); c.fill();
        c.fillStyle = 'rgba(255,225,120,0.8)'; c.beginPath(); c.arc(x, y + 1, 2.2, 0, 7); c.fill();
      }
    }
    c.fillStyle = '#2b2a27';
    c.fillRect(0, 18, WIDE, 3);
    c.font = '700 13px "Helvetica Neue", Helvetica, Arial, sans-serif';
    c.textBaseline = 'middle';
    c.fillStyle = 'rgba(25,22,15,0.85)';
    for (const x of [90, 602]) c.fillText('WATCH THE GAP', x, 10.5);
    grain(c, h, 0.22, 31);
    // Scuffed by feet and wheels
    const r = random(32);
    for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(40,35,25,${0.08 + 0.2 * r()})`; c.fillRect(r() * WIDE, h - 48 + r() * 46, 6 + r() * 50, 1 + r() * 3); }
  }],
  /** One face of a column of plates and angles riveted together, on its side: 3.84 m of its height */
  steel: [96, 3.84, (c, h) => {
    c.fillStyle = '#35373a';
    c.fillRect(0, 0, WIDE, h);
    // The angles along both edges catch the light.
    for (const [y, tall, tone] of [[0, 20, '#44474b'], [h - 20, 20, '#2e3033'], [20, 2, '#121315'], [h - 22, 2, '#5a5e63'], [0, 2, '#70757b']] as const) { c.fillStyle = tone; c.fillRect(0, y, WIDE, tall); }
    const tones: [string, string, string] = ['#17181a', '#4c5055', '#8a9097'];
    for (let x = 12; x < WIDE; x += 32) { rivet(c, x, 10, 2.6, tones); rivet(c, x, h - 10, 2.6, tones); }
    // Batten plates across, every 0.96 m
    for (let x = 0; x < WIDE; x += 256) {
      c.fillStyle = '#404347'; c.fillRect(x + 100, 22, 56, h - 44);
      c.fillStyle = '#16171a'; c.fillRect(x + 156, 22, 2, h - 44);
      c.fillStyle = '#62666c'; c.fillRect(x + 100, 22, 2, h - 44);
      for (const y of [32, h / 2, h - 32]) { rivet(c, x + 110, y, 2.6, tones); rivet(c, x + 146, y, 2.6, tones); }
    }
    grain(c, h, 0.1, 41);
    streaks(c, h, 30, 42, '0,0,0');
  }],
  /** The side of a beam: a deep plate with angles at top and bottom, 7.62 m */
  girder: [56, 7.62, (c, h) => {
    c.fillStyle = '#3d3830';
    c.fillRect(0, 0, WIDE, h);
    c.fillStyle = '#4a443a'; c.fillRect(0, 0, WIDE, 9); c.fillRect(0, h - 10, WIDE, 10);
    c.fillStyle = '#1e1b17'; c.fillRect(0, 9, WIDE, 2); c.fillRect(0, h - 12, WIDE, 2);
    for (let x = 6; x < WIDE; x += 16) for (const y of [4.5, h - 5]) rivet(c, x, y, 1.6, ['#211e1a', '#5b5448', '#7a7264']);
    for (let x = 0; x < WIDE; x += 128) { c.fillStyle = '#48423a'; c.fillRect(x, 11, 10, h - 23); c.fillStyle = '#1e1b17'; c.fillRect(x + 10, 11, 1.5, h - 23); }
    grain(c, h, 0.3, 43);
    streaks(c, h, 50, 44, '10,8,5');
  }],
  /** Four tubes end to end in their fitting, seen from below, 4.88 m */
  tube: [20, 4.88, (c, h) => {
    c.fillStyle = '#9aa0a4';
    c.fillRect(0, 0, WIDE, h);
    c.fillStyle = '#ffffff';
    for (let x = 0; x < WIDE; x += 256) c.fillRect(x + 7, 3, 242, h - 6);
    c.fillStyle = '#5b6064';
    for (let x = 0; x < WIDE; x += 256) { c.fillRect(x, 0, 7, h); c.fillRect(x + 249, 0, 7, h); }
  }],
  /** A retaining wall of 1910: poured in lengths of 50 ft, 6 m of its height */
  wall: [176, 15.24, (c, h) => {
    c.fillStyle = '#8f887a';
    c.fillRect(0, 0, WIDE, h);
    const r = random(51);
    for (let i = 0; i < 160; i++) {
      c.fillStyle = `rgba(${r() > 0.5 ? '190,182,165' : '45,40,32'},${0.04 + 0.08 * r()})`;
      c.beginPath(); c.ellipse(r() * WIDE, r() * h, 10 + r() * 70, 5 + r() * 26, 0, 0, 7); c.fill();
    }
    // The marks of the boards it was poured against
    for (let y = 0; y < h; y += 11) { c.fillStyle = 'rgba(30,26,20,0.16)'; c.fillRect(0, y, WIDE, 1); }
    c.fillStyle = 'rgba(15,12,8,0.7)'; c.fillRect(0, 0, 3, h); c.fillRect(WIDE - 2, 0, 2, h);
    streaks(c, h, 70, 52);
    // Soot above, damp below
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(10,8,6,0.55)'); g.addColorStop(0.35, 'rgba(10,8,6,0.1)'); g.addColorStop(0.8, 'rgba(10,8,6,0)'); g.addColorStop(1, 'rgba(25,20,12,0.45)');
    c.fillStyle = g; c.fillRect(0, 0, WIDE, h);
    grain(c, h, 0.2, 53);
  }],
  /** Manhattan schist as the excavation left it, 4 m high */
  rock: [112, 16, (c, h) => {
    c.fillStyle = '#6a6259';
    c.fillRect(0, 0, WIDE, h);
    const r = random(61);
    // Seams that dip steeply, as the engineers of 1910 described
    for (let i = 0; i < 260; i++) {
      const [x, y, len] = [r() * WIDE, r() * h, 14 + r() * 60];
      c.strokeStyle = r() > 0.55 ? `rgba(200,190,170,${0.1 + 0.25 * r()})` : `rgba(20,16,12,${0.2 + 0.4 * r()})`;
      c.lineWidth = 1 + r() * 5;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + len * 0.35 + (r() - 0.5) * 12, y + len * 0.8); c.stroke();
    }
    for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(${r() > 0.5 ? '160,150,132' : '30,25,20'},${0.1 + 0.2 * r()})`; c.beginPath(); c.ellipse(r() * WIDE, r() * h, 8 + r() * 30, 4 + r() * 14, r() * 3, 0, 7); c.fill(); }
    grain(c, h, 0.4, 62);
  }],
  /** A wall of painted blocks, 3 m high */
  block: [100, 12, (c, h) => {
    c.fillStyle = '#d9dcdc';
    c.fillRect(0, 0, WIDE, h);
    for (let y = 0, row = 0; y < h; y += 6.67, row++) {
      c.fillStyle = 'rgba(60,65,70,0.28)'; c.fillRect(0, y, WIDE, 1);
      for (let x = row % 2 ? 17 : 0; x < WIDE; x += 34.13) c.fillRect(x, y, 1, 6.67);
    }
    c.fillStyle = 'rgba(70,72,74,0.5)'; c.fillRect(0, h - 5, WIDE, 5);
    grain(c, h, 0.12, 71);
    streaks(c, h, 20, 72, '60,60,55');
  }],
  /** The side of a coach, 3.1 m from sill to roof and 25.9 m long: fluted steel, a band of windows, doors at both ends */
  car: [108, 25.9, (c, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#6f757b'); g.addColorStop(0.12, '#c3c8cc'); g.addColorStop(0.5, '#aab0b5'); g.addColorStop(1, '#7c8186');
    c.fillStyle = g; c.fillRect(0, 0, WIDE, h);
    for (let y = 62; y < h - 6; y += 4) { c.fillStyle = 'rgba(255,255,255,0.28)'; c.fillRect(0, y, WIDE, 1); c.fillStyle = 'rgba(20,25,30,0.3)'; c.fillRect(0, y + 2, WIDE, 1); }
    c.fillStyle = '#2f3b47'; c.fillRect(0, 22, WIDE, 34);
    for (let x = 96; x < WIDE - 96; x += 52) {
      const w = c.createLinearGradient(0, 26, 0, 52);
      w.addColorStop(0, '#f3ecd2'); w.addColorStop(1, '#b9b190');
      c.fillStyle = w; c.fillRect(x, 26, 40, 26);
      c.fillStyle = 'rgba(40,45,50,0.55)'; c.fillRect(x + 6, 40, 9, 12); c.fillRect(x + 25, 40, 9, 12);
    }
    for (const x of [34, WIDE - 78]) {
      c.fillStyle = '#878d92'; c.fillRect(x, 16, 44, h - 20);
      c.fillStyle = '#2a3037'; c.fillRect(x + 21, 16, 2, h - 20);
      c.fillStyle = '#e9e2c6'; c.fillRect(x + 5, 26, 13, 24); c.fillRect(x + 26, 26, 13, 24);
    }
    c.fillStyle = '#1d2024'; c.fillRect(0, 0, 4, h); c.fillRect(WIDE - 4, 0, 4, h); c.fillRect(0, h - 5, WIDE, 5);
    grain(c, h, 0.1, 81);
  }],
  /** Glass blocks of 1910 in their iron frames: four panels of 1.5 m */
  glass: [64, 6, (c, h) => {
    c.fillStyle = '#1b1a18';
    c.fillRect(0, 0, WIDE, h);
    const r = random(91);
    for (let x = 0; x < WIDE; x += 256) {
      for (let i = 0; i < 12; i++) {
        for (let j = 0; j < 3; j++) {
          const [cx, cy] = [x + 18 + i * 20, 12 + j * 20];
          const v = 150 + 90 * r();
          c.fillStyle = `rgb(${v},${v * 0.97},${v * 0.9})`;
          c.beginPath(); c.arc(cx, cy, 7.5, 0, 7); c.fill();
          c.fillStyle = 'rgba(255,255,255,0.5)';
          c.beginPath(); c.arc(cx - 2, cy - 2, 3, 0, 7); c.fill();
        }
      }
    }
  }],
  /** Brushed steel, as on lifts, escalators and bins */
  panel: [28, 4, (c, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#d5d9dc'); g.addColorStop(0.5, '#aeb3b7'); g.addColorStop(1, '#8c9195');
    c.fillStyle = g; c.fillRect(0, 0, WIDE, h);
    for (let x = 0; x < WIDE; x += 128) { c.fillStyle = 'rgba(40,44,48,0.5)'; c.fillRect(x, 0, 2, h); }
    grain(c, h, 0.12, 95, 1);
  }],
  /** Steps seen from the front: a dark riser under a yellow nosing, 0.17 m */
  step: [28, 1, (c, h) => {
    c.fillStyle = '#34363a'; c.fillRect(0, 0, WIDE, h);
    c.fillStyle = '#d9a514'; c.fillRect(0, 0, WIDE, 6);
    c.fillStyle = '#585b60'; c.fillRect(0, 6, WIDE, 3);
    grain(c, h, 0.2, 97);
  }],
  /** Plain, for lamps and for whatever has only one colour */
  white: [12, 1, (c, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, WIDE, h); }],
} satisfies Record<string, [high: number, tile: number, draw: Draw]>;

export type BandName = keyof typeof BANDS;

/** One picture for everything that is not plain concrete, drawn once, a strip at each step. */
export function* bands(): Generator<void, { map: THREE.Texture; band: Record<BandName, Band> }> {
  const GAP = 4;
  const high = Object.values(BANDS).reduce((sum, [h]) => sum + h + GAP, 0);
  const band = {} as Record<BandName, Band>;
  let c!: CanvasRenderingContext2D;
  const map = canvas(WIDE, high, (own) => { c = own; });
  let y = GAP / 2;
  for (const [name, [h, tile, draw]] of Object.entries(BANDS) as [BandName, [number, number, Draw]][]) {
    c.save();
    c.beginPath(); c.rect(0, y, WIDE, h); c.clip();
    c.translate(0, y);
    draw(c, h);
    c.restore();
    // The rows above and below repeat its edge, so that it does not take up its neighbour's colour from afar.
    c.drawImage(c.canvas, 0, y, WIDE, 1, 0, y - GAP / 2, WIDE, GAP / 2);
    c.drawImage(c.canvas, 0, y + h - 1, WIDE, 1, 0, y + h, WIDE, GAP / 2);
    band[name] = { v0: 1 - (y + h - 0.5) / high, v1: 1 - (y + 0.5) / high, tile };
    y += h + GAP;
    yield;
  }
  map.wrapT = THREE.ClampToEdgeWrapping;
  return { map, band };
}

/** Concrete, soot and dust: the same grain for floors, slabs and beams, which their colour tells apart. 3 m. */
export const stone = () => canvas(256, 256, (c) => {
  c.fillStyle = '#c9c7c2';
  c.fillRect(0, 0, 256, 256);
  const r = random(17);
  for (let i = 0; i < 90; i++) {
    c.fillStyle = `rgba(${r() > 0.45 ? '255,255,250' : '40,36,30'},${0.012 + 0.03 * r()})`;
    c.beginPath(); c.ellipse(r() * 256, r() * 256, 6 + r() * 44, 5 + r() * 24, r() * 3, 0, 7); c.fill();
  }
  for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(30,28,24,${0.1 + 0.25 * r()})`; c.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2); }
  const image = c.getImageData(0, 0, 256, 256);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = (r() - 0.5) * 22;
    for (let k = 0; k < 3; k++) image.data[i + k] += v;
  }
  c.putImageData(image, 0, 0);
});
