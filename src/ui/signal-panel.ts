import { CAB, type Lamp, type Outlook } from '../sim/signals';
import type { Simulation } from '../sim/simulation';
import { distance } from './units';

/** Length of line drawn on the strip, m */
const SPAN = 3 * 1609.344;
const WIDTH = 268;
const LEFT = 14;
const SVG = 'http://www.w3.org/2000/svg';

export const LAMP_NAME: Record<Lamp, string> = {
  red: 'Red', yellow: 'Yellow', 'yellow-green': 'Yellow and green', green: 'Green',
};
const LETTER: Record<Lamp, string> = { red: 'R', yellow: 'Y', 'yellow-green': 'YG', green: 'G' };

/** Least distance between two signals on the strip, so that lights and letters stay apart */
const APART = 19;

/** Move marks that are too close apart, keeping their order and staying left of `end`. */
export function spread(places: number[], end: number): number[] {
  const out = [...places];
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + APART);
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i], end - APART * (out.length - 1 - i));
  return out;
}

/** Why the cab signal shows what it does, in one sentence. */
export function explain({ cab, cause, beyond }: Outlook): string {
  if (cab === CAB.restricting) return `Train ahead before this signal: ${cab.mph} mph at most, ready to stop`;
  if (cab === CAB.clear || !cause) return 'Clear ahead: the track limit applies';
  if (beyond === 0) {
    return {
      train: `Train ahead beyond it: ${cab.mph} mph at most, ready to stop`,
      held: 'Held at stop: wait for it to clear',
      end: 'End of the run: stop before it',
    }[cause];
  }
  const what = { train: 'Train ahead', held: 'Signal held at stop', end: 'End of the run' }[cause];
  return `${what}, ${beyond === 1 ? 'one signal' : `${beyond} signals`} after this: ${cab.mph} mph at most`;
}

/** The next signal, why it matters, and a strip of the line ahead. */
export class SignalPanel {
  private readonly root = document.querySelector<HTMLElement>('#signal')!;
  private readonly head = this.root.querySelector<HTMLElement>('.head')!;
  private readonly name = this.root.querySelector<HTMLElement>('[data-signal=name]')!;
  private readonly away = this.root.querySelector<HTMLElement>('[data-signal=away]')!;
  private readonly reason = this.root.querySelector<HTMLElement>('[data-signal=reason]')!;
  private readonly ahead = document.querySelector<HTMLElement>('[data-signal=ahead]')!;
  private readonly traffic = document.querySelector<HTMLElement>('[data-signal=traffic]')!;
  private readonly strip = this.root.querySelector<SVGElement>('.strip')!;
  private hidden = false;
  private readonly marks: { g: SVGGElement; dot: SVGCircleElement; second: SVGPathElement; text: SVGTextElement }[] = [];
  private readonly train: SVGRectElement;

  constructor() {
    const svg = this.strip;
    const add = <K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attributes: Record<string, string | number>) => {
      const e = document.createElementNS(SVG, tag);
      for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
      parent.append(e);
      return e;
    };
    add(svg, 'line', { x1: 0, x2: WIDTH, y1: 34, y2: 34, class: 'line' });
    this.train = add(svg, 'rect', { y: 28, height: 12, rx: 2, class: 'other' });
    add(svg, 'path', { d: `M0 28 H${LEFT - 6} L${LEFT} 34 L${LEFT - 6} 40 H0 Z`, class: 'own' });
    for (let i = 0; i < 3; i++) {
      const g = add(svg, 'g', {});
      add(g, 'line', { x1: 0, x2: 0, y1: 18, y2: 34, class: 'post' });
      const dot = add(g, 'circle', { cx: 0, cy: 12, r: 6 });
      const second = add(g, 'path', { d: 'M0 6 A6 6 0 0 1 0 18 Z', class: 'green' });
      const text = add(g, 'text', { x: 0, y: 54 });
      this.marks.push({ g, dot, second, text });
    }
  }

  /** Real drivers cannot see the train ahead, so its distance goes with the strip. */
  toggleStrip() {
    this.hidden = !this.hidden;
    this.strip.style.display = this.traffic.style.display = this.hidden ? 'none' : '';
  }

  update({ signals, train, traffic }: Simulation) {
    const { front } = train;
    const o = signals.outlook(front);
    this.root.dataset.lamp = o.site ? o.lamp : 'none';
    this.set(this.name, o.site ? LAMP_NAME[o.lamp] : 'None');
    this.set(this.away, o.site ? `in ${distance(o.site.s - front)}` : '');
    this.set(this.reason, explain(o));
    this.head.setAttribute('aria-label', o.site ? LAMP_NAME[o.lamp] : 'No signal');
    if (this.hidden) return;

    const x = (s: number) => LEFT + ((s - front) / SPAN) * (WIDTH - LEFT);
    const near = signals.sites.slice(o.index, o.index + this.marks.length).filter((site) => site.s - front < SPAN);
    // The lights also stay inside the drawing when a signal is far.
    const places = spread(near.map((site) => x(site.s)), WIDTH - 9);
    this.marks.forEach(({ g, dot, second, text }, i) => {
      const visible = i < near.length;
      g.style.display = visible ? '' : 'none';
      if (!visible) return;
      const lamp = signals.lamp(o.index + i);
      g.setAttribute('transform', `translate(${places[i].toFixed(1)} 0)`);
      dot.setAttribute('class', lamp === 'yellow-green' ? 'yellow' : lamp);
      second.style.display = lamp === 'yellow-green' ? '' : 'none';
      this.set(text, LETTER[lamp]);
    });
    const gap = traffic ? traffic.rear - front : Infinity;
    const shown = traffic !== null && gap > 0 && gap < SPAN;
    this.train.style.display = shown ? '' : 'none';
    if (shown) {
      this.train.setAttribute('x', x(traffic.rear).toFixed(1));
      this.train.setAttribute('width', Math.max(x(traffic.front) - x(traffic.rear), 10).toFixed(1));
    }
    this.set(this.ahead, traffic && gap > 0 ? distance(gap) : 'None');
  }

  private set(e: Element, text: string) { if (e.textContent !== text) e.textContent = text; }
}
