import { canvas, random } from '../../textures';

/** The surfaces of the station, drawn the first time a train comes near. Small pictures that repeat; nothing is new or clean. */

type C = CanvasRenderingContext2D;
const rgb = (v: number[], k = 1) => `rgb(${v.map((n) => Math.round(Math.min(Math.max(n * k, 0), 255))).join(',')})`;

/** Streaks that have run down from above. */
function runs(c: C, r: () => number, count: number, colour: string, most: number) {
  const { width: w, height: h } = c.canvas;
  for (let i = 0; i < count; i++) {
    const [x, y, l, wide] = [r() * w, r() * h * 0.6, h * (0.15 + 0.4 * r()), 2 + r() * w * 0.03];
    const g = c.createLinearGradient(0, y, 0, y + l);
    g.addColorStop(0, `rgba(${colour},${(most * (0.4 + 0.6 * r())).toFixed(3)})`);
    g.addColorStop(1, `rgba(${colour},0)`);
    c.fillStyle = g;
    c.fillRect(x, y, wide, l);
  }
}

/** Soft blots, for damp, soot and wear, drawn again across each edge so that the picture repeats without a seam. */
function blots(c: C, r: () => number, count: number, colour: string, most: number, [small, large]: [number, number]) {
  const { width: w, height: h } = c.canvas;
  for (let i = 0; i < count; i++) {
    const [x, y, a, b, turn] = [r() * w, r() * h, small + r() * large, small + r() * large * 0.6, r() * 3];
    c.fillStyle = `rgba(${colour},${(most * r()).toFixed(3)})`;
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { c.beginPath(); c.ellipse(x + dx, y + dy, a, b, turn, 0, 7); c.fill(); }
  }
}

/** Buff to orange brick of 1903, 2.4 m by 2.4 m: ten stretchers, thirty-two courses, with a course of headers now and then. */
export const brick = () => canvas(512, 512, (c) => {
  const r = random(1903);
  c.fillStyle = '#a58a6c';
  c.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 32; row++) {
    const wide = row % 6 === 5 ? 25.6 : 51.2;
    for (let x = row % 2 ? -wide / 2 : 0; x < 512; x += wide) {
      const v = r();
      const base = v < 0.12 ? [150, 100, 66] : v < 0.3 ? [198, 148, 104] : v < 0.4 ? [172, 122, 88] : [186, 134, 92];
      c.fillStyle = rgb(base, 0.93 + 0.13 * r());
      c.fillRect(x + 1, row * 16 + 1, wide - 2, 14);
    }
  }
  runs(c, r, 12, '50,36,24', 0.13);
  blots(c, r, 6, '236,224,200', 0.06, [8, 40]);
});

/** Rock-faced brownstone, 4 m by 4 m: seven courses of blocks, dark with the soot of a century, each lit along its upper edge. */
export const stone = () => canvas(512, 512, (c) => {
  const r = random(1902);
  c.fillStyle = '#3c322a';
  c.fillRect(0, 0, 512, 512);
  const rows = [70, 84, 62, 76, 80, 66, 74];
  let y = 0;
  for (const h of rows) {
    const from = -r() * 90;
    let x = from;
    while (x < 512 + from) {
      const w = Math.min(70 + r() * 90, 512 + from - x);
      const last = 512 + from - x - w < 50;
      const long = last ? 512 + from - x : w;
      const v = r();
      const base = v < 0.22 ? [94, 80, 68] : v < 0.5 ? [124, 94, 74] : v < 0.8 ? [112, 82, 64] : [142, 112, 86];
      for (const dx of [0, 512]) {
        const [px, py, pw, ph] = [x + dx + 2, y + 2, long - 4, h - 4];
        c.fillStyle = rgb(base);
        c.fillRect(px, py, pw, ph);
        c.fillStyle = 'rgba(232,204,170,0.22)';
        c.fillRect(px, py, pw, 6);
        c.fillStyle = 'rgba(16,10,6,0.34)';
        c.fillRect(px, py + ph - 9, pw, 9);
      }
      // The broken face: a few facets, lighter above and darker below. Kept inside the block, so nothing crosses a seam.
      if (x > 0 && x + long < 512) for (let i = 0; i < 7; i++) {
        const [fx, fy, s] = [x + 8 + r() * (long - 34), y + 9 + r() * (h - 32), 7 + r() * 12];
        c.fillStyle = r() < 0.5 ? 'rgba(236,210,176,0.13)' : 'rgba(14,9,6,0.2)';
        c.beginPath(); c.moveTo(fx, fy + s * 0.5); c.lineTo(fx + s * 0.9, fy); c.lineTo(fx + s * 1.7, fy + s * 0.6); c.lineTo(fx + s * 0.8, fy + s); c.fill();
      }
      x += long;
    }
    y += h;
  }
  runs(c, r, 16, '14,11,9', 0.3);
  runs(c, r, 4, '214,206,190', 0.13);
});

