import * as THREE from 'three';
import { canvas, random } from '../../textures';

/** Every surface of the station is drawn here, in the browser: nothing is downloaded. */

type C = CanvasRenderingContext2D;

export const SAND = '#d8c7a4';
const SAND_DARK = '#c2ae88';
const PINK = '#b98f84';
const TEAL = '#3f7f84';
export const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';

function speckle(c: C, amount: number, seed: number) {
  const { width, height } = c.canvas;
  const image = c.getImageData(0, 0, width, height);
  const r = random(seed);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = (r() - 0.5) * amount;
    for (let k = 0; k < 3; k++) image.data[i + k] += v;
  }
  c.putImageData(image, 0, 0);
}

/** Precast panels made to look like stone: `w` by `h` metres on the whole picture, joints every `course` m up and `stone` m along. */
function stonework(c: C, w: number, h: number, seed: number, course = 1.2, stone = 2.4, base = SAND) {
  const { width: W, height: H } = c.canvas;
  const [mx, my] = [W / w, H / h];
  c.fillStyle = base;
  c.fillRect(0, 0, W, H);
  const r = random(seed);
  for (let row = 0, y = 0; y < h; y += course, row++) {
    for (let x = row % 2 ? -stone / 2 : 0; x < w; x += stone) {
      const s = r();
      c.fillStyle = s < 0.5 ? `rgba(255,250,235,${0.1 * r()})` : `rgba(90,70,40,${0.09 * r()})`;
      c.fillRect(x * mx, H - (y + course) * my, stone * mx, course * my);
      c.fillStyle = 'rgba(70,55,35,0.38)';
      c.fillRect(x * mx, H - (y + course) * my, Math.max(mx * 0.035, 1), course * my);
    }
    c.fillStyle = 'rgba(70,55,35,0.42)';
    c.fillRect(0, H - y * my - 1, W, Math.max(my * 0.035, 1.5));
    c.fillStyle = 'rgba(255,250,238,0.25)';
    c.fillRect(0, H - y * my - 3, W, 1.5);
  }
}

/** Draw in metres from the lower left corner of a picture that shows `w` by `h` metres. */
function metres(c: C, w: number, h: number) {
  const { width: W, height: H } = c.canvas;
  const [mx, my] = [W / w, H / h];
  const box = (x: number, y: number, bw: number, bh: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(x * mx, H - (y + bh) * my, bw * mx, bh * my);
  };
  /** A window of small teal panes in a pale frame */
  const panes = (x: number, y: number, bw: number, bh: number, pane = 0.55, arch = false) => {
    c.save();
    c.beginPath();
    if (arch) {
      const r = (bw / 2) * mx;
      c.moveTo(x * mx, H - y * my);
      c.lineTo(x * mx, H - (y + bh) * my + (bw / 2) * my);
      c.ellipse((x + bw / 2) * mx, H - (y + bh) * my + (bw / 2) * my, r, (bw / 2) * my, 0, Math.PI, 0);
      c.lineTo((x + bw) * mx, H - y * my);
    } else c.rect(x * mx, H - (y + bh) * my, bw * mx, bh * my);
    c.closePath();
    c.fillStyle = '#efe9da';
    c.fill();
    c.clip();
    const g = c.createLinearGradient(0, H - (y + bh) * my, 0, H - y * my);
    g.addColorStop(0, '#7fb3b2');
    g.addColorStop(0.45, TEAL);
    g.addColorStop(1, '#274f55');
    c.fillStyle = g;
    c.fillRect((x + 0.1) * mx, H - (y + bh - 0.1) * my, (bw - 0.2) * mx, (bh - 0.2) * my);
    // A streak of sky, so that the glass does not look painted.
    c.fillStyle = 'rgba(255,255,255,0.13)';
    c.beginPath();
    c.moveTo((x + bw * 0.1) * mx, H - y * my); c.lineTo((x + bw * 0.55) * mx, H - (y + bh) * my);
    c.lineTo((x + bw * 0.8) * mx, H - (y + bh) * my); c.lineTo((x + bw * 0.35) * mx, H - y * my);
    c.fill();
    c.fillStyle = '#e9e2d0';
    const [nx, ny] = [Math.max(Math.round(bw / pane), 1), Math.max(Math.round(bh / pane), 1)];
    for (let i = 1; i < nx; i++) c.fillRect((x + (bw * i) / nx) * mx - 1, H - (y + bh) * my, 2, bh * my);
    for (let j = 1; j < ny; j++) c.fillRect(x * mx, H - (y + (bh * j) / ny) * my - 1, bw * mx, 2);
    c.restore();
    c.strokeStyle = 'rgba(60,45,25,0.5)';
    c.lineWidth = 1.5;
    if (!arch) c.strokeRect(x * mx, H - (y + bh) * my, bw * mx, bh * my);
  };
  /** A square sunk into the wall: the frame of a window that was never opened */
  const blind = (x: number, y: number, s: number, sh = s) => {
    box(x, y, s, sh, SAND_DARK);
    box(x, y + sh - 0.12, s, 0.12, 'rgba(60,45,25,0.45)');
    box(x, y, 0.08, sh, 'rgba(60,45,25,0.28)');
    box(x + s - 0.06, y, 0.06, sh, 'rgba(255,250,235,0.35)');
    box(x, y, s, 0.07, 'rgba(255,250,235,0.4)');
    box(x + 0.3, y + 0.3, s - 0.6, sh - 0.6, 'rgba(110,90,60,0.12)');
  };
  const cornice = (y: number, bh: number) => {
    box(0, y, w, bh, '#e4d6b8');
    box(0, y, w, bh * 0.22, 'rgba(60,45,25,0.5)');
    box(0, y + bh * 0.62, w, bh * 0.08, 'rgba(60,45,25,0.25)');
    box(0, y + bh * 0.9, w, bh * 0.1, 'rgba(255,252,240,0.5)');
  };
  return { box, panes, blind, cornice };
}

