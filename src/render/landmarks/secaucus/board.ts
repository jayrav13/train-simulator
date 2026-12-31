import * as THREE from 'three';
import { FONT } from './paint';

/**
 * The departure boards: rows of flaps that turn over with a rattle. The real ones hang in the concourse; ours
 * also hang over the platforms, where a driver can see them. All boards show the same picture.
 */

/** A board as it hangs, m */
export const BOARD = { wide: 6, high: 2.7 };
const [W, H] = [1024, 460];
const ROWS = 6;
/** Letters in the line of single flaps along the bottom */
export const MESSAGE = 34;
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ';

/** A line, the colour of its flaps, and where its trains go from here: [place, track]. */
const LINES: { color: string; ink: string; to: [string, string][] }[] = [
  { color: '#c6283a', ink: '#fff', to: [['NEW YORK', '2'], ['TRENTON', '3'], ['NEW YORK', 'A'], ['NEW BRUNSWICK', 'B'], ['NEW YORK', '2'], ['TRENTON', '3']] },
  { color: '#2f9bd6', ink: '#fff', to: [['LONG BRANCH', 'B'], ['BAY HEAD', '3'], ['NEW YORK', 'A']] },
  { color: '#2f9a55', ink: '#fff', to: [['DOVER', 'B'], ['NEW YORK', 'A']] },
  { color: '#8a2f3f', ink: '#fff', to: [['MONTCLAIR', 'B']] },
  { color: '#e9c21d', ink: '#111', to: [['SUFFERN', 'H'], ['HOBOKEN', 'E']] },
  { color: '#d9d9d2', ink: '#111', to: [['WALDWICK', 'G'], ['HOBOKEN', 'F']] },
  { color: '#8b3b93', ink: '#fff', to: [['SPRING VALLEY', 'H'], ['HOBOKEN', 'E']] },
];
/** What the line of single flaps says when nothing else is going on */
const TIPS = [
  'CHANGE HERE FOR HOBOKEN', 'NEW YORK: TRACKS 2 AND A', 'THERE IS NO TRACK 1, C OR D', 'MIND THE GAP', 'TRAINS TO THE SHORE: TRACK B',
  'HAVE A GOOD DAY', 'THE CATTAIL IS 30 FEET TALL', 'DOUGHNUTS ON THE NORTH PLATFORM',
];

interface Row { minutes: number; to: string; track: string; status: string; line: number; own?: boolean }
/** One field of flaps: what it showed, what it will show, and when each of its flaps comes to rest. */
interface Field { now: string; next: string; from: number; rest: number }

const pad = (s: string, n: number) => s.slice(0, n).padEnd(n);
const clock = (minutes: number) => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60) % 12 || 12;
  return `${String(h).padStart(2)}:${String(m % 60).padStart(2, '0')}`;
};

export class Board {
  readonly texture: THREE.CanvasTexture;
  private readonly c: CanvasRenderingContext2D;
  private readonly rows: Row[] = [];
  private readonly fields: Field[][] = [];
  private readonly message: Field = { now: pad('', MESSAGE), next: pad('WELCOME TO SECAUCUS JUNCTION', MESSAGE), from: 0, rest: 2 };
  private seed = 7;
  private drawn = -1;
  private nextLeave = 14;
  private nextTip = 9;
  private tip = 0;
  private busy = true;

