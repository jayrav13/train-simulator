/** What the map beside the train and the one in Career are both drawn with. */
import { decode, patches, type MapFile, type Patch } from './data';
import { FONT, isMain, type Measure } from './names';
import type { Kind } from './stops';
import { scaleOf, strength, type Size, type View } from './view';

/** What the map of a region is drawn from. Made once, as making paths takes longer than drawing them. */
export interface Art { streets: Drawn[][]; sides: Drawn[]; water: Water }
type Drawn = Omit<Patch, 'ways'> & { path: Path2D };
/** Its rings, whether each was in sight when last drawn, and those that were as one path: islands are holes only in a path they share with the water. */
interface Water { rings: (Drawn & { shown: boolean })[]; path: Path2D }

const INKS = ['ground', 'water', 'street', 'ahead', 'behind', 'name', 'quiet', 'note', 'mark', 'own', 'core'] as const;
type Inks = Record<(typeof INKS)[number], string>;

/** Side tracks and the length of the train show only closer than this */
export const CLOSE = 7;

export function pathOf(ways: number[][], close = false): Path2D {
  const path = new Path2D();
  for (const w of ways) {
    path.moveTo(w[0], w[1]);
    for (let i = 2; i < w.length; i += 2) path.lineTo(w[i], w[i + 1]);
    if (close) path.closePath();
  }
  return path;
}
const waterOf = (text: string): Water => ({
  rings: decode(text).flatMap((ring) => patches([ring])).map(({ ways, ...box }) => ({ ...box, path: pathOf(ways, true), shown: false })), path: new Path2D(),
});
const drawn = (text: string): Drawn[] => patches(decode(text)).map(({ ways, ...box }) => ({ ...box, path: pathOf(ways) }));
export const artOf = (file: MapFile): Art => ({ streets: file.streets.map(drawn), sides: drawn(file.sides), water: waterOf(file.water) });

export class Brush {
  protected readonly ctx: CanvasRenderingContext2D;
  /** Colours are in the style sheet, beside those of the other panels. */
  protected readonly ink: Inks;
  private readonly widths = new Map<string, number>();
  readonly measure: Measure = (text, font) => {
    const key = font + text;
    let wide = this.widths.get(key);
    if (wide === undefined) {
      this.ctx.font = font;
      this.widths.set(key, wide = this.ctx.measureText(text).width);
    }
    return wide;
  };

  constructor(protected readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    const style = getComputedStyle(canvas);
    this.ink = Object.fromEntries(INKS.map((k) => [k, style.getPropertyValue(`--${k}`).trim()])) as Inks;
  }

  /** A clean canvas, as sharp as the screen */
  protected begin({ width, height }: Size) {
    const { ctx, canvas } = this;
    const ratio = Math.min(devicePixelRatio, 2);
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
  }

  /** Water, streets and side tracks, in metres */
  protected ground(art: Art, { m, matrix: [a, b, , , e, f] }: View, { width, height }: Size) {
    const { ctx, ink } = this;
    // The middle of the map in metres, and how far it reaches from there. The matrix turns and mirrors, so its own inverse is its transpose.
    const [dx, dy] = [width / 2 - e, height / 2 - f];
    const [x, y] = [(a * dx + b * dy) * m * m, (b * dx - a * dy) * m * m];
    const reach = (Math.hypot(width, height) / 2) * m;
    const inSight = (p: Drawn) => p.x0 < x + reach && p.x1 > x - reach && p.y0 < y + reach && p.y1 > y - reach;
    const stroke = (list: Drawn[]) => { for (const p of list) if (inSight(p)) ctx.stroke(p.path); };
    const { water } = art;
    let changed = false;
    for (const r of water.rings) {
      const shown = inSight(r);
      changed ||= shown !== r.shown;
      r.shown = shown;
    }
    if (changed) {
      water.path = new Path2D();
      for (const r of water.rings) if (r.shown) water.path.addPath(r.path);
    }
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.fillStyle = ink.water;
    ctx.fill(water.path, 'evenodd');
    ctx.strokeStyle = ink.street;
    strength(m).forEach((alpha, i) => {
      if (alpha <= 0.02) return;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = m * [1.5, 1.2, 1][i];
      stroke(art.streets[i]);
    });
    if (m < CLOSE) {
      ctx.globalAlpha = Math.min((CLOSE - m) / 4, 1) * 0.5;
      ctx.strokeStyle = ink.ahead;
      ctx.lineWidth = m * 0.8;
      stroke(art.sides);
    }
    ctx.globalAlpha = 1;
  }

  /** Draws the present path, or the one given, with an edge that sets it off from the streets. */
  protected stroke(color: string, wide: number, m: number, path?: Path2D) {
    const { ctx, ink } = this;
    const draw = () => { if (path) ctx.stroke(path); else ctx.stroke(); };
    ctx.strokeStyle = ink.ground;
    ctx.lineWidth = m * (wide + 3);
    draw();
    ctx.strokeStyle = color;
    ctx.lineWidth = m * wide;
    draw();
  }

  /** White where the train stops, small and grey where it does not or has been */
  protected dot(x: number, y: number, kind: Kind) {
    const { ctx, ink } = this;
    const grey = kind === 'pass' || kind === 'past';
    ctx.beginPath();
    ctx.arc(x, y, isMain(kind) ? 6.5 : grey ? 3 : 4.5, 0, 2 * Math.PI);
    ctx.fillStyle = kind === 'pass' ? ink.ground : grey ? ink.behind : ink.own;
    ctx.fill();
    ctx.lineWidth = isMain(kind) ? 2.5 : 1.8;
    ctx.strokeStyle = grey ? ink.behind : ink.ahead;
    ctx.stroke();
  }

  protected scale(right: number, y: number, m: number) {
    const { ctx, ink } = this;
    const [metres, text] = scaleOf(m, 52);
    const font = `600 12px ${FONT}`;
    const wide = metres / m;
    const x = right - wide - 6 - this.measure(text, font);
    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y);
    ctx.lineTo(x + wide, y);
    ctx.lineTo(x + wide, y - 5);
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    for (const [color, w] of [[ink.ground, 4], [ink.mark, 1.5]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.stroke();
    }
    this.write(text, x + wide + 6, y - 3, font, ink.mark);
  }

  protected north(x: number, y: number, up: number) {
    const { ctx, ink } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-up);
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(4, -4);
    ctx.lineTo(-4, -4);
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = ink.ground;
    ctx.stroke();
    ctx.fillStyle = ink.mark;
    ctx.fill();
    ctx.restore();
    this.write('N', x, y + 1, `700 11px ${FONT}`, ink.mark, 'center');
  }

  /** With an edge in the colour of the panel, so that it can be read over streets */
  protected write(text: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left') {
    const { ctx, ink } = this;
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = ink.ground;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }
}
