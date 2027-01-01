import { canvas, random } from '../../textures';

/** One picture for every board, plate, window and painted word of the station, all of our own design. */

type C = CanvasRenderingContext2D;
type Box = readonly [x: number, y: number, w: number, h: number];
const [WIDE, HIGH] = [1024, 512];
const SANS = 'Helvetica, Arial, sans-serif';

/** Where each is drawn, in pixels from the top left */
export const SHEET = {
  name: [0, 0, 384, 72], led: [384, 0, 320, 144], subway: [704, 0, 192, 64], smoke: [896, 0, 64, 64], white: [992, 0, 32, 32],
  words: [0, 76, 384, 64], crate: [704, 64, 128, 80], caution: [832, 64, 96, 80], map: [928, 64, 96, 128],
  /** Tracks 2 to 9, as read by who looks south, and by who looks north */
  tracks: [0, 144, 512, 80], northward: [320, 432, 512, 80], marquee: [512, 148, 400, 32],
  arch: [0, 272, 96, 240], window: [96, 272, 96, 128], door: [192, 272, 128, 128], glazing: [320, 272, 160, 160], frieze: [480, 272, 256, 64], card: [736, 272, 64, 96], tickets: [800, 272, 96, 160],
} as const satisfies Record<string, Box>;
export type Piece = keyof typeof SHEET;

/** The corners of a piece on the picture: `part` is one of `of` equal pieces side by side, in `rows` rows */
export function uv(piece: Piece, { part = 0, of = 1, rows = 1 } = {}): [number, number, number, number] {
  const [x, y, w, h] = SHEET[piece];
  const [col, row] = [part % of, Math.floor(part / of)];
  return [(x + (w * col) / of + 1) / WIDE, 1 - (y + (h * (row + 1)) / rows - 1) / HIGH, (x + (w * (col + 1)) / of - 1) / WIDE, 1 - (y + (h * row) / rows + 1) / HIGH];
}

function text(c: C, s: string, x: number, y: number, size: number, colour: string, most?: number, face = SANS) {
  c.font = `700 ${size}px ${face}`; c.fillStyle = colour; c.textAlign = 'center'; c.textBaseline = 'middle';
  // Not with a width that is no number: nothing is drawn then.
  if (most === undefined) c.fillText(s, x, y); else c.fillText(s, x, y, most);
}
const plate = (c: C, w: number, h: number, ground: string, line: string, thick = 3) => {
  c.fillStyle = ground; c.fillRect(0, 0, w, h);
  c.strokeStyle = line; c.lineWidth = thick; c.strokeRect(thick + 1, thick + 1, w - 2 * thick - 2, h - 2 * thick - 2);
};
const dirt = (c: C, w: number, h: number, seed: number, count = 14) => { const r = random(seed); for (let i = 0; i < count; i++) { c.fillStyle = `rgba(70,58,42,${(0.2 * r()).toFixed(2)})`; c.fillRect(r() * w, 0, 1 + r() * 3, h * r()); } };

/** Panes between bars of steel, each reflecting a little more or less of the sky */
function panes(c: C, x: number, y: number, w: number, h: number, cols: number, rows: number, bar: string, seed: number, thick = 2) {
  const r = random(seed);
  for (let i = 0; i < cols; i++) for (let k = 0; k < rows; k++) {
    const n = r();
    c.fillStyle = `rgb(${[38, 50, 56].map((v) => Math.round(v + n * 34 + (1 - k / rows) * 16)).join()})`;
    c.fillRect(x + (w * i) / cols, y + (h * k) / rows, w / cols + 1, h / rows + 1);
  }
  c.fillStyle = bar;
  for (let i = 0; i <= cols; i++) c.fillRect(x + (w * i) / cols - thick / 2, y, thick, h);
  for (let k = 0; k <= rows; k++) c.fillRect(x, y + (h * k) / rows - thick / 2, w, thick);
}

/** Plates of tracks 2 to 9, with an arrow to the side where the track lies: even ones lie to the right of their platform for who looks north, and to the left for who looks south */
const plates = (north: boolean) => (c: C, w: number, h: number) => {
  const one = w / 8;
  for (let i = 0; i < 8; i++) {
    const s = (i % 2 === 0) === north ? 1 : -1;
    c.save(); c.translate(i * one, 0); plate(c, one, h, '#dedbd0', '#6b2320', 2);
    text(c, 'TRACK', one / 2, 15, 15, '#6b2320'); text(c, String(i + 2), one / 2 - 6 * s, 43, 36, '#6b2320');
    c.translate(one / 2 + s * 18, 66); c.fillStyle = '#6b2320'; c.beginPath(); c.moveTo(s * 9, 7); c.lineTo(s * 9, -5); c.lineTo(-s * 3, 7); c.fill();
    c.fillRect(-s * 5 - 4, -3, 9, 4); c.restore();
  }
  dirt(c, w, h, 12, 30);
};

