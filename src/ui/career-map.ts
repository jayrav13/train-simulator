import type { StationInfo } from '../network';
import type { Region } from '../regions';
import { clamp } from '../sim/units';
import { make, press } from './make';
import { artOf, Brush, pathOf, type Art } from './map/brush';
import { loadMap, type Way } from './map/data';
import { edgesOf, Frame, Track } from './map/frame';
import { HIGH, placeLabels, type Box } from './map/labels';
import { brief, FONT } from './map/names';
import { place, type Size, type View } from './map/view';
import type { StationResult } from './station-results';
import { bestOff, GRADES, gradeOf, mark, svg, WAYS } from './stop-marks';

/** Each press of a zoom button or key */
const STEP = 1.8;
const NAME = `600 13px ${FONT}`;
/** Beside the name in a label: its padding and border, and an arrow with a mark for each way */
const PADDING = 12;
const MARK = 26;
/** The zoom buttons in the upper left corner, the scale in the lower right one, and north above that */
const CORNERS = ({ width, height }: Size): Box[] => [[0, 0, 186, 48], [width - 112, height - 34, width, height], [width - 34, 0, width, 38]];

/** What is known of the region on the map */
export interface Shown {
  region: Region;
  results: StationResult[];
  /** Stretches between neighbouring stations that were driven, by the one to the south */
  driven: Set<string>;
}

class Chart extends Brush {
  draw(view: View, size: Size, art: Art, line: Path2D, driven: Path2D) {
    const { ctx, ink } = this;
    this.begin(size);
    ctx.save();
    ctx.transform(...view.matrix);
    this.ground(art, view, size);
    this.stroke(ink.behind, 1.6, view.m, line);
    this.stroke(ink.ahead, 2.8, view.m, driven);
    ctx.restore();
  }

  pointer(x: number, y: number, toX: number, toY: number) {
    const { ctx, ink } = this;
    ctx.strokeStyle = ink.quiet;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(toX, toY);
    ctx.stroke();
  }

  station(x: number, y: number, picked: boolean, called: boolean) { this.dot(x, y, picked ? 'here' : called ? 'stop' : 'past'); }

  corners({ width, height }: Size, m: number) {
    this.scale(width - 10, height - 9, m);
    this.north(width - 18, 24, 0);
  }
}

const arrow = (north: boolean) => svg('svg', { class: 'arrow', viewBox: '0 0 7 12', 'aria-hidden': 'true' },
  svg('path', { d: north ? 'M3.5 11V1.5M1 4l2.5-2.5L6 4' : 'M3.5 1v9.500M1 8l2.5 2.500L6 8' }));

/** The line of a region on a true map, with a button for each station. It draws only when something changes. */
export class CareerMap {
  private readonly pane = document.querySelector<HTMLElement>('#career-map')!;
  private readonly canvas = this.pane.querySelector('canvas')!;
  private readonly names = this.pane.querySelector<HTMLElement>('.names')!;
  private readonly note = this.pane.querySelector<HTMLElement>('.missing')!;
  private readonly whole = this.pane.querySelector<HTMLElement>('#career-whole')!;
  private readonly chart = new Chart(this.canvas);
  private readonly size: Size = { width: 0, height: 0 };
  private shown: Shown | null = null;
  private art: Art | null = null;
  private track: Track | null = null;
  private frame: Frame | null = null;
  private line: Path2D | null = null;
  private driven: Path2D | null = null;
  /** From south to north, as the arrow keys go */
  private stations: { info: StationInfo; button: HTMLButtonElement; marks: number }[] = [];
  private picked: string | null = null;
  private due = false;

