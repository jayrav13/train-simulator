import { Atlas } from './paint';

/**
 * Railway posters of our own, in the manner of the 1930s, for the places the simulator's lines run to.
 * Each is drawn in a box that is 1 wide and 1 high, with y down.
 */

type C = CanvasRenderingContext2D;
interface Poster { title: string; line: string; ink: string; paper: string; sky: [string, string]; scene: (p: Pen) => void }

/** Draws flat shapes in the picture's own box. */
class Pen {
  constructor(readonly c: C, private readonly w: number, private readonly h: number) {}

  shape(color: string, pts: number[]) {
    const { c, w, h } = this;
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i] * w, pts[i + 1] * h);
    c.fill();
  }

  box(color: string, x: number, y: number, bw: number, bh: number) { this.shape(color, [x, y, x + bw, y, x + bw, y + bh, x, y + bh]); }

  disc(color: string, x: number, y: number, r: number, squash = 1) {
    const { c, w, h } = this;
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x * w, y * h, r * w, r * w * squash, 0, 0, 7);
    c.fill();
  }

  /** A line of hills or water from `y`, wavy by `rise`, down to the bottom. */
  land(color: string, y: number, rise: number, waves: number, shift = 0) {
    const pts = [0, 1];
    for (let x = 0; x <= 1.001; x += 0.05) pts.push(x, y - rise * (0.5 + 0.5 * Math.sin(x * waves * 6.283 + shift)));
    this.shape(color, [...pts, 1, 1]);
  }

  /** Rays from a sun. */
  rays(color: string, x: number, y: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / n) * Math.PI;
      const b = a + (0.5 / n) * Math.PI;
      this.shape(color, [x, y, x + Math.cos(a) * 2, y + Math.sin(a) * 2, x + Math.cos(b) * 2, y + Math.sin(b) * 2]);
    }
  }

  /** A row of buildings with lit windows. */
  town(color: string, x0: number, x1: number, base: number, heights: number[], lit?: string) {
    const bw = (x1 - x0) / heights.length;
    heights.forEach((t, i) => {
      this.box(color, x0 + i * bw, base - t, bw * 0.92, t);
      if (!lit) return;
      for (let y = base - t + 0.02; y < base - 0.02; y += 0.035) for (let k = 0; k < 2; k++) if ((i * 7 + Math.round(y * 100) + k) % 3) this.box(lit, x0 + i * bw + bw * (0.18 + 0.4 * k), y, bw * 0.2, 0.014);
    });
  }

  /** A train seen from the side, running right. */
  train(color: string, x: number, y: number, len: number, stripe: string) {
    const t = 0.035;
    this.shape(color, [x, y, x + len - 0.03, y, x + len, y + t * 0.6, x + len, y + t, x, y + t]);
    this.box(stripe, x, y + t * 0.45, len - 0.012, t * 0.16);
  }

  /** A cattail: a stalk with a brown head. */
  reed(x: number, y: number, tall: number, lean = 0, head = '#5b3a24') {
    const { c, w, h } = this;
    c.strokeStyle = '#3d5a34';
    c.lineWidth = Math.max(w * 0.008, 1);
    c.beginPath();
    c.moveTo(x * w, y * h);
    c.quadraticCurveTo((x + lean * 0.3) * w, (y - tall * 0.6) * h, (x + lean) * w, (y - tall) * h);
    c.stroke();
    c.strokeStyle = head;
    c.lineWidth = Math.max(w * 0.028, 2);
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo((x + lean * 0.86) * w, (y - tall * 0.9) * h);
    c.lineTo((x + lean * 0.62) * w, (y - tall * 0.68) * h);
    c.stroke();
    c.lineCap = 'butt';
  }
}

