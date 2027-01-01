import { canvas, random } from '../../textures';

/** One picture for every board, plate, painting and painted word of the station, all of our own design. */

type C = CanvasRenderingContext2D;
type Box = readonly [x: number, y: number, w: number, h: number];
const SIZE = 1024;
const SANS = 'Helvetica, Arial, sans-serif';

/** Where each is drawn, in pixels from the top left */
export const SHEET = {
  /** The name, white on dark blue for the boards and black on white for the plates */
  name: [0, 0, 512, 104], plate: [512, 0, 384, 96], old: [0, 104, 512, 112],
  /** Amber lights, two boards */
  led: [512, 104, 512, 224],
  mural: [0, 224, 512, 224],
  six: [896, 0, 96, 96],
  help: [0, 448, 160, 160], danger: [160, 448, 96, 128], notice: [256, 448, 96, 128], card: [352, 448, 96, 160], info: [448, 448, 192, 240], stand: [640, 336, 384, 56],
  white: [992, 0, 32, 32],
  /** Painted by night, on a clear ground */
  tags: [0, 704, 1024, 320],
} as const satisfies Record<string, Box>;
export type Piece = keyof typeof SHEET;

/** The corners of a piece on the picture: `part` is one of `of` equal pieces side by side, in `rows` rows */
export function uv(piece: Piece, { part = 0, of = 1, rows = 1 } = {}): [number, number, number, number] {
  const [x, y, w, h] = SHEET[piece];
  const [col, row] = [part % of, Math.floor(part / of)];
  // A little inside, so that no neighbour shows from afar.
  return [(x + (w * col) / of + 1) / SIZE, 1 - (y + (h * (row + 1)) / rows - 1) / SIZE, (x + (w * (col + 1)) / of - 1) / SIZE, 1 - (y + (h * row) / rows + 1) / SIZE];
}

function text(c: C, s: string, x: number, y: number, font: string, colour: string, most?: number) {
  c.font = font; c.fillStyle = colour; c.textAlign = 'center'; c.textBaseline = 'middle';
  // Not with a width that is no number: nothing is drawn then.
  if (most === undefined) c.fillText(s, x, y);
  else c.fillText(s, x, y, most);
}

/** Amber letters made of dots */
function lights(c: C, w: number, h: number, rows: [string, string][]) {
  c.fillStyle = '#0b0c0d'; c.fillRect(0, 0, w, h);
  c.textBaseline = 'middle';
  c.fillStyle = '#ffa51e';
  c.font = `700 ${Math.round(h * 0.36)}px "Courier New", monospace`;
  rows.forEach(([left, right], i) => {
    const y = h * (0.28 + i * 0.45);
    c.textAlign = 'left'; c.fillText(left, 16, y, w * 0.76);
    c.textAlign = 'right'; c.fillText(right, w - 16, y);
  });
  c.fillStyle = 'rgba(11,12,13,0.5)';
  for (let x = 0; x < w; x += 4) c.fillRect(x, 0, 1, h);
  for (let y = 0; y < h; y += 4) c.fillRect(0, y, w, 1);
}

