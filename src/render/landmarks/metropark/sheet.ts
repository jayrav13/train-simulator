import { canvas, random } from '../../textures';

/** One picture for every sign, poster, clock and door of the station, all of our own design. */

type C = CanvasRenderingContext2D;
type Box = readonly [x: number, y: number, w: number, h: number];
const SIZE = 1024;
const SANS = 'Helvetica, Arial, sans-serif';

/** Where each is drawn, in pixels from the top left */
export const SHEET = {
  one: [0, 0, 416, 168], two: [416, 0, 416, 168], clock: [832, 0, 192, 192],
  across: [0, 168, 512, 104], letters: [512, 192, 512, 48], mural: [512, 240, 288, 144], machine: [800, 240, 96, 176], times: [896, 240, 128, 176],
  garage: [0, 272, 448, 112], lift: [0, 384, 448, 112], buses: [0, 496, 448, 112], down: [0, 608, 448, 112],
  track: [448, 416, 320, 96], screen: [768, 416, 256, 144], house: [448, 512, 320, 80], ending: [448, 592, 96, 112], white: [544, 592, 32, 32], doors: [576, 592, 192, 128], room: [768, 560, 256, 160],
  posters: [0, 720, 1024, 304],
} as const satisfies Record<string, Box>;
export type Piece = keyof typeof SHEET;

/** The corners of a piece on the picture: `part` is one of `of` equal pieces side by side, in `rows` rows */
export function uv(piece: Piece, { part = 0, of = 1, rows = 1 } = {}): [number, number, number, number] {
  const [x, y, w, h] = SHEET[piece];
  const [col, row] = [part % of, Math.floor(part / of)];
  return [(x + (w * col) / of + 1) / SIZE, 1 - (y + (h * (row + 1)) / rows - 1) / SIZE, (x + (w * (col + 1)) / of - 1) / SIZE, 1 - (y + (h * row) / rows + 1) / SIZE];
}