const DRAW: Record<Piece, (c: C, w: number, h: number) => void> = {
  name(c, w, h) {
    plate(c, w, h, '#1b1d20', '#3b3e42', 2);
    text(c, 'San Jose Diridon', w / 2, h * 0.53, 43, '#eceae3', w * 0.9);
    dirt(c, w, h, 4);
  },
  led(c, w, h) {
    ([['SAN FRANCISCO', '6 MIN'], ['LOCAL', '36 MIN'], ['TAMIEN', '14 MIN'], ['PLEASE WAIT BEHIND THE LINE', '']] as const).forEach(([left, right], i) => {
      const y = (h / 4) * i;
      if (i % 2 === 0) { c.fillStyle = '#0b0c0d'; c.fillRect(0, y, w, h / 2); }
      c.font = '700 24px "Courier New", monospace'; c.fillStyle = '#ffa01c'; c.textBaseline = 'middle';
      c.textAlign = 'left'; c.fillText(left, 10, y + h / 8, right ? w * 0.68 : w - 20);
      c.textAlign = 'right'; c.fillText(right, w - 10, y + h / 8);
    });
    c.fillStyle = 'rgba(11,12,13,0.5)';
    for (let x = 0; x < w; x += 3) c.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += 3) c.fillRect(0, y, w, 1);
  },
  subway(c, w, h) {
    plate(c, w, h, '#e4e2d9', '#6b2320');
    text(c, 'USE SUBWAY', w * 0.42, h * 0.33, 19, '#6b2320'); text(c, 'TO STATION', w * 0.42, h * 0.68, 19, '#6b2320');
    c.fillStyle = '#6b2320'; c.beginPath(); for (const [x, y] of [[0.84, 0.82], [0.76, 0.52], [0.81, 0.52], [0.81, 0.2], [0.87, 0.2], [0.87, 0.52], [0.92, 0.52]]) c.lineTo(x * w, y * h); c.fill();
    dirt(c, w, h, 9);
  },
  smoke(c, w, h) {
    plate(c, w, h, '#e6e4dc', '#b9382b', 2);
    c.fillStyle = '#2a2a2b'; c.fillRect(14, 29, 32, 6); c.fillStyle = '#b9382b'; c.fillRect(47, 29, 4, 6);
    c.strokeStyle = '#b9382b'; c.lineWidth = 5; c.beginPath(); c.arc(w / 2, h / 2, 23, 0, 7); c.moveTo(16, 16); c.lineTo(48, 48); c.stroke();
  },
  white(c, w, h) { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); },
  words(c, w, h) {
    text(c, 'CAUTION MOVING TRAINS', w / 2, h * 0.28, 27, '#c99a3c', w - 8); text(c, 'WAIT BEHIND YELLOW LINE', w / 2, h * 0.74, 27, '#c99a3c', w - 8);
    const r = random(77);
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000';
    for (let i = 0; i < 170; i++) c.fillRect(r() * w, r() * h, 2 + r() * 9, 1 + r() * 2.5);
    c.globalCompositeOperation = 'source-over';
  },
  crate(c, w, h) {
    c.fillStyle = '#a88658'; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(58,38,18,0.6)'; for (const y of [26, 53]) c.fillRect(0, y, w, 2);
    c.fillStyle = '#e6dcbd'; c.fillRect(20, 7, w - 40, h - 14);
    c.fillStyle = '#d79a35'; c.beginPath(); c.arc(w / 2, 46, 20, Math.PI, 0); c.fill();
    c.fillStyle = '#4b6b3a'; c.fillRect(21, 45, w - 42, 9);
    c.fillStyle = '#4a2a52'; for (const x of [50, 62, 74]) { c.beginPath(); c.ellipse(x, 46, 7, 9, 0.3, 0, 7); c.fill(); }
    text(c, "HEART'S DELIGHT", w / 2, 16, 11, '#5a2320', w - 48, 'Georgia, serif'); text(c, 'PRUNES · 1935', w / 2, 64, 11, '#5a2320', w - 48, 'Georgia, serif');
  },
  caution(c, w, h) {
    plate(c, w, h, '#e6e4dc', '#1c1d1f'); text(c, 'CAUTION', w / 2, 20, 16, '#1c1d1f');
    text(c, 'FAST MOVING', w / 2, 42, 12, '#1c1d1f', w - 14); text(c, 'TRAINS', w / 2, 60, 12, '#1c1d1f');
  },
  map(c, w, h) {
    c.fillStyle = '#d8d6cc'; c.fillRect(0, 0, w, h); c.fillStyle = '#7d2b24'; c.fillRect(0, 0, w, 17);
    text(c, 'TRAINS TODAY', w / 2, 9, 10, '#efece2');
    c.fillStyle = 'rgba(40,42,46,0.6)'; for (let i = 0; i < 16; i++) { c.fillRect(8, 26 + i * 6, 26, 2); for (let k = 0; k < 4; k++) c.fillRect(42 + k * 12, 26 + i * 6, 8, 2); }
  },
  tracks: plates(false), northward: plates(true),
  marquee(c, w, h) { c.fillStyle = '#c9a78f'; c.fillRect(0, 0, w, h); text(c, 'S A N   J O S E   S T A T I O N', w / 2, h * 0.54, 19, '#5d3f2e', w - 30, 'Georgia, serif'); },
  arch(c, w, h) {
    const r = w / 2;
    const outline = (k: number) => { c.beginPath(); c.moveTo(k, h); c.lineTo(k, r); c.arc(r, r, r - k, Math.PI, 0); c.lineTo(w - k, h); c.closePath(); };
    outline(0); c.fillStyle = '#c7a68d'; c.fill();
    c.save(); outline(8); c.clip(); panes(c, 8, 8, w - 16, h - 8, 4, 12, '#2b454d', 21, 2); c.fillStyle = '#2f4d56';
    for (const x of [w / 2 - 2.5]) c.fillRect(x, 8, 5, h); for (const y of [r + 2, h * 0.62]) c.fillRect(8, y, w - 16, 7);
    c.restore();
  },
  window(c, w, h) { c.fillStyle = '#d5d0c2'; c.fillRect(0, 0, w, h); panes(c, 9, 9, w - 18, h - 20, 4, 4, '#c9c6ba', 31, 3); c.fillStyle = '#b79a84'; c.fillRect(0, h - 9, w, 9); },
  door(c, w, h) {
    c.fillStyle = '#c7b9a4'; c.fillRect(0, 0, w, h);
    for (const x of [7, w / 2 + 1]) {
      c.fillStyle = '#6a4a34'; c.fillRect(x, 8, w / 2 - 8, h - 8);
      panes(c, x + 7, 16, w / 2 - 22, 34, 3, 2, '#5a3e2c', 8 + x, 2);
      c.strokeStyle = 'rgba(40,24,14,0.7)'; c.lineWidth = 2; c.strokeRect(x + 7, 58, w / 2 - 22, 60); c.beginPath(); c.moveTo(x + 7, 118); c.lineTo(x + w / 2 - 15, 58); c.stroke();
    }
    dirt(c, w, h, 15);
  },
  glazing(c, w, h) { c.fillStyle = '#54453b'; c.fillRect(0, 0, w, h); panes(c, 6, 8, w - 12, 36, 4, 1, '#6a4a3c', 5, 4); panes(c, 6, 50, w - 12, h - 76, 4, 2, '#6a4a3c', 6, 4); c.fillStyle = '#7d4a3a'; c.fillRect(0, h - 24, w, 24); dirt(c, w, h, 3); },
  frieze(c, w, h) {
    c.fillStyle = '#c69d86'; c.fillRect(0, 0, w, h);
    c.lineJoin = 'miter';
    for (const [y, col, t] of [[25, '#6e4636', 7], [22, '#ded2c2', 5], [45, '#6e4636', 7], [42, '#ded2c2', 5]] as const) { c.strokeStyle = col; c.lineWidth = t; c.beginPath(); for (let i = -1; i <= 17; i++) c.lineTo(i * 16, y + (i % 2 ? -7 : 7)); c.stroke(); }
    c.fillStyle = '#e0cdbc'; c.fillRect(0, 0, w, 5); c.fillStyle = 'rgba(70,40,28,0.5)'; c.fillRect(0, 5, w, 2);
  },
  card(c, w, h) {
    c.fillStyle = '#2b3a46'; c.fillRect(0, 0, w, h); c.fillStyle = '#9cc8bf'; c.fillRect(9, 10, w - 18, 26); text(c, 'TAP', w / 2, 24, 14, '#16323a');
    c.fillStyle = '#d6d9d5'; c.beginPath(); c.arc(w / 2, 64, 17, 0, 7); c.fill(); c.strokeStyle = '#2b3a46'; c.lineWidth = 3; for (const a of [5, 10]) { c.beginPath(); c.arc(w / 2 - 5, 64, a, -0.9, 0.9); c.stroke(); }
  },
  tickets(c, w, h) {
    c.fillStyle = '#5b666d'; c.fillRect(0, 0, w, h); c.fillStyle = '#7d2b24'; c.fillRect(0, 0, w, 20); text(c, 'TICKETS', w / 2, 11, 14, '#eee');
    c.fillStyle = '#9fc4cf'; c.fillRect(14, 30, 52, 40); c.fillStyle = '#23282b'; c.fillRect(14, 82, 30, 24); c.fillRect(52, 82, 26, 10); c.fillRect(18, 118, 58, 16);
  },
};

export const sheet = () => canvas(WIDE, HIGH, (c) => {
  for (const piece of Object.keys(SHEET) as Piece[]) {
    const [x, y, w, h] = SHEET[piece];
    c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, w, h); c.clip();
    DRAW[piece](c, w, h);
    c.restore();
  }
});
