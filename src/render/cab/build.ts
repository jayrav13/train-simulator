import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BLIND, edge, FACE, glass, LEVERS, PANE, PANELS, SIDE, type P } from './plan';
import { place, Shape, type Finish } from './shape';
import { frameOf } from './slate';

/** Colours as seen in photographs of the real cab: a grey-green desk, warm grey walls, dark plates and frames */
const HUE = { desk: 0xb4c4bc, lip: 0xb9b6a8, wall: 0xb3aea4, roof: 0xc9c5bb, rubber: 0x17181a, plate: 0x23252e, frame: 0x55575a, black: 0x1b1b1d, blind: 0xbfb8a4, gold: 0xb79a4e, red: 0xb3202c, steel: 0x9aa0a3 };

const STEPS = 40;
const [LEFT, RIGHT] = [-1.36, 1.36];
const across = (n = STEPS) => Array.from({ length: n + 1 }, (_, i) => LEFT + ((RIGHT - LEFT) * i) / n);

/** Less light reaches what lies low and far back in the cab. */
const deep = (p: THREE.Vector3) => THREE.MathUtils.clamp(0.35 + (p.y - 2.45) * 1.1, 0.12, 1) * THREE.MathUtils.clamp((p.z - 7.0) / 1.2, 0.25, 1);

/** A corner of a pane, rounded: points around it from one side to the other */
function outline(side: number, grow: number, bottom = PANE.bottom, top = PANE.top): [number, number][] {
  const r = 0.07 + grow;
  const corners: [number, number, number][] = [
    [PANE.post - grow, bottom - grow, Math.PI], [PANE.low + grow, bottom - grow, 1.5 * Math.PI],
    [PANE.high + grow, top + grow, 0], [PANE.post - grow, top + grow, 0.5 * Math.PI],
  ];
  return corners.flatMap(([u, v, from], i) => {
    const [cu, cv] = [u + (i === 0 || i === 3 ? r : -r), v + (i < 2 ? r : -r)];
    return Array.from({ length: 7 }, (_, k): [number, number] => {
      const a = from + (k / 6) * (Math.PI / 2);
      return [side * (cu + r * Math.cos(a)), cv + r * Math.sin(a)];
    });
  });
}

const box = (s: Shape, size: P, at: THREE.Matrix4, finish: Finish, round = 0.006) =>
  s.add(new RoundedBoxGeometry(...size, 2, Math.min(round, Math.min(...size) / 2.01)), at, finish);
const moved = (p: P, turn = 0) => new THREE.Matrix4().makeRotationX(turn).setPosition(place(p));
/** A bar from one place to another */
function bar(s: Shape, a: P, b: P, radius: number, finish: Finish, sides = 12) {
  const [from, to] = [place(a), place(b)];
  const way = to.clone().sub(from);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
  s.add(new THREE.CylinderGeometry(radius, radius, way.length(), sides), new THREE.Matrix4().compose(from.lerp(to, 0.5), turn, new THREE.Vector3(1, 1, 1)), finish);
}

