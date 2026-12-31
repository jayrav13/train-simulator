import { Atlas, FONT } from './paint';

type C = CanvasRenderingContext2D;

/** Sizes of the signs as they hang, m */
export const SIGN = {
  /** The station's name over a platform, with where its trains go */
  name: [4.2, 0.84] as const,
  /** The name alone, on walls and posts */
  plate: [2.9, 0.58] as const,
  /** Metal letters on the ends of the building */
  frieze: [34, 3.2] as const,
  /** And over the bus side */
  dedication: [36, 4.5] as const,
  shop: [6.4, 3.4] as const,
  cart: [2.4, 2.3] as const,
  clock: [3.5, 3.5] as const,
  parking: [3, 4.2] as const,
  way: [2.6, 0.45] as const,
};

/** A black panel with a grey top edge and white letters, as the station's own signs are. */
function panel(c: C, w: number, h: number) {
  c.fillStyle = '#0e0f11';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#8f9396';
  c.fillRect(0, 0, w, Math.round(h * 0.085));
  c.fillStyle = '#ffffff';
  c.textBaseline = 'middle';
}

const arrow = (c: C, x: number, y: number, s: number, right: boolean) => {
  const d = right ? 1 : -1;
  c.beginPath();
  c.moveTo(x - d * s, y - s * 0.16); c.lineTo(x + d * s * 0.2, y - s * 0.16); c.lineTo(x + d * s * 0.2, y - s * 0.5);
  c.lineTo(x + d * s, y); c.lineTo(x + d * s * 0.2, y + s * 0.5); c.lineTo(x + d * s * 0.2, y + s * 0.16); c.lineTo(x - d * s, y + s * 0.16);
  c.fill();
};

/** The station's name, with a track and where its trains go below. */
const named = (track: string, to: string) => (c: C, w: number, h: number) => {
  panel(c, w, h);
  c.textAlign = 'left';
  c.font = `600 ${Math.round(h * 0.6)}px ${FONT}`;
  c.fillText('Secaucus', h * 0.22, h * 0.56);
  const x = h * 0.22 + c.measureText('Secaucus').width + h * 0.3;
  c.fillStyle = '#8f9396';
  c.fillRect(x, h * 0.26, 2, h * 0.58);
  c.fillStyle = '#ffffff';
  c.font = `600 ${Math.round(h * 0.25)}px ${FONT}`;
  c.fillText(track, x + h * 0.22, h * 0.4);
  c.fillStyle = '#d9dcde';
  c.font = `400 ${Math.round(h * 0.2)}px ${FONT}`;
  c.fillText(to, x + h * 0.22, h * 0.7, w - x - h * 0.4);
};

/** Dark metal letters standing off a band of pale stone. */
const letters = (lines: [string, number][]) => (c: C, w: number, h: number) => {
  c.fillStyle = '#e6dabd';
  c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(70,55,35,0.4)';
  c.fillRect(0, 0, w, 2);
  c.fillRect(0, h - 2, w, 2);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  let y = 0;
  const all = lines.reduce((s, [, size]) => s + size, 0);
  for (const [text, size] of lines) {
    const px = (h * 0.8 * size) / all;
    c.font = `700 ${Math.round(px * 0.8)}px ${FONT}`;
    const at = h * 0.1 + y + px / 2;
    // Spaced out, as cut letters are.
    const spaced = text.split('').join('\u200a\u200a');
    c.fillStyle = 'rgba(40,30,15,0.35)';
    c.fillText(spaced, w / 2 + 2, at + 2, w * 0.94);
    c.fillStyle = '#3b332a';
    c.fillText(spaced, w / 2, at, w * 0.94);
    y += px;
  }
};