/** Plain wall, 4.8 m square. */
export const precast = () => canvas(512, 512, (c) => {
  stonework(c, 4.8, 4.8, 31);
  speckle(c, 14, 32);
});

/** The lower courses: dusky pink, as near the clock tower. */
export const pinkStone = () => canvas(512, 512, (c) => {
  stonework(c, 4.8, 4.8, 33, 0.6, 1.2, PINK);
  speckle(c, 14, 34);
});

/** Height of the upper storey of the long arm, m */
export const STOREY = 8.8;
/** One bay of the long arm above the platforms: a tall arched window between sunken squares. `w` is the bay in metres. */
export const armBay = (w: number) => canvas(512, 512, (c) => {
  stonework(c, w, STOREY, 35);
  const m = metres(c, w, STOREY);
  m.box(0, 0, w, 0.5, '#e4d6b8');
  m.box(0, 0.42, w, 0.08, 'rgba(60,45,25,0.4)');
  m.panes(w / 2 - 1.7, 1.3, 3.4, 5.9, 0.62, true);
  for (const x of [0.75, w - 0.75 - 1.7]) {
    m.blind(x, 1.5, 1.7);
    m.blind(x, 4.1, 1.7);
  }
  m.cornice(STOREY - 1, 1);
  speckle(c, 12, 36);
});

/** The band of square openings at platform level is real holes; this is the wall around them, one bay wide. */

/** Height of the cross arm's walls, from the underside of the wings to the roof, m */
export const TALL = 18.5;
/** One bay of the cross arm, 8.6 m wide: rows of sunken squares, and windows where the concourse is. */
export const crossBay = () => canvas(512, 1024, (c) => {
  const w = 8.6;
  stonework(c, w, TALL, 37);
  const m = metres(c, w, TALL);
  // Pink lower courses.
  for (let y = 0; y < 2.4; y += 0.6) m.box(0, y, w, 0.6, y % 1.2 ? 'rgba(170,110,100,0.5)' : 'rgba(160,100,92,0.6)');
  m.box(0, 2.4, w, 0.25, '#e4d6b8');
  m.box(0, 2.4, w, 0.06, 'rgba(60,45,25,0.4)');
  for (const x of [0.9, 4.8]) {
    m.blind(x, 3.6, 2.9, 2.4);
    m.panes(x, 7.6, 2.9, 4.6, 0.58);
    m.blind(x, 13.3, 2.9, 2.9);
  }
  m.box(0, 6.6, w, 0.3, '#e4d6b8');
  m.box(0, 6.6, w, 0.07, 'rgba(60,45,25,0.4)');
  m.cornice(TALL - 1.3, 1.3);
  speckle(c, 12, 38);
});

/** The clock tower's shaft: 6 m of wall on the picture, 12 m high, narrow sunken panels. */
export const towerWall = () => canvas(256, 512, (c) => {
  stonework(c, 6, 12, 39, 0.6, 1.5);
  const m = metres(c, 6, 12);
  m.blind(1.9, 1.2, 2.2, 4);
  m.blind(1.9, 6.6, 2.2, 4);
  speckle(c, 12, 40);
});

