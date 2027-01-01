import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { Keyboard } from '../src/input/keyboard';
import { journeys, openRuns, type Journey } from '../src/network';
import { prepare, REGIONS } from '../src/regions';
import type { Station } from '../src/sim/route';
import type { RouteFile } from '../src/route-file';
import { Driver } from '../src/sim/driver';
import { Simulation } from '../src/sim/simulation';
import { DT } from '../src/sim/train';
import { named, placeNames, title, wrap, type Measure } from '../src/ui/map/names';
import { describe, marks, standing, upcoming, type Drive } from '../src/ui/map/stops';
import { Aim, around, look, place, roomy, scaleOf, SPAN, strength, widest, wish } from '../src/ui/map/view';

const files = Object.fromEntries(REGIONS.map((r) => [r.id, JSON.parse(readFileSync(`public/route/${r.id}/route.json`, 'utf8')) as RouteFile]));
const plan = (region: string, from: string, to: string, pattern: Journey['pattern']) => prepare(files[region], { region, from, to, pattern });
const SIZES = [{ width: 174, height: 180 }, { width: 178, height: 290 }, { width: 202, height: 400 }];
/** About as wide as the real letters */
const measure: Measure = (text, font) => text.length * parseInt(font.slice(4)) * 0.56;

/** A trip with the train put somewhere, m from the mark of a station */
function drive(region: string, from: string, to: string, pattern: Journey['pattern'], where: { station: string; off?: number; speed?: number }) {
  const { route, trip } = plan(region, from, to, pattern);
  const find = (id: string) => route.data.stations.find((s) => s.id === id)!;
  const calls = trip.calls.map((c) => find(c.station));
  const sim = {
    route, trip, calls, origin: find(from), destination: calls[calls.length - 1], next: calls[0], doors: null as number | null, score: { result: null as unknown },
    train: { front: find(where.station).mark + (where.off ?? 0), speed: where.speed ?? 0 },
  };
  return sim as typeof sim & Drive;
}
const shown = (sim: Drive) => {
  const here = standing(sim, null);
  const next = upcoming(sim, here);
  return { here: here?.id, next: next?.id, label: describe(sim, here, next), marks: Object.fromEntries(marks(sim, here, next).map((m) => [m.station.id, `${m.kind} ${m.note}`.trim()])) };
};

it('says where the train stands and what comes next', () => {
  const sim = drive('new-jersey', 'newark-penn', 'new-york-penn', 'local', { station: 'newark-penn' });
  expect(shown(sim)).toMatchObject({
    here: 'newark-penn', next: 'secaucus', label: 'At Newark Penn Station. Next stop: Secaucus Junction.',
    marks: { 'newark-airport': 'past', 'newark-penn': 'here You are here', secaucus: 'next Next stop', 'new-york-penn': 'stop' },
  });
  Object.assign(sim.train, { front: sim.train.front + 3000, speed: 30 });
  expect(shown(sim)).toMatchObject({ here: undefined, next: 'secaucus', label: 'Next stop: Secaucus Junction.', marks: { 'newark-penn': 'past' } });
});

it('leaves a stop that is not made yet as the next one, until the train stands where it counts', () => {
  const sim = drive('new-jersey', 'newark-penn', 'new-york-penn', 'local', { station: 'secaucus', off: -100 });
  expect(shown(sim)).toMatchObject({ here: undefined, next: 'secaucus' });
  sim.train.front += 80;
  expect(shown(sim)).toMatchObject({ here: 'secaucus', next: 'new-york-penn', label: 'At Secaucus Junction. Last stop: New York Penn Station.' });
  // Too far past it, before the trip gives it up
  sim.train.front += 200;
  expect(shown(sim)).toMatchObject({ here: undefined, next: 'secaucus', marks: { secaucus: 'next Next stop' } });
});

it('names what is passed without a stop', () => {
  const sim = drive('new-jersey', 'trenton', 'princeton-junction', 'express', { station: 'hamilton', off: -200, speed: 50 });
  expect(shown(sim).marks).toMatchObject({ trenton: 'past', hamilton: 'pass Passing', 'princeton-junction': 'next Last stop', 'new-brunswick': 'pass' });
  sim.train.front += 1000;
  expect(shown(sim).marks.hamilton).toBe('past');
});

