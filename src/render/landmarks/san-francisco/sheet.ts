import { canvas } from '../../textures';

/** One picture for every board, plate and painted sign of the station. */

type C = CanvasRenderingContext2D;
type Box = readonly [x: number, y: number, w: number, h: number];
const SIZE = 1024;
const SANS = 'Helvetica, Arial, sans-serif';

/** Where each is drawn, in pixels from the top left */
export const SHEET = {
  /** The name, black on white with a thin line around, as on the columns */
  name: [0, 0, 640, 128],
  /** Twelve plates, "Track 1" to "Track 12", eight in a row */
  tracks: [0, 128, 1024, 256],
  /** Boards with amber lights, three of them */
  led: [0, 384, 512, 288],
  /** The blue box painted on the floor where help with boarding is given */
  assist: [512, 384, 512, 256],
  help: [0, 672, 128, 192], danger: [128, 672, 128, 160], plate: [256, 672, 48, 192], pigeon: [320, 672, 96, 96],
  white: [432, 672, 32, 32], carts: [480, 672, 64, 64],
  /** Over the doors to 4th Street */
  station: [0, 880, 1024, 96],
} as const satisfies Record<string, Box>;
export type Piece = keyof typeof SHEET;

/** The corners of a piece on the picture: `part` is one of `of` equal pieces side by side, in `rows` rows. `flip` turns it left to right. */
export function uv(piece: Piece, { part = 0, of = 1, rows = 1, flip = false } = {}): [number, number, number, number] {
  const [x, y, w, h] = SHEET[piece];
  const [col, row] = [part % of, Math.floor(part / of)];
  // A little inside, so that no neighbour shows from afar.
  const [a, b] = [(x + (w * col) / of + 1) / SIZE, (x + (w * (col + 1)) / of - 1) / SIZE];
  const [top, bottom] = [y + (h * row) / rows + 1, y + (h * (row + 1)) / rows - 1];
  return [flip ? b : a, 1 - bottom / SIZE, flip ? a : b, 1 - top / SIZE];
}

function text(c: C, s: string, x: number, y: number, font: string, colour: string, most?: number) {
  c.font = font; c.fillStyle = colour; c.textAlign = 'center'; c.textBaseline = 'middle';
  // Not with a width that is no number: nothing is drawn then.
  if (most === undefined) c.fillText(s, x, y);
  else c.fillText(s, x, y, most);
}

function plate(c: C, w: number, h: number, round: number) {
  c.fillStyle = '#f1f0ea'; c.fillRect(0, 0, w, h);
  c.strokeStyle = '#17181a'; c.lineWidth = Math.max(2, h / 40);
  c.beginPath(); c.roundRect(h * 0.08, h * 0.08, w - h * 0.16, h * 0.84, round); c.stroke();
}

/** Amber letters made of dots. */
function lights(c: C, w: number, h: number, left: string, right: string) {
  c.fillStyle = '#0c0d0e'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#1b1c1e'; c.fillRect(6, 8, w - 12, h - 16);
  c.font = `700 ${Math.round(h * 0.46)}px "Courier New", monospace`; c.textBaseline = 'middle';
  c.fillStyle = '#ffab1c';
  c.textAlign = 'left'; c.fillText(left, 22, h / 2 + 2, w * 0.68);
  c.textAlign = 'right'; c.fillText(right, w - 22, h / 2 + 2);
  // The gaps between the dots.
  c.fillStyle = 'rgba(12,13,14,0.55)';
  for (let x = 6; x < w - 6; x += 4) c.fillRect(x, 8, 1, h - 16);
  for (let y = 8; y < h - 8; y += 4) c.fillRect(6, y, w - 12, 1);
}

