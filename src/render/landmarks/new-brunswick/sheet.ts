import { canvas, random } from '../../textures';

/** One picture for every board, poster, window and door. */

type C = CanvasRenderingContext2D;
type Box = readonly [x: number, y: number, w: number, h: number];
const SIZE = 1024;
const SERIF = '"Times New Roman", Times, Georgia, serif';
const SANS = 'Helvetica, Arial, sans-serif';

/** Where each is drawn, in pixels from the top left */
export const SHEET = {
  /** The name, with where the trains of that platform go. Without an arrow, as both faces of a board show it */
  one: [0, 0, 512, 100], two: [512, 0, 512, 100],
  /** Over the door to the street */
  door: [0, 100, 512, 64],
  clock: [512, 100, 128, 128], slogan: [640, 100, 256, 128], plates: [896, 100, 128, 128],
  /** Eight posters in a row */
  posters: [0, 228, 1024, 176],
  welcome: [0, 404, 512, 192], menu: [512, 404, 192, 192], hatch: [704, 404, 320, 192],
  sash: [0, 596, 96, 192], dormer: [96, 596, 96, 96], pair: [192, 596, 144, 192], arched: [336, 596, 160, 192], gate: [496, 596, 192, 128],
  lancet: [688, 596, 72, 216], belfry: [760, 596, 88, 216], rose: [848, 596, 112, 112], portal: [848, 708, 112, 160],
  /** Easton Avenue through its tunnel, as seen from the street on either side */
  tunnel: [0, 792, 448, 216], machine: [448, 792, 96, 160], dark: [560, 740, 32, 32], ribbon: [688, 840, 150, 60],
} as const satisfies Record<string, Box>;
export type Piece = keyof typeof SHEET;

/** The corners of a piece on the picture. `part` takes one of `of` equal pieces side by side; `flip` turns it left to right. */
export function uv(piece: Piece, { part = 0, of = 1, flip = false } = {}): [number, number, number, number] {
  const [x, y, w, h] = SHEET[piece];
  // A little inside, so that no neighbour shows from afar.
  const [a, b] = [(x + (w * part) / of + 1) / SIZE, (x + (w * (part + 1)) / of - 1) / SIZE];
  return [flip ? b : a, 1 - (y + h - 1) / SIZE, flip ? a : b, 1 - (y + 1) / SIZE];
}

