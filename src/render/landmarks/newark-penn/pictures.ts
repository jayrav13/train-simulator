import { canvas, random } from '../../textures';

/**
 * Every surface of the station is drawn here, by hand, the first time it is needed. Nothing is
 * new or clean: the brick is sooty, the stone has run, the steel has been patched and painted over.
 */

type C = CanvasRenderingContext2D;

/** Soft blots, for damp, soot and wear. */
function blots(c: C, r: () => number, count: number, colour: string, most: number, size = [10, 60]) {
  const { width: w, height: h } = c.canvas;
  for (let i = 0; i < count; i++) {
    const [x, y, a, b] = [r() * w, r() * h, size[0] + r() * size[1], size[0] + r() * size[1] * 0.6];
    c.fillStyle = `rgba(${colour},${(most * r()).toFixed(3)})`;
    // Drawn again across each edge, so that the picture repeats without a seam.
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
      c.beginPath();
      c.ellipse(x + dx, y + dy, a, b, r() * 3, 0, 7);
      c.fill();
    }
  }
}

/** Streaks that have run down from above. */
function runs(c: C, r: () => number, count: number, colour: string, most: number, from = 0) {
  const { width: w, height: h } = c.canvas;
  for (let i = 0; i < count; i++) {
    const [x, y, l, wide] = [r() * w, from + r() * h * 0.3, h * (0.2 + 0.7 * r()), 2 + r() * 9];
    const g = c.createLinearGradient(0, y, 0, y + l);
    g.addColorStop(0, `rgba(${colour},${(most * (0.4 + 0.6 * r())).toFixed(3)})`);
    g.addColorStop(1, `rgba(${colour},0)`);
    c.fillStyle = g;
    c.fillRect(x, y, wide, l);
  }
}

/** Grain, so that nothing looks like plastic. */
function grain(c: C, amount: number, seed: number) {
  const { width, height } = c.canvas;
  const image = c.getImageData(0, 0, width, height);
  const r = random(seed);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = (r() - 0.5) * amount;
    for (let k = 0; k < 3; k++) image.data[i + k] += v;
  }
  c.putImageData(image, 0, 0);
}

const rgb = (v: number[]) => `rgb(${v.map((n) => Math.round(Math.min(Math.max(n, 0), 255))).join(',')})`;

/** Buff brick, 4 m by 4 m: twenty stretchers and sixty-four courses. */
export const brick = () => canvas(512, 512, (c) => {
  const r = random(1935);
  c.fillStyle = '#8d8372';
  c.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 64; row++) {
    // Every sixth course is of headers, as in the walls of the time.
    const header = row % 6 === 5;
    const wide = header ? 12.8 : 25.6;
    for (let x = (row % 2 ? -wide / 2 : 0); x < 512; x += wide) {
      const burnt = r() < 0.09;
      const pale = r() < 0.07;
      const v = 0.93 + 0.12 * r();
      const base = burnt ? [136, 114, 88] : pale ? [184, 168, 140] : [164, 143, 110];
      c.fillStyle = rgb(base.map((n, k) => n * v + (k === 0 ? 6 * r() : 0)));
      c.fillRect(x + 0.8, row * 8 + 0.8, wide - 1.6, 6.4);
    }
  }
  // Soot lies in wide, faint bands; salt has come out here and there; water has run from the joints.
  for (let i = 0; i < 5; i++) {
    const y = r() * 512;
    const g = c.createLinearGradient(0, y, 0, y + 60 + r() * 80);
    g.addColorStop(0, 'rgba(40,34,26,0.14)');
    g.addColorStop(1, 'rgba(40,34,26,0)');
    c.fillStyle = g;
    c.fillRect(0, y, 512, 140);
  }
  blots(c, r, 6, '230,224,205', 0.07, [6, 26]);
  runs(c, r, 18, '30,26,20', 0.1);
  grain(c, 10, 2);
});

/** Indiana limestone in courses, 4.8 m by 2.4 m, grey with a little warmth, streaked where water has run for ninety years. */
export const limestone = () => canvas(512, 256, (c) => {
  const r = random(302);
  c.fillStyle = '#b3aea0';
  c.fillRect(0, 0, 512, 256);
  for (let row = 0; row < 4; row++) {
    for (let x = row % 2 ? -64 : 0; x < 512; x += 128) {
      const v = 164 + 30 * r();
      c.fillStyle = rgb([v + 6, v + 2, v - 10]);
      c.fillRect(x + 1, row * 64 + 1, 126, 62);
    }
  }
  blots(c, r, 30, '70,66,58', 0.16, [8, 50]);
  runs(c, r, 26, '52,50,44', 0.2);
  runs(c, r, 8, '236,232,220', 0.16);
  grain(c, 14, 5);
});

/** Rubbed pink granite of the foot and the arches, 2 m by 2 m. */
export const granite = () => canvas(256, 256, (c) => {
  const r = random(79);
  c.fillStyle = '#a98a84';
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = r();
    c.fillStyle = v < 0.4 ? 'rgba(70,58,58,0.5)' : v < 0.75 ? 'rgba(214,190,184,0.5)' : 'rgba(150,104,98,0.5)';
    c.fillRect(r() * 256, r() * 256, 1 + r() * 2.5, 1 + r() * 2.5);
  }
  blots(c, r, 12, '50,44,42', 0.16, [10, 40]);
  runs(c, r, 10, '40,36,34', 0.14);
});