/** A doughnut with icing, seen from above. */
function doughnut(c: C, x: number, y: number, r: number, icing: string) {
  c.fillStyle = '#c98a4b';
  c.beginPath(); c.arc(x, y, r, 0, 7); c.arc(x, y, r * 0.34, 0, 7, true); c.fill('evenodd');
  c.fillStyle = icing;
  c.beginPath();
  for (let a = 0; a <= 6.3; a += 0.3) c.lineTo(x + Math.cos(a) * r * (0.84 + 0.06 * Math.sin(a * 5)), y + Math.sin(a) * r * (0.84 + 0.06 * Math.sin(a * 5)));
  c.arc(x, y, r * 0.44, 0, 7, true);
  c.fill('evenodd');
  const colors = ['#fff', '#f2c230', '#5fb0a8', '#7b4a2a'];
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4;
    c.fillStyle = colors[i % 4];
    c.fillRect(x + Math.cos(a) * r * (0.56 + 0.1 * (i % 3)), y + Math.sin(a) * r * (0.56 + 0.1 * (i % 3)), r * 0.12, r * 0.05);
  }
}

/** A cattail in a cup: the mark of the shop. */
function emblem(c: C, x: number, y: number, s: number) {
  c.fillStyle = '#f4ecd8';
  c.beginPath(); c.arc(x, y, s, 0, 7); c.fill();
  c.fillStyle = '#2f5d50';
  c.beginPath(); c.moveTo(x - s * 0.42, y + s * 0.05); c.lineTo(x + s * 0.42, y + s * 0.05); c.lineTo(x + s * 0.3, y + s * 0.62); c.lineTo(x - s * 0.3, y + s * 0.62); c.fill();
  c.strokeStyle = '#2f5d50';
  c.lineWidth = s * 0.07;
  c.beginPath(); c.arc(x + s * 0.48, y + s * 0.3, s * 0.16, -1.4, 1.4); c.stroke();
  c.beginPath(); c.moveTo(x, y + s * 0.05); c.lineTo(x, y - s * 0.7); c.stroke();
  c.strokeStyle = '#6b4226';
  c.lineWidth = s * 0.17;
  c.lineCap = 'round';
  c.beginPath(); c.moveTo(x, y - s * 0.18); c.lineTo(x, y - s * 0.55); c.stroke();
  c.lineCap = 'butt';
}

/** The front of the coffee and doughnut shop: a name of our own, a lit window and a counter. */
function shop(c: C, w: number, h: number) {
  c.fillStyle = '#23463d';
  c.fillRect(0, 0, w, h);
  // The fascia with the name.
  c.fillStyle = '#2f5d50';
  c.fillRect(0, 0, w, h * 0.24);
  c.fillStyle = '#f4ecd8';
  c.fillRect(0, h * 0.24, w, 3);
  emblem(c, h * 0.13, h * 0.12, h * 0.095);
  c.fillStyle = '#f4ecd8';
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.font = `700 ${Math.round(h * 0.125)}px Georgia, "Times New Roman", serif`;
  c.fillText('Cattail Coffee', h * 0.27, h * 0.105, w * 0.6);
  c.font = `italic ${Math.round(h * 0.062)}px Georgia, "Times New Roman", serif`;
  c.fillStyle = '#e9c46a';
  c.fillText('& fresh doughnuts, since track C', h * 0.28, h * 0.195, w * 0.6);
  // The lit window.
  const [x0, y0, ww, wh] = [w * 0.04, h * 0.3, w * 0.62, h * 0.62];
  const g = c.createLinearGradient(0, y0, 0, y0 + wh);
  g.addColorStop(0, '#fff1c4');
  g.addColorStop(1, '#e9b66a');
  c.fillStyle = g;
  c.fillRect(x0, y0, ww, wh);
  // Shelves of doughnuts.
  const icing = ['#e58fa8', '#6b4226', '#f4ecd8', '#e9c46a', '#8fc6b5'];
  for (let row = 0; row < 2; row++) {
    const y = y0 + wh * (0.26 + row * 0.3);
    c.fillStyle = '#8a6a44';
    c.fillRect(x0 + 6, y + h * 0.065, ww * 0.62, 4);
    for (let i = 0; i < 6; i++) doughnut(c, x0 + ww * (0.06 + i * 0.1), y, h * 0.052, icing[(i + row * 2) % icing.length]);
  }
  // The coffee machine and cups.
  c.fillStyle = '#5d6468';
  c.fillRect(x0 + ww * 0.7, y0 + wh * 0.18, ww * 0.22, wh * 0.5);
  c.fillStyle = '#2b2f31';
  c.fillRect(x0 + ww * 0.73, y0 + wh * 0.4, ww * 0.16, wh * 0.2);
  c.fillStyle = '#f4ecd8';
  for (let i = 0; i < 3; i++) c.fillRect(x0 + ww * (0.71 + i * 0.07), y0 + wh * 0.08, ww * 0.045, wh * 0.09);
  // The counter.
  c.fillStyle = '#6b4226';
  c.fillRect(x0, y0 + wh * 0.78, ww, wh * 0.22);
  c.fillStyle = '#8a5a34';
  c.fillRect(x0, y0 + wh * 0.78, ww, 5);
  c.strokeStyle = '#1a332c';
  c.lineWidth = 5;
  c.strokeRect(x0, y0, ww, wh);
  c.beginPath(); c.moveTo(x0 + ww / 2, y0); c.lineTo(x0 + ww / 2, y0 + wh * 0.78); c.stroke();
  // The door, and the board with what there is.
  c.fillStyle = '#f7e3b0';
  c.fillRect(w * 0.7, h * 0.34, w * 0.11, h * 0.66);
  c.strokeRect(w * 0.7, h * 0.34, w * 0.11, h * 0.66);
  c.fillStyle = '#1a1c1b';
  c.fillRect(w * 0.845, h * 0.32, w * 0.135, h * 0.5);
  c.fillStyle = '#f4ecd8';
  c.font = `${Math.round(h * 0.05)}px "Marker Felt", "Comic Sans MS", cursive`;
  ['coffee', 'doughnuts', 'more coffee', 'no hurry:', 'next train', 'in 4 min'].forEach((t, i) => c.fillText(t, w * 0.855, h * (0.37 + i * 0.07), w * 0.115));
}

