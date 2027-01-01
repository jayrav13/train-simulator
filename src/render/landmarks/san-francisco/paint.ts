import { canvas, random } from '../../textures';

/** The surfaces of the station, drawn when a train first comes near. Small pictures that repeat, none of them clean. */

type C = CanvasRenderingContext2D;

/** Soft blots for damp, oil and wear, drawn again across each edge so that the picture repeats without a seam. */
function blots(c: C, r: () => number, count: number, colour: string, most: number, [small, large]: [number, number]) {
  const { width: w, height: h } = c.canvas;
  for (let i = 0; i < count; i++) {
    const [x, y, a, b, turn] = [r() * w, r() * h, small + r() * large, small + r() * large * 0.6, r() * 3];
    c.fillStyle = `rgba(${colour},${(most * r()).toFixed(3)})`;
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { c.beginPath(); c.ellipse(x + dx, y + dy, a, b, turn, 0, 7); c.fill(); }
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

/** Concrete of a platform, 6 m by 6 m: poured in fields of 3 m, cracked, with gum and oil. */
export const paving = () => canvas(256, 256, (c) => {
  const r = random(1975);
  c.fillStyle = '#a7a59c';
  c.fillRect(0, 0, 256, 256);
  for (const [x, y, tone] of [[0, 0, 6], [128, 0, -5], [0, 128, -8], [128, 128, 3]]) {
    c.fillStyle = tone > 0 ? `rgba(255,255,250,${tone / 100})` : `rgba(40,38,30,${-tone / 100})`;
    c.fillRect(x, y, 128, 128);
  }
  blots(c, r, 26, '60,56,48', 0.16, [5, 26]);
  blots(c, r, 14, '235,232,222', 0.14, [4, 18]);
  blots(c, r, 40, '35,32,30', 0.5, [0.6, 1.4]);
  c.strokeStyle = 'rgba(52,50,46,0.55)';
  c.lineWidth = 1;
  for (const at of [0.5, 128.5]) { c.beginPath(); c.moveTo(at, 0); c.lineTo(at, 256); c.moveTo(0, at); c.lineTo(256, at); c.stroke(); }
  // Cracks wander off across a field.
  c.strokeStyle = 'rgba(48,46,42,0.5)';
  c.lineWidth = 0.7;
  for (let i = 0; i < 5; i++) {
    let [x, y, way] = [r() * 256, r() * 256, r() * 6.3];
    c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 14; k++) { way += (r() - 0.5) * 1.1; x += Math.cos(way) * 7; y += Math.sin(way) * 7; c.lineTo(x, y); }
    c.stroke();
  }
  grain(c, r, 16);
});

/**
 * The edge of a platform, 1.2 m along and 0.95 m in from the edge, which is at the top: a worn kerb, yellow
 * tiles with domes, a little concrete, and the painted yellow line.
 */
export const strip = () => canvas(128, 128, (c) => {
  const r = random(64);
  c.fillStyle = '#a19f96';
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = '#8f8c82'; c.fillRect(0, 0, 128, 5);
  c.fillStyle = '#d9a91f'; c.fillRect(0, 5, 128, 82);
  c.fillStyle = 'rgba(120,84,10,0.55)';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 12; x++) { c.beginPath(); c.arc(5.3 + x * 10.67, 10.5 + y * 10, 2.6, 0, 7); c.fill(); }
  c.fillStyle = 'rgba(255,236,150,0.5)';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 12; x++) { c.beginPath(); c.arc(4.6 + x * 10.67, 9.8 + y * 10, 1.5, 0, 7); c.fill(); }
  c.strokeStyle = 'rgba(90,64,10,0.6)'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(0.5, 5); c.lineTo(0.5, 87); c.moveTo(64.5, 5); c.lineTo(64.5, 87); c.stroke();
  c.fillStyle = '#cfa32a'; c.fillRect(0, 106, 128, 15);
  blots(c, r, 18, '70,62,48', 0.3, [2, 9]);
  blots(c, r, 10, '165,160,150', 0.5, [1, 5]);
  grain(c, r, 14);
});

/** Ribbed sheet, 1.2 m wide: the roofs in grey, their undersides in cream, and the beige walls of the old station and the tower. */
export const ribs = () => canvas(128, 128, (c) => {
  const r = random(7);
  for (let x = 0; x < 128; x++) {
    const wave = Math.cos((x / 16) * Math.PI * 2);
    const v = Math.round(206 + wave * 30 + (wave < -0.8 ? -26 : 0));
    c.fillStyle = `rgb(${v},${v},${v})`;
    c.fillRect(x, 0, 1, 128);
  }
  blots(c, r, 12, '120,96,70', 0.14, [3, 14]);
  c.fillStyle = 'rgba(60,52,44,0.16)'; c.fillRect(0, 126, 128, 2);
  grain(c, r, 10);
});

