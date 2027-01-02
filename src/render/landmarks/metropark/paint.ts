import { canvas, random } from '../../textures';
import { specks, stains } from '../san-jose-diridon/paint';

/** The surfaces of the station, drawn when it is first needed. Small pictures that repeat, none of them clean. */

type C = CanvasRenderingContext2D;

/** The same number of soft drips from the upper edge */
function drips(c: C, r: () => number, count: number, colour: string, most: number, long: number) {
  for (let i = 0; i < count; i++) {
    const [x, l] = [r() * c.canvas.width, long * (0.3 + 0.7 * r())];
    const g = c.createLinearGradient(0, 0, 0, l);
    g.addColorStop(0, `rgba(${colour},${(most * r()).toFixed(3)})`); g.addColorStop(1, `rgba(${colour},0)`);
    c.fillStyle = g; c.fillRect(x, 0, 1 + r() * 5, l);
  }
}

/** Platforms of pale concrete, 6.1 m by 6.1 m: a joint at each column and one between, gum and old repairs */
export const paving = () => canvas(512, 512, (c) => {
  const r = random(1971);
  c.fillStyle = '#a19f99'; c.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 2; x++) { c.fillStyle = `rgba(${x ? '60,58,54' : '255,253,246'},0.05)`; c.fillRect(x * 256, 0, 256, 512); }
  stains(c, r, 22, '84,80,74', 0.14, 24, 90);
  stains(c, r, 12, '214,212,206', 0.2, 20, 80);
  stains(c, r, 12, '48,46,44', 0.34, 2, 6);
  stains(c, r, 3, '126,84,52', 0.18, 6, 22);
  specks(c, r, 1900, 0.16, 0.14);
  c.fillStyle = 'rgba(58,56,52,0.5)';
  for (const x of [0, 256]) c.fillRect(x, 0, 2, 512);
  c.fillRect(0, 300, 512, 1.5);
  c.strokeStyle = 'rgba(70,68,62,0.35)'; c.lineWidth = 1;
  for (let i = 0; i < 3; i++) { let [x, y] = [60 + r() * 380, 20 + r() * 200]; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 10; k++) c.lineTo(x = Math.min(x + (r() - 0.45) * 30, 508), y += 8 + r() * 14); c.stroke(); }
});

/** The mustard strip along the edge, 0.61 m by 0.61 m, with its flat domes worn pale */
export const strip = () => canvas(128, 128, (c) => {
  const r = random(61);
  c.fillStyle = '#c69a2c'; c.fillRect(0, 0, 128, 128);
  stains(c, r, 9, '98,76,38', 0.24, 10, 40);
  for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) {
    const [a, b] = [6.4 + x * 12.8, 6.4 + y * 12.8];
    c.fillStyle = 'rgba(92,66,20,0.5)'; c.beginPath(); c.arc(a + 0.8, b + 1, 3.9, 0, 7); c.fill();
    c.fillStyle = r() < 0.12 ? '#c8ab62' : '#dcb04a'; c.beginPath(); c.arc(a, b, 3.2, 0, 7); c.fill();
  }
  c.fillStyle = 'rgba(76,58,26,0.55)'; c.fillRect(0, 0, 128, 1.5);
});

/** Dark red sheet with raised seams that run up the picture, 1.63 m wide by 1.63 m: four to it. Faded by the sun, streaked by rain */
export const seams = () => canvas(128, 128, (c) => {
  const r = random(9);
  c.fillStyle = '#6e2c2a'; c.fillRect(0, 0, 128, 128);
  stains(c, r, 9, '128,70,64', 0.2, 14, 50);
  stains(c, r, 6, '70,28,28', 0.2, 10, 40);
  for (let i = 0; i < 20; i++) { c.fillStyle = `rgba(${i % 2 ? '60,26,26' : '186,120,110'},${(0.12 * r()).toFixed(2)})`; c.fillRect(r() * 128, 0, 1 + r() * 3, 128); }
  for (let i = 0; i < 4; i++) {
    c.fillStyle = 'rgba(160,88,82,0.7)'; c.fillRect(i * 32 + 2, 0, 2, 128);
    c.fillStyle = 'rgba(46,16,16,0.75)'; c.fillRect(i * 32 + 4, 0, 3.5, 128);
  }
});

/** The arched roofs over stairs and bridges: round ribs of red sheet that run up the picture, 1.2 m wide, four to it */
export const ribs = () => canvas(128, 128, (c) => {
  const r = random(12);
  for (let i = 0; i < 4; i++) {
    const g = c.createLinearGradient(i * 32, 0, i * 32 + 32, 0);
    for (const [at, tone] of [[0, '#3a1214'], [0.16, '#6d2426'], [0.42, '#a5434a'], [0.58, '#983a40'], [0.86, '#64201f'], [1, '#3a1214']] as const) g.addColorStop(at, tone);
    c.fillStyle = g; c.fillRect(i * 32, 0, 32, 128);
  }
  stains(c, r, 8, '40,20,18', 0.22, 10, 40);
  stains(c, r, 5, '176,120,112', 0.16, 10, 40);
});

