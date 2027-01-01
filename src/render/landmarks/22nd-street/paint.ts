import { canvas, random } from '../../textures';

/** The surfaces of the station, drawn when a train first comes near. Small pictures that repeat, none of them clean. */

type C = CanvasRenderingContext2D;
type Range = [number, number];

/** Soft blots for damp, soot and wear, drawn again across each edge so that the picture repeats without a seam. `tall` is how high one is for its width. A picture drawn squeezed gives the size it draws in. */
function blots(c: C, r: () => number, count: number, colour: string, most: number, [small, large]: Range, tall = 0.6, [w, h]: Range = [c.canvas.width, c.canvas.height]) {
  for (let i = 0; i < count; i++) {
    const [x, y, a, b] = [r() * w, r() * h, small + r() * large, (small + r() * large) * tall];
    const strong = most * (0.3 + 0.7 * r());
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
      if (x + dx + a < 0 || x + dx - a > w || y + dy + b < 0 || y + dy - b > h) continue;
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(${colour},${strong.toFixed(3)})`); g.addColorStop(0.6, `rgba(${colour},${(strong * 0.6).toFixed(3)})`); g.addColorStop(1, `rgba(${colour},0)`);
      c.save(); c.translate(x + dx, y + dy); c.scale(a, b); c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore();
    }
  }
}

/** Fine grain, so that nothing looks like plastic. */
function grain(c: C, r: () => number, amount: number) {
  const { width: w, height: h } = c.canvas;
  const image = c.getImageData(0, 0, w, h);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (r() - 0.5) * amount;
    for (let k = 0; k < 3; k++) image.data[i + k] += n;
  }
  c.putImageData(image, 0, 0);
}

/** The same for a large picture, where reading it back would take too long for one step: small specks. */
function specks(c: C, r: () => number, count: number) {
  const { width: w, height: h } = c.canvas;
  for (let i = 0; i < count; i++) {
    c.fillStyle = i % 2 ? `rgba(28,26,24,${(0.08 + 0.2 * r()).toFixed(2)})` : `rgba(236,233,224,${(0.05 + 0.13 * r()).toFixed(2)})`;
    c.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}

/** The marks of the boards that the concrete was poured between: bands a little lighter or darker, and a fine line at each joint */
function planks(c: C, r: () => number, [x, y, w, h]: [number, number, number, number], wide: number, across: boolean, strong = 1) {
  for (let t = 0; t < (across ? h : w); t += wide) {
    const n = (r() - 0.5) * 0.1 * strong;
    c.fillStyle = n > 0 ? `rgba(255,252,240,${n})` : `rgba(30,26,20,${-n})`;
    if (across) c.fillRect(x, y + t, w, wide); else c.fillRect(x + t, y, wide, h);
    c.fillStyle = `rgba(40,34,26,${(0.1 + 0.14 * r()) * strong})`;
    if (across) c.fillRect(x, y + t, w, 1); else c.fillRect(x + t, y, 1, h);
  }
}

/** Runs of water and soot down from above */
function runs(c: C, r: () => number, [x, y, w, h]: [number, number, number, number], count: number, colour: string, most: number) {
  for (let i = 0; i < count; i++) {
    const [at, wide, long] = [x + r() * w, 2 + r() * 12, h * (0.15 + r() * 0.75)];
    const g = c.createLinearGradient(0, y, 0, y + long);
    g.addColorStop(0, `rgba(${colour},${(most * r()).toFixed(3)})`); g.addColorStop(1, `rgba(${colour},0)`);
    c.fillStyle = g; c.fillRect(at, y, wide, long);
  }
}

/**
 * The underside of the freeway, one bay long (28.66 m, from left to right) and 14.3 m across: boards along the line,
 * a joint above each row of columns, brown and black stains beside the joint, and small square hatches.
 */
export const ceiling = () => canvas(512, 512, (c) => {
  // Along the line half as fine, where the boards run: nobody can tell.
  c.scale(0.5, 1);
  const r = random(280);
  c.fillStyle = '#93918b'; c.fillRect(0, 0, 1024, 512);
  planks(c, r, [0, 0, 1024, 512], 10.67, true, 0.6);
  // Poured in lengths, each of another tone.
  for (const [x, w, tone] of [[0, 170, 0.1], [170, 342, 0.02], [512, 170, 0.07], [682, 342, 0]]) { c.fillStyle = `rgba(44,36,26,${tone})`; c.fillRect(x, 0, w, 512); c.fillStyle = 'rgba(30,25,18,0.3)'; c.fillRect(x, 0, 2, 512); }
  blots(c, r, 16, '58,44,28', 0.34, [30, 130], 0.3, [1024, 512]);
  blots(c, r, 9, '30,27,24', 0.34, [20, 90], 0.35, [1024, 512]);
  blots(c, r, 10, '196,188,168', 0.2, [14, 70], 0.3, [1024, 512]);
  // The joint, with what water has left on both sides of it.
  for (let i = 0; i < 46; i++) {
    const [y, h, l] = [r() * 512, 4 + r() * 22, 20 + r() * 110];
    for (const side of [0, 1]) {
      const g = c.createLinearGradient(side ? 1024 : 0, 0, side ? 1024 - l : l, 0);
      const tone = i % 3 ? '40,30,20' : '206,200,184';
      g.addColorStop(0, `rgba(${tone},${(0.15 + 0.3 * r()).toFixed(2)})`); g.addColorStop(1, `rgba(${tone},0)`);
      c.fillStyle = g; c.fillRect(side ? 1024 - l : 0, y, l, h);
    }
  }
  c.fillStyle = '#211d18'; c.fillRect(0, 0, 4, 512); c.fillRect(1020, 0, 4, 512);
  for (const [x, y] of [[210, 96], [820, 96], [210, 352], [820, 352]]) {
    c.fillStyle = 'rgba(30,26,20,0.5)'; c.fillRect(x - 2, y - 2, 34, 34);
    c.fillStyle = '#5d574c'; c.fillRect(x, y, 28, 28);
    c.fillStyle = '#39342c'; c.fillRect(x + 3, y + 3, 24, 24);
  }
});

/**
 * Two columns unrolled, side by side, each 8 m around and 16 m high. Left: the lowest 3 m painted dark grey by many
 * hands, one patch over the other. Right: bare, with the square marks of repairs.
 */
export const column = () => canvas(1024, 512, (c) => {
  // Upwards half as fine, where the boards run: nobody can tell.
  c.scale(1, 0.5);
  const r = random(1989);
  for (const x of [0, 512]) {
    c.save(); c.beginPath(); c.rect(x, 0, 512, 1024); c.clip();
    c.fillStyle = x ? '#a39d90' : '#b3aea2'; c.fillRect(x, 0, 512, 1024);
    planks(c, r, [x, 0, 512, 1024], 12.8, false, 0.9);
    // Rings where one pour ended.
    for (const y of [214, 470, 726]) { c.fillStyle = 'rgba(50,44,34,0.3)'; c.fillRect(x, y, 512, 2); c.fillStyle = 'rgba(240,236,224,0.16)'; c.fillRect(x, y + 2, 512, 2); }
    runs(c, r, [x, 0, 512, 900], 26, '52,42,30', 0.42);
    runs(c, r, [x, 0, 512, 700], 9, '220,216,204', 0.3);
    c.restore();
  }
  blots(c, r, 20, '70,62,48', 0.16, [20, 90], 1.3, [1024, 1024]);
  c.save(); c.beginPath(); c.rect(0, 800, 512, 224); c.clip();
  c.fillStyle = '#6f7270'; c.fillRect(0, 836, 512, 188);
  for (let i = 0; i < 34; i++) {
    const [w, h] = [40 + r() * 130, 16 + r() * 66];
    const v = Math.round(100 + r() * 30);
    c.fillStyle = `rgba(${v},${v + 3},${v},${(0.5 + 0.4 * r()).toFixed(2)})`;
    c.fillRect(r() * 512 - 30, 828 + r() * 170, w, h);
  }
  runs(c, r, [0, 836, 512, 150], 14, '40,38,34', 0.28);
  // Splashes and grit at the foot
  const g = c.createLinearGradient(0, 984, 0, 1024); g.addColorStop(0, 'rgba(52,46,36,0)'); g.addColorStop(1, 'rgba(52,46,36,0.55)');
  c.fillStyle = g; c.fillRect(0, 984, 512, 40);
  c.restore();
  // Repairs, a lighter square each, with a dark rim.
  for (let i = 0; i < 12; i++) {
    const [x, y, s] = [530 + r() * 420, 60 + r() * 860, 22 + r() * 46];
    c.fillStyle = 'rgba(60,54,44,0.45)'; c.fillRect(x - 1, y - 1, s + 2, s * 0.9 + 2);
    const v = Math.round(150 + r() * 40); c.fillStyle = `rgb(${v},${v - 3},${v - 10})`; c.fillRect(x, y, s, s * 0.9);
  }
});

/** Concrete with the marks of boards, 4 m by 4 m: the wall, the bridge, the edges of the freeway. Grey, and the boards only faint, or it looks like wood. */
export const board = () => canvas(512, 512, (c) => {
  const r = random(23);
  c.fillStyle = '#a3a19a'; c.fillRect(0, 0, 512, 512);
  planks(c, r, [0, 0, 512, 512], 21.33, true, 0.45);
  // The lifts it was poured in, and the holes of the ties.
  for (const y of [170, 426]) { c.fillStyle = 'rgba(48,45,40,0.3)'; c.fillRect(0, y, 512, 2); c.fillStyle = 'rgba(236,234,226,0.18)'; c.fillRect(0, y + 2, 512, 2); }
  for (const x of [64, 192, 320, 448]) for (const y of [90, 300]) { c.fillStyle = 'rgba(44,42,38,0.5)'; c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill(); }
  blots(c, r, 22, '66,60,50', 0.24, [20, 90], 0.9);
  blots(c, r, 12, '214,212,204', 0.24, [14, 70], 0.7);
  runs(c, r, [0, 0, 512, 400], 8, '50,44,36', 0.14);
  for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(38,36,32,${(0.2 + 0.4 * r()).toFixed(2)})`; c.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2); }
  specks(c, r, 1100);
});