it('ends at the last stop, and has nothing to say after it', () => {
  const sim = drive('maryland', 'odenton', 'seabrook', 'express', { station: 'seabrook', off: 2 });
  expect(shown(sim)).toMatchObject({ here: 'seabrook', next: undefined, label: 'At Seabrook, the last stop.', marks: { seabrook: 'here Last stop', 'new-carrollton': 'pass' } });
  sim.score.result = {};
  Object.assign(sim.train, { front: sim.train.front + 900, speed: 20 });
  expect(shown(sim)).toMatchObject({ here: undefined, next: undefined, label: 'No more stops.', marks: { seabrook: 'past' } });
});

it('speaks of stations in open mode, where nobody has to stop', () => {
  const sim = drive('maryland', 'seabrook', 'new-carrollton', 'open', { station: 'seabrook', off: 700, speed: 20 });
  Object.assign(sim, { score: null });
  expect(shown(sim)).toMatchObject({ next: 'new-carrollton', marks: { 'new-carrollton': 'next Last station' } });
  // The end of the line is not a station.
  Object.assign(sim, { next: { id: 'end' } });
  expect(shown(sim)).toMatchObject({ next: undefined });
});

it('stays at a station while the train creeps away from it', () => {
  const sim = drive('maryland', 'seabrook', 'odenton', 'local', { station: 'seabrook', off: 5, speed: 1.5 });
  expect(standing(sim, null)).toBeNull();
  expect(standing(sim, sim.origin)).toBe(sim.origin);
  sim.train.speed = 2;
  expect(standing(sim, sim.origin)).toBeNull();
});

it('follows a real trip from stop to stop, both ways', () => {
  for (const [from, by, to] of [['new-carrollton', 'seabrook', 'bowie-state'], ['bowie-state', 'seabrook', 'new-carrollton']]) {
    const { route, trip } = plan('maryland', from, to, 'local');
    const sim = new Simulation(route, trip);
    sim.autopilot = new Driver(sim.train, sim.next);
    const said: string[] = [];
    let here = null;
    for (let i = 0; i < 1500 / DT && !sim.score!.result; i++) {
      sim.step();
      if (i % 100) continue;
      here = standing(sim, here);
      const text = `${here?.id ?? '-'} ${upcoming(sim, here)?.id ?? '-'}`;
      if (said.at(-1) !== text) said.push(text);
    }
    expect(said).toEqual([`${from} ${by}`, `- ${by}`, `${by} ${to}`, `- ${to}`, `${to} -`]);
  }
}, 60_000);

it('comes closer as the next stop does, and never less than the last stretch', () => {
  const most = 80_000;
  expect(wish(true, 9000, most)).toBe(SPAN.standing);
  expect(wish(false, null, most)).toBe(SPAN.standing);
  expect(wish(false, 200_000, most)).toBe(most);
  let before = Infinity;
  for (let left = 60_000; left >= 0; left -= 500) {
    const span = wish(false, left, most);
    expect(span).toBeLessThanOrEqual(before);
    expect(span).toBeGreaterThanOrEqual(SPAN.running);
    before = span;
  }
});

it('keeps the train, the next stop and the ends of the line on the map, the way of travel up', () => {
  const trips = REGIONS.flatMap((r) => openRuns(r).filter((j) => [r.lines[0].stops[0], r.lines[0].stops.at(-1)].includes(j.from)));
  for (const trip of trips) {
    const { route } = prepare(files[trip.region], trip);
    const { stations } = route.data;
    for (const size of SIZES) {
      const most = widest(route, size.height);
      const inside = ([x, y]: [number, number]) => x > 0 && x < size.width && y > 0 && y < size.height;
      for (let i = 0; i + 1 < stations.length; i++) for (const share of [0.02, 0.5, 0.97]) {
        const front = stations[i].mark + (stations[i + 1].mark - stations[i].mark) * share;
        const spot = (s: number, span: number) => { const p = route.position(s); return place(look(route, front, span, size), p.x, p.y); };
        const span = wish(false, stations[i + 1].mark - front, most);
        const text = `${trip.from}, ${stations[i].id} ${share}, ${size.height}`;
        expect(inside(spot(front, span)), text).toBe(true);
        expect(inside(spot(stations[i + 1].mark, span)), text).toBe(true);
        expect(spot(stations[i + 1].mark, span)[1], text).toBeLessThan(spot(front, span)[1]);
        expect(inside(spot(front, SPAN.least)), text).toBe(true);
        for (const st of [stations[0], stations[stations.length - 1]]) expect(inside(spot(st.mark, most)), text).toBe(true);
      }
      // A stop run past stays in sight below.
      const { mark } = stations[1];
      const p = route.position(mark);
      expect(inside(place(look(route, mark + 390, wish(false, -390, most), size), p.x, p.y))).toBe(true);
    }
  }
});

