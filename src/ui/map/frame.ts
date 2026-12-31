/** The whole line with north up, as Career shows it: where things are on it, and moving and zooming. Arithmetic only. */
import { clamp } from '../../sim/units';
import { decode, type MapFile, type Way } from './data';
import { place, SPAN, type Size, type View } from './view';

export interface Point { x: number; y: number }

/** The line as a row of points, with how far along each is. */
export class Track {
  readonly way: Way;
  private readonly along: number[] = [0];
  /** Where each station is, by id */
  readonly stations: Map<string, Point & { s: number }>;

  constructor(file: Pick<MapFile, 'line' | 'stations'>) {
    [this.way] = decode(file.line);
    const { way, along } = this;
    for (let i = 2; i < way.length; i += 2) along.push(along[along.length - 1] + Math.hypot(way[i] - way[i - 2], way[i + 1] - way[i - 1]));
    this.stations = new Map(Object.entries(file.stations).map(([id, [x, y]]) => [id, { x, y, s: this.locate(x, y) }]));
  }

  /** How far along the line the point nearest to this one is, m */
  private locate(x: number, y: number): number {
    const { way, along } = this;
    let [best, at] = [Infinity, 0];
    for (let i = 1; i < along.length; i++) {
      const [x0, y0, x1, y1] = way.slice(2 * i - 2, 2 * i + 2);
      const long = along[i] - along[i - 1];
      const t = clamp(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / long ** 2, 0, 1);
      const off = Math.hypot(x0 + (x1 - x0) * t - x, y0 + (y1 - y0) * t - y);
      if (off < best) [best, at] = [off, along[i - 1] + long * t];
    }
    return at;
  }

  position(s: number): [number, number] {
    const { way, along } = this;
    const after = along.findIndex((a) => a >= s);
    const i = after < 0 ? along.length - 1 : Math.max(after, 1);
    const t = clamp((s - along[i - 1]) / (along[i] - along[i - 1]), 0, 1);
    return [way[2 * i - 2] + (way[2 * i] - way[2 * i - 2]) * t, way[2 * i - 1] + (way[2 * i + 1] - way[2 * i - 1]) * t];
  }

  /** The stretch between two places, `a` first */
  part(a: number, b: number): Way {
    const { way, along } = this;
    return [...this.position(a), ...along.flatMap((s, i) => (s > a && s < b ? [way[2 * i], way[2 * i + 1]] : [])), ...this.position(b)];
  }
}

/** Kept free around the stations when the whole line shows, for names and for what stands in the corners, px */
export interface Edges { left: number; right: number; top: number; bottom: number }

export class Frame {
  /** How many times closer than the whole line */
  zoom = 1;
  /** What is in the middle, from the middle of the line, m */
  private x = 0;
  private y = 0;
  private readonly middle: Point;
  private readonly half: Point;
  private size: Size = { width: 1, height: 1 };
  private edges: Edges = { left: 0, right: 0, top: 0, bottom: 0 };

  constructor(points: Iterable<Point>) {
    const all = [...points];
    const [x0, x1] = [Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x))];
    const [y0, y1] = [Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.y))];
    this.middle = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    this.half = { x: (x1 - x0) / 2, y: (y1 - y0) / 2 };
  }

  fit(size: Size, edges: Edges) {
    this.size = size;
    this.edges = edges;
    this.hold();
  }

  /** Metres in a pixel with the whole line in sight */
  private get widest() {
    const { size: { width, height }, edges: { left, right, top, bottom }, half } = this;
    return Math.max((2 * half.x) / Math.max(width - left - right, 50), (2 * half.y) / Math.max(height - top - bottom, 50));
  }

  /** The point of the map where its middle is shown */
  private get centre(): [number, number] {
    const { size: { width, height }, edges: { left, right, top, bottom } } = this;
    return [(width + left - right) / 2, (height + top - bottom) / 2];
  }

  get view(): View {
    const m = this.widest / this.zoom;
    const [cx, cy] = this.centre;
    return { m, up: 0, nose: 0, matrix: [1 / m, 0, 0, -1 / m, cx - (this.middle.x + this.x) / m, cy + (this.middle.y + this.y) / m] };
  }

  /** Closer or further, with the place at `px`, `py` staying where it is */
  scale(by: number, [px, py] = this.centre) {
    const before = this.view.m;
    this.zoom = clamp(this.zoom * by, 1, Math.max((this.widest * this.size.height) / SPAN.least, 1));
    const { m } = this.view;
    const [cx, cy] = this.centre;
    this.x += (px - cx) * (before - m);
    this.y -= (py - cy) * (before - m);
    this.hold();
  }

  /** By this many pixels */
  move(dx: number, dy: number) {
    const { m } = this.view;
    this.x -= dx * m;
    this.y += dy * m;
    this.hold();
  }

  show({ x, y }: Point) {
    this.x = x - this.middle.x;
    this.y = y - this.middle.y;
    this.hold();
  }

  whole() {
    this.zoom = 1;
    this.hold();
  }

  /** Whether a point is on the map and not at its very edge */
  sees({ x, y }: Point): boolean {
    const [px, py] = place(this.view, x, y);
    return px > 4 && py > 4 && px < this.size.width - 4 && py < this.size.height - 4;
  }

  /** The line never leaves the map. */
  private hold() {
    const { half } = this;
    const free = this.zoom > 1.001 ? 1 : 0;
    this.x = clamp(this.x, -half.x, half.x) * free;
    this.y = clamp(this.y, -half.y, half.y) * free;
  }
}

/** A narrow map has room for the names on one side only: with less to its left, some of the Bay Area's 24 find none. */
export const edgesOf = (width: number): Edges => (width < 560 ? { left: 150, right: 60, top: 50, bottom: 30 } : { left: 92, right: 86, top: 54, bottom: 34 });