/** Asphalt of the platforms, 8 m by 8 m, laid and patched at different times, with cracks that were filled with tar. */
export const asphalt = () => canvas(512, 512, (c) => {
  const r = random(8);
  c.fillStyle = '#77756f'; c.fillRect(0, 0, 512, 512);
  blots(c, r, 22, '52,50,48', 0.28, [20, 90]);
  blots(c, r, 14, '150,144,130', 0.25, [20, 80]);
  for (const [x, y, w, h, tone] of [[60, 40, 150, 92, '#5c5b58'], [330, 250, 120, 190, '#63625e'], [190, 330, 90, 60, '#55544f'], [400, 60, 70, 70, '#8a877e']] as const) {
    c.fillStyle = tone; c.fillRect(x, y, w, h); c.strokeStyle = 'rgba(28,27,25,0.6)'; c.lineWidth = 2; c.strokeRect(x, y, w, h);
  }
  c.strokeStyle = 'rgba(30,29,27,0.7)';
  for (let i = 0; i < 7; i++) {
    let [x, y, way] = [r() * 512, r() * 512, r() * 6.3];
    c.lineWidth = 1 + r() * 2;
    c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 20; k++) { way += (r() - 0.5) * 1.1; x += Math.cos(way) * 9; y += Math.sin(way) * 9; c.lineTo(x, y); }
    c.stroke();
  }
  for (let i = 0; i < 60; i++) { c.fillStyle = 'rgba(34,32,30,0.45)'; c.beginPath(); c.arc(r() * 512, r() * 512, 1 + r() * 2.4, 0, 7); c.fill(); }
  specks(c, r, 1700);
});