/** The coffee cart on the platform. */
function cart(c: C, w: number, h: number) {
  c.fillStyle = '#2f5d50';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#f4ecd8';
  c.fillRect(0, h * 0.3, w, 3);
  emblem(c, w * 0.5, h * 0.15, h * 0.11);
  c.fillStyle = '#f4ecd8';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `700 ${Math.round(h * 0.13)}px Georgia, serif`;
  c.fillText('Cattail Coffee', w / 2, h * 0.42, w * 0.9);
  c.font = `italic ${Math.round(h * 0.075)}px Georgia, serif`;
  c.fillStyle = '#e9c46a';
  c.fillText('coffee · doughnuts', w / 2, h * 0.54, w * 0.9);
  doughnut(c, w * 0.3, h * 0.78, h * 0.12, '#e58fa8');
  doughnut(c, w * 0.7, h * 0.78, h * 0.12, '#6b4226');
}

/** A pale clock face with black numerals. The hands are separate, and tell the player's own time. */
function clock(c: C, w: number) {
  const r = w / 2;
  c.fillStyle = '#d8c7a4';
  c.fillRect(0, 0, w, w);
  c.fillStyle = '#3b332a';
  c.beginPath(); c.arc(r, r, r * 0.97, 0, 7); c.fill();
  c.fillStyle = '#f6f1e2';
  c.beginPath(); c.arc(r, r, r * 0.88, 0, 7); c.fill();
  c.fillStyle = '#16181a';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `700 ${Math.round(r * 0.26)}px ${FONT}`;
  for (let n = 1; n <= 12; n++) {
    const a = (n / 12) * 6.2832;
    c.fillText(String(n), r + Math.sin(a) * r * 0.68, r - Math.cos(a) * r * 0.68 + r * 0.02);
  }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * 6.2832;
    c.save();
    c.translate(r + Math.sin(a) * r * 0.84, r - Math.cos(a) * r * 0.84);
    c.rotate(a);
    c.fillRect(-r * (i % 5 ? 0.006 : 0.016), -r * 0.03, r * (i % 5 ? 0.012 : 0.032), r * 0.06);
    c.restore();
  }
}