/** Standing-seam metal roof, 2.4 m square. */
export const seamed = () => canvas(256, 256, (c) => {
  c.fillStyle = '#dfe2e0';
  c.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 256 / 5) {
    c.fillStyle = 'rgba(40,50,55,0.35)';
    c.fillRect(x, 0, 2, 256);
    c.fillStyle = 'rgba(255,255,255,0.7)';
    c.fillRect(x + 2, 0, 2, 256);
  }
  speckle(c, 8, 41);
});

/** Glass in white glazing bars, 2.4 m square. */
export const glazing = () => canvas(256, 256, (c) => {
  const g = c.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, '#8fc0bd');
  g.addColorStop(1, '#3d7b80');
  c.fillStyle = g;
  c.fillRect(0, 0, 256, 256);
  c.fillStyle = '#f2f1ea';
  for (let i = 0; i < 2; i++) {
    c.fillRect(i * 128 - 4, 0, 8, 256);
    c.fillRect(0, i * 128 - 4, 256, 8);
  }
  c.fillRect(252, 0, 4, 256);
  c.fillRect(0, 252, 256, 4);
});

/** Platform paving, 2.4 m square: pink concrete pavers in a grid of grey bands. */
export const paving = () => canvas(512, 512, (c) => {
  const r = random(43);
  const n = 8;
  const s = 512 / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const grey = i === 0 || j === 0;
      const v = 0.9 + 0.2 * r();
      const [cr, cg, cb] = grey ? [150, 149, 146] : [196, 160, 148];
      c.fillStyle = `rgb(${cr * v},${cg * v},${cb * v})`;
      c.fillRect(i * s, j * s, s, s);
      c.strokeStyle = 'rgba(60,45,40,0.35)';
      c.lineWidth = 1.5;
      c.strokeRect(i * s + 0.5, j * s + 0.5, s, s);
    }
  }
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(50,40,35,${0.05 * r()})`;
    c.beginPath();
    c.ellipse(r() * 512, r() * 512, 10 + r() * 50, 6 + r() * 20, r() * 3, 0, 7);
    c.fill();
  }
  speckle(c, 18, 44);
});

/** Width of the platform edge that has its own picture, m */
export const EDGE = 1.5;
/** The platform edge, 9.6 m of it: bumpy yellow tiles, then the words that are painted behind them. The track is at the top. */
export const edge = () => {
  const t = canvas(2048, 320, (c) => {
    const tile = 0.62 * (320 / EDGE);
    c.fillStyle = '#e2b21c';
    c.fillRect(0, 0, 2048, tile);
    c.fillStyle = 'rgba(120,85,0,0.4)';
    for (let x = 6; x < 2048; x += 11) for (let y = 6; y < tile - 4; y += 11) { c.beginPath(); c.arc(x, y, 3.2, 0, 7); c.fill(); }
    c.fillStyle = 'rgba(255,235,150,0.55)';
    for (let x = 5; x < 2048; x += 11) for (let y = 5; y < tile - 4; y += 11) { c.beginPath(); c.arc(x, y, 1.6, 0, 7); c.fill(); }
    c.fillStyle = 'rgba(80,60,20,0.5)';
    for (let x = 0; x < 2048; x += 2048 / 16) c.fillRect(x, 0, 2, tile);
    c.fillRect(0, tile - 3, 2048, 3);
    c.fillStyle = '#e8bb25';
    c.font = `700 62px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.save();
    // Read by someone standing on the platform, facing the track.
    c.fillText('STAND  BEHIND  YELLOW  LINE', 1024, tile + (320 - tile) * 0.52);
    c.restore();
  });
  return t;
};

/** Slatted metal ceiling under the building, 2.4 m square. */
export const slats = () => canvas(256, 256, (c) => {
  c.fillStyle = '#4d4a45';
  c.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    c.fillStyle = '#8b877e';
    c.fillRect(0, y, 256, 10);
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.fillRect(0, y, 256, 2);
  }
  speckle(c, 8, 45);
});

/** Steel grating of the walkway between tracks B and 3, 1.2 m square. */
export const grating = () => canvas(128, 128, (c) => {
  c.fillStyle = '#55585a';
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = '#2c2e30';
  for (let y = 0; y < 128; y += 8) c.fillRect(0, y, 128, 4);
  c.fillStyle = '#74787a';
  for (let x = 0; x < 128; x += 32) c.fillRect(x, 0, 3, 128);
});