/** The windscreen's frame and post, the blinds and wipers, and the walls and roof around them. */
function* shell(s: Shape) {
  const wall = { hue: HUE.wall, open: (p: THREE.Vector3) => 0.42 * deep(p), gloss: 0.06 };
  for (const side of [-1, 1]) {
    const ring = (grow: number, back: number) => {
      const points = outline(side, grow).map(([u, v]) => place([u, v, glass(u, v) - back]));
      return [...points, points[0]];
    };
    // Dark rubber around the glass, then the way in through the thick wall
    s.folded([ring(0, 0), ring(0, 0.012), ring(0.018, 0.02)], { hue: HUE.rubber, gloss: 0.15, open: 0.7 });
    s.sheet([ring(0.018, 0.02), ring(0.026, 0.055), ring(0.034, 0.075)], { ...wall, open: 0.75 });
    // The wall itself, as a flat piece with a hole, bent onto the slope of the glass
    const flat = new THREE.Shape([[0, 2.2], [side * 1.5, 2.2], [side * 1.5, 3.46], [0, 3.46]].map(([u, v]) => new THREE.Vector2(u, v)));
    flat.holes.push(new THREE.Path(outline(side, 0.034).map(([u, v]) => new THREE.Vector2(u, v))));
    const g = new THREE.ShapeGeometry(flat);
    const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
    for (let i = 0; i < p.count; i++) {
      const [u, v] = [p.getX(i), p.getY(i)];
      p.setXYZ(i, -u, v, glass(u, v) - 0.075);
      n.setXYZ(i, side * 0.2, -0.44, -0.87);
    }
    s.add(g, new THREE.Matrix4(), wall);
    yield;
    // The blind on its roller, a little way down
    const [a, b] = [side * (PANE.post + 0.01), side * (PANE.high - 0.02)];
    const at = (u: number, v: number, back: number): P => [u, v, glass(u, v) - back];
    bar(s, at(a, 3.325, 0.115), at(b, 3.325, 0.115), 0.026, { hue: HUE.blind, open: 0.5 }, 18);
    s.sheet([[place(at(a, 3.31, 0.095)), place(at(b, 3.31, 0.095))], [place(at(a, BLIND, 0.095)), place(at(b, BLIND, 0.095))]], { hue: HUE.blind, open: 0.55 });
    bar(s, at(a, BLIND, 0.095), at(b, BLIND, 0.095), 0.008, { hue: HUE.steel, open: 0.5, gloss: 0.4 });
    // Wipers rest beside the post, outside the glass.
    const out = (u: number, v: number): P => [side * u, v, glass(u, v) + 0.03];
    bar(s, out(0.2, 2.5), out(0.135, 3.0), 0.004, { hue: HUE.black });
    bar(s, out(0.155, 2.62), out(0.12, 3.12), 0.006, { hue: HUE.black });
    yield;
  }
  // Side walls, with their window, and the roof
  const { at, from, to, bottom, top } = SIDE;
  for (const side of [-1, 1]) {
    // It ends where the slope of the front begins.
    const rect = (l: number, r: number | null, b: number, t: number) => s.sheet([b, t].map((v) => [l, r ?? glass(at, v) - 0.07].map((w) => place([side * at, v, w]))), wall);
    rect(6.4, null, 1.6, bottom); rect(6.4, null, top, 3.6); rect(6.4, from, bottom, top); rect(to, null, bottom, top);
  }
  s.sheet([[LEFT, 3.4, 8.7], [LEFT, 3.52, 8.3], [LEFT, 3.55, 6.4]].map(([, v, w]) => across(2).map((u) => place([u, v, w]))), { hue: HUE.roof, open: 0.35 });
  yield;
}

/** A place on the face of the desk, `down` along it from the edge */
const face = (u: number, down: number): P => {
  const [, v, w] = edge(u);
  return [u, v - FACE.down * down, w - FACE.near * down];
};