/** Roof slates, 3 m by 3 m: grey, some green, some purple, a few newer. */
export const slate = () => canvas(256, 256, (c) => {
  const r = random(84);
  for (let row = 0; row < 16; row++) for (let k = 0; k < 12; k++) {
    const v = r();
    const base = v < 0.14 ? [128, 134, 118] : v < 0.24 ? [120, 112, 122] : v < 0.3 ? [168, 168, 160] : [138, 139, 137];
    const x = k * 21.33 + (row % 2 ? 10.66 : 0);
    for (const dx of [0, -256]) {
      c.fillStyle = rgb(base, 0.88 + 0.2 * r());
      c.fillRect(x + dx, row * 16, 21, 16);
      c.fillStyle = 'rgba(24,24,28,0.5)';
      c.fillRect(x + dx, row * 16 + 14, 21.4, 2);
      c.fillRect(x + dx + 20.3, row * 16, 1, 16);
    }
  }
  runs(c, r, 10, '52,54,48', 0.2);
});

/** Ribbed metal, 1.2 m across with six ribs. */
export const ribs = () => canvas(128, 64, (c) => {
  for (let x = 0; x < 128; x++) {
    const v = 178 + 46 * Math.cos((x / 128) * 2 * Math.PI * 6);
    c.fillStyle = rgb([v, v * 0.99, v * 0.96]);
    c.fillRect(x, 0, 1, 64);
  }
});

/** The floor of a platform, 5 m by 5 m, with a joint across at each pier. */
export const paving = () => canvas(256, 256, (c) => {
  const r = random(250);
  c.fillStyle = '#a19a8d';
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = 126 + r() * 62;
    c.fillStyle = `rgba(${v},${v * 0.97},${v * 0.91},0.5)`;
    c.fillRect(r() * 256, r() * 256, 1.6, 1.6);
  }
  blots(c, r, 14, '62,58,52', 0.15, [6, 34]);
  blots(c, r, 26, '34,32,30', 0.4, [0.8, 1.6]);
  c.fillStyle = 'rgba(52,48,42,0.75)';
  c.fillRect(0, 0, 2, 256);
  c.fillStyle = 'rgba(52,48,42,0.3)';
  c.fillRect(128, 0, 1.4, 256);
});

/** The yellow strip, 1.2 m along and 0.9 m across: plates with rows of dots at the edge (below), old paint behind them. */
export const strip = () => canvas(128, 96, (c) => {
  const r = random(91);
  c.fillStyle = '#c08a1c';
  c.fillRect(0, 0, 128, 96);
  blots(c, r, 12, '132,118,92', 0.5, [2, 9]);
  c.fillStyle = '#cf9a22';
  c.fillRect(0, 30, 128, 66);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) {
    c.fillStyle = 'rgba(84,56,8,0.6)';
    c.beginPath(); c.arc(x * 8 + 4.6, 35 + y * 8, 2.5, 0, 7); c.fill();
    c.fillStyle = '#e6b440';
    c.beginPath(); c.arc(x * 8 + 4, 34 + y * 8, 2.2, 0, 7); c.fill();
  }
  c.fillStyle = 'rgba(60,44,16,0.6)';
  c.fillRect(0, 28, 128, 2);
  c.fillRect(0, 0, 1, 96);
});