function text(c: C, s: string, x: number, y: number, size: number, colour = '#eeeeea', { align = 'left' as CanvasTextAlign, most = 0, weight = 600 } = {}) {
  c.font = `${weight} ${size}px ${SANS}`; c.fillStyle = colour; c.textAlign = align; c.textBaseline = 'middle';
  // Not with a width that is no number: nothing is drawn then.
  if (most > 0) c.fillText(s, x, y, most); else c.fillText(s, x, y);
}
/** A black plate with a pale rim at the top, as all signs here have */
const plate = (c: C, w: number, h: number, seed: number, rim = 0) => {
  const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#1a1b1d'); g.addColorStop(1, '#141516');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  if (rim) { c.fillStyle = '#c4c6c6'; c.fillRect(0, 0, w, rim); }
  const r = random(seed);
  for (let i = 0; i < 16; i++) { c.fillStyle = `rgba(190,184,170,${(0.07 * r()).toFixed(3)})`; c.fillRect(r() * w, 0, 1 + r() * 3, h * r()); }
};
/** An arrow in a white ring, pointing up (0), left (1), down (2) or right (3) */
function arrow(c: C, x: number, y: number, r: number, turn: number) {
  c.save(); c.translate(x, y); c.rotate((-turn * Math.PI) / 2);
  c.fillStyle = '#eeeeea'; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill();
  c.strokeStyle = '#17181a'; c.lineWidth = r * 0.24; c.beginPath(); c.moveTo(0, r * 0.6); c.lineTo(0, -r * 0.5); c.moveTo(-r * 0.45, -r * 0.05); c.lineTo(0, -r * 0.55); c.lineTo(r * 0.45, -r * 0.05); c.stroke();
  c.restore();
}
/** Small white squares with a thing in each: stairs, a lift, a bus, a car */
function marks(c: C, x: number, y: number, size: number, which: ('stairs' | 'lift' | 'bus' | 'car' | 'train')[]) {
  which.forEach((m, i) => {
    c.save(); c.translate(x + i * size * 1.25, y); c.scale(size / 20, size / 20);
    c.strokeStyle = '#e6e6e2'; c.fillStyle = '#e6e6e2'; c.lineWidth = 1.4; c.strokeRect(0.7, 0.7, 18.6, 18.6);
    c.beginPath();
    if (m === 'stairs') { c.lineWidth = 2; c.moveTo(3, 16); for (let k = 0; k < 4; k++) { c.lineTo(3 + k * 3.5, 16 - k * 3.4 - 1); c.lineTo(6.5 + k * 3.5, 16 - k * 3.4 - 1); } c.stroke(); }
    if (m === 'lift') { c.lineWidth = 2; c.moveTo(6, 9); c.lineTo(6, 4); c.moveTo(3.8, 6); c.lineTo(6, 3.6); c.lineTo(8.2, 6); c.moveTo(14, 4); c.lineTo(14, 9); c.moveTo(11.8, 7); c.lineTo(14, 9.4); c.lineTo(16.2, 7); c.stroke(); for (const k of [5, 10, 15]) c.fillRect(k - 1.5, 11, 3, 6); }
    if (m === 'bus' || m === 'train') { c.fillRect(4, 4, 12, 11); c.fillRect(5, 15, 3, 2); c.fillRect(12, 15, 3, 2); c.fillStyle = '#17181a'; c.fillRect(5.5, 5.5, 9, 4.5); }
    if (m === 'car') { c.fillRect(3, 9, 14, 5); c.fillRect(5.5, 5.5, 9, 4); c.fillRect(4, 14, 3, 2.4); c.fillRect(13, 14, 3, 2.4); }
    c.restore();
  });
}
const board = (arrowTurn: number, to: string, track: string, seed: number) => (c: C, w: number, h: number) => {
  plate(c, w, h, seed, 7);
  text(c, 'Metropark Station', w / 2, 47, 46, undefined, { align: 'center', most: w - 28 });
  arrow(c, 38, 105, 19, arrowTurn);
  text(c, to, 70, 106, 32, undefined, { most: w - 90 });
  c.fillStyle = '#6a2b2b'; c.fillRect(0, h - 33, w, 2);
  text(c, track, w / 2, h - 15, 20, undefined, { align: 'center' });
};
const way = (turn: number, lines: string[], icons: Parameters<typeof marks>[4], seed: number) => (c: C, w: number, h: number) => {
  plate(c, w, h, seed);
  c.fillStyle = '#b6b8b8'; c.fillRect(0, h - 5, w, 5);
  arrow(c, 36, 32, 18, turn);
  lines.forEach((s, i) => text(c, s, 68, 33 + i * 36, 31, undefined, { most: w - 80 }));
  if (lines.length < 2) marks(c, 68, 62, 32, icons); else marks(c, w - 24 - icons.length * 35, h - 42, 28, icons);
};