/** Something written by night: fat letters that lean on each other, or a name in one quick line. The words mean nothing. */
function tag(c: C, r: () => number, w: number, h: number, word: string, fill: string, line: string) {
  c.lineJoin = c.lineCap = 'round';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  if (!fill) {
    c.strokeStyle = line; c.lineWidth = h * 0.05;
    c.beginPath();
    let [x, y] = [w * 0.1, h * 0.62];
    c.moveTo(x, y);
    for (let i = 0; i < 7; i++) {
      const [nx, ny] = [x + w * (0.07 + r() * 0.07), h * (0.3 + r() * 0.42)];
      c.bezierCurveTo(x + w * 0.02, y - h * (0.5 - r() * 0.7), nx + w * 0.06, ny + h * (r() - 0.5) * 0.9, nx, ny);
      [x, y] = [nx, ny];
    }
    c.stroke();
    c.beginPath(); c.moveTo(w * 0.12, h * 0.84); c.quadraticCurveTo(w * 0.5, h * 0.7, w * 0.88, h * 0.8); c.stroke();
    return;
  }
  const wide = (w * 0.8) / word.length;
  const draw = (stroke: string | null, thick: number) => [...word].forEach((letter, i) => {
    const turn = Math.sin(i * 2.3 + word.length) * 0.2;
    c.save(); c.translate(w * 0.1 + wide * (i + 0.5), h * (0.52 + 0.05 * Math.sin(i * 1.9))); c.rotate(turn); c.transform(1, 0, -0.14, 1, 0, 0); c.scale((wide * 1.38) / (h * 0.62), 1);
    c.font = `900 ${Math.round(h * 0.8)}px "Arial Black", Arial, sans-serif`;
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = thick; c.strokeText(letter, 0, 0); } else { c.fillStyle = fill; c.fillText(letter, 0, 0); }
    c.restore();
  });
  draw(line, h * 0.17); draw(fill, h * 0.07); draw(null, 0);
  // Inner lines, a shine, and paint that ran down.
  c.globalCompositeOperation = 'source-atop';
  const g = c.createLinearGradient(0, h * 0.2, 0, h * 0.9); g.addColorStop(0, 'rgba(255,255,255,0.3)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.3)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 5; i++) { c.fillStyle = line; c.fillRect(w * (0.15 + r() * 0.7), h * 0.82, 2, h * 0.16 * r()); }
}

