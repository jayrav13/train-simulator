/** Draws the map beside the train. */
import type { Route, Station } from '../../sim/route';
import { Brush, CLOSE, type Art } from './brush';
import { FONT, isMain, named, NOTE, placeNames, wrap, type Dot, type Room } from './names';
import { marks, noteOf, type Drive } from './stops';
import { look, place, type Size } from './view';

/** From here on the map shows so much that names are short and on one line, metres in a pixel */
const TIGHT = 90;

export interface Scene { sim: Drive & { route: Route }; art: Art; span: number; reach: number; here: Station | null; next: Station | null; back: boolean }

export class Painter extends Brush {
  draw({ sim, art, span, reach, here, next, back }: Scene, size: Size) {
    const { ctx, ink } = this;
    const { width, height } = size;
    this.begin(size);

    const { route, train } = sim;
    const view = look(route, train.front, span, size, reach);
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
    path(from, to);
    this.stroke(ink.behind, 1.6, m);
    if (destination.mark > front) {
      path(Math.max(front, 0), Math.min(destination.mark, to));
      this.stroke(ink.ahead, 2.6, m);
    }
    if (m < CLOSE - 1) {
      path(Math.max(rear, 0), Math.min(front, route.length));
      ctx.lineCap = 'butt';
      ctx.strokeStyle = ink.own;
      ctx.lineWidth = m * 5;
      ctx.stroke();
    }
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
}