/** What the posters advertise does not exist, apart from what anybody may advertise */
const POSTERS: ((c: C, w: number, h: number) => void)[] = [
  (c, w, h) => { c.fillStyle = '#d9652c'; c.fillRect(0, 0, w, h); c.fillStyle = '#f2c14e'; c.beginPath(); c.arc(w * 0.72, h * 0.42, 44, 0, 7); c.fill(); text(c, 'Shore', 16, 38, 42, '#fff6e2'); text(c, 'by noon', 16, 78, 34, '#fff6e2'); c.fillStyle = '#285a78'; c.fillRect(0, h - 38, w, 38); text(c, 'change at Rahway', 16, h - 19, 17, '#fff6e2'); },
  (c, w, h) => { c.fillStyle = '#e8e4da'; c.fillRect(0, 0, w, h); c.fillStyle = '#2b6b4a'; c.fillRect(0, 0, w, 46); text(c, 'Oak Tree Road', w / 2, 24, 28, '#fff', { align: 'center' }); ['#c8452f', '#e0962a', '#6b8f3a', '#8a4b2a'].forEach((k, i) => { c.fillStyle = k; c.beginPath(); c.ellipse(36 + i * 61, 96, 25, 17, 0, 0, 7); c.fill(); }); text(c, 'hungry already?', w / 2, h - 18, 19, '#333', { align: 'center' }); },
  (c, w, h) => { c.fillStyle = '#1d2c52'; c.fillRect(0, 0, w, h); c.fillStyle = '#f4e9c6'; for (let i = 0; i < 26; i++) c.fillRect((i * 97) % w, (i * 53) % 90, 2, 2); c.fillStyle = '#0f1730'; for (let i = 0; i < 12; i++) c.fillRect(i * 22, h - 30 - ((i * 37) % 40), 19, 80); text(c, 'Home by seven', w / 2, 44, 29, '#f4e9c6', { align: 'center', most: w - 20 }); },
  (c, w, h) => { c.fillStyle = '#f4f2ec'; c.fillRect(0, 0, w, h); c.fillStyle = '#b02a30'; c.fillRect(0, h - 52, w, 52); text(c, 'Your seat is', 16, 32, 28, '#333'); text(c, 'not for a bag', 16, 66, 28, '#333'); text(c, 'thank you', 16, h - 25, 26, '#fff'); },
  (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#8ec5d8'); g.addColorStop(1, '#eadfae'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = '#5b7f3b'; c.beginPath(); c.moveTo(0, h); c.quadraticCurveTo(w * 0.3, 60, w * 0.6, 110); c.quadraticCurveTo(w * 0.8, 130, w, 96); c.lineTo(w, h); c.fill(); text(c, 'Pick your own', 14, 30, 27, '#2b3a24'); text(c, 'apples, Saturdays', 14, h - 20, 20, '#f6f2dd'); },
  (c, w, h) => { c.fillStyle = '#5a3b86'; c.fillRect(0, 0, w, h); c.strokeStyle = '#e7b93c'; c.lineWidth = 8; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(w * 0.74, h * 0.56, 14 + i * 17, 2.6, 5.6); c.stroke(); } text(c, 'Learn', 14, 36, 36, '#fff'); text(c, 'the tuba', 14, 74, 36, '#fff'); text(c, 'evening classes', 14, h - 20, 18, '#e7dcf4'); },
  (c, w, h) => { c.fillStyle = '#f0b429'; c.fillRect(0, 0, w, h); text(c, 'Look up.', w / 2, 46, 44, '#26221a', { align: 'center' }); text(c, 'Then cross.', w / 2, 92, 38, '#26221a', { align: 'center' }); c.fillStyle = '#26221a'; for (let i = 0; i < 7; i++) c.fillRect(14 + i * 34, h - 34, 20, 22); },
  (c, w, h) => { c.fillStyle = '#dfe7e6'; c.fillRect(0, 0, w, h); c.fillStyle = '#2f6f8f'; c.fillRect(0, 0, 84, h); c.fillStyle = '#fff'; c.fillRect(36, 30, 12, 60); c.fillRect(12, 54, 60, 12); text(c, 'A checkup', 98, 40, 27, '#24404c', { most: w - 104 }); text(c, 'takes less time', 98, 74, 20, '#24404c', { most: w - 104 }); text(c, 'than the 7:12', 98, 100, 20, '#24404c', { most: w - 104 }); },
];