  constructor(private readonly minutesNow: () => number = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }) {
    const el = document.createElement('canvas');
    [el.width, el.height] = [W, H];
    this.c = el.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(el);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    let at = this.minutesNow() + 2;
    for (let i = 0; i < ROWS; i++) {
      at += 1 + Math.floor(this.random() * 5);
      this.rows.push(this.invent(at));
      this.fields.push(this.texts(this.rows[i]).map((t) => ({ now: t, next: t, from: 0, rest: 0 })));
    }
    this.draw(0);
  }

  private random() {
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 2147483647;
  }

  private invent(minutes: number): Row {
    const line = Math.floor(this.random() * LINES.length);
    const [to, track] = LINES[line].to[Math.floor(this.random() * LINES[line].to.length)];
    const r = this.random();
    return { minutes, to, track, status: r < 0.72 ? 'ON TIME' : r < 0.9 ? 'ALL ABOARD' : `${2 + Math.floor(this.random() * 7)} MIN LATE`, line };
  }

  private texts = (r: Row) => [r.own ? '  NOW' : clock(r.minutes), r.to, pad(r.track, 1), pad(r.status, 11)];

  /** Turn a row over to something new, its flaps coming to rest one after another. */
  private turn(i: number, row: Row, t: number, delay = 0) {
    this.rows[i] = row;
    this.texts(row).forEach((text, k) => {
      const f = this.fields[i][k];
      if (f.next === text) return;
      Object.assign(f, { now: f.next, next: text, from: t + delay + k * 0.12, rest: t + delay + k * 0.12 + 0.7 + 0.25 * this.random() });
    });
    this.busy = true;
  }

  /** Say something on the line of single flaps. */
  say(text: string, t: number) {
    const next = pad(text.toUpperCase(), MESSAGE);
    if (next === this.message.next) return;
    Object.assign(this.message, { now: this.message.next, next, from: t, rest: t + 1.5 });
    this.nextTip = t + 16;
    this.busy = true;
  }

  /** The player's own train goes to the top, in gold. */
  welcome(to: string, track: string, status: string, t: number) {
    if (this.rows[0].own) return;
    for (let i = ROWS - 1; i > 0; i--) this.turn(i, this.rows[i - 1], t, i * 0.18);
    this.turn(0, { minutes: 0, to: to.toUpperCase(), track, status, line: 0, own: true }, t);
  }

  /** The top row leaves, and the others move up. */
  leave(t: number) {
    const last = this.rows[ROWS - 1];
    for (let i = 0; i < ROWS - 1; i++) this.turn(i, this.rows[i + 1], t, i * 0.18);
    this.turn(ROWS - 1, this.invent(Math.max(last.minutes, this.minutesNow()) + 2 + Math.floor(this.random() * 6)), t, ROWS * 0.18);
    this.nextLeave = t + 18 + this.random() * 14;
  }

  /** A gust from a train that does not stop: every flap shivers. */
  flutter(t: number) {
    for (const f of [...this.fields.flat(), this.message]) Object.assign(f, { now: f.next, from: t, rest: t + 0.5 + 0.5 * this.random() });
    this.busy = true;
  }

  get own() { return this.rows[0].own === true; }

  /** The player's train has gone: its row leaves like any other. */
  depart(t: number) { if (this.own) this.leave(t); }

  /** Keep the board going; `t` is seconds. Draws only while flaps are turning, about twelve times a second, and says when it did. */
  update(t: number): boolean {
    if (t > this.nextLeave && !this.own) this.leave(t);
    if (t > this.nextTip) {
      this.tip = (this.tip + 1) % TIPS.length;
      this.say(TIPS[this.tip], t);
    }
    if (!this.busy) return false;
    const tick = Math.floor(t * 12);
    if (tick === this.drawn) return false;
    this.drawn = tick;
    this.busy = this.draw(t);
    this.texture.needsUpdate = true;
    return true;
  }

  /** Returns whether any flap is still turning. */
  private draw(t: number): boolean {
    const { c } = this;
    let turning = false;
    c.fillStyle = '#0b0b0c';
    c.fillRect(0, 0, W, H);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillStyle = '#8d8a80';
    c.font = `600 15px ${FONT}`;
    const cols = [18, 150, 664, 742];
    ['DEPARTS', 'TO', 'TRACK', 'STATUS'].forEach((h, k) => c.fillText(h, cols[k] + 2, 16));
    const [top, pitch, high] = [30, 61, 54];
    /** One flap: a dark leaf with a split across the middle. */
    const flap = (x: number, y: number, w: number, h: number, text: string, bg: string, ink: string, size: number, moving: boolean) => {
      c.fillStyle = bg;
      c.fillRect(x, y, w, h);
      c.fillStyle = ink;
      c.font = `700 ${size}px ${FONT}`;
      c.textAlign = 'center';
      if (moving) {
        // Caught half way over: the top of the new leaf above the bottom of the old.
        c.save();
        c.beginPath(); c.rect(x, y, w, h * 0.42); c.clip();
        c.fillText(text, x + w / 2, y + h * 0.5, w - 4);
        c.restore();
        c.fillStyle = 'rgba(255,255,255,0.1)';
        c.fillRect(x, y + h * 0.42, w, h * 0.2);
      } else c.fillText(text, x + w / 2, y + h * 0.54, w - 4);
      c.fillStyle = 'rgba(0,0,0,0.55)';
      c.fillRect(x, y + h / 2 - 1, w, 2);
    };
    const letter = (f: Field, i: number, n: number) => {
      const rest = f.from + ((f.rest - f.from) * (i + 1)) / n;
      if (t >= rest || t < f.from) return { text: t < f.from ? f.now[i] : f.next[i], moving: false };
      turning = true;
      return { text: GLYPHS[(Math.floor(t * 14) * 7 + i * 13) % GLYPHS.length], moving: true };
    };
    this.rows.forEach((row, r) => {
      const y = top + r * pitch;
      const [time, to, track, status] = this.fields[r];
      const line = LINES[row.line];
      const [bg, ink] = row.own ? ['#e9b82a', '#111'] : [line.color, line.ink];
      for (let i = 0; i < 5; i++) {
        const l = letter(time, i, 5);
        flap(cols[0] + i * 25, y, 23, high, l.text, '#1c1d1f', '#f4f1e6', 30, l.moving);
      }
      // A place is one wide flap.
      const whole = t >= to.rest || t < to.from;
      if (!whole) turning = true;
      const shown = whole ? (t < to.from ? to.now : to.next) : LINES[Math.floor(t * 9) % LINES.length].to[0][0];
      flap(cols[1], y, 500, high, shown.trim(), whole ? bg : LINES[Math.floor(t * 9) % LINES.length].color, whole ? ink : '#fff', 38, !whole);
      const k = letter(track, 0, 1);
      flap(cols[2] + 8, y, 46, high, k.text, '#1c1d1f', '#f4f1e6', 38, k.moving);
      for (let i = 0; i < 11; i++) {
        const l = letter(status, i, 11);
        flap(cols[3] + i * 24, y, 22, high, l.text, '#1c1d1f', row.own ? '#f2c230' : '#f4f1e6', 27, l.moving);
      }
    });
    const y = top + ROWS * pitch + 8;
    const w = (W - 36) / MESSAGE;
    for (let i = 0; i < MESSAGE; i++) {
      const l = letter(this.message, i, MESSAGE);
      flap(18 + i * w, y, w - 2.5, 46, l.text, '#1c1d1f', '#f2c230', 30, l.moving);
    }
    return turning;
  }
}