/**
 * The wall of glass towards the platforms, two bays of 5.94 m by 4 m side by side: one of glass only and one with
 * red double doors. Yellow frames; behind the glass the hall is dim, with its columns, machines and lamps.
 */
export const glass = () => canvas(1024, 256, (c) => {
  const r = random(700);
  for (const [x0, doors] of [[0, false], [512, true]] as const) {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#5f7b86'); g.addColorStop(0.45, '#34454c'); g.addColorStop(1, '#232b2e');
    c.fillStyle = g; c.fillRect(x0, 0, 512, 256);
    // What stands in the hall: a concrete column, boards, machines with red heads, hanging lamps.
    c.fillStyle = 'rgba(150,146,134,0.5)'; c.fillRect(x0 + 300, 40, 34, 216);
    c.fillStyle = 'rgba(16,18,22,0.75)'; c.fillRect(x0 + 90, 70, 60, 70);
    for (const m of [170, 214]) {
      c.fillStyle = 'rgba(170,172,170,0.6)'; c.fillRect(x0 + m, 150, 34, 106);
      c.fillStyle = 'rgba(190,52,44,0.8)'; c.fillRect(x0 + m, 142, 34, 10);
    }
    for (const l of [60, 250, 430]) {
      const glow = c.createRadialGradient(x0 + l, 52, 1, x0 + l, 52, 30);
      glow.addColorStop(0, 'rgba(255,246,214,0.95)'); glow.addColorStop(1, 'rgba(255,246,214,0)');
      c.fillStyle = glow; c.fillRect(x0 + l - 30, 22, 60, 60);
    }
    // The sky in the glass, and streaks of dust.
    const sky = c.createLinearGradient(x0, 0, x0 + 512, 256);
    sky.addColorStop(0, 'rgba(190,214,228,0.34)'); sky.addColorStop(0.5, 'rgba(190,214,228,0.05)'); sky.addColorStop(1, 'rgba(190,214,228,0.22)');
    c.fillStyle = sky; c.fillRect(x0, 0, 512, 256);
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(214,210,196,${(0.1 * r()).toFixed(3)})`; c.fillRect(x0 + r() * 512, r() * 200, 1 + r() * 2, 20 + r() * 70); }
    // Yellow frames: four panes across, three up, and a deep sill.
    c.fillStyle = '#d8ae2f';
    for (let k = 0; k <= 4; k++) c.fillRect(x0 + Math.min(k * 128, 504) - (k ? 4 : 0), 0, 8, 256);
    for (const y of [0, 84, 168]) c.fillRect(x0, y, 512, 7);
    c.fillStyle = '#b89224'; c.fillRect(x0, 232, 512, 24);
    c.fillStyle = 'rgba(70,56,20,0.35)'; c.fillRect(x0, 252, 512, 4);
    if (doors) {
      // Two pairs of red doors with glass, and a dark mat of rubber inside.
      c.fillStyle = '#d8ae2f'; c.fillRect(x0 + 124, 84, 264, 172);
      for (const d of [132, 194, 260, 322]) {
        c.fillStyle = '#b3332b'; c.fillRect(x0 + d, 92, 58, 164);
        const pane = c.createLinearGradient(0, 100, 0, 236);
        pane.addColorStop(0, '#6d8792'); pane.addColorStop(1, '#2a3336');
        c.fillStyle = pane; c.fillRect(x0 + d + 8, 100, 42, 64); c.fillRect(x0 + d + 8, 172, 42, 62);
        c.fillStyle = '#d9d5cb'; c.fillRect(x0 + d + (d === 132 || d === 260 ? 48 : 4), 166, 6, 3);
      }
      c.fillStyle = 'rgba(40,10,8,0.3)'; c.fillRect(x0 + 124, 250, 264, 6);
    }
  }
  // No grain here: reading back so large a picture is a step of its own, too long.
});

/** The flats across 4th Street, one bay of 4 m and one storey of 3.2 m: pale wall, a wide window with a dark frame. */
export const flats = () => canvas(128, 128, (c) => {
  const r = random(260);
  c.fillStyle = '#e4e2da'; c.fillRect(0, 0, 128, 128);
  c.fillStyle = 'rgba(120,116,104,0.35)'; c.fillRect(0, 0, 128, 3);
  c.fillStyle = '#30353b'; c.fillRect(16, 26, 96, 74);
  const g = c.createLinearGradient(0, 28, 0, 98);
  g.addColorStop(0, '#7c919c'); g.addColorStop(1, '#3d4a52');
  c.fillStyle = g;
  for (const x of [19, 50, 81]) c.fillRect(x, 29, 28, 68);
  c.fillStyle = 'rgba(240,236,224,0.5)'; c.fillRect(19, 29, 28, 26);
  c.fillStyle = 'rgba(90,84,70,0.25)'; c.fillRect(16, 100, 96, 3);
  blots(c, r, 6, '110,104,90', 0.1, [4, 16]);
  grain(c, r, 8);
});