const DRAW: Record<Piece, (c: C, w: number, h: number) => void> = {
  one: board(1, 'Newark / New York', 'Track 1', 1),
  two: board(1, 'Trenton / Points South', 'Track 4', 2),
  across(c, w, h) { plate(c, w, h, 3); c.fillStyle = '#b6b8b8'; c.fillRect(0, h - 5, w, 5); text(c, 'Metropark Station', w / 2, h * 0.49, 57, undefined, { align: 'center', most: w - 34 }); },
  letters(c, w, h) { c.clearRect(0, 0, w, h); text(c, 'M E T R O P A R K   S T A T I O N', w / 2, h / 2, 30, '#efede6', { align: 'center', most: w - 12 }); },
  clock(c, w, h) {
    const m = w / 2;
    c.fillStyle = '#1d2022'; c.beginPath(); c.arc(m, h / 2, m - 1, 0, 7); c.fill();
    c.fillStyle = '#f1efe6'; c.beginPath(); c.arc(m, h / 2, m - 9, 0, 7); c.fill();
    c.save(); c.translate(m, h / 2); c.fillStyle = '#1b1c1e';
    for (let i = 0; i < 60; i++) { if (i % 5) c.fillRect(-1, -m + 13, 2, 6); else c.fillRect(-4.5, -m + 13, 9, 25); c.rotate(Math.PI / 30); }
    c.restore();
  },
  garage: way(1, ['Parking Garage'], ['stairs', 'car'], 5),
  lift: way(0, ['Elevator to Taxi,', 'Parking and Station'], ['lift', 'car'], 6),
  buses: way(0, ['Buses and Parking'], ['bus', 'stairs'], 7),
  down: way(1, ['Parking and Station', 'Trains to New York'], ['lift', 'stairs'], 8),
  track(c, w, h) { (['1', '4'] as const).forEach((n, i) => { c.save(); c.translate((i * w) / 2, 0); plate(c, w / 2, h, 9 + i); text(c, 'TRACK', 12, h * 0.5, 30); text(c, n, w / 2 - 34, h * 0.5, 62, undefined, { align: 'center' }); c.restore(); }); },
  screen(c, w, h) {
    c.fillStyle = '#101214'; c.fillRect(0, 0, w, h); c.fillStyle = '#23407a'; c.fillRect(6, 6, w - 12, 24); text(c, 'DEPARTURES', 14, 18, 15, '#e8ecf4');
    (['NEW YORK', 'TRENTON', 'NEW YORK', 'JERSEY AVE'] as const).forEach((to, i) => { const y = 44 + i * 23; text(c, to, 12, y, 15, i === 1 ? '#f0cf52' : '#dfe3e6'); text(c, ['1', '4', '1', '4'][i], 158, y, 15, '#dfe3e6'); text(c, ['ALL ABOARD', '6 MIN', '14 MIN', '22 MIN'][i], w - 10, y, 12, '#9fd08a', { align: 'right', most: 72 }); });
  },
  house(c, w, h) { plate(c, w, h, 12); c.fillStyle = '#d4d6d6'; c.fillRect(0, 0, w, 18); text(c, 'Metropark Station', w / 2, 50, 33, undefined, { align: 'center', most: w - 24 }); },
  ending(c, w, h) { c.fillStyle = '#17181a'; c.fillRect(0, 0, w, h); c.fillStyle = '#d0622a'; c.fillRect(0, 0, w, 40); text(c, 'WARNING', w / 2, 21, 18, '#f4efe6', { align: 'center', most: w - 8 }); text(c, 'End of', 8, 62, 19); text(c, 'platform', 8, 86, 19, undefined, { most: w - 14 }); },
  white(c, w, h) { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); },
  times(c, w, h) {
    c.fillStyle = '#16171a'; c.fillRect(0, 0, w, h); text(c, 'Train times', 8, 14, 16);
    c.fillStyle = '#e4e2dc'; c.fillRect(6, 27, w - 12, h - 44);
    for (let k = 0; k < 3; k++) { c.fillStyle = k % 2 ? '#39598f' : '#a5404c'; c.fillRect(10, 32 + k * 42, w - 20, 5); c.fillStyle = 'rgba(40,42,48,0.55)'; for (let y = 0; y < 7; y++) for (let x = 0; x < 9; x++) c.fillRect(11 + x * 12, 41 + k * 42 + y * 4.4, 8, 1.8); }
  },
  machine(c, w, h) {
    c.fillStyle = '#3c4249'; c.fillRect(0, 0, w, h); c.fillStyle = '#c4581f'; c.fillRect(0, 0, w, 30); text(c, 'Tickets', w / 2, 16, 19, '#fff', { align: 'center' });
    c.fillStyle = '#86b4c4'; c.fillRect(12, 42, 54, 42); c.fillStyle = '#1e2225'; c.fillRect(12, 96, 30, 30); c.fillRect(54, 96, 30, 12); c.fillRect(20, 138, 56, 20);
  },
  /** The wall at the foot of the stair to the tunnel: the village before the station, painted */
  mural(c, w, h) {
    const g = c.createLinearGradient(0, 0, 0, h * 0.6); g.addColorStop(0, '#5fa6cf'); g.addColorStop(1, '#c9e0e2'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = '#7d9c4c'; c.fillRect(0, h * 0.56, w, h); c.fillStyle = '#56783a'; for (let i = 0; i < 9; i++) { c.beginPath(); c.arc(i * 36 + 8, h * 0.54, 17 + ((i * 7) % 9), 0, 7); c.fill(); }
    c.fillStyle = '#a5463a'; c.fillRect(54, 52, 60, 40); c.fillStyle = '#5a3a34'; c.beginPath(); c.moveTo(46, 54); c.lineTo(84, 30); c.lineTo(122, 54); c.fill(); c.fillStyle = '#efe6cd'; for (const x of [62, 80, 98]) c.fillRect(x, 62, 9, 13);
    c.strokeStyle = '#6a5844'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, h - 26); c.lineTo(w, h - 34); c.moveTo(0, h - 16); c.lineTo(w, h - 24); c.stroke();
    for (const [x, y] of [[170, 96], [204, 102], [238, 92]]) { c.fillStyle = '#f0ece0'; c.fillRect(x, y, 22, 11); c.fillRect(x + 20, y - 5, 8, 8); c.fillStyle = '#3a3230'; c.fillRect(x + 5, y, 7, 7); for (const k of [2, 17]) c.fillRect(x + k, y + 11, 2.5, 7); }
  },
  /** Glass doors between brick, lit from inside */
  doors(c, w, h) {
    c.fillStyle = '#2b2a28'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#5d5644'); g.addColorStop(0.35, '#3d3a33'); g.addColorStop(1, '#2b2b2a'); c.fillStyle = g; c.fillRect(i * 48 + 4, 6, 40, h - 10); c.fillStyle = 'rgba(244,214,150,0.5)'; c.fillRect(i * 48 + 12, 16, 22, 5); }
    c.fillStyle = '#a9abab'; for (let i = 0; i <= 4; i++) c.fillRect(Math.min(i * 48, w - 4), 0, 4, h); c.fillRect(0, 30, w, 3);
  },
  /** What is seen inside a waiting room against its back: a bench, a heater, a map */
  room(c, w, h) { c.fillStyle = '#a9a9a2'; c.fillRect(0, 0, w, h); c.fillStyle = '#8c8c86'; c.fillRect(0, h * 0.7, w, h); c.fillStyle = '#e5e3da'; c.fillRect(30, 26, 54, 70); c.fillStyle = '#39598f'; c.fillRect(34, 30, 46, 8); c.fillStyle = '#33373a'; c.fillRect(110, 104, 130, 8); },
  posters(c, w, h) { POSTERS.forEach((draw, i) => { c.save(); c.translate((i % 4) * (w / 4), Math.floor(i / 4) * (h / 2)); c.beginPath(); c.rect(0, 0, w / 4, h / 2); c.clip(); draw(c, w / 4, h / 2); c.restore(); }); },
};

export const sheet = () => canvas(SIZE, SIZE, (c) => {
  for (const piece of Object.keys(SHEET) as Piece[]) {
    const [x, y, w, h] = SHEET[piece];
    c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, w, h); c.clip();
    DRAW[piece](c, w, h);
    c.restore();
  }
});