const DRAW: Record<Piece, (c: C, w: number, h: number) => void> = {
  name(c, w, h) {
    plate(c, w, h, 14);
    text(c, 'San Francisco', w / 2, h * 0.53, `700 ${Math.round(h * 0.52)}px ${SANS}`, '#141517', w * 0.86);
    // Rain has run down from the bolts.
    c.fillStyle = 'rgba(96,84,60,0.16)'; c.fillRect(w * 0.07, h * 0.1, 5, h * 0.8); c.fillRect(w * 0.925, h * 0.1, 5, h * 0.8);
  },
  tracks(c, w, h) {
    const [tw, th] = [w / 8, h / 2];
    for (let n = 1; n <= 12; n++) {
      c.save(); c.translate(((n - 1) % 8) * tw, Math.floor((n - 1) / 8) * th);
      plate(c, tw, th, 10);
      text(c, 'Track', tw / 2, th * 0.3, `700 ${Math.round(th * 0.2)}px ${SANS}`, '#141517');
      text(c, String(n), tw / 2, th * 0.64, `700 ${Math.round(th * 0.48)}px ${SANS}`, '#141517');
      c.restore();
    }
  },
  led(c, w, h) {
    const rows: [string, string][] = [['LOCAL  SAN JOSE', ':12'], ['EXPRESS  SAN JOSE', ':27'], ['HAVE YOUR TICKET READY', '']];
    rows.forEach(([left, right], i) => { c.save(); c.translate(0, (i * h) / 3); lights(c, w, h / 3, left, right); c.restore(); });
  },
  assist(c, w, h) {
    c.fillStyle = '#2b5fa8'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#eef0f2'; c.lineWidth = 8; c.strokeRect(10, 10, w - 20, h - 20);
    text(c, 'Boarding', w * 0.6, h * 0.36, `700 56px ${SANS}`, '#eef0f2', w * 0.66);
    text(c, 'Assistance Area', w * 0.6, h * 0.66, `700 44px ${SANS}`, '#eef0f2', w * 0.66);
    // A figure in a chair, drawn plainly.
    c.strokeStyle = '#eef0f2'; c.lineWidth = 9; c.lineCap = 'round';
    c.beginPath(); c.arc(74, 170, 34, 0.4, 5.2); c.stroke();
    c.beginPath(); c.moveTo(66, 92); c.lineTo(72, 150); c.lineTo(112, 150); c.lineTo(128, 196); c.stroke();
    c.fillStyle = '#eef0f2'; c.beginPath(); c.arc(62, 70, 13, 0, 7); c.fill();
    // Worn by many shoes.
    c.fillStyle = 'rgba(150,148,140,0.28)';
    for (let i = 0; i < 60; i++) c.fillRect((i * 97) % w, (i * 53) % h, 18 + (i % 5) * 6, 3);
  },
  help(c, w, h) {
    c.fillStyle = '#285a9e'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#eef0f2'; c.lineWidth = 3; c.strokeRect(5, 5, w - 10, h - 10);
    ['WAITING', 'AREA', 'for help', 'with', 'boarding'].forEach((s, i) => text(c, s, w / 2, 32 + i * 30, `700 ${i < 2 ? 21 : 17}px ${SANS}`, '#eef0f2', w - 18));
  },
  danger(c, w, h) {
    c.fillStyle = '#f1f0ea'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#bd2a22'; c.fillRect(8, 8, w - 16, 44);
    text(c, 'DANGER', w / 2, 31, `700 26px ${SANS}`, '#f6f4ee');
    text(c, 'HIGH', w / 2, 84, `700 27px ${SANS}`, '#bd2a22');
    text(c, 'VOLTAGE', w / 2, 120, `700 23px ${SANS}`, '#bd2a22', w - 16);
  },
  plate(c, w, h) {
    c.fillStyle = '#131416'; c.fillRect(0, 0, w, h);
    c.save(); c.translate(w / 2, h / 2); c.rotate(-Math.PI / 2);
    text(c, '01-07', 0, 1, `700 34px ${SANS}`, '#f1f0ea');
    c.restore();
  },
  pigeon(c) {
    // Seen from the side, looking left: grey, with a darker head and two bars on the wing.
    c.fillStyle = '#6f757c'; c.beginPath(); c.ellipse(50, 56, 30, 17, -0.25, 0, 7); c.fill();
    c.beginPath(); c.moveTo(72, 52); c.lineTo(94, 70); c.lineTo(66, 66); c.fill();
    c.fillStyle = '#434a55'; c.beginPath(); c.arc(25, 36, 11, 0, 7); c.fill();
    c.beginPath(); c.moveTo(20, 40); c.lineTo(38, 38); c.lineTo(40, 56); c.lineTo(24, 54); c.fill();
    c.fillStyle = '#3a6d5c'; c.beginPath(); c.ellipse(30, 47, 7, 5, 0.6, 0, 7); c.fill();
    c.fillStyle = '#2c3037'; c.fillRect(48, 50, 26, 4); c.fillRect(52, 58, 24, 4);
    c.fillStyle = '#d7d2c4'; c.beginPath(); c.moveTo(14, 35); c.lineTo(5, 39); c.lineTo(15, 40); c.fill();
    c.fillStyle = '#e5922a'; c.beginPath(); c.arc(23, 33, 2.2, 0, 7); c.fill();
    c.fillStyle = '#b9534a'; c.fillRect(44, 70, 3, 14); c.fillRect(54, 70, 3, 14);
  },
  white(c, w, h) { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); },
  carts(c, w, h) { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); c.fillStyle = '#d9d9d9'; c.fillRect(0, h * 0.45, w, 4); },
  station(c, w, h) {
    text(c, 'SAN FRANCISCO STATION', w / 2, h / 2, `700 ${Math.round(h * 0.78)}px ${SANS}`, '#2a2c30', w - 20);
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
