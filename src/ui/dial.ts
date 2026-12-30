/** Sweep of the scale, degrees either side of straight up. */
const SWEEP = 130;
const point = (percent: number, r: number) => {
  const a = ((percent / 50 - 1) * SWEEP * Math.PI) / 180;
  return `${(60 + r * Math.sin(a)).toFixed(2)} ${(60 - r * Math.cos(a)).toFixed(2)}`;
};

/** A round gauge from 0 to 100%, drawn into an empty svg element. */
export class Dial {
  private readonly fill: SVGElement;
  private readonly needle: SVGElement;
  private shown = -1;

  constructor(svg: Element) {
    svg.setAttribute('viewBox', '0 0 120 108');
    svg.setAttribute('aria-hidden', 'true');
    const arc = `M${point(0, 50)}A50 50 0 1 1 ${point(100, 50)}`;
    const ticks = Array.from({ length: 11 }, (_, i) => `M${point(i * 10, 43)}L${point(i * 10, i % 5 ? 39 : 35)}`).join('');
    // The ends are labelled below the arc, clear of the needle.
    const numbers = [[0, 18, 105], [50, 60, 35], [100, 103, 105]].map(([v, x, y]) => `<text x="${x}" y="${y}">${v}</text>`).join('');
    svg.innerHTML = `<path class="scale" d="${arc}"/><path class="fill" d="${arc}" pathLength="100"/><path class="ticks" d="${ticks}"/>${numbers}<path class="needle" d="M57.5 62L60 17L62.5 62Z"/><circle cx="60" cy="60" r="6"/>`;
    this.fill = svg.querySelector('.fill')!;
    this.needle = svg.querySelector('.needle')!;
  }

  /** `value` runs from 0 to 1. */
  set(value: number) {
    if (value === this.shown) return;
    this.shown = value;
    this.fill.setAttribute('stroke-dasharray', `${value * 100} 200`);
    this.needle.setAttribute('transform', `rotate(${(value * 2 - 1) * SWEEP} 60 60)`);
  }
}