/** Painted steel, 2 m by 2 m: a dull grey-green, chalky, with rust coming through and squares of newer paint. */
export const paint = () => canvas(256, 256, (c) => {
  const r = random(41);
  c.fillStyle = '#6a7362';
  c.fillRect(0, 0, 256, 256);
  runs(c, r, 24, '44,50,44', 0.3);
  runs(c, r, 10, '150,156,140', 0.14);
  // Patches that were primed and painted again, never in quite the same colour.
  for (let i = 0; i < 5; i++) {
    c.fillStyle = `rgba(${r() < 0.5 ? '126,134,120' : '86,92,88'},0.55)`;
    c.fillRect(r() * 230, r() * 230, 14 + r() * 40, 10 + r() * 30);
  }
  blots(c, r, 14, '116,62,34', 0.5, [1, 4]);
  runs(c, r, 12, '104,58,34', 0.32);
  grain(c, 12, 8);
});

/** The web of a riveted girder: 4 m long and as deep as the girder, with angles top and bottom and a stiffener each metre. */
export const girder = () => canvas(512, 128, (c) => {
  const r = random(1937);
  c.fillStyle = '#687160';
  c.fillRect(0, 0, 512, 128);
  runs(c, r, 24, '44,50,44', 0.3);
  blots(c, r, 14, '112,60,34', 0.45, [1, 4]);
  for (let i = 0; i < 3; i++) {
    c.fillStyle = 'rgba(128,136,122,0.5)';
    c.fillRect(r() * 480, 20 + r() * 60, 20 + r() * 50, 16 + r() * 30);
  }
  const rivet = (x: number, y: number) => {
    c.fillStyle = 'rgba(20,24,20,0.55)';
    c.beginPath(); c.arc(x + 0.7, y + 0.9, 2.3, 0, 7); c.fill();
    c.fillStyle = 'rgba(150,158,144,0.9)';
    c.beginPath(); c.arc(x - 0.3, y - 0.4, 1.7, 0, 7); c.fill();
  };
  // The angles along the top and the bottom, each with its row of rivets.
  for (const y of [0, 106]) {
    c.fillStyle = 'rgba(126,134,120,0.35)';
    c.fillRect(0, y, 512, 22);
    c.fillStyle = 'rgba(16,20,16,0.5)';
    c.fillRect(0, y ? y - 1.5 : 22, 512, 1.5);
    for (let x = 8; x < 512; x += 16) rivet(x, y + 11);
  }
  for (let x = 0; x < 512; x += 128) {
    c.fillStyle = 'rgba(126,134,120,0.4)';
    c.fillRect(x - 6, 22, 12, 84);
    c.fillStyle = 'rgba(16,20,16,0.45)';
    c.fillRect(x + 6, 22, 1.5, 84);
    for (let y = 32; y < 104; y += 14) { rivet(x, y); rivet(x + 512, y); }
  }
  runs(c, r, 14, '100,56,32', 0.3);
  grain(c, 14, 9);
});

/** An old platform, 4 m by 4 m: slabs with tarred joints, patches of newer concrete, cracks, gum and the dirt of many feet. */
export const slab = () => canvas(512, 512, (c) => {
  const r = random(24);
  c.fillStyle = '#8f897c';
  c.fillRect(0, 0, 512, 512);
  // Each slab is a little different; dirt lies along the joints.
  for (const x of [0, 256]) for (const y of [0, 256]) {
    c.fillStyle = `rgba(${r() < 0.5 ? '60,56,50' : '200,196,184'},${(0.03 + 0.07 * r()).toFixed(3)})`;
    c.fillRect(x, y, 256, 256);
    for (const [gx, gy] of [[1, 0], [0, 1]]) {
      const g = c.createLinearGradient(x, y, x + gx * 26, y + gy * 26);
      g.addColorStop(0, 'rgba(40,36,30,0.22)');
      g.addColorStop(1, 'rgba(40,36,30,0)');
      c.fillStyle = g;
      c.fillRect(x, y, gx ? 26 : 256, gy ? 26 : 256);
    }
  }
  blots(c, r, 26, '60,56,50', 0.08, [3, 14]);
  for (let i = 0; i < 4; i++) {
    c.fillStyle = `rgba(${r() < 0.5 ? '176,172,162' : '120,116,108'},0.6)`;
    c.fillRect(r() * 420, r() * 420, 30 + r() * 90, 24 + r() * 70);
  }
  c.strokeStyle = 'rgba(34,32,28,0.55)';
  c.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    let [x, y] = [r() * 512, r() * 512];
    c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 9; k++) { x += (r() - 0.5) * 50; y += (r() - 0.3) * 40; c.lineTo(x, y); }
    c.stroke();
  }
  for (let i = 0; i < 90; i++) {
    c.fillStyle = `rgba(30,28,26,${0.25 + 0.4 * r()})`;
    c.beginPath(); c.arc(r() * 512, r() * 512, 0.8 + r() * 1.8, 0, 7); c.fill();
  }
  // Joints every 2 m, filled with tar.
  c.fillStyle = 'rgba(30,28,24,0.7)';
  for (const p of [0, 256]) { c.fillRect(p, 0, 2.5, 512); c.fillRect(0, p, 512, 2.5); }
  grain(c, 24, 11);
});