/** The wall that faces the platforms under the cross arm, one bay of 10.3 m and 5.3 m high: cream panels, and the glazed doors of the waiting rooms. */
export const waiting = () => canvas(1024, 512, (c) => {
  const [w, h] = [10.3, 5.3];
  stonework(c, w, h, 47, 1.325, 2.575, '#e6dcc4');
  const m = metres(c, w, h);
  m.box(0, 0, w, 0.5, '#8d5b4c');
  m.box(0, 0.5, w, 0.05, 'rgba(40,25,15,0.5)');
  // Glazed front of a waiting room, lit from inside.
  m.box(2.2, 0, 5.9, 3.3, '#3b3d3e');
  const { width: W, height: H } = c.canvas;
  const g = c.createLinearGradient(0, H - (3.2 / h) * H, 0, H);
  g.addColorStop(0, '#fff3cf');
  g.addColorStop(1, '#b89a6a');
  c.fillStyle = g;
  c.fillRect((2.35 / w) * W, H - (3.15 / h) * H, (5.6 / w) * W, (3.15 / h) * H);
  // People-sized shadows of benches inside.
  m.box(2.7, 0, 1.6, 0.9, 'rgba(90,60,30,0.55)');
  m.box(5.9, 0, 1.6, 0.9, 'rgba(90,60,30,0.55)');
  for (let x = 2.35; x < 8; x += 1.4) m.box(x - 0.04, 0, 0.08, 3.2, '#2c2e2f');
  m.box(2.2, 2.3, 5.9, 0.1, '#2c2e2f');
  m.box(4.4, 0, 0.06, 2.3, '#2c2e2f');
  m.cornice(h - 0.5, 0.5);
  speckle(c, 10, 48);
});

/** Bare concrete of the undersides and columns. */
export const beton = () => canvas(256, 256, (c) => {
  c.fillStyle = '#b3ada0';
  c.fillRect(0, 0, 256, 256);
  const r = random(49);
  for (let i = 0; i < 60; i++) {
    c.fillStyle = `rgba(${r() > 0.5 ? '235,230,215' : '60,55,45'},${0.07 * r()})`;
    c.beginPath();
    c.ellipse(r() * 256, r() * 256, 8 + r() * 50, 8 + r() * 30, r() * 3, 0, 7);
    c.fill();
  }
  // Marks of the boards it was cast against.
  c.fillStyle = 'rgba(50,45,35,0.16)';
  for (let y = 0; y < 256; y += 64) c.fillRect(0, y, 256, 2);
  speckle(c, 20, 50);
});

/** A picture cut into named pieces, so that many signs share one texture. */
export class Atlas {
  private readonly el = document.createElement('canvas');
  private readonly c: C;
  private x = 0;
  private y = 0;
  private row = 0;
  private readonly pieces = new Map<string, [number, number, number, number]>();
  private made: THREE.CanvasTexture | null = null;

  constructor(private readonly w: number, private readonly h: number) {
    [this.el.width, this.el.height] = [w, h];
    this.c = this.el.getContext('2d')!;
  }

  /** Draw a piece `pw` by `ph` pixels; the drawing starts at its own top left corner. */
  add(name: string, pw: number, ph: number, draw: (c: C, w: number, h: number) => void) {
    if (this.x + pw > this.w) [this.x, this.y, this.row] = [0, this.y + this.row + 4, 0];
    if (this.y + ph > this.h) throw new Error(`No room for ${name}`);
    const { c } = this;
    c.save();
    c.translate(this.x, this.y);
    c.beginPath();
    c.rect(0, 0, pw, ph);
    c.clip();
    draw(c, pw, ph);
    c.restore();
    // Left, bottom, right, top, as a texture counts.
    this.pieces.set(name, [(this.x + 0.5) / this.w, 1 - (this.y + ph - 0.5) / this.h, (this.x + pw - 0.5) / this.w, 1 - (this.y + 0.5) / this.h]);
    this.x += pw + 4;
    this.row = Math.max(this.row, ph);
  }

  uv(name: string): [number, number, number, number] {
    const p = this.pieces.get(name);
    if (!p) throw new Error(`No picture called ${name}`);
    return p;
  }

  get texture() {
    if (!this.made) {
      const t = new THREE.CanvasTexture(this.el);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      this.made = t;
    }
    return this.made;
  }
}