const POSTERS: Poster[] = [
  { title: 'TRENTON', line: 'The capital, by rail', ink: '#7a2e1d', paper: '#f2e6c8', sky: ['#f6c56b', '#f4e3b0'], scene: (p) => {
    p.rays('rgba(255,255,255,0.25)', 0.5, 0.62, 9);
    p.box('#d9b77a', 0.14, 0.52, 0.72, 0.2);
    p.box('#c9a15f', 0.3, 0.42, 0.4, 0.12);
    for (let x = 0.33; x < 0.68; x += 0.05) p.box('#f2e6c8', x, 0.44, 0.018, 0.1);
    p.box('#b88d4b', 0.41, 0.33, 0.18, 0.1);
    p.disc('#e3a52a', 0.5, 0.33, 0.1, 1.1);
    p.box('#f6c56b', 0.3, 0.33, 0.4, 0.004);
    p.box('#e3a52a', 0.492, 0.14, 0.016, 0.1);
    p.land('#5f8f9b', 0.78, 0.02, 3);
    p.land('#3f6e7d', 0.86, 0.02, 2, 1);
  } },
  { title: 'PRINCETON JCT.', line: 'Change for the Dinky', ink: '#2f4d2c', paper: '#efe7cf', sky: ['#9fc7d8', '#e9e6c9'], scene: (p) => {
    p.land('#8fb07a', 0.6, 0.08, 1.5);
    p.box('#b9a98c', 0.56, 0.26, 0.12, 0.4);
    p.shape('#a39274', [0.56, 0.26, 0.58, 0.2, 0.6, 0.26, 0.64, 0.26, 0.66, 0.2, 0.68, 0.26]);
    p.box('#5d5340', 0.6, 0.34, 0.04, 0.1);
    for (const [x, r] of [[0.2, 0.15], [0.38, 0.11], [0.84, 0.14]]) { p.disc('#d98a3a', x, 0.5, r); p.box('#5b3a24', x - 0.012, 0.5, 0.024, 0.2); }
    p.land('#4f7a45', 0.74, 0.03, 2, 2);
    p.train('#f2e6c8', 0.1, 0.71, 0.42, '#b23a2a');
    p.box('#3b3b3b', 0, 0.75, 1, 0.012);
  } },
  { title: 'NEW BRUNSWICK', line: 'Over the Raritan', ink: '#1f4660', paper: '#eee9d8', sky: ['#7fb2cf', '#dfe9e2'], scene: (p) => {
    p.land('#6f9a6a', 0.55, 0.1, 1.2, 1);
    p.box('#c9b99a', 0, 0.44, 1, 0.07);
    for (let x = -0.05; x < 1; x += 0.22) {
      p.box('#b7a685', x + 0.17, 0.5, 0.05, 0.36);
      p.disc('#7fb2cf', x + 0.085, 0.62, 0.085, 1.3);
    }
    p.land('#3d7fa3', 0.8, 0.015, 4);
    p.land('#2d6688', 0.9, 0.015, 3, 2);
    p.train('#b23a2a', 0.3, 0.405, 0.55, '#f2e6c8');
  } },
  { title: 'NEWARK', line: 'Gateway to everywhere', ink: '#0e4f57', paper: '#f1e8cf', sky: ['#f1a45a', '#f6dfa6'], scene: (p) => {
    p.disc('#fbe9b5', 0.72, 0.3, 0.13);
    p.town('#1f6b73', 0.02, 0.98, 0.7, [0.2, 0.34, 0.26, 0.44, 0.3, 0.22, 0.36, 0.25], '#f6dfa6');
    for (const x of [0.2, 0.62]) { p.box('#0c3d44', x, 0.3, 0.035, 0.45); p.box('#0c3d44', x + 0.12, 0.3, 0.035, 0.45); p.box('#0c3d44', x, 0.3, 0.155, 0.03); }
    p.box('#0c3d44', 0.2, 0.52, 0.57, 0.035);
    p.land('#4f8f96', 0.8, 0.012, 5);
    p.land('#2d6a72', 0.9, 0.012, 3, 1);
  } },
  { title: 'NEWARK AIRPORT', line: 'From train to plane', ink: '#283a6b', paper: '#eeeadb', sky: ['#5e8fd0', '#d9e6ee'], scene: (p) => {
    p.disc('rgba(255,255,255,0.8)', 0.25, 0.3, 0.14, 0.4);
    p.disc('rgba(255,255,255,0.8)', 0.7, 0.46, 0.2, 0.3);
    p.shape('#f2efe4', [0.2, 0.25, 0.75, 0.13, 0.82, 0.14, 0.8, 0.18, 0.3, 0.31]);
    p.shape('#c33b2e', [0.45, 0.22, 0.32, 0.4, 0.4, 0.4, 0.6, 0.2]);
    p.shape('#c33b2e', [0.74, 0.14, 0.72, 0.04, 0.78, 0.04, 0.82, 0.14]);
    p.land('#6f9a6a', 0.72, 0.02, 2);
    p.box('#8d8d86', 0, 0.76, 1, 0.03);
    p.train('#283a6b', 0.05, 0.725, 0.6, '#f2efe4');
  } },
  { title: 'SECAUCUS', line: 'Change here for everywhere', ink: '#5b3a24', paper: '#f0e8d0', sky: ['#f0b48a', '#f4e6bf'], scene: (p) => {
    p.disc('#f8e2a6', 0.3, 0.42, 0.12);
    // The rotunda roof behind the marsh.
    p.box('#d8c7a4', 0.5, 0.48, 0.44, 0.12);
    p.shape('#e6e8e4', [0.54, 0.48, 0.64, 0.36, 0.8, 0.36, 0.9, 0.48]);
    p.shape('#8fc0bd', [0.66, 0.36, 0.72, 0.3, 0.78, 0.36]);
    p.land('#7f9a5d', 0.64, 0.02, 3);
    p.land('#4f7f8c', 0.74, 0.012, 4, 1);
    p.land('#5f7d45', 0.92, 0.03, 5, 2);
    for (const [x, t, l] of [[0.1, 0.5, 0.03], [0.2, 0.62, -0.02], [0.3, 0.44, 0.04], [0.43, 0.56, 0.01], [0.86, 0.5, -0.04], [0.93, 0.4, 0.02]]) p.reed(x, 0.98, t, l);
  } },
  { title: 'NEW YORK', line: 'Twenty minutes from here', ink: '#f2c230', paper: '#182a4a', sky: ['#14213f', '#3b4f86'], scene: (p) => {
    p.rays('rgba(242,194,48,0.14)', 0.52, 0.7, 11);
    p.town('#0c1730', 0, 1, 0.82, [0.2, 0.3, 0.24, 0.4, 0.3, 0.5, 0.34, 0.26, 0.38, 0.22], '#f2c230');
    p.box('#22355f', 0.44, 0.3, 0.16, 0.52);
    p.box('#22355f', 0.47, 0.2, 0.1, 0.12);
    p.box('#22355f', 0.5, 0.13, 0.04, 0.08);
    p.box('#f2c230', 0.517, 0.03, 0.006, 0.1);
    for (let y = 0.33; y < 0.8; y += 0.04) for (let x = 0.455; x < 0.59; x += 0.03) if ((Math.round(y * 100) + Math.round(x * 100)) % 4) p.box('#f2c230', x, y, 0.014, 0.016);
    p.land('#0a1226', 0.88, 0.01, 3);
  } },
  { title: 'HAMILTON', line: 'Park, ride, and be home early', ink: '#345c2e', paper: '#f1ead2', sky: ['#8fc3e0', '#f1eccf'], scene: (p) => {
    p.disc('#fff6cf', 0.76, 0.24, 0.09);
    p.land('#a9c486', 0.56, 0.06, 1);
    p.land('#88ab64', 0.66, 0.04, 2, 2);
    p.box('#5b3a24', 0.27, 0.36, 0.035, 0.3);
    p.disc('#3f7a3a', 0.29, 0.34, 0.16);
    p.disc('#4f8f47', 0.22, 0.4, 0.09);
    p.land('#6d9150', 0.8, 0.02, 3, 1);
    p.train('#b23a2a', 0.42, 0.72, 0.5, '#f1ead2');
    p.box('#4d4d48', 0, 0.76, 1, 0.012);
  } },
  { title: 'SAN FRANCISCO', line: 'The Peninsula line ends here', ink: '#b03a23', paper: '#efe6d0', sky: ['#3f8b93', '#e9dcc0'], scene: (p) => {
    p.land('#6f8f86', 0.6, 0.12, 0.8, 2);
    p.box('#c2452b', 0.22, 0.12, 0.05, 0.7);
    p.box('#c2452b', 0.7, 0.2, 0.04, 0.62);
    for (const y of [0.2, 0.3, 0.4]) p.box('#c2452b', 0.2, y, 0.09, 0.02);
    p.box('#c2452b', 0, 0.56, 1, 0.025);
    // The cables.
    p.shape('#c2452b', [0.245, 0.13, 0.48, 0.5, 0.72, 0.21, 0.72, 0.225, 0.48, 0.52, 0.245, 0.15]);
    p.shape('#c2452b', [0, 0.36, 0.245, 0.13, 0.245, 0.15, 0, 0.385]);
    p.disc('rgba(255,255,255,0.75)', 0.3, 0.66, 0.3, 0.22);
    p.disc('rgba(255,255,255,0.75)', 0.75, 0.7, 0.3, 0.2);
    p.land('#2f6f78', 0.9, 0.02, 3);
  } },
  { title: 'SAN JOSE', line: 'Sunshine at the end of the line', ink: '#a4541c', paper: '#f4e9c9', sky: ['#f3a53c', '#f9e2a2'], scene: (p) => {
    p.disc('#fdf0c2', 0.5, 0.36, 0.15);
    p.land('#c98b4a', 0.58, 0.1, 1.3);
    p.land('#a86f38', 0.66, 0.05, 2, 1);
    p.box('#f2e2c0', 0.34, 0.5, 0.36, 0.22);
    p.box('#f2e2c0', 0.47, 0.36, 0.1, 0.2);
    p.shape('#b5532c', [0.45, 0.36, 0.52, 0.29, 0.59, 0.36]);
    p.shape('#b5532c', [0.32, 0.5, 0.36, 0.46, 0.68, 0.46, 0.72, 0.5]);
    for (let x = 0.38; x < 0.68; x += 0.07) p.disc('#7a4a2a', x, 0.66, 0.022, 1.6);
    for (const x of [0.16, 0.86]) {
      p.box('#5b3a24', x, 0.34, 0.016, 0.42);
      for (let a = 0; a < 7; a++) p.shape('#3f7a3a', [x + 0.008, 0.34, x + 0.008 + Math.cos(a * 0.9) * 0.13, 0.34 - Math.sin(a * 0.9) * 0.1 + 0.04, x + 0.008 + Math.cos(a * 0.9) * 0.07, 0.34 - Math.sin(a * 0.9) * 0.09]);
    }
    p.land('#7f5a2c', 0.8, 0.015, 3);
  } },
  { title: 'PALO ALTO', line: 'Meet under the tall tree', ink: '#2b4a35', paper: '#efe8d2', sky: ['#a7d0d8', '#f0ead0'], scene: (p) => {
    p.land('#b9c9a0', 0.6, 0.07, 1.4, 1);
    p.box('#6b3f26', 0.47, 0.2, 0.05, 0.56);
    for (let i = 0; i < 7; i++) {
      const y = 0.08 + i * 0.075;
      const half = 0.06 + i * 0.03;
      p.shape(i % 2 ? '#2f6a3c' : '#3b7d48', [0.495, y, 0.495 - half, y + 0.13, 0.495 + half, y + 0.13]);
    }
    p.land('#7f9f63', 0.76, 0.02, 2);
    p.train('#c33b2e', 0.02, 0.73, 0.4, '#f2efe4');
    p.box('#4d4d48', 0, 0.77, 1, 0.012);
  } },
  { title: 'THE PENINSULA', line: 'Bay on one side, hills on the other', ink: '#27506b', paper: '#eee8d6', sky: ['#f2b98a', '#f3e7c6'], scene: (p) => {
    p.disc('#fff1c9', 0.2, 0.3, 0.08);
    p.land('#8a7fa6', 0.5, 0.16, 1.1);
    p.land('#6a8f6a', 0.6, 0.1, 1.6, 2);
    p.land('#4a86a8', 0.7, 0.008, 5);
    p.shape('#f2efe4', [0.62, 0.66, 0.66, 0.58, 0.67, 0.66]);
    p.shape('#f2efe4', [0.8, 0.68, 0.83, 0.62, 0.84, 0.68]);
    p.land('#55784a', 0.86, 0.03, 2, 1);
    p.train('#c33b2e', 0.3, 0.8, 0.6, '#f2efe4');
    p.box('#4d4d48', 0, 0.84, 1, 0.012);
  } },
  { title: 'BALTIMORE', line: 'Harbour city, down the line', ink: '#7b2d2b', paper: '#f0e7d0', sky: ['#e58f5c', '#f3dfae'], scene: (p) => {
    p.disc('#fbe6b0', 0.78, 0.34, 0.1);
    p.town('#8f4a3c', 0, 1, 0.66, [0.16, 0.16, 0.2, 0.16, 0.18, 0.16, 0.2, 0.16, 0.16], '#f3dfae');
    p.box('#3b2a25', 0.27, 0.16, 0.012, 0.58);
    p.box('#3b2a25', 0.2, 0.3, 0.15, 0.008);
    p.shape('#f2efe4', [0.283, 0.18, 0.4, 0.5, 0.283, 0.5]);
    p.shape('#e6e0cc', [0.265, 0.24, 0.16, 0.5, 0.265, 0.5]);
    p.shape('#3b2a25', [0.12, 0.72, 0.46, 0.72, 0.42, 0.79, 0.16, 0.79]);
    p.land('#4a7f96', 0.8, 0.012, 5);
    p.land('#2f6078', 0.9, 0.012, 3, 2);
  } },
  { title: 'THE MEADOWLANDS', line: 'Look out of the window', ink: '#3f5a2c', paper: '#f1ead0', sky: ['#f6c76e', '#f6ecc6'], scene: (p) => {
    p.disc('#fff3c4', 0.62, 0.52, 0.16);
    p.land('#b8a15a', 0.6, 0.015, 3);
    p.land('#6f95a0', 0.7, 0.01, 4, 1);
    // An egret, standing.
    p.box('#fbfaf2', 0.5, 0.6, 0.008, 0.18);
    p.box('#fbfaf2', 0.53, 0.6, 0.008, 0.18);
    p.disc('#fbfaf2', 0.5, 0.56, 0.07, 0.6);
    p.shape('#fbfaf2', [0.54, 0.54, 0.6, 0.36, 0.62, 0.37, 0.58, 0.56]);
    p.disc('#fbfaf2', 0.615, 0.36, 0.022);
    p.shape('#e3a52a', [0.63, 0.355, 0.71, 0.37, 0.63, 0.372]);
    p.land('#7c9550', 0.9, 0.03, 4, 2);
    for (const [x, t, l] of [[0.08, 0.5, 0.03], [0.18, 0.38, -0.02], [0.28, 0.46, 0.03], [0.82, 0.52, -0.03], [0.92, 0.4, 0.02]]) p.reed(x, 0.98, t, l);
  } },
  { title: 'RIDE THE CORRIDOR', line: 'Trenton · Newark · New York', ink: '#f2efe4', paper: '#20324f', sky: ['#20324f', '#3d6a8f'], scene: (p) => {
    p.rays('rgba(255,255,255,0.07)', 0.5, 0.5, 14);
    // An electric locomotive, head on.
    p.shape('#c9ced3', [0.3, 0.76, 0.3, 0.34, 0.36, 0.24, 0.64, 0.24, 0.7, 0.34, 0.7, 0.76]);
    p.shape('#1b2a44', [0.34, 0.36, 0.38, 0.28, 0.62, 0.28, 0.66, 0.36, 0.66, 0.46, 0.34, 0.46]);
    p.box('#c33b2e', 0.3, 0.52, 0.4, 0.05);
    p.box('#27508a', 0.3, 0.57, 0.4, 0.05);
    p.disc('#fff3c4', 0.38, 0.68, 0.028);
    p.disc('#fff3c4', 0.62, 0.68, 0.028);
    p.disc('#fff3c4', 0.5, 0.26, 0.02);
    p.box('#111a2c', 0.33, 0.76, 0.34, 0.05);
    p.shape('#9aa2aa', [0.36, 0.24, 0.5, 0.1, 0.64, 0.24, 0.62, 0.24, 0.5, 0.125, 0.38, 0.24]);
    p.box('#9aa2aa', 0.4, 0.1, 0.2, 0.012);
    p.shape('#6b6f72', [0.42, 0.81, 0.1, 1, 0.16, 1, 0.45, 0.81]);
    p.shape('#6b6f72', [0.58, 0.81, 0.9, 1, 0.84, 1, 0.55, 0.81]);
  } },
];