/** The underside of the roof, 4 m by 4 m: boards between purlins, dark with ninety years of smoke. */
export const soffit = () => canvas(256, 256, (c) => {
  const r = random(66);
  c.fillStyle = '#8c877b';
  c.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    c.fillStyle = `rgba(${r() < 0.5 ? '30,28,24' : '110,104,90'},${0.1 + 0.18 * r()})`;
    c.fillRect(x, 0, 15, 256);
  }
  for (let i = 0; i < 6; i++) { c.fillStyle = `rgba(24,22,18,${(0.2 * r()).toFixed(2)})`; c.fillRect(r() * 220, r() * 220, 20 + r() * 70, 16 + r() * 40); }
  c.fillStyle = 'rgba(20,20,18,0.75)';
  for (const y of [0, 128]) c.fillRect(0, y, 256, 9);
  c.fillStyle = 'rgba(120,118,104,0.5)';
  for (const y of [9, 137]) c.fillRect(0, y, 256, 2);
  grain(c, 14, 12);
});

/** Tar and gravel of the roof seen from above, 8 m by 8 m: seams, patches and the grey rings left by puddles. */
export const tar = () => canvas(512, 512, (c) => {
  const r = random(90);
  c.fillStyle = '#5d5a55';
  c.fillRect(0, 0, 512, 512);
  blots(c, r, 50, '36,34,32', 0.3, [10, 80]);
  blots(c, r, 30, '138,134,124', 0.2, [10, 60]);
  for (let i = 0; i < 9; i++) {
    c.fillStyle = `rgba(${r() < 0.5 ? '40,40,40' : '110,106,98'},0.5)`;
    c.fillRect(r() * 440, r() * 440, 30 + r() * 80, 20 + r() * 60);
  }
  c.fillStyle = 'rgba(28,28,28,0.5)';
  for (let y = 0; y < 512; y += 64) c.fillRect(0, y, 512, 2);
  for (let i = 0; i < 12; i++) {
    c.strokeStyle = 'rgba(160,156,144,0.35)';
    c.lineWidth = 2;
    c.beginPath(); c.ellipse(r() * 512, r() * 512, 10 + r() * 40, 8 + r() * 24, r() * 3, 0, 7); c.stroke();
  }
  grain(c, 26, 13);
});

/**
 * Wire glass in steel bars, 4 m by 2 m, as seen from below against the sky. The panes are newer than
 * the rest, but not all were changed at once: some are yellowed, a few patched with board.
 */
export const glassBelow = () => canvas(256, 128, (c) => {
  const r = random(52);
  c.fillStyle = '#20241f';
  c.fillRect(0, 0, 256, 128);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) {
    const v = r();
    const pane = v < 0.08 ? [70, 62, 48] : v < 0.3 ? [214, 206, 176] : [226, 232, 232];
    const k = 0.82 + 0.18 * r();
    const g = c.createLinearGradient(0, j * 64, 0, j * 64 + 64);
    g.addColorStop(0, rgb(pane.map((n) => n * k)));
    g.addColorStop(1, rgb(pane.map((n) => n * k * 0.86)));
    c.fillStyle = g;
    c.fillRect(i * 64 + 2.5, j * 64 + 2.5, 59, 59);
    // Dirt gathers along the lower bar.
    c.fillStyle = 'rgba(60,54,40,0.28)';
    c.fillRect(i * 64 + 2.5, j * 64 + 50, 59, 11.5);
  }
  // The wire in the glass.
  c.strokeStyle = 'rgba(70,74,70,0.16)';
  c.lineWidth = 1;
  for (let x = -128; x < 256; x += 8) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 128, 128); c.moveTo(x + 128, 0); c.lineTo(x, 128); c.stroke(); }
});

/** The same glass from above, where it mirrors the sky and shows its dirt. */
export const glassAbove = () => canvas(256, 128, (c) => {
  const r = random(53);
  c.fillStyle = '#3c423c';
  c.fillRect(0, 0, 256, 128);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) {
    const k = 0.8 + 0.2 * r();
    c.fillStyle = rgb([126 * k, 146 * k, 152 * k]);
    c.fillRect(i * 64 + 2.5, j * 64 + 2.5, 59, 59);
  }
  blots(c, r, 14, '70,66,54', 0.3, [6, 30]);
});

/**
 * One bay of the long wall from outside, 8 m wide and 8 m high from the top of the stone foot: buff brick,
 * a long low window in a limestone frame, a round window where two bays meet, and square green tiles below.
 */