/** Ribbed metal seen from below, painted pale grey, 1.2 m along the roof: the ribs run up the picture */
export const deck = () => canvas(128, 128, (c) => {
  const r = random(36);
  for (let i = 0; i < 8; i++) {
    const g = c.createLinearGradient(i * 16, 0, i * 16 + 16, 0);
    g.addColorStop(0, '#77787a'); g.addColorStop(0.2, '#b9bab8'); g.addColorStop(0.6, '#c9cac7'); g.addColorStop(0.9, '#a5a6a6'); g.addColorStop(1, '#77787a');
    c.fillStyle = g; c.fillRect(i * 16, 0, 16, 128);
  }
  stains(c, r, 6, '90,82,72', 0.22, 10, 40);
  stains(c, r, 3, '130,88,58', 0.18, 5, 16);
});

/** Long thin bricks between brown and grey, 1.6 m wide and 1.28 m high, sixteen courses */
export const brick = () => canvas(256, 256, (c) => {
  const r = random(1131);
  c.fillStyle = '#7f776b'; c.fillRect(0, 0, 256, 256);
  const tones = [[140, 127, 110], [133, 120, 104], [147, 134, 117], [128, 115, 101], [142, 128, 109], [137, 125, 112], [150, 137, 120]];
  for (let y = 0; y < 16; y++) for (let x = -1; x < 5; x++) {
    const at = x * 51.2 + (y % 2) * 25.6;
    const tone = tones[Math.floor(r() * tones.length)];
    const n = (r() - 0.5) * 10;
    c.fillStyle = `rgb(${tone.map((v) => Math.round(v + n)).join()})`;
    for (const dx of at < 0 ? [0, 256] : [0]) c.fillRect(at + dx + 1, y * 16 + 1, 49, 13.6);
  }
  stains(c, r, 8, '50,42,36', 0.14, 20, 60);
  specks(c, r, 600, 0.18, 0.14);
});

/** Beige cast concrete, 6 m by 1.5 m: a groove along it, water marks below the upper edge */
export const cast = () => canvas(512, 128, (c) => {
  const r = random(1996);
  c.fillStyle = '#b9ab93'; c.fillRect(0, 0, 512, 128);
  stains(c, r, 18, '96,86,70', 0.13, 16, 90);
  stains(c, r, 8, '216,206,186', 0.2, 14, 70);
  drips(c, r, 46, '66,60,50', 0.34, 110);
  c.fillStyle = 'rgba(84,74,58,0.5)'; c.fillRect(0, 34, 512, 2); c.fillRect(0, 96, 512, 2);
  c.fillStyle = 'rgba(244,236,216,0.5)'; c.fillRect(0, 36, 512, 1.5); c.fillRect(0, 98, 512, 1.5);
  c.fillStyle = 'rgba(58,52,42,0.6)'; c.fillRect(0, 0, 2.5, 128);
  specks(c, r, 900, 0.18, 0.16);
});

/** Planks gone grey, across the picture, 2.4 m by 2.4 m: fourteen, and no two alike */
export const planks = () => canvas(256, 256, (c) => {
  const r = random(44);
  for (let i = 0; i < 14; i++) {
    const [x, w] = [(i * 256) / 14, 256 / 14];
    const n = r() * 34;
    c.fillStyle = `rgb(${150 + n},${143 + n * 0.95},${131 + n * 0.88})`; c.fillRect(x, 0, w, 256);
    for (let k = 0; k < 6; k++) { c.fillStyle = `rgba(74,66,56,${(0.24 * r()).toFixed(2)})`; c.fillRect(x + r() * w, 0, 1, 256); }
    c.fillStyle = 'rgba(34,30,26,0.8)'; c.fillRect(x, 0, 2, 256);
    c.fillStyle = 'rgba(40,34,30,0.7)'; for (const y of [20, 148]) { c.fillRect(x + 5, y, 2, 2); c.fillRect(x + 12, y, 2, 2); }
  }
  stains(c, r, 7, '70,62,54', 0.24, 10, 50);
});

