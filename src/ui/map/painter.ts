/** Draws the map on a canvas. */
import type { Route, Station } from '../../sim/route';
import { decode, patches, type MapFile, type Patch } from './data';
import { FONT, isMain, named, NOTE, placeNames, wrap, type Dot, type Measure, type Room } from './names';
import { marks, noteOf, type Drive, type Kind } from './stops';
import { look, place, scaleOf, strength, type Size, type View } from './view';

/** What the map of a region is drawn from. Made once, as making paths takes longer than drawing them. */
export interface Art { streets: Drawn[][]; sides: Drawn[]; water: Water }
type Drawn = Omit<Patch, 'ways'> & { path: Path2D };
/** Its rings, whether each was in sight when last drawn, and those that were as one path: islands are holes only in a path they share with the water. */
interface Water { rings: (Drawn & { shown: boolean })[]; path: Path2D }

const INKS = ['ground', 'water', 'street', 'ahead', 'behind', 'name', 'quiet', 'note', 'mark', 'own', 'core'] as const;
type Inks = Record<(typeof INKS)[number], string>;

/** From here on the map shows so much that names are short and on one line, metres in a pixel */
const TIGHT = 90;
/** Side tracks and the length of the train show only closer than this */
const CLOSE = 7;

function pathOf(ways: number[][], close = false): Path2D {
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

export interface Scene { sim: Drive & { route: Route }; art: Art; span: number; here: Station | null; next: Station | null; back: boolean }

export class Painter {
  private readonly ctx: CanvasRenderingContext2D;
  /** Colours are in the style sheet, beside those of the other panels. */
  private readonly ink: Inks;
  private readonly widths = new Map<string, number>();
  private readonly measure: Measure = (text, font) => {
    const key = font + text;
    let wide = this.widths.get(key);
    if (wide === undefined) {
      this.ctx.font = font;
      this.widths.set(key, wide = this.ctx.measureText(text).width);
    }
    return wide;
  };

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    const style = getComputedStyle(canvas);
    this.ink = Object.fromEntries(INKS.map((k) => [k, style.getPropertyValue(`--${k}`).trim()])) as Inks;
  }

  draw({ sim, art, span, here, next, back }: Scene, size: Size) {
    const { ctx, ink, canvas } = this;
    const { width, height } = size;
    const ratio = Math.min(devicePixelRatio, 2);
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const { route, train } = sim;
    const view = look(route, train.front, span, size);
    ctx.save();
    ctx.transform(...view.matrix);
    this.ground(art, view, size);
    this.line(sim, view.m, span);
    ctx.restore();

    const dots = marks(sim, here, next).map(({ station, ...mark }) => {
      const p = route.position(station.mark);
      const [x, y] = place(view, p.x, p.y);
      return { ...mark, name: station.name, x, y };
    }).filter(({ x, y }) => y > -4 && y < height + 4 && x > -20 && x < width + 20);
    for (const { x, y, kind } of dots) this.dot(x, y, kind);

    // The next stop is further on than the map reaches: say so at its upper edge.
    let top = 6;
    if (next && !dots.some((d) => d.kind === 'next' && named(d.y, height))) {
      const font = `700 14px ${FONT}`;
      const { lines } = wrap(this.measure, next.name, width - 20, font);
      const high = lines.length * 16 + 25;
      top += high;
      ctx.clearRect(0, 0, width, high);
      ctx.strokeStyle = ink.street;
      ctx.globalAlpha = 0.14;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, high + 0.5);
      ctx.lineTo(width, high + 0.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
      lines.forEach((t, i) => this.write(t, 10, 13 + i * 16, font, ink.own));
      const note = noteOf(next === sim.destination, sim.trip.open);
      this.write(next.mark < train.front ? `${note}, behind you` : note, 10, high - 12, NOTE.font, ink.note);
    }
    const own = route.position(train.front);
    const spot = place(view, own.x, own.y);
    this.names(dots.filter((d) => named(d.y, height) && d.y > top - 2), { width, top, bottom: height - 24, train: spot }, view.m);
    this.train(...spot, view.nose + (back ? Math.PI : 0));
    this.scale(width - 10, height - 9, view.m);
    this.north(16, height - 17, view.up);
  }

  /** Water, streets and side tracks, in metres */
  private ground(art: Art, { m, matrix: [a, b, , , e, f] }: View, { width, height }: Size) {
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

  /** The line: grey, and blue from the train to where it goes. */
  private line({ route, train: { front, rear }, destination }: Scene['sim'], m: number, span: number) {
    const { ctx, ink } = this;
    const [from, to] = [Math.max(front - 2 * span, 0), Math.min(front + 2 * span, route.length)];
    const path = (a: number, b: number) => {
      const { x, y, step } = route.data;
      // Always the same points, so that the line does not tremble as the train moves.
      const every = Math.max(Math.round((3 * m) / step), 1);
      const [p, q] = [route.position(a), route.position(b)];
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      for (let i = (Math.floor(a / step / every) + 1) * every; i * step < b; i += every) ctx.lineTo(x[i], y[i]);
      ctx.lineTo(q.x, q.y);
    };
    const stroke = (color: string, wide: number) => {
      ctx.strokeStyle = ink.ground;
      ctx.lineWidth = m * (wide + 3);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = m * wide;
      ctx.stroke();
    };
    path(from, to);
    stroke(ink.behind, 1.6);
    if (destination.mark > front) {
      path(Math.max(front, 0), Math.min(destination.mark, to));
      stroke(ink.ahead, 2.6);
    }
    if (m < CLOSE - 1) {
      path(Math.max(rear, 0), Math.min(front, route.length));
      ctx.lineCap = 'butt';
      ctx.strokeStyle = ink.own;
      ctx.lineWidth = m * 5;
      ctx.stroke();
    }
  }

  /** White where the train stops, small and grey where it does not or has been */
  private dot(x: number, y: number, kind: Kind) {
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

  private names(dots: Dot[], room: Room, m: number) {
    const { ctx, ink } = this;
    for (const { dot, lines, note, font, line, x, right, top, bottom } of placeNames(this.measure, dots, room, m > TIGHT)) {
      const side = right ? 1 : -1;
      const align = right ? 'left' : 'right';
      const middle = (top + bottom) / 2;
      if (Math.abs(middle - dot.y) > 8) {
        ctx.strokeStyle = ink.behind;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(dot.x + 5 * side, dot.y);
        ctx.lineTo(x - 2 * side, note ? top + line / 2 : middle);
        ctx.stroke();
      }
      const main = isMain(dot.kind);
      const quiet = (dot.kind === 'past' || dot.kind === 'pass') && !dot.note;
      lines.forEach((t, i) => this.write(t, x, top + line * (i + 0.5), font, main ? ink.own : quiet ? ink.quiet : ink.name, align));
      if (note) this.write(note, x, bottom - 8, NOTE.font, main ? ink.note : ink.quiet, align);
    }
  }

  /** A white dot with a point that shows its way */
  private train(x: number, y: number, turn: number) {
    const { ctx, ink } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(6.6, -3.4);
    ctx.arc(0, 0, 7.4, -0.47, Math.PI + 0.47);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = ink.ground;
    ctx.stroke();
    ctx.fillStyle = ink.own;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, 2 * Math.PI);
    ctx.fillStyle = ink.core;
    ctx.fill();
    ctx.restore();
  }

  private scale(right: number, y: number, m: number) {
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

  private north(x: number, y: number, up: number) {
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
  private write(text: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left') {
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