export const bayOutside = () => canvas(512, 512, (c) => {
  const r = random(8);
  const px = 64; // per metre
  // The brick is laid in by hand here, smaller than life, as the wall is seen from far off.
  c.fillStyle = '#8d8372';
  c.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 86; row++) {
    for (let x = row % 2 ? -8 : 0; x < 512; x += 16) {
      const v = 0.93 + 0.12 * r();
      const base = r() < 0.08 ? [136, 114, 88] : [164, 143, 110];
      c.fillStyle = rgb(base.map((n) => n * v));
      c.fillRect(x + 0.5, row * 6 + 0.5, 15, 5);
    }
  }
  const box = (x: number, top: number, w: number, h: number, colour: string) => { c.fillStyle = colour; c.fillRect(x * px, top * px, w * px, h * px); };
  // Coping of limestone along the top, and a band below the windows.
  box(0, 0, 8, 0.45, '#b9b4a4');
  box(0, 0.45, 8, 0.06, 'rgba(30,28,24,0.5)');
  box(0, 4.3, 8, 0.22, '#aea896');
  // The long window: a frame of stone around steel sashes, some panes painted over or broken and boarded.
  box(1.2, 2.1, 5.6, 2.2, '#b5b0a0');
  box(1.4, 2.3, 5.2, 1.8, '#2a2f2c');
  for (let i = 0; i < 13; i++) for (let j = 0; j < 4; j++) {
    const v = r();
    c.fillStyle = v < 0.07 ? '#77705e' : v < 0.2 ? '#4d5a58' : `rgb(${50 + 30 * r()},${66 + 30 * r()},${72 + 30 * r()})`;
    c.fillRect((1.44 + i * 0.4) * px, (2.33 + j * 0.44) * px, 0.36 * px, 0.4 * px);
  }
  // The round window between two bays, half on each edge of the picture.
  for (const x of [0, 8]) {
    c.fillStyle = '#b5b0a0';
    c.beginPath(); c.arc(x * px, 3.2 * px, 0.62 * px, 0, 7); c.fill();
    c.fillStyle = '#39443f';
    c.beginPath(); c.arc(x * px, 3.2 * px, 0.45 * px, 0, 7); c.fill();
    c.strokeStyle = '#8f9488';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(x * px - 0.45 * px, 3.2 * px); c.lineTo(x * px + 0.45 * px, 3.2 * px); c.moveTo(x * px, 2.75 * px); c.lineTo(x * px, 3.65 * px); c.stroke();
  }
  // Green terracotta: a square under each end of the window.
  for (const x of [1.5, 3.7, 5.9]) {
    box(x - 0.04, 5.0 - 0.04, 0.68, 0.68, '#a8a391');
    box(x, 5.0, 0.6, 0.6, '#4f7a5c');
    c.strokeStyle = 'rgba(190,214,190,0.5)';
    c.lineWidth = 1.5;
    c.strokeRect((x + 0.1) * px, 5.1 * px, 0.4 * px, 0.4 * px);
    c.beginPath(); c.moveTo((x + 0.1) * px, 5.1 * px); c.lineTo((x + 0.5) * px, 5.5 * px); c.moveTo((x + 0.5) * px, 5.1 * px); c.lineTo((x + 0.1) * px, 5.5 * px); c.stroke();
  }
  // Soot under the coping and the sills, and where gutters have leaked.
  for (const [y, most] of [[0.5, 0.3], [4.5, 0.22]] as const) {
    const g = c.createLinearGradient(0, y * px, 0, (y + 1.6) * px);
    g.addColorStop(0, `rgba(30,26,20,${most})`);
    g.addColorStop(1, 'rgba(30,26,20,0)');
    c.fillStyle = g;
    c.fillRect(0, y * px, 512, 1.6 * px);
  }
  runs(c, r, 12, '30,26,20', 0.2, 30);
  runs(c, r, 5, '226,220,200', 0.14, 280);
  grain(c, 10, 14);
});