const DRAW: Record<Piece, (c: C, w: number, h: number) => void> = {
  one: (c, w, h) => name(c, w, h, 'Trains to Newark \u00b7 New York'),
  two: (c, w, h) => name(c, w, h, 'Trains to Princeton \u00b7 Trenton'),
  door(c, w, h) {
    c.fillStyle = '#17181a'; c.fillRect(0, 0, w, h * 0.68);
    c.fillStyle = '#7d2f2f'; c.fillRect(0, h * 0.68, w, h * 0.32);
    text(c, 'NEW BRUNSWICK STATION', w / 2, h * 0.36, `700 34px ${SERIF}`, '#f4f1e8', w * 0.94);
    text(c, 'built 1903  \u00b7  the college town', w / 2, h * 0.85, `400 15px ${SERIF}`, '#f4e8dc', w * 0.9);
  },
  clock(c, w, h) {
    c.fillStyle = '#131416'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f3efdf'; c.beginPath(); c.arc(w / 2, h / 2, w * 0.43, 0, 7); c.fill();
    c.fillStyle = '#15161a';
    for (let k = 0; k < 60; k++) {
      c.save(); c.translate(w / 2, h / 2); c.rotate((k * Math.PI) / 30);
      c.fillRect(-(k % 5 ? 0.5 : 1.8), -w * 0.41, k % 5 ? 1 : 3.6, k % 5 ? 4 : 9); c.restore();
    }
    for (let k = 1; k <= 12; k++) text(c, String(k), w / 2 + Math.sin((k * Math.PI) / 6) * w * 0.29, h / 2 - Math.cos((k * Math.PI) / 6) * w * 0.29, `700 14px ${SANS}`, '#15161a');
  },
  slogan(c, w, h) {
    c.fillStyle = '#131416'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1f4e5f'; c.fillRect(8, 8, w - 16, h - 16);
    text(c, 'Never late once', w / 2, h * 0.4, `italic 700 30px ${SERIF}`, '#f6eccb');
    text(c, 'in 46 years', w / 2, h * 0.68, `italic 400 24px ${SERIF}`, '#f6eccb');
  },
  plates(c, w, h) {
    ['1', '4'].forEach((n, i) => {
      c.fillStyle = '#17181a'; c.fillRect((i * w) / 2 + 1, 0, w / 2 - 2, h);
      text(c, 'TRACK', w * (0.25 + i / 2), h * 0.2, `700 14px ${SERIF}`, '#eeeae0');
      text(c, n, w * (0.25 + i / 2), h * 0.6, `700 76px ${SERIF}`, '#f4f1e8');
    });
  },
  posters(c, w, h) { for (let k = 0; k < 8; k++) { c.save(); c.translate((k * w) / 8, 0); c.beginPath(); c.rect(0, 0, w / 8, h); c.clip(); poster(c, k, w / 8, h); c.restore(); } },
  welcome(c, w, h) {
    c.fillStyle = '#f5ecd6'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#23516a'; c.fillRect(8, 8, w - 16, h - 16);
    // The town at dusk: the church, the house, the towers, and the arches of the bridge over the river.
    const g = c.createLinearGradient(0, 8, 0, h);
    g.addColorStop(0, '#1d3f5e'); g.addColorStop(0.62, '#e59a5a'); g.addColorStop(1, '#f3c98a');
    c.fillStyle = g; c.fillRect(8, 8, w - 16, h - 16);
    c.fillStyle = '#1c2635';
    c.fillRect(8, h - 46, w - 16, 38);
    for (const [x, y, a, b] of [[30, 60, 26, 100], [62, 84, 34, 80], [104, 104, 20, 50], [372, 78, 30, 80], [410, 52, 24, 110], [440, 98, 44, 60]]) c.fillRect(x, y, a, b);
    c.beginPath(); c.moveTo(320, h - 40); c.lineTo(320, 104); c.lineTo(326, 82); c.lineTo(330, 104); c.lineTo(344, 104); c.lineTo(348, 82); c.lineTo(354, 104); c.lineTo(354, h - 40); c.fill();
    c.fillStyle = '#e59a5a';
    for (let x = 16; x < w - 20; x += 30) { c.beginPath(); c.arc(x + 13, h - 14, 12, Math.PI, 0); c.fill(); }
    c.fillStyle = '#ffe09a';
    const r = random(3);
    for (let i = 0; i < 60; i++) c.fillRect(32 + Math.floor(r() * 9) * 5, 66 + Math.floor(r() * 16) * 6, 2.6, 3);
    text(c, 'Welcome back', w / 2, 48, `italic 700 54px ${SERIF}`, '#fff6e2');
    text(c, 'to the town of the brown stone and the long bridge', w / 2, 86, `400 19px ${SERIF}`, '#fff1d6', w * 0.9);
  },
  menu(c, w, h) {
    c.fillStyle = '#6a4a2c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#20262a'; c.fillRect(8, 8, w - 16, h - 16);
    text(c, 'OPEN LATE', w / 2, 32, `700 26px ${SANS}`, '#ffd978');
    ['The Freshman     4', 'The Engineer     5', 'The All-Nighter  6', '(with everything)'].forEach((s, i) => text(c, s, 22, 68 + i * 25, `400 17px "Courier New", monospace`, '#eef0ea', w - 36, 'left'));
    text(c, 'no exams today', w / 2, 173, `italic 400 16px ${SERIF}`, '#9fd6c4');
  },
  hatch(c, w, h) {
    c.fillStyle = '#ead9b0'; c.fillRect(0, 0, w, h);
    const g = c.createLinearGradient(0, 40, 0, 140);
    g.addColorStop(0, '#ffe9b0'); g.addColorStop(1, '#f2a94e');
    c.fillStyle = '#5b3a24'; c.fillRect(24, 34, w - 48, 112);
    c.fillStyle = g; c.fillRect(30, 40, w - 60, 100);
    c.fillStyle = 'rgba(90,40,16,0.75)';
    c.fillRect(30, 58, w - 60, 4);
    for (let x = 44; x < 280; x += 15) c.fillRect(x, 46, 8, 12);
    // Somebody at the griddle.
    c.beginPath(); c.arc(208, 82, 13, 0, 7); c.fill(); c.fillRect(190, 96, 36, 44);
    c.fillStyle = '#fff8e6'; c.fillRect(196, 62, 24, 12);
    c.fillStyle = '#b1402c'; c.fillRect(0, 158, w, 34);
    text(c, 'FAT SANDWICHES', w / 2, 176, `700 26px ${SANS}`, '#fff3d4');
  },
  sash(c, w, h) { sash(c, 0, 0, w, h, 3, 3); },
  dormer(c, w, h) { c.fillStyle = '#e9e6dd'; c.fillRect(0, 0, w, h); glass(c, 10, 8, w - 20, h - 16, 4, 3); },
  pair(c, w, h) { doors(c, 0, 0, w, h); },
  arched(c, w, h) {
    c.fillStyle = '#e6e2d8'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#26282b';
    c.beginPath(); c.arc(w / 2, 74, 62, Math.PI, 0); c.fill();
    c.strokeStyle = '#efece4'; c.lineWidth = 4;
    for (let a = 0; a <= 4; a++) { c.beginPath(); c.moveTo(w / 2, 74); c.lineTo(w / 2 + Math.cos((a * Math.PI) / 4) * 62, 74 - Math.sin((a * Math.PI) / 4) * 62); c.stroke(); }
    doors(c, 18, 78, w - 36, h - 78);
  },
  gate(c, w, h) { for (let y = 0; y < h; y += 16) { c.fillStyle = '#9a9c9a'; c.fillRect(0, y, w, 14); c.fillStyle = '#5c5e5e'; c.fillRect(0, y + 14, w, 2); } },
  lancet(c, w, h) { lancet(c, w, h, '#54606e', true); },
  belfry(c, w, h) { lancet(c, w, h, '#4a2f26', false); },
  rose(c, w, h) {
    c.fillStyle = '#8b7463'; c.beginPath(); c.arc(w / 2, h / 2, w / 2, 0, 7); c.fill();
    c.fillStyle = '#4d5a68'; c.beginPath(); c.arc(w / 2, h / 2, w * 0.4, 0, 7); c.fill();
    c.strokeStyle = '#8b7463'; c.lineWidth = 5;
    for (let a = 0; a < 8; a++) { c.beginPath(); c.moveTo(w / 2, h / 2); c.lineTo(w / 2 + Math.cos((a * Math.PI) / 4) * w * 0.4, h / 2 + Math.sin((a * Math.PI) / 4) * w * 0.4); c.stroke(); }
  },
  portal(c, w, h) {
    c.fillStyle = '#94806e'; pointed(c, 0, 0, w, h); c.fill();
    c.fillStyle = '#6e3322'; pointed(c, 14, 14, w - 28, h - 14); c.fill();
    c.fillStyle = '#3c1b12'; c.fillRect(w / 2 - 1.5, 40, 3, h - 40);
    c.fillStyle = '#c9a05a'; c.fillRect(w / 2 - 9, h * 0.66, 5, 5); c.fillRect(w / 2 + 4, h * 0.66, 5, 5);
  },
  tunnel(c, w, h) {
    // Rings of stone going into the dark, and daylight on the street at the far end.
    c.fillStyle = '#0b0a0a'; c.fillRect(0, 0, w, h);
    const ring = (k: number, colour: string) => {
      const [half, high] = [(w / 2) * k, h * k];
      c.fillStyle = colour;
      c.beginPath(); c.moveTo(w / 2 - half, h * 0.62 + high * 0.38);
      c.lineTo(w / 2 - half, h * 0.62 - high * 0.1); c.quadraticCurveTo(w / 2, h * 0.62 - high * 1.12, w / 2 + half, h * 0.62 - high * 0.1);
      c.lineTo(w / 2 + half, h * 0.62 + high * 0.38); c.fill();
    };
    for (let i = 0; i < 9; i++) { const v = 62 - i * 5; ring(1 - i * 0.075, rgb3(v, v * 0.82, v * 0.66)); }
    ring(0.4, '#9db4bd');
    c.fillStyle = '#7c6a58'; c.fillRect(w / 2 - 80, h * 0.53, 70, 22);
    c.fillStyle = '#5f7a58'; c.fillRect(w / 2 + 10, h * 0.55, 70, 18);
    const road = c.createLinearGradient(0, h * 0.64, 0, h);
    road.addColorStop(0, '#77756f'); road.addColorStop(0.4, '#2e2d2c'); road.addColorStop(1, '#484642');
    c.fillStyle = road;
    c.beginPath(); c.moveTo(w / 2 - 74, h * 0.645); c.lineTo(w / 2 + 74, h * 0.645); c.lineTo(w * 0.94, h); c.lineTo(w * 0.06, h); c.fill();
    c.fillStyle = '#c69a34'; c.beginPath(); c.moveTo(w / 2 - 1, h * 0.65); c.lineTo(w / 2 + 1, h * 0.65); c.lineTo(w / 2 + 5, h); c.lineTo(w / 2 - 5, h); c.fill();
    c.fillStyle = '#ffce78'; for (const [x, y] of [[-96, 0.36], [96, 0.36], [-62, 0.44], [62, 0.44]]) c.fillRect(w / 2 + x - 3, h * y, 6, 3);
  },
  machine(c, w, h) {
    c.fillStyle = '#dd6a1c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#23252a'; c.fillRect(12, 34, w - 24, 66);
    c.fillStyle = '#7fb0c8'; c.fillRect(18, 42, 38, 30);
    c.fillStyle = '#c9ccce'; c.fillRect(62, 46, 16, 26); c.fillRect(18, 82, 30, 8);
    text(c, 'TICKETS', w / 2, 18, `700 17px ${SANS}`, '#fff4e4');
    c.fillStyle = '#23252a'; c.fillRect(24, 124, w - 48, 16);
  },
  dark(c, w, h) { c.fillStyle = '#0a0a0b'; c.fillRect(0, 0, w, h); },
  ribbon(c, w, h) { c.fillStyle = '#26303a'; c.fillRect(0, 0, w, h); c.fillStyle = '#5d7485'; c.fillRect(0, 0, w, 20); },
};