function* desk(s: Shape) {
  const finish = { hue: HUE.desk, open: (p: THREE.Vector3) => 0.8 * deep(p) + 0.1, gloss: 0.1 };
  const row = (f: (u: number) => P) => across().map((u) => place(f(u)));
  const from = (v: number, w: number) => row((u) => [u, edge(u)[1] + v, edge(u)[2] + w]);
  // From the glass up to the edge, which is a padded strip
  s.sheet([row((u) => [u, 2.62, glass(u, 2.62) - 0.03]), from(-0.012, 0.06)], { ...finish, hue: HUE.lip });
  s.sheet([from(-0.012, 0.06), from(0, 0.045), from(0.004, 0.022), from(0, 0.004), from(-0.012, -0.008), from(-0.02, -0.01)], { hue: HUE.lip, open: 0.95, gloss: 0.15 });
  s.sheet([from(-0.02, -0.01), row((u) => face(u, FACE.height))], finish);
  yield;
  // The table, with the dark plate that carries the levers
  const table = (back: number, lift = 0) => row((u) => { const [, v, w] = face(u, FACE.height); return [u, v - back * 0.06 + lift, w - back]; });
  s.sheet([table(0), table(0.02), table(0.42)], { ...finish, open: 0.6 });
  s.sheet([table(0.03, 0.006).slice(23, 36), table(0.4, 0.006).slice(23, 36)], { hue: HUE.plate, open: 0.55, gloss: 0.3 });
  yield;
  // Frames of the screens, standing a little proud of the desk
  for (const name of Object.keys(PANELS) as (keyof typeof PANELS)[]) {
    const { width, height } = PANELS[name];
    const { at, x, y, out } = frameOf(name);
    const m = new THREE.Matrix4().makeBasis(x.clone().normalize(), y.clone().normalize(), out);
    m.setPosition(at.clone().addScaledVector(x.clone().normalize(), width / 2).addScaledVector(y.clone().normalize(), height / 2).addScaledVector(out, -0.0135));
    box(s, [width + 0.01, height + 0.01, 0.024], m, { hue: name === 'signal' ? HUE.black : HUE.frame, open: 0.7, gloss: 0.2 }, 0.005);
    yield;
  }
  // The strip of lamps and buttons between the two screens on the left
  const lamp = (u: number, down: number, hue: number, r = 0.0105) => {
    const p = face(u, down);
    const turn = Math.atan2(FACE.down, FACE.near);
    s.add(new THREE.CylinderGeometry(r * 1.25, r * 1.35, 0.008, 20), moved(p, -turn), { hue: HUE.steel, open: 0.8, gloss: 0.4 });
    s.add(new THREE.SphereGeometry(r, 18, 8, 0, 2 * Math.PI, 0, Math.PI / 2), moved([p[0], p[1] + 0.002, p[2] - 0.003], -turn), { hue, open: 1, gloss: 0.5 });
  };
  lamp(0.36, 0.03, 0xe8b21c); lamp(0.4, 0.03, 0xc3202a); lamp(0.38, 0.075, 0xe9e7df); lamp(0.38, 0.115, 0xe9e7df);
  // The red button that answers the alerter
  const [u, v, w] = [0.3, 2.505, 8.42];
  s.add(new THREE.CylinderGeometry(0.02, 0.024, 0.012, 24), moved([u, v, w]), { hue: HUE.steel, gloss: 0.4 });
  s.add(new THREE.SphereGeometry(0.03, 24, 10, 0, 2 * Math.PI, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1, 0.5, 1).setPosition(place([u, v + 0.012, w])), { hue: HUE.red, gloss: 0.35 });
  for (const { at } of Object.values(LEVERS)) box(s, [0.06, 0.03, 0.13], moved([at[0], at[1] + 0.005, at[2]]), { hue: HUE.black, open: 0.5, gloss: 0.2 }, 0.012);
  // The brakes have a block of their own, higher than the table.
  const { brake, independent } = LEVERS;
  box(s, [0.2, 0.08, 0.16], moved([(brake.at[0] + independent.at[0]) / 2, brake.at[1] - 0.04, brake.at[2]]), { hue: HUE.plate, open: 0.5, gloss: 0.2 }, 0.01);
  yield;
}

/** A lever stands on its pivot, upright, and is turned by the shader's matrix. */
const LEVER: Record<keyof typeof LEVERS, (s: Shape, long: number) => void> = {
  throttle(s, long) {
    bar(s, [0, 0, 0], [0, long - 0.05, 0], 0.0075, { hue: HUE.black, gloss: 0.4 });
    const profile = [[0.004, -0.062], [0.0125, -0.058], [0.014, -0.045], [0.0155, -0.02], [0.021, -0.006], [0.0225, 0.004], [0.02, 0.013], [0.012, 0.0185], [0, 0.02]];
    s.add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 28), moved([0, long, 0]), { hue: HUE.black, gloss: 0.6 });
  },
  brake(s, long) {
    bar(s, [0, 0, 0], [0, long, 0], 0.005, { hue: HUE.gold, gloss: 0.6 });
    s.add(new THREE.CapsuleGeometry(0.0125, 0.052, 8, 24), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, long, 0), { hue: HUE.red, gloss: 0.6 });
  },
  independent(s, long) {
    bar(s, [0, 0, 0], [0, long, 0], 0.006, { hue: HUE.steel, gloss: 0.6 });
    s.add(new THREE.SphereGeometry(0.0145, 24, 16), moved([0, long, 0]), { hue: HUE.black, gloss: 0.6 });
  },
};

/** Everything of the cab that is not on a screen: what stands still as one shape, and the levers. */
export function* shapes(): Generator<undefined, { still: THREE.BufferGeometry; levers: Record<keyof typeof LEVERS, THREE.BufferGeometry> }> {
  const s = new Shape();
  yield* shell(s);
  yield* desk(s);
  const levers = {} as Record<keyof typeof LEVERS, THREE.BufferGeometry>;
  for (const name of Object.keys(LEVERS) as (keyof typeof LEVERS)[]) {
    const lever = new Shape();
    LEVER[name](lever, LEVERS[name].long);
    levers[name] = lever.geometry();
  }
  yield;
  return { still: s.geometry(), levers };
}