/** The same bay from inside, 8 m wide and 6 m high from the platform: brick below, the window bright with the day. */
export function bayInside() {
  const draw = (lit: boolean) => (c: C) => {
    const r = random(9);
    const px = 64;
    if (lit) { c.fillStyle = '#000'; c.fillRect(0, 0, 512, 384); }
    else {
      c.fillStyle = '#857b6a';
      c.fillRect(0, 0, 512, 384);
      for (let row = 0; row < 64; row++) {
        for (let x = row % 2 ? -8 : 0; x < 512; x += 16) {
          const v = 0.9 + 0.14 * r();
          const base = r() < 0.08 ? [128, 108, 84] : [158, 138, 106];
          c.fillStyle = rgb(base.map((n) => n * v));
          c.fillRect(x + 0.5, row * 6 + 0.5, 15, 5);
        }
      }
      // A dado of glazed brick, chipped and dirty.
      c.fillStyle = 'rgba(96,84,60,0.75)';
      c.fillRect(0, 4.6 * px, 512, 1.4 * px);
      c.fillStyle = 'rgba(30,26,20,0.5)';
      c.fillRect(0, 4.6 * px, 512, 3);
      c.fillStyle = '#857f70';
      c.fillRect(1.2 * px, 0.9 * px, 5.6 * px, 2.2 * px);
    }
    const q = random(10);
    for (let i = 0; i < 13; i++) for (let j = 0; j < 4; j++) {
      const v = q();
      const k = 0.86 + 0.14 * q();
      // A few are boarded up or painted over; the rest are bright, some yellowed.
      const pane = v < 0.05 ? (lit ? [26, 24, 20] : [78, 70, 56]) : v < 0.2 ? [196 * k, 190 * k, 160 * k] : [214 * k, 222 * k, 224 * k];
      c.fillStyle = rgb(pane);
      c.fillRect((1.42 + i * 0.4) * px, (1.12 + j * 0.44) * px, 0.385 * px, 0.425 * px);
    }
    // Dirt lies thicker towards the sill.
    const dirt = c.createLinearGradient(0, 1.1 * px, 0, 2.9 * px);
    dirt.addColorStop(0, 'rgba(40,34,24,0)');
    dirt.addColorStop(1, `rgba(40,34,24,${lit ? 0.4 : 0.3})`);
    c.fillStyle = dirt;
    c.fillRect(1.4 * px, 1.1 * px, 5.2 * px, 1.8 * px);
    for (const x of [0, 8]) {
      if (!lit) { c.fillStyle = '#857f70'; c.beginPath(); c.arc(x * px, 2 * px, 0.62 * px, 0, 7); c.fill(); }
      c.fillStyle = lit ? '#c9d2d2' : '#d5dcdc';
      c.beginPath(); c.arc(x * px, 2 * px, 0.45 * px, 0, 7); c.fill();
      c.strokeStyle = lit ? '#000' : '#3a3e38';
      c.lineWidth = 3;
      c.beginPath(); c.moveTo(x * px - 0.45 * px, 2 * px); c.lineTo(x * px + 0.45 * px, 2 * px); c.moveTo(x * px, 1.55 * px); c.lineTo(x * px, 2.45 * px); c.stroke();
    }
    if (lit) return;
    runs(c, r, 16, '24,20,16', 0.26, 20);
    runs(c, r, 10, '24,20,16', 0.2, 200);
    blots(c, r, 5, '220,214,196', 0.1, [6, 22]);
    grain(c, 10, 15);
  };
  return { map: canvas(512, 384, draw(false)), glow: canvas(512, 384, draw(true)) };
}

/** Where each board is on the picture of all the signs, as left, top, width and height in pixels of 1024 by 512 */
export const BOARDS = {
  name: [0, 0, 1024, 150], track: (i: number) => [i * 128, 160, 128, 128], street: [768, 160, 256, 128], path: [0, 300, 640, 100], exit: [640, 300, 384, 100],
} as const;
export const TRACKS = ['A', '1', '2', '3', '4', '5'];

/** Every board of the station on one picture: white letters on black in a thin frame of aluminum, as the railroad's are. */
export const signs = () => canvas(1024, 512, (c) => {
  const plate = ([x, y, w, h]: readonly number[], frame = 5) => {
    c.fillStyle = '#9a9c98';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#0d0f12';
    c.fillRect(x + frame, y + frame, w - 2 * frame, h - 2 * frame);
  };
  const font = (px: number, weight = 700) => { c.font = `${weight} ${px}px "Helvetica Neue", Helvetica, Arial, sans-serif`; };
  c.fillStyle = '#000';
  c.fillRect(0, 0, 1024, 512);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  plate(BOARDS.name, 6);
  c.fillStyle = '#f4f2ea';
  font(98);
  c.fillText('Newark Penn Station', 512, 79, 980);
  TRACKS.forEach((name, i) => {
    const [x, y] = BOARDS.track(i);
    plate(BOARDS.track(i));
    c.fillStyle = '#f4f2ea';
    font(22, 600);
    c.fillText('TRACK', x + 64, y + 26);
    font(84);
    c.fillText(name, x + 64, y + 80);
  });
  // The old plates: thin light capitals on a dark ground.
  plate(BOARDS.street, 7);
  c.fillStyle = '#e4dcc4';
  font(30, 500);
  c.fillText('TO STATION', BOARDS.street[0] + 128, BOARDS.street[1] + 44);
  c.fillText('AND STREET', BOARDS.street[0] + 128, BOARDS.street[1] + 86);
  plate(BOARDS.path);
  c.fillStyle = '#f4f2ea';
  font(44, 600);
  c.fillText('Trains to World Trade Center', 320, 351, 600);
  plate(BOARDS.exit);
  c.fillStyle = '#f4f2ea';
  c.fillText('Exit to Street', 832, 351, 350);
});

/** A soft round pool of light, for the floor under a lamp. */
export const pool = () => canvas(64, 64, (c) => {
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.35, '#8a8a8a');
  g.addColorStop(1, '#000');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
});