it('keeps the whole way to the next stop on the map, also where it bends far out to one side', () => {
  const faults: string[] = [];
  let worst = 1;
  for (const trip of REGIONS.flatMap((r) => openRuns(r).filter((j) => [r.lines[0].stops[0], r.lines[0].stops.at(-1)].includes(j.from)))) {
    const { route } = prepare(files[trip.region], trip);
    const { stations } = route.data;
    // The last is that of a tall window, where the bend between New York and Newark left it.
    for (const size of [...SIZES, { width: 202, height: 950 }]) {
      const most = widest(route, size.height);
      for (const a of stations) for (const b of stations) for (const share of [0.01, 0.1, 0.4, 0.8, 0.98]) {
        if (b.mark <= a.mark) continue;
        const front = a.mark + (b.mark - a.mark) * share;
        const span = wish(false, b.mark - front, most);
        const by = roomy(route, front, b.mark, span, most, size);
        worst = Math.max(worst, by);
        const view = look(route, front, Math.min(span * by, most), size, b.mark - front);
        for (let i = 0; i <= 100; i++) {
          const p = route.position(front + ((b.mark - front) * i) / 100);
          const [x, y] = place(view, p.x, p.y);
          if (x < 4 || x > size.width - 4 || y < 0 || y > size.height) { faults.push(`${a.id} to ${b.id} ${share}, ${size.width} x ${size.height}: ${x.toFixed(0)}, ${y.toFixed(0)}`); break; }
        }
      }
    }
  }
  expect(faults).toEqual([]);
  expect(worst).toBeLessThan(4);
});

it('moves and zooms smoothly on whole trips, and keeps the way to the next stop on the map meanwhile', () => {
  const worst = { aside: 0, closer: 1, out: 0 };
  for (const region of REGIONS) for (const [i, journey] of journeys(region).entries()) {
    // Every long one, where it has most room to lurch, and a few others
    const stops = region.lines[0].stops;
    const far = Math.abs(stops.indexOf(journey.from) - stops.indexOf(journey.to)) > stops.length * 0.6;
    if (i % (far ? 5 : 23)) continue;
    const { route, trip } = prepare(files[region.id], journey);
    const mark = (id: string) => route.data.stations.find((s) => s.id === id)!.mark;
    for (const size of [SIZES[1], { width: 202, height: 950 }]) {
      const most = widest(route, size.height);
      const aim = new Aim();
      let [front, x] = [mark(journey.from), NaN];
      const real = 0.1;
      for (const call of trip.calls) {
        const goal = mark(call.station);
        // It stands for a while, then runs at up to 50 m/s and brakes.
        for (let t = 0; front < goal - 1; t += real) {
          const stands = t < 6;
          const speed = stands ? 0 : Math.min(50, (t - 6) * 0.5 + 1, Math.sqrt(goal - front) + 0.5);
          front = Math.min(front + speed * real, goal);
          const to = stands ? null : goal;
          const before = aim.span;
          aim.step(real, false, aim.follow(real, false, route, front, to, wish(stands, goal - front, most), most, size), to === null ? 0 : to - front);
          const view = look(route, front, aim.span, size, aim.reach);
          const own = route.position(front);
          const [now] = place(view, own.x, own.y);
          // On leaving, it zooms out from a station to the whole way in a second, which moves everything.
          if (!Number.isNaN(x) && (stands || t > 12)) worst.aside = Math.max(worst.aside, Math.abs(now - x));
          x = now;
          if (stands || t < 12) continue;
          if (before) worst.closer = Math.min(worst.closer, aim.span / before);
          for (let k = 0; k <= 20; k++) {
            const p = route.position(front + ((goal - front) * k) / 20);
            const [px] = place(view, p.x, p.y);
            worst.out = Math.max(worst.out, -px, px - size.width);
          }
        }
      }
    }
  }
  // In a tenth of a second: pixels to the side, and how much closer; and how far beyond the edge, px
  expect(worst.aside).toBeLessThan(6);
  expect(worst.closer).toBeGreaterThan(0.95);
  expect(worst.out).toBeLessThan(1);
}, 60_000);

