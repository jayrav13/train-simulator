import { canvas, random } from '../../textures';

/** The surfaces of the station, drawn when it is first needed. Small pictures that repeat, none of them clean. */

type C = CanvasRenderingContext2D;

/** Soft stains, drawn again across each edge so that the picture repeats without a seam */
export function stains(c: C, r: () => number, count: number, colour: string, most: number, small: number, large: number) {
  const { width: w, height: h } = c.canvas;
  for (let i = 0; i < count; i++) {
    const [x, y, a, b] = [r() * w, r() * h, small + r() * large, small + r() * large];
    const strong = (most * (0.3 + 0.7 * r())).toFixed(3);
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
      if (x + dx + a < 0 || x + dx - a > w || y + dy + b < 0 || y + dy - b > h) continue;
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(${colour},${strong})`); g.addColorStop(1, `rgba(${colour},0)`);
      c.save(); c.translate(x + dx, y + dy); c.scale(a, b); c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore();
    }
  }
}

export function specks(c: C, r: () => number, count: number, dark = 0.2, light = 0.16) {
  const { width: w, height: h } = c.canvas;
  for (let i = 0; i < count; i++) {
    c.fillStyle = i % 2 ? `rgba(36,33,29,${(dark * r()).toFixed(2)})` : `rgba(240,236,226,${(light * r()).toFixed(2)})`;
    c.fillRect(r() * w, r() * h, 1 + r() * 1.5, 1 + r() * 1.5);
  }
}

/** Platforms of concrete, 6 m by 6 m: poured in fields of 3 m by 2 m, gum, oil, fine cracks */
export const paving = () => canvas(512, 512, (c) => {
  const r = random(1935);
  c.fillStyle = '#a8a59c'; c.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 2; x++) for (let y = 0; y < 3; y++) { const t = r() * 0.07; c.fillStyle = y % 2 ? `rgba(255,252,240,${t})` : `rgba(40,36,30,${t})`; c.fillRect(x * 256, y * 170.67, 256, 170.67); }
  stains(c, r, 26, '62,56,48', 0.15, 20, 80);
  stains(c, r, 10, '206,202,190', 0.2, 20, 70);
  stains(c, r, 9, '30,28,26', 0.3, 3, 12);
  specks(c, r, 2200);
  c.fillStyle = 'rgba(40,36,30,0.42)';
  for (const x of [0, 256]) c.fillRect(x, 0, 2, 512);
  for (const y of [0, 170.67, 341.33]) c.fillRect(0, y, 512, 1.6);
  c.strokeStyle = 'rgba(44,40,34,0.36)'; c.lineWidth = 1;
  for (let i = 0; i < 5; i++) { let [x, y] = [40 + r() * 400, 30 + r() * 300]; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 9; k++) c.lineTo(x = Math.min(x + (r() - 0.45) * 26, 508), y += 6 + r() * 12); c.stroke(); }
});

/** The yellow strip, 0.6 m by 0.6 m, with its flat domes */
export const domes = () => canvas(128, 128, (c) => {
  const r = random(60);
  c.fillStyle = '#c98f1d'; c.fillRect(0, 0, 128, 128);
  stains(c, r, 8, '92,66,26', 0.25, 10, 40);
  for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) {
    const [a, b] = [6.4 + x * 12.8, 6.4 + y * 12.8];
    c.fillStyle = 'rgba(86,54,12,0.55)'; c.beginPath(); c.arc(a + 0.8, b + 1, 3.9, 0, 7); c.fill();
    c.fillStyle = r() < 0.1 ? '#b98a35' : '#deaa33'; c.beginPath(); c.arc(a, b, 3.2, 0, 7); c.fill();
  }
  c.fillStyle = 'rgba(70,48,16,0.5)'; c.fillRect(0, 0, 128, 1.5);
});

/** Corrugated sheet seen from below, 0.8 m along the roof by 1.6 m across it. Painted red-brown, like all of the sheds */
export const deck = () => canvas(128, 128, (c) => {
  const r = random(35);
  for (let i = 0; i < 4; i++) {
    const g = c.createLinearGradient(i * 32, 0, i * 32 + 32, 0);
    g.addColorStop(0, '#38201a'); g.addColorStop(0.16, '#663c2e'); g.addColorStop(0.5, '#84523f'); g.addColorStop(0.84, '#663c2e'); g.addColorStop(1, '#38201a');
    c.fillStyle = g; c.fillRect(i * 32, 0, 32, 128);
  }
  stains(c, r, 9, '24,14,10', 0.3, 10, 34);
  stains(c, r, 4, '176,120,90', 0.16, 8, 20);
  specks(c, r, 260, 0.22, 0.1);
});

/** Tapestry brick in many colours, English bond: 1.6 m wide, 1.28 m high, sixteen courses */
export const brick = () => canvas(256, 256, (c) => {
  const r = random(1434);
  c.fillStyle = '#8b7c6d'; c.fillRect(0, 0, 256, 256);
  const tones = [[140, 92, 68], [128, 80, 60], [152, 104, 76], [116, 72, 56], [144, 98, 80], [104, 68, 58], [160, 118, 86], [134, 86, 60]];
  for (let y = 0; y < 16; y++) {
    const wide = y % 2 ? 16 : 32;
    for (let x = -1; x < 256 / wide; x++) {
      const at = x * wide + (y % 2 ? 8 : 0);
      const tone = tones[Math.floor(r() * tones.length)];
      const n = (r() - 0.5) * 22;
      c.fillStyle = `rgb(${tone.map((v) => Math.round(v + n)).join()})`;
      for (const dx of at < 0 ? [0, 256] : [0]) c.fillRect(at + dx + 1, y * 16 + 1, wide - 2, 13.5);
    }
  }
  stains(c, r, 8, '40,26,20', 0.16, 20, 60);
  specks(c, r, 700, 0.2, 0.14);
});

/** Half-round tiles of clay, from orange to dark red, 2 m by 2 m. The picture runs up the roof. */
export const tiles = () => canvas(256, 256, (c) => {
  const r = random(33);
  c.fillStyle = '#4a2418'; c.fillRect(0, 0, 256, 256);
  const tones = [[152, 88, 64], [136, 74, 54], [164, 104, 78], [120, 64, 50], [156, 92, 62], [108, 60, 50]];
  for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) {
    const tone = tones[Math.floor(r() * tones.length)];
    const [a, b] = [x * 32, y * 42.67];
    const g = c.createLinearGradient(a, 0, a + 32, 0);
    const shade = (k: number) => `rgb(${tone.map((v) => Math.round(v * k)).join()})`;
    g.addColorStop(0, shade(0.4)); g.addColorStop(0.24, shade(0.9)); g.addColorStop(0.46, shade(1.12)); g.addColorStop(0.72, shade(0.86)); g.addColorStop(0.8, shade(0.4)); g.addColorStop(1, shade(0.34));
    c.fillStyle = g; c.fillRect(a, b, 32, 42.67);
    c.fillStyle = 'rgba(30,12,8,0.5)'; c.fillRect(a, b + 39.5, 32, 3.2);
  }
  stains(c, r, 8, '36,26,20', 0.24, 16, 60);
});

/** The walls around the ways down: pale concrete with a sunken field, 2.4 m by 1.14 m */
export const panel = () => canvas(256, 128, (c) => {
  const r = random(219);
  c.fillStyle = '#cdc7b8'; c.fillRect(0, 0, 256, 128);
  stains(c, r, 10, '120,110,94', 0.16, 12, 50);
  c.fillStyle = 'rgba(70,62,50,0.5)'; c.fillRect(18, 22, 220, 2.5); c.fillRect(18, 22, 2.5, 80);
  c.fillStyle = 'rgba(255,253,244,0.6)'; c.fillRect(18, 100, 220, 2.5); c.fillRect(236, 22, 2.5, 80);
  c.fillStyle = 'rgba(96,88,74,0.1)'; c.fillRect(20, 24, 216, 76);
  for (let i = 0; i < 16; i++) { c.fillStyle = `rgba(74,66,54,${(0.16 * r()).toFixed(2)})`; c.fillRect(r() * 256, 0, 1 + r() * 4, 20 + r() * 90); }
  const g = c.createLinearGradient(0, 104, 0, 128); g.addColorStop(0, 'rgba(60,54,44,0)'); g.addColorStop(1, 'rgba(60,54,44,0.5)'); c.fillStyle = g; c.fillRect(0, 104, 256, 24);
  specks(c, r, 500);
});

/** Steel plates with rivets, painted black over rust, 3.8 m by 1.95 m: a ring of the tank is six of them */
export const tank = () => canvas(256, 128, (c) => {
  const r = random(304);
  c.fillStyle = '#2c2a29'; c.fillRect(0, 0, 256, 128);
  stains(c, r, 20, '104,60,36', 0.5, 4, 22);
  stains(c, r, 12, '78,74,72', 0.3, 10, 50);
  for (let i = 0; i < 22; i++) { c.fillStyle = `rgba(112,66,40,${(0.35 * r()).toFixed(2)})`; c.fillRect(r() * 256, r() * 50, 1 + r() * 3, 20 + r() * 70); }
  c.fillStyle = 'rgba(8,8,8,0.7)'; c.fillRect(0, 0, 256, 2); c.fillRect(0, 0, 2, 128);
  c.fillStyle = 'rgba(150,140,132,0.4)'; for (let x = 4; x < 256; x += 8) c.fillRect(x, 5, 2, 2); for (let y = 8; y < 128; y += 8) c.fillRect(6, y, 2, 2);
  specks(c, r, 500, 0.3, 0.1);
});