const STONE = [178, 173, 160];
/** A wall of limestone blocks on a canvas, with the stains of its age. */
function ashlar(c: C, r: () => number, w: number, h: number, course: number, block: number) {
  for (let y = 0, row = 0; y < h; y += course, row++) {
    for (let x = row % 2 ? -block / 2 : 0; x < w; x += block) {
      const v = 0.94 + 0.1 * r();
      c.fillStyle = rgb(STONE.map((n) => n * v));
      c.fillRect(x + 0.5, y + 0.5, block - 1, course - 1);
    }
  }
}
/** A tall window of the station house: three strips of glass between aluminum bars, with a row of flower panels partway up. */
function tall(c: C, r: () => number, x: number, y: number, w: number, h: number) {
  c.fillStyle = '#8f8a7c';
  c.fillRect(x - 3, y - 3, w + 6, h + 6);
  c.fillStyle = '#b4b8b6';
  c.fillRect(x, y, w, h);
  const strip = (w - 8) / 3;
  for (let i = 0; i < 3; i++) for (let j = 0; j * 14 < h - 4; j++) {
    const lit = r();
    // Behind the glass the waiting room is lit: the globes show as a warm blur.
    c.fillStyle = rgb(lit < 0.12 ? [150, 130, 86] : [44 + 26 * r(), 56 + 26 * r(), 62 + 26 * r()]);
    c.fillRect(x + 2 + i * (strip + 2), y + 2 + j * 14, strip, Math.min(12, h - 4 - j * 14));
  }
  // The flower panels.
  for (let i = 0; i < 3; i++) {
    c.fillStyle = '#c4c8c6';
    c.fillRect(x + 2 + i * (strip + 2), y + h * 0.36, strip, 12);
    c.fillStyle = '#7d8280';
    c.beginPath(); c.arc(x + 2 + i * (strip + 2) + strip / 2, y + h * 0.36 + 6, 4, 0, 7); c.fill();
  }
}

/**
 * One bay of the station house, 5 m wide and 20 m high from below the street to the top of the wall:
 * a foot of pink granite, grey limestone, and a window more than 9 m tall.
 */
export const facade = () => canvas(128, 512, (c) => {
  const r = random(1935);
  ashlar(c, r, 128, 512, 16, 40);
  tall(c, r, 26, 98, 76, 282);
  c.fillStyle = '#a3847d';
  c.fillRect(0, 448, 128, 64);
  c.fillStyle = 'rgba(40,30,28,0.4)';
  c.fillRect(0, 448, 128, 2);
  // A cornice, and the frieze below it.
  c.fillStyle = 'rgba(255,250,235,0.16)';
  c.fillRect(0, 0, 128, 10);
  c.fillStyle = 'rgba(30,28,24,0.45)';
  c.fillRect(0, 10, 128, 2);
  c.fillRect(0, 62, 128, 1.5);
  runs(c, r, 16, '46,44,38', 0.26, 12);
  runs(c, r, 6, '46,44,38', 0.3, 352);
  grain(c, 10, 31);
});

/** The words over the middle of the front, cut into the stone: 28 m by 1.2 m. */
export const frieze = () => canvas(1024, 64, (c) => {
  const r = random(7);
  ashlar(c, r, 1024, 64, 64, 60);
  c.font = '500 34px Georgia, "Times New Roman", serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // Cut letters: a shadow above, a light edge below.
  for (const [dy, colour] of [[1.5, 'rgba(250,246,232,0.6)'], [0, 'rgba(58,54,46,0.9)']] as const) {
    c.fillStyle = colour;
    c.fillText('P E N N S Y L V A N I A     R A I L R O A D', 512, 32 + dy, 960);
  }
  runs(c, r, 20, '46,44,38', 0.22);
  grain(c, 10, 32);
});

/**
 * One of the two great arches, with the wall around it: 15 m wide and 22 m high from below the street to the top of its gable.
 * Smooth pink granite runs from the street round the arch without a break. The south one has the clock, the north one a sun
 * with a slanting band for the zodiac.
 */
