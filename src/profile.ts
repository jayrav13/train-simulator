/** Developer page: map and profiles of the player track, sharing one crosshair. */
import { loadRouteFile } from './render/load';
import { findRegion } from './address';
import { REGIONS } from './regions';
import { routeFor } from './route-file';

const W = 1040;
const LEFT = 44;
const NS = 'http://www.w3.org/2000/svg';

function el(name: string, attrs: Record<string, string | number>, parent?: Element, text?: string) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  parent?.append(e);
  return e;
}
const $ = (id: string) => document.getElementById(id)!;

function figure(title: string, height: number) {
  const f = document.createElement('figure');
  const h = document.createElement('h2');
  h.textContent = title;
  const svg = el('svg', { viewBox: `0 0 ${W} ${height}`, role: 'img', 'aria-label': title }) as SVGSVGElement;
  f.append(h, svg);
  $('charts').append(f);
  return svg;
}

const asked = new URLSearchParams(location.search).get('region');
const region = findRegion(REGIONS, asked) ?? REGIONS[0];
if (asked !== null && asked !== region.id) history.replaceState(null, '', `?region=${region.id}`);
const route = routeFor(await loadRouteFile(region.id), 'north');
const { data } = route;
$('title').textContent = data.name;
$('credit').textContent = data.attribution;
const samples = Array.from({ length: Math.floor(route.length / 20) + 1 }, (_, i) => i * 20);
const X = (s: number) => LEFT + (s / route.length) * (W - LEFT);

const series = [
  { title: 'Elevation above sea level (m)', short: 'elevation', unit: ' m', digits: 1, f: (s: number) => route.position(s).z, ticks: [0, 10, 20, 30] },
  { title: 'Grade (%), positive is uphill northbound', short: 'grade', unit: '%', digits: 2, f: (s: number) => route.grade(s) * 100, ticks: [-1, -0.5, 0, 0.5, 1] },
  { title: 'Curvature (1/km), positive is a left-hand curve', short: 'curvature', unit: ' /km', digits: 3, f: (s: number) => route.curvature(s) * 1000, ticks: [-0.3, 0, 0.3] },
  { title: 'Speed limit (mph)', short: 'limit', unit: ' mph', digits: 0, f: (s: number) => route.limitAt(s), ticks: [0, 50, 100] },
];

// Map, turned so the line runs left to right.
const mapH = 170;
const map = figure('Route map, stations labelled', mapH);
const [x1, y1] = [data.x.at(-1)! - data.x[0], data.y.at(-1)! - data.y[0]];
const reach = Math.hypot(x1, y1);
const scale = (W - LEFT) / reach;
const across = (i: number) => ((data.x[i] - data.x[0]) * -y1 + (data.y[i] - data.y[0]) * x1) / reach;
const offs = data.x.map((_, i) => across(i));
const mid = (Math.min(...offs) + Math.max(...offs)) / 2;
const M = (s: number): [number, number] => {
  const i = Math.min(Math.round(s / data.step), data.x.length - 1);
  return [LEFT + (((data.x[i] - data.x[0]) * x1 + (data.y[i] - data.y[0]) * y1) / reach) * scale, mapH / 2 - (offs[i] - mid) * scale];
};
el('path', { class: 'line', d: 'M' + samples.map((s) => M(s).map((v) => v.toFixed(1)).join()).join('L') }, map);
for (const st of data.stations) {
  const [x, y] = M(st.s);
  el('circle', { class: 'dot', cx: x, cy: y, r: 5 }, map);
  el('text', { x, y: y - 12, 'text-anchor': 'middle' }, map, st.name);
}
const marker = el('circle', { class: 'dot', r: 6, visibility: 'hidden' }, map);

const hairs = series.map((c) => {
  const H = 130;
  const svg = figure(c.title, H);
  const values = samples.map(c.f);
  const lo = Math.min(...values, ...c.ticks);
  const hi = Math.max(...values, ...c.ticks);
  const Y = (v: number) => 8 + (1 - (v - lo) / (hi - lo)) * (H - 32);
  for (const t of c.ticks) {
    el('line', { class: t === 0 ? 'axis' : 'grid', x1: LEFT, x2: W, y1: Y(t), y2: Y(t) }, svg);
    el('text', { x: LEFT - 8, y: Y(t) + 4, 'text-anchor': 'end' }, svg, String(t));
  }
  for (let km = 0; km * 1000 < route.length; km += 2) {
    el('text', { x: X(km * 1000), y: H - 6, 'text-anchor': 'middle' }, svg, `${km} km`);
  }
  el('path', { class: 'line', d: 'M' + samples.map((s, i) => `${X(s).toFixed(1)},${Y(values[i]).toFixed(1)}`).join('L') }, svg);
  const hair = el('line', { class: 'hair', y1: 8, y2: H - 24, visibility: 'hidden' }, svg);
  svg.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    const s = ((((e.clientX - box.left) / box.width) * W - LEFT) / (W - LEFT)) * route.length;
    show(Math.min(Math.max(Math.round(s / 20) * 20, 0), route.length), e);
  });
  svg.addEventListener('pointerleave', hide);
  return hair;
});

const tip = $('tip');
function show(s: number, e: PointerEvent) {
  for (const h of hairs) {
    h.setAttribute('x1', String(X(s)));
    h.setAttribute('x2', String(X(s)));
    h.setAttribute('visibility', 'visible');
  }
  const [x, y] = M(s);
  marker.setAttribute('cx', String(x));
  marker.setAttribute('cy', String(y));
  marker.setAttribute('visibility', 'visible');
  tip.textContent = [`${(s / 1000).toFixed(2)} km`, ...series.map((c) => `${c.f(s).toFixed(c.digits)}${c.unit}  ${c.short}`)].join('\n');
  tip.style.visibility = 'visible';
  tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 170)}px`;
  tip.style.top = `${Math.min(e.clientY + 14, innerHeight - 120)}px`;
}
function hide() {
  for (const h of [...hairs, marker]) h.setAttribute('visibility', 'hidden');
  tip.style.visibility = 'hidden';
}

const row = (cells: string[], tag: 'th' | 'td') => {
  const tr = document.createElement('tr');
  for (const c of cells) tr.append(Object.assign(document.createElement(tag), { textContent: c }));
  $('table').append(tr);
};
row(['km', ...series.map((c) => c.short)], 'th');
for (let s = 0; s < route.length; s += 1000) row([String(s / 1000), ...series.map((c) => c.f(s).toFixed(c.digits) + c.unit)], 'td');