it('turns without jumps, and shows metres at the same scale in every direction', () => {
  const { route } = plan('bay-area', 'tamien', 'san-francisco', 'open');
  const size = SIZES[1];
  const most = widest(route, size.height);
  let was: number | null = null;
  for (let front = 3000; front < route.length - 3000; front += 20) {
    const { up, m, matrix: [a, b, c, d] } = look(route, front, 4000, size);
    if (was !== null) expect(Math.abs(around(up - was))).toBeLessThan(0.06);
    was = up;
    expect(Math.hypot(a, b) * m).toBeCloseTo(1);
    expect(a * c + b * d).toBeCloseTo(0);
  }
  was = null;
  for (let span = SPAN.least; span < most; span *= 1.02) {
    const { up } = look(route, 40_000, span, size);
    if (was !== null) expect(Math.abs(around(up - was))).toBeLessThan(0.15);
    was = up;
  }
  expect(around(3 * Math.PI + 0.1)).toBeCloseTo(-Math.PI + 0.1);
});

it('fades small streets first, and has a round scale that fits', () => {
  for (const m of [1, 5, 20, 100, 400]) {
    const [large, middle, small] = strength(m);
    expect(large).toBeGreaterThanOrEqual(middle);
    expect(middle).toBeGreaterThanOrEqual(small);
    const [metres, text] = scaleOf(m, 52);
    if (m > 2) expect(metres / m).toBeLessThanOrEqual(52);
    expect(text).toMatch(/^\d+ (m|mi)$/);
  }
  expect(strength(400)[2]).toBe(0);
});

it('never lays one name over another, and never loses the next stop', () => {
  let left = 0;
  for (const region of REGIONS) for (const journey of journeys(region).filter((_, i) => i % 7 === 0)) {
    const sim = drive(region.id, journey.from, journey.to, journey.pattern, { station: journey.from, off: 400, speed: 30 });
    const { route, train } = sim;
    const goal = sim.next.mark;
    for (const size of SIZES) for (const share of [0, 0.4, 0.9, 0.99]) for (const zoom of [0.2, 1, 3, 1000]) {
      train.front = goal - (goal - route.data.stations.find((s) => s === sim.origin)!.mark) * (1 - share);
      const most = widest(route, size.height);
      const span = Math.min(Math.max(wish(false, goal - train.front, most) * zoom, SPAN.least), most);
      const view = look(route, train.front, span, size, share ? goal - train.front : 0);
      const here = share ? null : sim.origin;
      const next = upcoming(sim, here)!;
      const dots = marks(sim, here, next).map(({ station, ...m }) => {
        const p = route.position(station.mark);
        const [x, y] = place(view, p.x, p.y);
        return { ...m, name: station.name, x, y };
      }).filter(({ x, y }) => y > -4 && y < size.height + 4 && x > -20 && x < size.width + 20);
      const names = placeNames(measure, dots, { width: size.width, top: 6, bottom: size.height - 24, train: [size.width / 4, size.height * 0.7] }, view.m > 90);
      left += dots.length - names.length;
      if (dots.some((d) => d.kind === 'next')) expect(names[0].dot.kind).toBe('next');
      const sorted = [...names].sort((a, b) => a.top - b.top);
      sorted.forEach((n, i) => {
        expect(n.top).toBeGreaterThanOrEqual(6);
        expect(n.bottom).toBeLessThanOrEqual(size.height - 24);
        if (i) expect(n.top).toBeGreaterThanOrEqual(sorted[i - 1].bottom + 2);
      });
    }
  }
  // With the whole line on the map there is not room for all of them.
  expect(left).toBeGreaterThan(0);
});