const rgb3 = (...v: number[]) => `rgb(${v.map(Math.round).join(',')})`;

function text(c: C, s: string, x: number, y: number, font: string, colour: string, most?: number, align: CanvasTextAlign = 'center') {
  c.font = font; c.fillStyle = colour; c.textAlign = align; c.textBaseline = 'middle';
  c.fillText(s, x, y, most);
}

/** The station's own board: black, white letters with feet, a thin line with where its trains go. */
function name(c: C, w: number, h: number, to: string) {
  c.fillStyle = '#121315'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#4b4d50'; c.fillRect(0, 0, w, 2); c.fillRect(0, h - 2, w, 2);
  text(c, 'NEW BRUNSWICK', w / 2, h * 0.4, `700 59px ${SERIF}`, '#f6f3ea', w * 0.95);
  text(c, to, w / 2, h * 0.83, `400 22px ${SERIF}`, '#dedbd2', w * 0.92);
}

function glass(c: C, x: number, y: number, w: number, h: number, across: number, down: number) {
  const g = c.createLinearGradient(x, y, x + w * 0.4, y + h);
  g.addColorStop(0, '#6f8391'); g.addColorStop(0.5, '#33404a'); g.addColorStop(1, '#20282e');
  c.fillStyle = g; c.fillRect(x, y, w, h);
  c.fillStyle = '#efece4';
  for (let k = 1; k < across; k++) c.fillRect(x + (w * k) / across - 1.3, y, 2.6, h);
  for (let k = 1; k < down; k++) c.fillRect(x, y + (h * k) / down - 1.3, w, 2.6);
}
/** Nine small panes above one large, half covered by a blind. */
function sash(c: C, x: number, y: number, w: number, h: number, across: number, down: number) {
  c.fillStyle = '#ece9e0'; c.fillRect(x, y, w, h);
  glass(c, x + 9, y + 9, w - 18, h * 0.46 - 9, across, down);
  c.fillStyle = '#27313a'; c.fillRect(x + 9, y + h * 0.5, w - 18, h * 0.46);
  c.fillStyle = 'rgba(214,208,190,0.5)'; c.fillRect(x + 9, y + h * 0.5, w - 18, h * 0.13);
}
/** Two varnished doors with glass, and lights above. */
function doors(c: C, x: number, y: number, w: number, h: number) {
  c.fillStyle = '#e6e2d8'; c.fillRect(x, y, w, h);
  c.fillStyle = '#2b343b'; c.fillRect(x + 8, y + 6, w - 16, h * 0.17);
  for (const k of [0, 1]) {
    const [dx, dw] = [x + 8 + (k * (w - 16)) / 2, (w - 16) / 2 - 1];
    c.fillStyle = '#7c3a20'; c.fillRect(dx, y + h * 0.22, dw, h * 0.78);
    c.fillStyle = '#232b31'; c.fillRect(dx + 9, y + h * 0.29, dw - 18, h * 0.38);
    c.fillStyle = 'rgba(40,16,8,0.55)'; c.fillRect(dx + 9, y + h * 0.74, dw - 18, h * 0.19);
  }
}
function pointed(c: C, x: number, y: number, w: number, h: number) {
  c.beginPath(); c.moveTo(x, y + h); c.lineTo(x, y + w * 0.8); c.quadraticCurveTo(x + w * 0.06, y + w * 0.28, x + w / 2, y); c.quadraticCurveTo(x + w * 0.94, y + w * 0.28, x + w, y + w * 0.8); c.lineTo(x + w, y + h); c.closePath();
}
function lancet(c: C, w: number, h: number, colour: string, glazed: boolean) {
  c.fillStyle = '#9a8470'; pointed(c, 0, 0, w, h); c.fill();
  c.save(); pointed(c, 9, 12, w - 18, h - 22); c.clip();
  c.fillStyle = colour; c.fillRect(0, 0, w, h);
  if (glazed) {
    const r = random(12);
    for (let y = 0; y < h; y += 9) for (let x = 9; x < w; x += 9) { c.fillStyle = ['#3d4a66', '#6d3b3b', '#59623f', '#4a5663'][Math.floor(r() * 4)]; c.globalAlpha = 0.6; c.fillRect(x, y, 8, 8); }
    c.globalAlpha = 1;
  } else for (let y = 20; y < h; y += 9) { c.fillStyle = '#6f4a3a'; c.fillRect(0, y, w, 4); }
  c.fillStyle = '#9a8470'; c.fillRect(w / 2 - 2.5, 0, 5, h);
  c.restore();
}

