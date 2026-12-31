import type { StationInfo } from '../network';
import type { Region } from '../regions';
import { clamp } from '../sim/units';
import { make, press } from './make';
import { artOf, Brush, pathOf, type Art } from './map/brush';
import { loadMap, type Way } from './map/data';
import { edgesOf, Frame, Track } from './map/frame';
import { corners, HASTY, HIGH, nameStations, type Box, type Named, type Placed } from './map/labels';
import { place, type Size, type View } from './map/view';
import type { StationResult } from './station-results';
import { bestOff, GRADES, gradeOf, mark, svg, WAYS } from './stop-marks';

/** Each press of a zoom button or key */
const STEP = 1.8;
/** The map rests once the wheel has not turned for this long, ms */
const REST = 200;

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

  /** Empty, and without the memory it took */
  clear() { Object.assign(this.canvas, { width: 0, height: 0 }); }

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
  /** Being dragged or zoomed with the wheel */
  private moving = false;
  /** Where the names stand from their dots, by station, and at how many metres in a pixel */
  private kept = { m: 0, labels: new Map<string, Placed & { x: number; y: number }>() };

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
      this.moving = true;
      clearTimeout(resting);
      resting = setTimeout(() => { if (!drag) this.rest(); }, REST);
      this.draw();
    }, { passive: false });
    let resting: ReturnType<typeof setTimeout> | undefined;
    let drag: { id: number; x: number; y: number } | null = null;
    const drop = () => {
      if (!drag) return;
      drag = null;
      this.rest();
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      // One finger, or the main button of a mouse
      if (!e.isPrimary || e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== drag?.id) return;
      // Let go of where the page was not told, as over a menu of the browser
      if (!(e.buttons & 1)) return drop();
      this.frame?.move(e.clientX - drag.x, e.clientY - drag.y);
      Object.assign(drag, { x: e.clientX, y: e.clientY });
      this.moving = true;
      this.draw();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.canvas.addEventListener(type, (e) => { if (e.pointerId === drag?.id) drop(); });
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
      this.empty();
      this.art = this.track = this.frame = this.line = null;
      this.picked = null;
      this.note.textContent = '';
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
    this.empty();
  }

  /** Nothing of the last region stays to be seen. */
  private empty() {
    this.chart.clear();
    this.stations = [];
    this.names.replaceChildren();
    this.kept.labels.clear();
    this.moving = false;
  }

  private rest() {
    this.moving = false;
    this.draw();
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
    const { frame, track } = this;
    if (!frame || !track) return;
    // The station with the keyboard on it, or else the one picked, stays in sight.
    const id = this.stations.find((s) => s.button === document.activeElement)?.info.id ?? this.picked;
    const p = id === null ? undefined : track.stations.get(id);
    const whole = frame.zoom === 1;
    const seen = p && frame.sees(p);
    frame.scale(by);
    if (seen && by > 1 && (whole || !frame.sees(p))) frame.show(p);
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
      return frame.sees(p) ? [{ ...s, id: s.info.id, name: s.info.name, x, y }] : [];
    });
    // One of them can be reached with Tab, and the others from there with the arrow keys.
    const first = seen.find((s) => s.info.id === picked) ?? seen[0];
    for (const { button } of stations) button.tabIndex = button === first?.button ? 0 : -1;
    // The keyboard would be lost with a station that leaves the map.
    const had = stations.find((s) => s.button === document.activeElement);
    for (const { button } of seen) button.hidden = false;
    if (had && !seen.some((s) => s.button === had.button)) (first?.button ?? this.whole).focus({ preventScroll: true });
    for (const { button } of stations) button.hidden = !seen.some((s) => s.button === button);

    const points: number[] = [];
    for (let s = 0, end = Math.max(...[...track.stations.values()].map((p) => p.s)); s <= end; s += Math.max(5 * view.m, 60)) {
      const [x, y] = place(view, ...track.position(s));
      if (x > -20 && x < width + 20 && y > -20 && y < height + 20) points.push(x, y);
    }
    const places = this.label(seen, points, view.m);
    seen.forEach(({ button, x, y }, i) => {
      const { at, text, wide } = places[i];
      // Without room for its name there is still the dot to press, which has the name as a tip.
      button.classList.toggle('spot', !at);
      button.setAttribute('aria-pressed', String(stations.find((s) => s.button === button)!.info.id === picked));
      button.firstElementChild!.textContent = text;
      const [left, top, across] = at ? [at.left, at.top, wide] : [x - HIGH / 2, y - HIGH / 2, HIGH];
      Object.assign(button.style, { left: `${left.toFixed(1)}px`, top: `${top.toFixed(1)}px`, width: `${across}px` });
      if (at && Math.hypot(at.near - x, at.top + HIGH / 2 - y) > 13) chart.pointer(x, y, at.near, at.top + HIGH / 2);
    });
    for (const { x, y, info, marks } of seen) chart.station(x, y, info.id === picked, marks > 0);
    chart.corners(size, view.m);
    this.whole.setAttribute('aria-pressed', String(frame.zoom === 1));
  }

  /** While the map is dragged, names go along with their dots, and only new ones are placed. All are placed well once it rests. */
  private label(seen: Named[], line: number[], m: number): Placed[] {
    const { size, stations, kept, moving } = this;
    const [ends, free] = [[stations[0].info.id, stations[stations.length - 1].info.id], corners(size)];
    const place = (some: Named[], taken: Box[]) => nameStations(this.chart.measure, some, ends, this.picked, line, taken, size, moving ? HASTY : undefined);
    if (!moving || kept.m !== m) kept.labels.clear();
    kept.m = m;
    const shift = ({ x, y, at, ...rest }: Placed & { x: number; y: number }, s: Named): Placed =>
      ({ ...rest, at: at && { left: at.left + s.x - x, top: at.top + s.y - y, near: at.near + s.x - x } });
    const old = new Map(seen.flatMap((s) => {
      const was = kept.labels.get(s.id);
      return was?.at ? [[s.id, shift(was, s)] as const] : [];
    }));
    const fresh = seen.filter((s) => !old.has(s.id));
    const found = fresh.length ? place(fresh, [...free, ...[...old.values()].map(({ at, wide }): Box => [at!.left, at!.top, at!.left + wide, at!.top + HIGH])]) : [];
    fresh.forEach((s, i) => old.set(s.id, found[i]));
    for (const { id, x, y } of seen) kept.labels.set(id, { ...old.get(id)!, x, y });
    return seen.map((s) => old.get(s.id)!);
  }
}
