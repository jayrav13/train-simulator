import type { Station } from '../../sim/route';
import type { Simulation } from '../../sim/simulation';
import { clamp } from '../../sim/units';
import { artOf, type Art } from './brush';
import { loadMap } from './data';
import { title } from './names';
import { Painter } from './painter';
import { describe, standing, upcoming } from './stops';
import { roomy, SPAN, widest, wish } from './view';

const KEY = 'train-simulator.map.v1';
/** Each press of a zoom button or key */
const STEP = 1.8;
/** Drawn again once something has moved this far, px. A change of zoom moves what is furthest from the train the most. */
const MOVED = 0.5;

/** The map of the line that hovers beside the train. */
export class LineMap {
  private readonly panel = document.querySelector<HTMLElement>('#line-map')!;
  private readonly tab = document.querySelector<HTMLElement>('#map-button')!;
  private readonly chart = this.panel.querySelector<HTMLElement>('.chart')!;
  private readonly canvas = this.chart.querySelector('canvas')!;
  private readonly to = this.panel.querySelector<HTMLElement>('[data-map=to]')!;
  private readonly follow = document.querySelector<HTMLElement>('#map-auto')!;
  private readonly painter = new Painter(this.canvas);
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly size = { width: 0, height: 0 };

  private open = true;
  /** Whether it zooms by itself to keep the next stop in sight */
  private auto = true;
  private region = '';
  private art: Art | null = null;
  private sim: Simulation | null = null;

  /** Metres from the lower to the upper edge, now and soon; 0 before a trip was first looked at */
  private span = 0;
  private wanted = 0;
  private most = 0;
  /** How much more it shows for a bend on the way to the next stop, and where the train was when that was worked out */
  private more = { by: 1, front: NaN };
  private here: Station | null = null;
  private next: Station | null = null;
  /** What the last drawing showed */
  private readonly last = { front: 0, span: 0, back: false };
  private stale = true;

  constructor(private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    try { this.open = this.storage().getItem(KEY) !== 'off'; } catch { /* Not remembered then */ }
    new ResizeObserver(([{ contentRect: { width, height } }]) => {
      Object.assign(this.size, { width, height });
      this.most = 0;
      this.more.front = NaN;
      this.stale = true;
    }).observe(this.chart);
    // Not for the camera behind it, nor for the zoom of the page
    this.panel.addEventListener('wheel', (e) => {
      e.preventDefault();
      // A sideways scroll asks for nothing.
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      this.zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.004));
    }, { passive: false });
    this.show();
  }

  /** A new trip. The map of its region comes when it comes: nothing waits for it, and without it there is no map. */
  begin(sim: Simulation, region: string) {
    this.sim = sim;
    this.here = this.next = null;
    this.span = this.most = 0;
    this.stale = true;
    // The arrow beside it says "to".
    this.to.textContent = title(sim.destination.name);
    this.to.title = `To ${sim.destination.name}`;
    this.setAuto(true);
    if (this.region !== region) this.leave();
    if (this.region) return;
    this.region = region;
    loadMap(region).then((file) => {
      if (this.region !== region) return;
      this.art = artOf(file);
      this.stale = true;
      this.show();
    }).catch((e: unknown) => {
      console.warn(e);
      // The next trip tries again.
      if (this.region === region) this.region = '';
    });
  }

  /** Let go of the region's map. */
  leave() {
    this.region = '';
    this.art = null;
    this.show();
  }

  /** Whether there is a map that made way for something else */
  get aside() { return !this.panel.hidden && this.chart.offsetParent === null; }

  toggle() {
    this.open = !this.open;
    try { this.storage().setItem(KEY, this.open ? 'on' : 'off'); } catch { /* Lasts until the page closes */ }
    this.stale = true;
    this.show();
  }

  private show() {
    this.panel.hidden = !this.open || !this.art;
    this.tab.hidden = this.open || !this.art;
    // Alerts keep to the space beside it.
    document.body.classList.toggle('mapped', !this.panel.hidden);
  }

  zoomIn() { this.zoom(1 / STEP); }
  zoomOut() { this.zoom(STEP); }
  private zoom(by: number) {
    if (this.panel.hidden || !this.most) return;
    this.setAuto(false);
    this.wanted = clamp(this.wanted * by, SPAN.least, this.most);
  }

  toggleAuto() { this.setAuto(!this.auto); }
  followStop() { if (!this.panel.hidden) this.setAuto(true); }
  private setAuto(on: boolean) {
    this.auto = on;
    this.follow.setAttribute('aria-pressed', String(on));
  }

  /** Called every frame, so it makes nothing new unless it draws. `covered`: the menu or another page is in front of it. */
  update(real: number, covered: boolean) {
    const { sim, art, size, last } = this;
    if (!sim || !art || covered || this.panel.hidden || !size.width || !size.height) return;
    const { front, controls: { reverser } } = sim.train;
    const here = standing(sim, this.here);
    const next = upcoming(sim, here);
    if (here !== this.here || next !== this.next || this.stale) {
      this.here = here;
      this.next = next;
      this.stale = true;
      this.more.front = NaN;
      const text = describe(sim, here, next);
      if (this.canvas.getAttribute('aria-label') !== text) this.canvas.setAttribute('aria-label', text);
    }
    this.most ||= widest(sim.route, size.height);
    if (this.auto) {
      this.wanted = wish(here !== null, next && next.mark - front, this.most);
      if (!here && next) {
        // Only now and then, as it tries out several views.
        const { more } = this;
        if (!(Math.abs(front - more.front) < this.wanted * 0.003)) {
          more.front = front;
          more.by = roomy(sim.route, front, next.mark, this.wanted, this.most, size);
        }
        this.wanted *= more.by;
      }
    }
    this.wanted = Math.min(this.wanted, this.most);
    this.span = !this.span || this.calm.matches ? this.wanted : this.span * (this.wanted / this.span) ** (1 - Math.exp(-real * 4));

    const back = reverser === -1;
    const moved = (Math.abs(front - last.front) / this.span) * size.height;
    const grown = Math.abs(this.span / last.span - 1) * size.height * 0.5;
    if (!this.stale && moved < MOVED && grown < MOVED && back === last.back) return;
    this.stale = false;
    last.front = front;
    last.span = this.span;
    last.back = back;
    this.painter.draw({ sim, art, span: this.span, here, next, back }, size);
  }
}