/** The edge of a platform, 4 m along and 3 m in, with the edge at the top: concrete, a yellow line, and a white one worn away. */
export const strip = () => canvas(256, 256, (c) => {
  const r = random(18);
  c.fillStyle = '#a5a196'; c.fillRect(0, 0, 256, 256);
  c.fillStyle = '#74726c'; c.fillRect(0, 162, 256, 94);
  c.fillStyle = '#8a8679'; c.fillRect(0, 0, 256, 7);
  c.fillStyle = 'rgba(50,46,40,0.55)'; c.fillRect(0, 153, 256, 2); c.fillRect(0, 0, 1.5, 153); c.fillRect(128, 0, 1.5, 153);
  c.fillStyle = '#cf9f22'; c.fillRect(0, 138, 256, 13);
  c.fillStyle = 'rgba(214,211,200,0.75)'; c.fillRect(0, 200, 256, 9);
  for (let i = 0; i < 46; i++) { c.fillStyle = 'rgba(116,113,106,0.9)'; c.fillRect(r() * 256, 198 + r() * 10, 3 + r() * 14, 2 + r() * 4); }
  for (let i = 0; i < 26; i++) { c.fillStyle = 'rgba(150,140,112,0.7)'; c.fillRect(r() * 256, 137 + r() * 13, 2 + r() * 9, 1 + r() * 3); }
  blots(c, r, 18, '60,54,44', 0.28, [6, 34]);
  blots(c, r, 8, '205,200,186', 0.25, [6, 26]);
  specks(c, r, 500);
});