/** Widths of the letters as a browser on a Mac draws them, in hundredths of their height */
const LETTERS = new Map('064,147,259,362,463,561,664,756,863,964, 20,A67,B63,C70,D69,E57,F54,G72,H72,I25,J54,K64,L54,M85,N71,O75,P60,Q75,R63,S62,T59,U70,V66,W95,X67,Y65,Z63,a53,b58,c53,d58,e54,f34,g58,h57,i23,j23,k52,l23,m84,n56,o56,p58,q58,r35,s50,t34,u56,v51,w77,x51,y52,z49'
  .split(',').map((t) => [t[0], Number(t.slice(1)) / 100]));
const exact: Measure = (text, font) => [...text].reduce((w, c) => w + LETTERS.get(c)! * parseInt(font.slice(4)), 0);

it('keeps every name inside the map, for every station of every line, both ways', () => {
  let left = 0;
  const faults = new Set<string>();
  for (const region of REGIONS) for (const run of openRuns(region).filter((j) => [region.lines[0].stops[0], region.lines[0].stops.at(-1)].includes(j.from))) {
    const { route } = prepare(files[region.id], run);
    const { stations } = route.data;
    const sim = drive(region.id, run.from, run.to, 'open', { station: run.from, speed: 30 });
    for (const size of SIZES) for (const next of stations.slice(1)) for (const away of [8000, 3000, 1000, 300, 0, -300]) for (const zoom of [0.4, 1, 4, 1000]) {
      const front = Math.max(next.mark - away, 0);
      const most = widest(route, size.height);
      const view = look(route, front, Math.min(Math.max(wish(false, away, most) * zoom, SPAN.least), most), size, next.mark - front);
      const spot = (s: Station | number) => { const p = route.position(typeof s === 'number' ? s : s.mark); return place(view, p.x, p.y); };
      sim.train.front = front;
      const dots = marks(sim, null, next).map(({ station, ...m }) => { const [x, y] = spot(station); return { ...m, name: station.name, x, y }; })
        .filter(({ x, y }) => x > -20 && x < size.width + 20 && named(y, size.height));
      for (const n of placeNames(exact, dots, { width: size.width, top: 6, bottom: size.height - 24, train: spot(front) }, view.m > 90)) {
        const wide = Math.max(...n.lines.map((t) => exact(t, n.font)), exact(n.note, '500 12px x'));
        const [from, to] = n.right ? [n.x, n.x + wide] : [n.x - wide, n.x];
        if (!n.right) left++;
        if (from < 4 || to > size.width - 4) faults.add(`${run.to}: ${n.lines.join(' ')}, ${from.toFixed(0)} to ${to.toFixed(0)} of ${size.width}`);
      }
    }
  }
  expect([...faults]).toEqual([]);
  expect(left).toBeGreaterThan(0);
});

it('keeps a name inside the map wherever its dot is', () => {
  for (const { width, height } of SIZES) for (const name of ['New York Penn Station', 'South San Francisco', 'Newark Liberty Airport']) for (let x = -19; x < width + 20; x++) for (const tight of [true, false]) {
    const [n] = placeNames(exact, [{ name, x, y: 100, kind: 'next', note: 'Next station', rank: 110 }], { width, top: 6, bottom: height - 24, train: [x - 8, 95] }, tight);
    const wide = Math.max(...n.lines.map((t) => exact(t, n.font)), exact(n.note, '500 12px x'));
    expect(n.right ? n.x : n.x - wide, `${name} at ${x} of ${width}`).toBeGreaterThanOrEqual(4);
    expect(n.right ? n.x + wide : n.x, `${name} at ${x} of ${width}`).toBeLessThanOrEqual(width - 4);
  }
});

it('has a title for every station that fits beside the button', () => {
  // 104 px are free in the narrowest panel, some of them left for other systems' letters
  for (const { stations } of REGIONS) for (const { name } of stations) expect(exact(title(name), '600 13px x'), title(name)).toBeLessThan(101);
  // Still one for each
  for (const { stations } of REGIONS) expect(new Set(stations.map((s) => title(s.name))).size).toBe(stations.length);
});