/** Upright bars between two rails, 1.2 m by 1.1 m, open between them. */
export const bars = () => canvas(128, 128, (c) => {
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 128, 8);
  c.fillRect(0, 112, 128, 7);
  for (let x = 4; x < 128; x += 16) c.fillRect(x, 0, 4, 128);
});

/** One storey of the white office block, two bays wide: a dark band of glass between white panels, with a small grey square at each pier. */
export const office = () => canvas(256, 128, (c) => {
  c.fillStyle = '#e4e4e1';
  c.fillRect(0, 0, 256, 128);
  c.fillStyle = '#1d252d';
  c.fillRect(0, 26, 256, 52);
  c.fillStyle = '#33414d';
  for (let x = 2; x < 256; x += 32) c.fillRect(x, 29, 28, 20);
  c.fillStyle = '#7f8486';
  c.fillRect(6, 6, 14, 18);
  c.fillRect(134, 6, 14, 18);
  c.fillStyle = 'rgba(120,124,126,0.6)';
  for (const x of [0, 64, 128, 192]) c.fillRect(x, 78, 1.5, 50);
  c.fillRect(0, 126, 256, 2);
  c.fillRect(0, 100, 256, 1);
});

/** A window in a brick or concrete wall, one storey of one bay. The wall takes its colour from the building. */
export const flats = () => canvas(128, 128, (c) => {
  c.fillStyle = '#d9c4b6';
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = 'rgba(80,60,50,0.22)';
  c.fillRect(0, 118, 128, 10);
  c.fillStyle = '#efe6da';
  c.fillRect(34, 30, 60, 72);
  c.fillStyle = '#2b343c';
  c.fillRect(39, 35, 24, 60);
  c.fillRect(66, 35, 23, 60);
  c.fillStyle = 'rgba(190,206,214,0.4)';
  c.fillRect(39, 35, 24, 22);
});

/** A wide office window with a stone sill and lintel, one storey of one bay. */
export const works = () => canvas(128, 128, (c) => {
  const r = random(7);
  c.fillStyle = '#e2dcd2';
  c.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) { c.fillStyle = `rgba(70,50,40,${0.08 + 0.12 * r()})`; c.fillRect(0, y, 128, 2); }
  c.fillStyle = '#f2eee6';
  c.fillRect(8, 26, 112, 6);
  c.fillRect(8, 96, 112, 6);
  c.fillStyle = '#26303a';
  c.fillRect(12, 32, 104, 64);
  c.fillStyle = '#54687a';
  c.fillRect(12, 32, 104, 22);
  c.fillStyle = '#d8d4cc';
  for (const x of [45, 79]) c.fillRect(x, 32, 4, 64);
});

/** Blue-grey glass between slim metal, one storey of one bay. */
export const glazing = () => canvas(128, 128, (c) => {
  const r = random(26);
  c.fillStyle = '#8d99a2';
  c.fillRect(0, 0, 128, 128);
  for (let k = 0; k < 4; k++) {
    c.fillStyle = k === 3 ? '#a6b0b6' : rgb([62, 92, 116], 0.85 + 0.35 * r());
    c.fillRect(k * 32 + 2, 4, 29, 92);
    c.fillStyle = 'rgba(210,226,236,0.25)';
    if (k < 3) c.fillRect(k * 32 + 2, 4, 29, 30);
  }
  c.fillStyle = '#74818b';
  c.fillRect(0, 98, 128, 26);
});

/** An open storey of a car park: a pale band, and the dark behind it. */
export const decks = () => canvas(128, 64, (c) => {
  c.fillStyle = '#16181b';
  c.fillRect(0, 0, 128, 64);
  c.fillStyle = 'rgba(255,236,190,0.4)';
  c.fillRect(50, 12, 26, 2);
  c.fillStyle = '#e8e4dc';
  c.fillRect(0, 34, 128, 30);
  c.fillRect(0, 0, 14, 64);
  c.fillStyle = 'rgba(60,56,50,0.3)';
  c.fillRect(0, 34, 128, 2);
  c.fillRect(0, 62, 128, 2);
});