export const arch = (kind: 'clock' | 'sun') => canvas(512, 768, (c) => {
  const r = random(kind === 'clock' ? 12 : 13);
  const px = 512 / 15;
  const street = 768 - 1.3 * px;
  ashlar(c, r, 512, 768, 20, 52);
  // The low gable.
  c.fillStyle = '#6f93b4';
  c.fillStyle = 'rgba(0,0,0,0)';
  const [cx, spring, radius] = [256, street - 7.6 * px, 4.5 * px];
  // The granite band and the opening.
  const shape = (grow: number) => {
    c.beginPath();
    c.moveTo(cx - radius - grow, street + 4);
    c.lineTo(cx - radius - grow, spring);
    c.arc(cx, spring, radius + grow, Math.PI, 0);
    c.lineTo(cx + radius + grow, street + 4);
    c.closePath();
  };
  shape(1.25 * px);
  c.fillStyle = '#ab8c85';
  c.fill();
  c.save();
  shape(1.25 * px);
  c.clip();
  for (let i = 0; i < 900; i++) {
    c.fillStyle = r() < 0.5 ? 'rgba(80,62,60,0.3)' : 'rgba(224,200,194,0.3)';
    c.fillRect(r() * 512, r() * 768, 2, 2);
  }
  c.restore();
  c.strokeStyle = 'rgba(50,40,38,0.5)';
  c.lineWidth = 1.5;
  shape(1.25 * px); c.stroke();
  shape(0); c.fillStyle = '#20262a'; c.fill();
  // Inside it: a screen of glass in aluminum bars, lit from the room behind, over doors and a flat awning.
  c.save();
  shape(-2);
  c.clip();
  for (let x = cx - radius; x < cx + radius; x += 13) for (let y = spring - radius; y < street; y += 17) {
    const lit = r();
    c.fillStyle = rgb(lit < 0.2 ? [160, 138, 92] : [52 + 30 * r(), 64 + 30 * r(), 70 + 30 * r()]);
    c.fillRect(x + 1, y + 1, 11, 15);
  }
  c.fillStyle = '#b9bdbb';
  for (let x = cx - radius; x < cx + radius; x += 52) c.fillRect(x - 1.5, spring - radius, 3, 400);
  c.fillRect(cx - radius, street - 3.9 * px, 2 * radius, 0.55 * px);
  c.fillStyle = '#15181a';
  c.fillRect(cx - radius + 6, street - 3.3 * px, 2 * radius - 12, 3.3 * px + 4);
  c.fillStyle = '#8a7250';
  for (let i = 0; i < 6; i++) c.fillRect(cx - radius + 14 + i * ((2 * radius - 28) / 6) + 3, street - 2.6 * px, (2 * radius - 28) / 6 - 6, 2.6 * px);
  c.restore();
  // A row of Greek key over the arch, and the round field in the gable.
  const key = spring - radius - 2.3 * px;
  c.strokeStyle = 'rgba(60,56,48,0.7)';
  c.lineWidth = 1.5;
  for (let x = 40; x < 472; x += 16) { c.strokeRect(x, key, 10, 10); c.beginPath(); c.moveTo(x + 5, key + 10); c.lineTo(x + 5, key + 4); c.stroke(); }
  // Flowers and ribbon in the corners.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      c.fillStyle = 'rgba(120,114,100,0.8)';
      c.beginPath(); c.arc(cx + side * (radius + 1.9 * px - i * 12), spring - radius + 6 + i * 16, 7 - i, 0, 7); c.fill();
      c.fillStyle = 'rgba(214,208,192,0.9)';
      c.beginPath(); c.arc(cx + side * (radius + 1.9 * px - i * 12) - 1, spring - radius + 5 + i * 16, 4 - i * 0.6, 0, 7); c.fill();
    }
  }
  const [dx, dy, dr] = [cx, key - 1.75 * px, 1.35 * px];
  c.fillStyle = '#8d887a';
  c.beginPath(); c.arc(dx, dy, dr + 5, 0, 7); c.fill();
  c.fillStyle = kind === 'clock' ? '#d9d4c2' : '#c9c2ac';
  c.beginPath(); c.arc(dx, dy, dr, 0, 7); c.fill();
  if (kind === 'clock') {
    // Dots for the hours, and a plain raised panel at 12, 3, 6 and 9.
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      c.fillStyle = '#3a3a36';
      c.beginPath();
      if (i % 3) c.arc(dx + Math.sin(a) * dr * 0.82, dy - Math.cos(a) * dr * 0.82, 2.4, 0, 7);
      else c.rect(dx + Math.sin(a) * dr * 0.8 - 4, dy - Math.cos(a) * dr * 0.8 - 4, 8, 8);
      c.fill();
    }
  } else {
    // The sun, and the band of the zodiac slanting across it.
    c.fillStyle = '#b08c3c';
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      c.beginPath();
      c.moveTo(dx + Math.cos(a - 0.1) * dr * 0.42, dy + Math.sin(a - 0.1) * dr * 0.42);
      c.lineTo(dx + Math.cos(a) * dr * (i % 2 ? 0.7 : 0.9), dy + Math.sin(a) * dr * (i % 2 ? 0.7 : 0.9));
      c.lineTo(dx + Math.cos(a + 0.1) * dr * 0.42, dy + Math.sin(a + 0.1) * dr * 0.42);
      c.fill();
    }
    c.beginPath(); c.arc(dx, dy, dr * 0.44, 0, 7); c.fill();
    c.save();
    c.translate(dx, dy);
    c.rotate(-0.41);
    c.fillStyle = 'rgba(96,92,80,0.85)';
    c.fillRect(-dr * 1.02, -6, dr * 2.04, 12);
    c.fillStyle = '#e2dcc6';
    for (let i = 0; i < 12; i++) c.fillRect(-dr + 5 + i * ((2 * dr - 10) / 12), -3.5, (2 * dr - 10) / 12 - 3, 7);
    c.restore();
  }
  // The foot of the wall beside the arch, in the same granite.
  c.fillStyle = '#a3847d';
  c.fillRect(0, street - 1.2 * px, cx - radius - 1.25 * px, 6 * px);
  c.fillRect(cx + radius + 1.25 * px, street - 1.2 * px, 200, 6 * px);
  runs(c, r, 26, '46,44,38', 0.24, 4);
  runs(c, r, 10, '46,44,38', 0.26, 300);
  grain(c, 10, 33);
});

/**
 * A street arch of the hall, 24 m wide and 12 m high from below the street to the top of the wall: a flat curved arch edged in
 * green terracotta, the name in metal letters, and at each side two banded columns of pink granite, each with an eagle.
 */