/** Gravel and dry earth, 3 m by 3 m */
export const gravel = () => canvas(256, 256, (c) => {
  const r = random(31);
  c.fillStyle = '#7d776b'; c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = Math.round(84 + r() * 96);
    c.fillStyle = `rgb(${v},${Math.round(v * 0.96)},${Math.round(v * 0.88)})`;
    c.fillRect(r() * 256, r() * 256, 1 + r() * 4, 1 + r() * 3);
  }
  blots(c, r, 12, '70,76,48', 0.3, [14, 46]);
});

/** Rough blocks, 4 m by 2 m, in a pale brown: the face of the tunnel. Every block has its own tone and a broken edge. */
export const stone = () => canvas(256, 128, (c) => {
  const r = random(77);
  c.fillStyle = '#6a5f4e'; c.fillRect(0, 0, 256, 128);
  for (let row = 0; row < 4; row++) for (let k = -1; k < 5; k++) {
    const [x, y, v] = [k * 64 + (row % 2) * 32, row * 32, 0.84 + r() * 0.3];
    c.fillStyle = `rgb(${Math.round(160 * v)},${Math.round(146 * v)},${Math.round(122 * v)})`;
    c.fillRect(x + 1.5, y + 1.5, 61, 29);
    c.fillStyle = 'rgba(255,246,224,0.14)'; c.fillRect(x + 2, y + 2, 60, 3);
    c.fillStyle = 'rgba(40,32,22,0.25)'; c.fillRect(x + 2, y + 27, 60, 3);
  }
  blots(c, r, 14, '52,44,34', 0.26, [8, 40], 1.2);
  grain(c, r, 26);
});

/** Plants of the slope on a clear ground, four side by side: tall fennel, grass, ivy and broom */
export const plants = () => canvas(512, 128, (c) => {
  const r = random(44);
  const green = (v: number, warm: number) => `rgb(${Math.round(v * warm)},${Math.round(v)},${Math.round(v * 0.46)})`;
  c.lineCap = 'round';
  // Fennel: stems that fan out, with feathery leaves and flat yellow heads.
  for (let i = 0; i < 17; i++) {
    const [x, lean, tall] = [64 + (r() - 0.5) * 34, (r() - 0.5) * 56, 60 + r() * 60];
    c.strokeStyle = green(96 + r() * 50, 0.82); c.lineWidth = 1.8;
    c.beginPath(); c.moveTo(x, 128); c.quadraticCurveTo(x, 128 - tall * 0.5, x + lean, 128 - tall); c.stroke();
    for (let k = 0; k < 14; k++) { const t = r(); c.strokeStyle = green(90 + r() * 70, 0.74); c.lineWidth = 1.4; const [px, py] = [x + lean * t * t, 128 - tall * t]; c.beginPath(); c.moveTo(px, py); c.lineTo(px + (r() - 0.5) * 22, py - r() * 12); c.stroke(); }
    if (i % 3 === 0) { c.fillStyle = '#a9a548'; c.fillRect(x + lean - 6, 127 - tall, 12, 2.5); }
  }
  for (let i = 0; i < 120; i++) {
    const [x, lean, tall] = [134 + r() * 116, (r() - 0.5) * 26, 20 + r() * 58];
    c.strokeStyle = green(104 + r() * 70, 0.78 + r() * 0.2); c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(x, 128); c.quadraticCurveTo(x, 128 - tall * 0.6, Math.min(Math.max(x + lean, 130), 254), 128 - tall); c.stroke();
  }
  for (const [x0, wide, tall, warm] of [[258, 124, 52, 0.76], [386, 124, 96, 0.84]] as const) for (let i = 0; i < 330; i++) {
    const a = r() * Math.PI;
    const d = Math.sqrt(r());
    c.fillStyle = green(56 + r() * 70, warm);
    c.beginPath(); c.ellipse(x0 + wide / 2 + Math.cos(a) * d * (wide / 2 - 5), 128 - Math.sin(a) * d * tall * (0.8 + 0.2 * Math.sin(a * 7)), 2.2 + r() * 3, 1.6 + r() * 1.6, r() * 3, 0, 7); c.fill();
  }
});