it('names the next stop wherever its dot is, at the latest at the upper edge', () => {
  for (const { width, height } of SIZES) for (let y = -10; y < height + 10; y += 0.5) for (const name of ['Rahway', 'Newark Penn Station']) {
    if (!named(y, height)) continue;
    const dot = { name, x: 50, y, kind: 'next' as const, note: 'Next stop', rank: 110 };
    expect(placeNames(measure, [dot], { width, top: 6, bottom: height - 24, train: [50, 100] }, false), `${name} at ${y} of ${height}`).toHaveLength(1);
  }
  expect(named(-1, 300)).toBe(false);
  expect(named(301, 300)).toBe(false);
});

it('begins a name beside the train, not under it', () => {
  const dot = { name: 'New York Penn', x: 40, y: 100, kind: 'past' as const, note: '', rank: 1 };
  const start = (train: [number, number]) => placeNames(measure, [dot], { width: 178, top: 6, bottom: 260, train }, true)[0].x;
  expect(start([40, 100])).toBe(51);
  expect(start([48, 95])).toBe(59);
  expect(start([48, 60])).toBe(51);
  expect(start([30, 95])).toBe(51);
});

it('breaks a name that would begin under the train into two lines instead', () => {
  for (const [name, at] of [['Mountain View', 50], ['Redwood City', 60], ['New York Penn Station', 60]] as const) {
    const [n] = placeNames(exact, [{ name, x: at, y: 100, kind: 'next', note: '', rank: 110 }], { width: 174, top: 6, bottom: 260, train: [at + 14, 100] }, false);
    expect(n.right && n.x, name).toBe(at + 28);
    expect(n.lines, name).toHaveLength(2);
  }
});

it('breaks a long name into two lines of about the same length', () => {
  const font = '600 13px x';
  expect(wrap(measure, 'South San Francisco', 90, font).lines).toEqual(['South San', 'Francisco']);
  expect(wrap(measure, 'Rahway', 10, font).lines).toEqual(['Rahway']);
  expect(wrap(measure, 'San Bruno', 200, font).lines).toEqual(['San Bruno']);
});

afterEach(() => { vi.unstubAllGlobals(); });

it('zooms with + and - wherever they are on the keyboard, and never while a page is open', () => {
  const heard: Record<string, (e: unknown) => void> = {};
  let page = false;
  vi.stubGlobal('window', { addEventListener: (type: string, f: (e: unknown) => void) => { heard[type] = f; } });
  vi.stubGlobal('document', { addEventListener: () => {}, querySelectorAll: () => (page ? [{ id: 'menu' }] : []) });
  const done: string[] = [];
  const taken = vi.fn();
  const keyboard = new Keyboard(Object.fromEntries(['KeyV', '+', '=', '-', 'Digit0', '0'].map((k) => [k, () => { done.push(k); }])), taken);
  const controls = { throttle: 0.4, brake: 0, independent: 0, emergency: false };
  keyboard.train = { controls, speed: 0 } as unknown as Keyboard['train'];
  const press = (code: string, key: string, more = {}) => heard.keydown({ code, key, preventDefault: () => {}, ...more });
  press('KeyV', 'v');
  press('Equal', '+', { shiftKey: true });
  press('Equal', '=');
  press('BracketRight', '+');
  press('NumpadAdd', '+');
  press('Minus', '-');
  press('Slash', '-');
  press('Digit0', '0');
  press('Digit0', 'à');
  expect(done).toEqual(['KeyV', '+', '=', '+', '+', '-', '-', 'Digit0', 'Digit0']);
  press('Equal', '+', { metaKey: true });
  page = true;
  press('KeyV', 'v');
  press('Equal', '+');
  press('Digit0', '0');
  expect(done).toHaveLength(9);
  expect(taken).not.toHaveBeenCalled();
  expect(controls).toEqual({ throttle: 0.4, brake: 0, independent: 0, emergency: false });
});

it('lists its keys in Help, and has every field to type in on a page of its own', () => {
  const html = readFileSync('index.html', 'utf8');
  for (const k of ['V', '+', '-', '0']) expect(html).toContain(`<kbd>${k}</kbd>`);
  expect(html.replace(/<dialog[\s\S]*?<\/dialog>/g, '')).not.toMatch(/<(input|textarea|select)/);
});