export const portal = () => canvas(1024, 512, (c) => {
  const r = random(1937);
  const px = 1024 / 24;
  const street = 512 - 2.4 * px;
  ashlar(c, r, 1024, 512, 14, 44);
  const curve = (grow: number, rise: number) => {
    c.beginPath();
    c.moveTo(3.6 * px - grow, street + 3);
    c.lineTo(3.6 * px - grow, street - 2.9 * px - grow * 0.4);
    c.quadraticCurveTo(512, street - (2.9 + 2 * rise) * px - grow * 2, 20.4 * px + grow, street - 2.9 * px - grow * 0.4);
    c.lineTo(20.4 * px + grow, street + 3);
    c.closePath();
  };
  curve(0.75 * px, 0.75); c.fillStyle = '#4f7a5c'; c.fill();
  // The tiles of the green band.
  c.save(); curve(0.75 * px, 0.75); c.clip();
  c.strokeStyle = 'rgba(20,40,28,0.45)'; c.lineWidth = 1;
  for (let x = 0; x < 1024; x += 14) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 512); c.stroke(); }
  runs(c, r, 30, '20,30,22', 0.3, 200);
  c.restore();
  curve(0, 0.75);
  const dark = c.createLinearGradient(0, street - 5 * px, 0, street);
  dark.addColorStop(0, '#0c0d0f'); dark.addColorStop(1, '#23221f');
  c.fillStyle = dark; c.fill();
  // Under it: the columns that carry the tracks, and a few lamps far in.
  c.save(); curve(-2, 0.75); c.clip();
  for (const x of [7.4, 12, 16.6]) { c.fillStyle = '#34322e'; c.fillRect(x * px - 9, street - 5 * px, 18, 5 * px); }
  for (let i = 0; i < 9; i++) { c.fillStyle = `rgba(255,214,150,${0.25 + 0.5 * r()})`; c.beginPath(); c.arc((4.6 + i * 1.85) * px, street - (3.1 + 0.5 * r()) * px, 2.2, 0, 7); c.fill(); }
  c.fillStyle = '#3a3936'; c.fillRect(0, street - 6, 1024, 12);
  c.restore();
  // The name.
  c.font = '500 30px "Helvetica Neue", Helvetica, Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const [d, colour] of [[2, 'rgba(30,28,24,0.55)'], [0, '#6f6a58']] as const) {
    c.fillStyle = colour;
    c.fillText('N E W A R K     P E N N     S T A T I O N', 512 + d, street - 6.75 * px + d, 14 * px);
  }
  for (const side of [-1, 1]) {
    for (const k of [0, 1]) {
      // A banded column, and the eagle on it: stiff, wings folded, looking to the street.
      const x = 512 + side * (10.6 + k * 1.25) * px;
      c.fillStyle = '#ab8c85';
      c.fillRect(x - 15, street - 5.6 * px, 30, 5.6 * px + 4);
      c.fillStyle = 'rgba(60,44,42,0.5)';
      for (let y = street - 5.6 * px; y < street; y += 22) c.fillRect(x - 15, y, 30, 2.5);
      c.fillStyle = '#b59891';
      c.fillRect(x - 19, street - 5.8 * px, 38, 9);
      c.fillStyle = '#a0837c';
      c.beginPath();
      c.moveTo(x - 12, street - 5.8 * px); c.lineTo(x - 13, street - 6.9 * px); c.lineTo(x - 5, street - 7.5 * px);
      c.lineTo(x - side * 9, street - 7.65 * px); c.lineTo(x - side * 4, street - 7.3 * px); c.lineTo(x + 6, street - 7.45 * px);
      c.lineTo(x + 13, street - 6.9 * px); c.lineTo(x + 12, street - 5.8 * px);
      c.fill();
      c.strokeStyle = 'rgba(50,38,36,0.6)'; c.lineWidth = 1.2;
      for (const w of [-7, 0, 7]) { c.beginPath(); c.moveTo(x + w, street - 6.9 * px); c.lineTo(x + w * 0.8, street - 5.9 * px); c.stroke(); }
    }
    // Over the footway: a round window, and a small gable with a lion's head.
    const x = 512 + side * 11.2 * px;
    c.fillStyle = '#8d887a'; c.beginPath(); c.arc(x, street - 8.4 * px, 0.62 * px, 0, 7); c.fill();
    c.fillStyle = '#39443f'; c.beginPath(); c.arc(x, street - 8.4 * px, 0.45 * px, 0, 7); c.fill();
    c.fillStyle = '#c2bdac';
    c.beginPath(); c.moveTo(x - 1.5 * px, 0.75 * px); c.lineTo(x, 0.1 * px); c.lineTo(x + 1.5 * px, 0.75 * px); c.fill();
    c.fillStyle = '#8a8474'; c.beginPath(); c.arc(x, 0.5 * px, 6, 0, 7); c.fill();
  }
  c.fillStyle = '#a3847d';
  c.fillRect(0, street - 0.9 * px, 3.6 * px - 0.75 * px, 4 * px);
  c.fillRect(20.4 * px + 0.75 * px, street - 0.9 * px, 4 * px, 4 * px);
  c.fillStyle = 'rgba(255,250,235,0.18)'; c.fillRect(0, 0, 1024, 0.4 * px);
  runs(c, r, 40, '46,44,38', 0.22, 8);
  grain(c, 10, 34);
});