/** The sign of the paid car park. */
function parking(c: C, w: number, h: number) {
  c.fillStyle = '#1d4f91';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#ffffff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `700 ${Math.round(h * 0.42)}px ${FONT}`;
  c.fillText('P', w / 2, h * 0.27);
  c.font = `700 ${Math.round(h * 0.085)}px ${FONT}`;
  c.fillText('STATION', w / 2, h * 0.55);
  c.fillText('PARKING', w / 2, h * 0.65);
  c.fillStyle = '#f2c230';
  c.fillRect(w * 0.1, h * 0.73, w * 0.8, h * 0.2);
  c.fillStyle = '#1b1b1b';
  c.font = `700 ${Math.round(h * 0.07)}px ${FONT}`;
  c.fillText('PAY AT', w / 2, h * 0.79);
  c.fillText('THE GATE', w / 2, h * 0.87);
}

/** Every sign of the station on one picture. */
export function signs() {
  const a = new Atlas(2048, 1024);
  const px = (m: readonly [number, number], perMetre: number): [number, number] => [Math.round(m[0] * perMetre), Math.round(m[1] * perMetre)];
  for (const [name, track, to] of [
    ['name-2', 'Track 2', 'New York'], ['name-A', 'Track A', 'New York'], ['name-B', 'Track B', 'Newark · Trenton · the Shore'], ['name-3', 'Track 3', 'Newark · Trenton'],
    ['name-EF', 'Tracks E · F', 'Hoboken'], ['name-GH', 'Tracks G · H', 'Suffern · Spring Valley'],
  ]) a.add(name, ...px(SIGN.name, 152), named(track, to));
  a.add('plate', ...px(SIGN.plate, 150), (c, w, h) => {
    panel(c, w, h);
    c.textAlign = 'center';
    c.font = `600 ${Math.round(h * 0.62)}px ${FONT}`;
    c.fillText('Secaucus', w / 2, h * 0.57);
  });
  a.add('frieze', 1020, 96, letters([['SECAUCUS JUNCTION', 1]]));
  a.add('dedication', 1020, 128, letters([['FRANK R. LAUTENBERG RAIL STATION', 1.25], ['SECAUCUS JUNCTION', 1]]));
  a.add('shop', ...px(SIGN.shop, 110), shop);
  a.add('cart', 256, 245, cart);
  a.add('clock', 256, 256, (c, w) => clock(c, w));
  a.add('parking', 150, 210, parking);
  for (const [name, text, right] of [['way-up', 'Concourse · All trains', true], ['way-out', 'Exit · Buses · Parking', false]] as const) {
    a.add(name, ...px(SIGN.way, 150), (c, w, h) => {
      panel(c, w, h);
      c.font = `600 ${Math.round(h * 0.42)}px ${FONT}`;
      c.textAlign = right ? 'left' : 'right';
      c.fillText(text, right ? h * 0.3 : w - h * 0.3, h * 0.58, w - h * 1.6);
      arrow(c, right ? w - h * 0.6 : h * 0.6, h * 0.56, h * 0.3, right);
    });
  }
  // Where each car of a train stops: small white squares.
  for (let n = 1; n <= 10; n++) {
    a.add(`car${n}`, 48, 48, (c, w, h) => {
      c.fillStyle = '#f4f4f0';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#16181a';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = `700 34px ${FONT}`;
      c.fillText(String(n), w / 2, h / 2 + 2);
    });
  }
  // Plain colours, for frames and such.
  a.add('black', 16, 16, (c) => { c.fillStyle = '#121315'; c.fillRect(0, 0, 16, 16); });
  a.add('bronze', 16, 16, (c) => { c.fillStyle = '#5b5148'; c.fillRect(0, 0, 16, 16); });
  a.add('cream', 16, 16, (c) => { c.fillStyle = '#efe6cf'; c.fillRect(0, 0, 16, 16); });
  return a;
}