  constructor(private readonly pick: (station: string | null) => void, /** The map has arrived */ private readonly ready: () => void) {
    const on = (id: string, act: () => void) => this.pane.querySelector(id)!.addEventListener('click', act);
    on('#career-in', () => this.zoom(STEP));
    on('#career-out', () => this.zoom(1 / STEP));
    on('#career-whole', () => this.fit());
    this.pane.querySelector('.key')!.append(...GRADES.map((g) => {
      const e = make('span');
      e.title = g.note;
      e.append(mark(g), g.name);
      return e;
    }));
    new ResizeObserver(([{ contentRect: { width, height } }]) => {
      Object.assign(this.size, { width, height });
      this.draw();
    }).observe(this.canvas.parentElement!);
    this.canvas.parentElement!.addEventListener('wheel', (e) => {
      e.preventDefault();
      const { left, top } = this.canvas.getBoundingClientRect();
      this.frame?.scale(Math.exp(-clamp(e.deltaY, -120, 120) * 0.004), [e.clientX - left, e.clientY - top]);
      this.draw();
    }, { passive: false });
    let from: [number, number] | null = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      from = [e.clientX, e.clientY];
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!from) return;
      this.frame?.move(e.clientX - from[0], e.clientY - from[1]);
      from = [e.clientX, e.clientY];
      this.draw();
    });
    for (const type of ['pointerup', 'pointercancel'] as const) this.canvas.addEventListener(type, () => { from = null; });
    this.names.addEventListener('keydown', (e) => {
      const at = this.stations.findIndex((s) => s.button === e.target);
      const to = { ArrowUp: at + 1, ArrowDown: at - 1, Home: 0, End: this.stations.length - 1 }[e.key];
      if (at < 0 || to === undefined) return;
      e.preventDefault();
      const next = this.stations[to];
      if (!next) return;
      this.pick(next.info.id);
      // It is on the map now, though that is drawn a moment later.
      next.button.hidden = false;
      next.button.focus({ preventScroll: true });
    });
  }

  /** Another region, or other results. The map comes when it comes. */
  show(shown: Shown) {
    const other = this.shown?.region !== shown.region;
    this.shown = shown;
    if (other) {
      this.art = this.track = this.frame = this.line = null;
      this.picked = null;
      this.note.textContent = '';
      this.names.replaceChildren();
      this.stations = [];
      const { region } = shown;
      loadMap(region.id).then((file) => {
        if (this.shown?.region !== region) return;
        this.art = artOf(file);
        this.track = new Track(file);
        this.frame = new Frame(this.track.stations.values());
        this.line = pathOf([this.track.way]);
        this.fill();
        this.mark(this.picked);
        this.ready();
      }).catch((e: unknown) => {
        console.warn(e);
        if (this.shown?.region === region) this.note.textContent = 'The map could not be loaded. Close Career and open it again to try once more. Your trips are all there, under Trips.';
      });
    }
    this.fill();
  }

  /** Let go of everything, as nobody looks. */
  leave() {
    this.shown = this.art = this.track = this.frame = this.line = this.driven = null;
    this.stations = [];
    this.names.replaceChildren();
  }

  /** How far apart two stations are along the line, m, or null while the map is loading */
  metres(a: string, b: string): number | null {
    const [p, q] = [a, b].map((id) => this.track?.stations.get(id));
    return p && q ? Math.abs(p.s - q.s) : null;
  }

  /** Mark this one, and bring it into sight. */
  mark(station: string | null) {
    this.picked = station;
    const p = station === null ? undefined : this.track?.stations.get(station);
    if (p && this.frame && !this.frame.sees(p)) this.frame.show(p);
    this.draw();
  }

  zoom(by: number) {
    const p = this.picked === null ? undefined : this.track?.stations.get(this.picked);
    if (p && by > 1 && this.frame?.zoom === 1) {
      this.frame.scale(by);
      this.frame.show(p);
    } else this.frame?.scale(by);
    this.draw();
  }

  fit() {
    this.frame?.whole();
    this.draw();
  }

  /** A button for each station, with its results */
  private fill() {
    const { shown, track } = this;
    if (!shown || !track) return;
    const { region, results, driven } = shown;
    const line = region.lines[0].stops;
    const parts = line.slice(1).flatMap((id, i): Way[] => (driven.has(line[i]) ? [track.part(track.stations.get(line[i])!.s, track.stations.get(id)!.s)] : []));
    this.driven = pathOf(parts);
    const had = this.stations.find((s) => s.button === document.activeElement)?.info.id;
    this.stations = results.map((r) => {
      const info = region.stations.find((s) => s.id === r.station)!;
      const button = press('', () => this.pick(this.picked === info.id ? null : info.id), 'stop');
      const said: string[] = [];
      const marks = WAYS.flatMap(({ way, title }) => {
        const off = bestOff(r[way]);
        if (off === undefined) return [];
        const grade = gradeOf(off);
        said.push(`${title}, best stop: ${grade.name.toLowerCase()}${off === null ? '' : `, ${Math.abs(off).toFixed(1)} metres from the mark`}`);
        return [arrow(way === 'north'), mark(grade)];
      });
      button.append(make('span'), ...marks);
      button.classList.toggle('none', !marks.length);
      button.setAttribute('aria-label', `${info.name}. ${said.length ? said.join('. ') : 'No stop here yet'}`);
      button.title = info.name;
      return { info, button, marks: marks.length / 2 };
    });
    this.names.replaceChildren(...this.stations.map((s) => s.button));
    if (had) this.stations.find((s) => s.info.id === had)?.button.focus({ preventScroll: true });
    this.draw();
  }

  /** Once before the next picture, however often it is asked for */
  private draw() {
    if (this.due) return;
    this.due = true;
    requestAnimationFrame(() => {
      this.due = false;
      this.paint();
    });
  }

  private paint() {
    const { size, art, track, frame, line, driven, chart, stations, picked } = this;
    const { width, height } = size;
    if (!art || !track || !frame || !line || !driven || !width || !height) return;
    frame.fit(size, edgesOf(width));
    const { view } = frame;
    chart.draw(view, size, art, line, driven);

    const seen = stations.flatMap((s) => {
      const p = track.stations.get(s.info.id)!;
      const [x, y] = place(view, p.x, p.y);
      const inside = frame.sees(p);
      s.button.hidden = !inside;
      return inside ? [{ ...s, x, y, s: p.s }] : [];
    });
    // One of them can be reached with Tab, and the others from there with the arrow keys.
    const first = seen.find((s) => s.info.id === picked) ?? seen[0];
    for (const { button } of stations) button.tabIndex = button === first?.button ? 0 : -1;

    const points: number[] = [];
    for (let s = 0, end = Math.max(...[...track.stations.values()].map((p) => p.s)); s <= end; s += Math.max(5 * view.m, 60)) {
      const [x, y] = place(view, ...track.position(s));
      if (x > -20 && x < width + 20 && y > -20 && y < height + 20) points.push(x, y);
    }
    // The picked one is placed first, then the ends, then those with the least room around them.
    const ends = [stations[0].info.id, stations[stations.length - 1].info.id];
    const layout = (name: (text: string) => string) => {
      const labels = seen.map(({ info, marks, x, y }, i) => ({
        x, y, text: name(info.name), wide: Math.ceil(chart.measure(name(info.name), NAME)) + PADDING + marks * MARK,
        rank: info.id === picked ? -2 : ends.includes(info.id) ? -1 : Math.min(999, ...seen.map((o, k) => (k === i ? 999 : Math.hypot(o.x - x, o.y - y)))),
      }));
      return { labels, places: placeLabels(labels, points, CORNERS(size), width, height) };
    };
    let { labels, places } = layout((t) => t);
    if (places.includes(null)) ({ labels, places } = layout(brief));
    seen.forEach(({ button, x, y }, i) => {
      const at = places[i];
      // Without room for its name there is still the dot to press, which has the name as a tip.
      button.classList.toggle('spot', !at);
      button.setAttribute('aria-pressed', String(stations.find((s) => s.button === button)!.info.id === picked));
      button.firstElementChild!.textContent = labels[i].text;
      const [left, top, wide] = at ? [at.left, at.top, labels[i].wide] : [x - HIGH / 2, y - HIGH / 2, HIGH];
      Object.assign(button.style, { left: `${left.toFixed(1)}px`, top: `${top.toFixed(1)}px`, width: `${wide}px` });
      if (at && Math.hypot(at.near - x, at.top + HIGH / 2 - y) > 13) chart.pointer(x, y, at.near, at.top + HIGH / 2);
    });
    for (const { x, y, info, marks } of seen) chart.station(x, y, info.id === picked, marks > 0);
    chart.corners(size, view.m);
    this.whole.setAttribute('aria-pressed', String(frame.zoom === 1));
  }
}