const DRAW: Record<Piece, (c: C, w: number, h: number) => void> = {
  name(c, w, h) {
    c.fillStyle = '#20364a'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#e9e7df'; c.fillRect(0, h - 12, w, 5);
    text(c, '22nd Street', w / 2, h * 0.47, `700 ${Math.round(h * 0.62)}px ${SANS}`, '#f1efe8', w * 0.88);
    c.fillStyle = 'rgba(150,140,120,0.18)'; c.fillRect(20, 0, 4, h); c.fillRect(w - 26, 0, 4, h);
  },
  plate(c, w, h) {
    c.fillStyle = '#eceae2'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#1a1b1d'; c.lineWidth = 3; c.strokeRect(6, 6, w - 12, h - 12);
    text(c, '22nd Street', w / 2, h * 0.53, `700 ${Math.round(h * 0.58)}px ${SANS}`, '#17181a', w * 0.86);
    c.fillStyle = 'rgba(96,80,54,0.2)'; c.fillRect(w * 0.06, 8, 4, h - 16); c.fillRect(w * 0.93, 8, 4, h - 16);
  },
  /** Enamel, more than a hundred years old */
  old(c, w, h) {
    const r = random(1907);
    c.fillStyle = '#24405c'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#dcd6c4'; c.lineWidth = 4; c.strokeRect(9, 9, w - 18, h - 18);
    text(c, '23RD STREET', w / 2, h * 0.53, `700 ${Math.round(h * 0.5)}px Georgia, "Times New Roman", serif`, '#e2dccb', w * 0.84);
    for (let i = 0; i < 26; i++) {
      const edge = i % 2 ? [r() * w, r() > 0.5 ? r() * 12 : h - r() * 12] : [r() > 0.5 ? r() * 16 : w - r() * 16, r() * h];
      const s = 2 + r() * 9;
      c.fillStyle = '#5b3420'; c.beginPath(); c.ellipse(edge[0], edge[1], s, s * 0.7, r() * 3, 0, 7); c.fill();
      c.fillStyle = 'rgba(110,62,34,0.3)'; c.fillRect(edge[0] - 1, edge[1], 3, r() * 40);
    }
  },
  led(c, w, h) {
    lights(c, w, h / 2, [['SAN FRANCISCO', '4 MIN'], ['LOCAL', '26 MIN']]);
    c.save(); c.translate(0, h / 2); lights(c, w, h / 2, [['SAN JOSE', '11 MIN'], ['STAY BEHIND THE LINE', '']]); c.restore();
  },
  /** Cut paper in red, white and black: hills, a sun, leaves and a small train that hides among them */
  mural(c, w, h) {
    c.fillStyle = '#e8e2d2'; c.fillRect(0, 0, w, h);
    const shape = (colour: string, ...p: number[]) => { c.fillStyle = colour; c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(p[i] * w, p[i + 1] * h); c.closePath(); c.fill(); };
    const [red, black, white] = ['#b02a22', '#1c1b1c', '#efeadd'];
    c.fillStyle = red; c.beginPath(); c.arc(w * 0.71, h * 0.34, h * 0.25, 0, 7); c.fill();
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; shape(red, 0.71 + Math.cos(a - 0.12) * 0.128, 0.34 + Math.sin(a - 0.12) * 0.29, 0.71 + Math.cos(a) * 0.19, 0.34 + Math.sin(a) * 0.43, 0.71 + Math.cos(a + 0.12) * 0.128, 0.34 + Math.sin(a + 0.12) * 0.29); }
    shape(black, 0, 0.72, 0.1, 0.34, 0.17, 0.52, 0.28, 0.16, 0.42, 0.66, 0.5, 0.5, 0.66, 0.84, 0.66, 1, 0, 1);
    shape(red, 0.4, 1, 0.58, 0.58, 0.7, 0.8, 0.84, 0.5, 1, 0.82, 1, 1);
    for (let i = 0; i < 9; i++) shape(white, 0.03 + i * 0.045, 0.96 - (i % 2) * 0.1, 0.05 + i * 0.045, 0.72 - (i % 3) * 0.06, 0.065 + i * 0.045, 0.96 - (i % 2) * 0.1);
    for (const [x, y, s, col] of [[0.86, 0.2, 1, black], [0.93, 0.34, 0.8, black], [0.5, 0.18, 0.8, red], [0.44, 0.3, 0.6, black]] as const) {
      for (const way of [-1, 1]) shape(col, x, y, x + 0.03 * s * way, y - 0.09 * s, x + 0.055 * s * way, y - 0.02 * s, x + 0.03 * s * way, y + 0.05 * s);
    }
    shape(black, 0.56, 0.86, 0.66, 0.86, 0.68, 0.93, 0.56, 0.93); shape(black, 0.695, 0.86, 0.79, 0.86, 0.79, 0.93, 0.695, 0.93);
    for (let i = 0; i < 8; i++) shape(white, 0.57 + i * 0.026, 0.88, 0.585 + i * 0.026, 0.88, 0.585 + i * 0.026, 0.9, 0.57 + i * 0.026, 0.9);
    // The sun of some summers, and rain from above.
    const r = random(6);
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(120,108,88,${(0.14 * r()).toFixed(3)})`; c.fillRect(r() * w, 0, 1 + r() * 5, h * r()); }
    for (let i = 0; i < 24; i++) { c.fillStyle = 'rgba(168,160,144,0.8)'; c.fillRect(r() * w, r() * h, 1 + r() * 5, 1 + r() * 3); }
  },
  six(c, w, h) { c.fillStyle = '#ecebe5'; c.fillRect(0, 0, w, h); c.strokeStyle = '#18191b'; c.lineWidth = 4; c.strokeRect(5, 5, w - 10, h - 10); text(c, '6', w / 2, h * 0.55, `700 72px ${SANS}`, '#18191b'); },
  help(c, w, h) {
    c.fillStyle = '#2a5ca2'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#e6e9ec'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16);
    c.lineWidth = 8; c.lineCap = 'round';
    c.beginPath(); c.arc(72, 104, 28, 0.3, 5.1); c.stroke();
    c.beginPath(); c.moveTo(66, 48); c.lineTo(70, 88); c.lineTo(100, 88); c.lineTo(114, 124); c.stroke();
    c.fillStyle = '#e6e9ec'; c.beginPath(); c.arc(64, 32, 10, 0, 7); c.fill();
    c.fillStyle = 'rgba(120,118,110,0.35)'; for (let i = 0; i < 40; i++) c.fillRect((i * 47) % w, (i * 31) % h, 14, 2);
  },
  danger(c, w, h) {
    c.fillStyle = '#efede6'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#b92a22'; c.fillRect(6, 6, w - 12, 34);
    text(c, 'DANGER', w / 2, 24, `700 20px ${SANS}`, '#f4f1ea');
    ['DO NOT', 'CROSS', 'TRACKS'].forEach((s, i) => text(c, s, w / 2, 60 + i * 24, `700 19px ${SANS}`, '#1a1b1d', w - 12));
  },
  notice(c, w, h) {
    c.fillStyle = '#efede6'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#b92a22'; c.lineWidth = 9; c.beginPath(); c.arc(w / 2, 48, 32, 0, 7); c.moveTo(w / 2 - 22, 26); c.lineTo(w / 2 + 22, 70); c.stroke();
    text(c, 'USE THE', w / 2, 98, `700 15px ${SANS}`, '#1a1b1d'); text(c, 'STREET', w / 2, 115, `700 15px ${SANS}`, '#1a1b1d');
  },
  card(c, w, h) {
    c.fillStyle = '#26343f'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#9fd0c4'; c.fillRect(14, 16, w - 28, 42);
    text(c, 'TAP', w / 2, 38, `700 20px ${SANS}`, '#16323a');
    c.fillStyle = '#d9dcd9'; c.beginPath(); c.arc(w / 2, 104, 27, 0, 7); c.fill();
    c.strokeStyle = '#26343f'; c.lineWidth = 5; for (const a of [9, 17]) { c.beginPath(); c.arc(w / 2 - 8, 104, a, -0.9, 0.9); c.stroke(); }
  },
  info(c, w, h) {
    c.fillStyle = '#1d1f21'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#dedbd0'; c.fillRect(12, 34, w - 24, h - 46);
    text(c, 'Trains and streets', w / 2, 19, `700 17px ${SANS}`, '#e6e3d8', w - 24);
    c.strokeStyle = '#b02a22'; c.lineWidth = 5; c.beginPath(); c.moveTo(30, 60); c.lineTo(66, 96); c.lineTo(62, 150); c.lineTo(88, 210); c.stroke();
    c.fillStyle = '#1d1f21'; for (const [x, y] of [[30, 60], [66, 96], [62, 150], [88, 210]]) { c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); }
    c.fillStyle = 'rgba(40,42,44,0.55)'; for (let i = 0; i < 15; i++) c.fillRect(106, 52 + i * 11, 40 + ((i * 29) % 34), 3);
  },
  stand(c, w, h) {
    text(c, 'WAIT BEHIND THE LINE', w / 2, h / 2, `700 32px ${SANS}`, '#c9a63a', w - 12);
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 70; i++) { c.fillStyle = 'rgba(0,0,0,0.8)'; c.fillRect((i * 83) % w, (i * 29) % h, 3 + (i % 4) * 4, 2); }
    c.globalCompositeOperation = 'source-over';
  },
  white(c, w, h) { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); },
  tags(c, w, h) {
    const r = random(415);
    const [tw, th] = [w / 4, h / 2];
    ([['ZEKO', '#b9bdc2', '#1b1c20'], ['NUVA', '#3f6f96', '#15171b'], ['', '', '#1b1c20'], ['OMBR', '#b8707f', '#2c1218'], ['', '', '#74251f'], ['KIPU', '#6f9254', '#17211a'], ['SOLB', '#d6d0bf', '#22242a'], ['', '', '#c9cdcd']] as const).forEach(([word, fill, line], i) => {
      c.save(); c.translate((i % 4) * tw, Math.floor(i / 4) * th); c.beginPath(); c.rect(2, 2, tw - 4, th - 4); c.clip();
      tag(c, r, tw, th, word, fill, line); c.restore();
    });
  },
};

export const sheet = () => canvas(SIZE, SIZE, (c) => {
  for (const piece of Object.keys(SHEET) as Piece[]) {
    const [x, y, w, h] = SHEET[piece];
    c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, w, h); c.clip();
    DRAW[piece](c, w, h);
    c.restore();
  }
});