/** Grass of a bank that is mown now and then, 6 m by 6 m */
export const grass = () => canvas(256, 256, (c) => {
  const r = random(27);
  c.fillStyle = '#59663a'; c.fillRect(0, 0, 256, 256);
  stains(c, r, 26, '108,112,62', 0.34, 12, 50);
  stains(c, r, 16, '52,68,34', 0.4, 10, 46);
  stains(c, r, 7, '132,118,80', 0.3, 5, 20);
  for (let i = 0; i < 5200; i++) { const v = r(); c.fillStyle = `rgba(${v < 0.5 ? '38,52,24' : '140,148,86'},${(0.1 + 0.3 * r()).toFixed(2)})`; c.fillRect(r() * 256, r() * 256, 1, 1 + r() * 3); }
});

/** Dark glass of the stair towers, one floor of 3.12 m by 3 m: two panes wide, sky in some of them */
export const panes = () => canvas(256, 256, (c) => {
  const r = random(313);
  for (let x = 0; x < 4; x++) for (let y = 0; y < 2; y++) {
    const n = r();
    const g = c.createLinearGradient(x * 64, y * 128, x * 64 + 40, y * 128 + 128);
    g.addColorStop(0, `rgb(${44 + n * 30},${50 + n * 34},${56 + n * 38})`); g.addColorStop(1, '#23272b');
    c.fillStyle = g; c.fillRect(x * 64, y * 128, 64, 128);
  }
  c.fillStyle = '#1b1c1e'; for (let x = 0; x < 4; x++) c.fillRect(x * 64 - 2, 0, 4, 256); c.fillRect(254, 0, 2, 256); c.fillRect(0, 126, 256, 4);
  c.fillStyle = '#33322f'; c.fillRect(0, 226, 256, 30);
});

/** The white offices over the road, one bay of 1.95 m and three floors: an upright fin, and dark glass between */
export const fins = () => canvas(64, 256, (c) => {
  const r = random(70);
  for (let y = 0; y < 3; y++) {
    const g = c.createLinearGradient(0, y * 85, 0, y * 85 + 85); g.addColorStop(0, '#4b5a63'); g.addColorStop(0.7, '#2c343a'); g.addColorStop(0.72, '#3c3f40'); g.addColorStop(1, '#45484a');
    c.fillStyle = g; c.fillRect(0, y * 85.3, 64, 86);
    if (r() < 0.6) { c.fillStyle = 'rgba(206,204,190,0.35)'; c.fillRect(20, y * 85.3, 44, 12 + r() * 26); }
  }
  const g = c.createLinearGradient(0, 0, 20, 0); g.addColorStop(0, '#dedcd5'); g.addColorStop(0.7, '#d2d0c9'); g.addColorStop(1, '#8e8e8a');
  c.fillStyle = g; c.fillRect(0, 0, 20, 256);
});

/**
 * Coloured glass for a whole bay, two of them beside each other, each of three panes. Our own design in the spirit of the
 * real one: washes of colour that drift from pane to pane, upright bars like the poles of the line, and arcs like its wires.
 */
export const art = () => canvas(512, 256, (c) => {
  for (const [k, tones] of ([[[122, 96, 138], [160, 98, 130], [104, 114, 150]], [[214, 158, 74], [184, 86, 52], [138, 42, 48]]] as const).entries()) {
    const r = random(20 + k);
    c.save(); c.translate(k * 256, 0); c.beginPath(); c.rect(0, 0, 256, 256); c.clip();
    for (let pane = 0; pane < 3; pane++) {
      // The colours of a pane are those of the one before, moved on by one.
      const g = c.createLinearGradient(pane * 86, 0, pane * 86 + 50, 256);
      for (const [i, at] of [0, 0.45, 1].entries()) g.addColorStop(at, `rgba(${tones[(i + pane) % 3].join()},${[0.56, 0.62, 0.68][i]})`);
      c.fillStyle = g; c.fillRect(pane * 86, 0, 86, 256);
      for (let i = 0; i < 9; i++) { const t = tones[Math.floor(r() * 3)]; c.fillStyle = `rgba(${t.join()},${(0.12 + 0.22 * r()).toFixed(2)})`; c.beginPath(); c.ellipse(pane * 86 + r() * 86, r() * 256, 12 + r() * 34, 20 + r() * 60, r(), 0, 7); c.fill(); }
    }
    // Upright bars of several lengths, and arcs that run through all three panes.
    for (let i = 0; i < 24; i++) { const [x, l, up] = [3 + i * 10.7, 40 + r() * 130, r() < 0.5]; c.fillStyle = `rgba(${r() < 0.15 ? '214,200,178' : tones[2].map((v) => Math.round(v * 0.6)).join()},${(0.25 + 0.4 * r()).toFixed(2)})`; c.fillRect(x, up ? 0 : 256 - l, 2.5 + r() * 3, l); }
    c.strokeStyle = 'rgba(240,226,196,0.34)'; c.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(0, 50 + i * 30); c.quadraticCurveTo(128, 130 + i * 34, 256, 50 + i * 30); c.stroke(); }
    c.restore();
  }
});