/** Posters of our own, for things that are for sale nowhere. */
function poster(c: C, k: number, w: number, h: number) {
  const [paper, ink, big, small, low] = ([
    ['#a8263a', '#fff3e4', 'STUDY', 'HARDER', 'coffee, upstairs'], ['#f2e6c8', '#24414e', 'THE LONG', 'BRIDGE', '21 arches, one river'],
    ['#1d3c58', '#ffe29a', 'NIGHT', 'SCHOOL', 'the owl knows'], ['#e46a35', '#fff6e6', 'RIDE THE', 'RAILS', 'see the backs of things'],
    ['#f7f4ec', '#7c1f2c', '6 to 4', '', 'a very old score'], ['#2f5d4a', '#f4eccd', 'BOOKS', '& soup', 'since the last exam'],
    ['#e8c14c', '#2a2320', 'MIND', 'THE GAP', 'it minds you'], ['#45526b', '#f4ede0', 'ELM', 'TREES', 'a walking tour'],
  ] as const)[k];
  c.fillStyle = '#1b1c1e'; c.fillRect(0, 0, w, h);
  c.fillStyle = paper; c.fillRect(5, 5, w - 10, h - 10);
  c.fillStyle = ink;
  if (k === 0) { c.fillRect(44, 92, 34, 30); c.beginPath(); c.arc(80, 106, 9, 0, 7); c.lineWidth = 4; c.strokeStyle = ink; c.stroke(); }
  if (k === 1) for (let x = 12; x < w - 20; x += 21) { c.fillRect(x, 96, 21, 8); c.fillRect(x, 100, 5, 30); }
  if (k === 2) { c.beginPath(); c.arc(64, 108, 21, 0, 7); c.fill(); c.fillStyle = paper; for (const x of [56, 72]) { c.beginPath(); c.arc(x, 103, 6, 0, 7); c.fill(); } }
  if (k === 3) for (let i = 0; i < 6; i++) c.fillRect(34 - i * 3, 88 + i * 8, 60 + i * 6, 3);
  if (k === 4) { c.beginPath(); c.ellipse(64, 106, 34, 20, -0.4, 0, 7); c.fill(); c.fillStyle = paper; c.fillRect(48, 104, 32, 3); }
  if (k === 5) [0, 1, 2, 3].forEach((i) => c.fillRect(36, 88 + i * 11, 50 + (i % 2) * 8, 8));
  if (k === 6) { c.fillRect(20, 92, 88, 14); c.fillRect(20, 116, 88, 14); }
  if (k === 7) { c.beginPath(); c.arc(64, 100, 22, 0, 7); c.fill(); c.fillRect(60, 110, 8, 26); }
  text(c, big, w / 2, 34, `700 26px ${SANS}`, ink, w - 20);
  if (small) text(c, small, w / 2, 62, `700 26px ${SANS}`, ink, w - 20);
  text(c, low, w / 2, 154, `400 13px ${SANS}`, ink, w - 16);
}

export const sheet = () => canvas(SIZE, SIZE, (c) => {
  for (const [piece, [x, y, w, h]] of Object.entries(SHEET) as [Piece, Box][]) {
    c.save();
    c.translate(x, y);
    c.beginPath(); c.rect(0, 0, w, h); c.clip();
    DRAW[piece](c, w, h);
    c.restore();
  }
});