/** Size of one poster on its picture, pixels */
const [W, H] = [200, 300];
/** And as it hangs, m */
export const POSTER = { wide: 1.5, high: 2.25 };
export const POSTER_COUNT = POSTERS.length;
export const posterName = (i: number) => `poster${((i % POSTERS.length) + POSTERS.length) % POSTERS.length}`;

/** All posters on one picture. */
export function posters() {
  const atlas = new Atlas(1024, 1024);
  POSTERS.forEach((p, i) => atlas.add(posterName(i), W, H, (c, w, h) => {
    c.fillStyle = p.paper;
    c.fillRect(0, 0, w, h);
    const [m, ph] = [9, Math.round(h * 0.7)];
    c.save();
    c.beginPath();
    c.rect(m, m, w - 2 * m, ph);
    c.clip();
    c.translate(m, m);
    const sky = c.createLinearGradient(0, 0, 0, ph);
    sky.addColorStop(0, p.sky[0]);
    sky.addColorStop(1, p.sky[1]);
    c.fillStyle = sky;
    c.fillRect(0, 0, w, ph);
    p.scene(new Pen(c, w - 2 * m, ph));
    c.restore();
    c.fillStyle = p.ink;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 30px "Gill Sans", "Futura", "Trebuchet MS", "Helvetica Neue", Arial, sans-serif';
    c.fillText(p.title, w / 2, m + ph + 30, w - 2 * m - 6);
    c.font = 'italic 13px Georgia, "Times New Roman", serif';
    c.fillText(p.line, w / 2, m + ph + 56, w - 2 * m - 6);
    c.fillRect(m + 30, m + ph + 68, w - 2 * m - 60, 1.5);
    c.font = '600 8.5px "Gill Sans", "Trebuchet MS", Arial, sans-serif';
    c.fillText('GO BY TRAIN', w / 2, m + ph + 77);
  }));
  return atlas;
}
