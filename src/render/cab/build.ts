import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BACK, BLIND, BLOCKS, CONTROLS, DRUM, edge, FACE, glass, KNOBS, PANE, PANELS, SIDE, TILT, type P, type Part } from './plan';
import { place, Shape, type Finish } from './shape';
import { frameOf } from './slate';

/** Colours as seen in photographs of the real cab: a grey-green desk, warm grey walls, dark plates and frames */
const HUE = { desk: 0xb4c4bc, lip: 0xb9b6a8, wall: 0xb3aea4, roof: 0xc9c5bb, rubber: 0x17181a, plate: 0x23252e, frame: 0x55575a, black: 0x1b1b1d, blind: 0xbfb8a4, brass: 0x8e8460, red: 0x64161d, steel: 0x8f9497, cast: 0x36383b, plastic: 0x202123 };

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
    const flat = new THREE.Shape([[0, 2.2], [side * 1.5, 2.2], [side * 1.5, 3.6], [0, 3.6]].map(([u, v]) => new THREE.Vector2(u, v)));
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
    rect(BACK.wall, null, BACK.floor, bottom); rect(BACK.wall, null, top, 3.6); rect(BACK.wall, from, bottom, top); rect(to, null, bottom, top);
    // The window's frame: its sides through the thick wall, and dark rubber around it
    const round = (grow: number, out: number) => {
      const [r, l, b, t] = [0.05 + grow, from - grow, bottom - grow, top + grow];
      const points = ([[l, b, 2], [to + grow, b, 3], [to + grow, t, 0], [l, t, 1]] as const).flatMap(([w, v, quarter], i) => Array.from({ length: 7 }, (_, k) => {
        const a = (quarter + k / 6) * (Math.PI / 2);
        return place([side * (at + out), v + (i < 2 ? r : -r) + r * Math.sin(a), w + (i === 0 || i === 3 ? r : -r) + r * Math.cos(a)]);
      }));
      return [...points, points[0]];
    };
    s.folded([round(0.024, -0.001), round(0.02, -0.016), round(-0.006, -0.016), round(-0.006, 0.05)], { hue: HUE.rubber, gloss: 0.15, open: 0.5 });
    yield;
  }
  yield* beside(s);
  // What closes the cab below and behind. It is hardly seen: see `LOOK`.
  s.sheet([BACK.wall, 9].map((w) => [-at, at].map((u) => place([u, BACK.floor, w]))), { hue: HUE.rubber, open: 0.2 });
  s.sheet([BACK.floor, 3.6].map((v) => [-at, at].map((u) => place([u, v, BACK.wall]))), { ...wall, open: 0.1 });
  s.sheet([[3.4, 8.7], [3.52, 8.3], [3.55, BACK.wall]].map(([v, w]) => [-at, 0, at].map((u) => place([u, v, w]))), { hue: HUE.roof, open: 0.35 });
  yield;
}

/** The little there is on the walls between the windscreen and the doors: a joint between two panels, a handle to hold on to beside the door, and on the driver's side a small box. */
function* beside(s: Shape) {
  const open = (p: THREE.Vector3) => 0.5 * deep(p);
  for (const side of [-1, 1]) {
    const on = (w: number, v: number, off: number): P => [side * (SIDE.at - off), v, w];
    // It leans like the windscreen: a dark gap, with the edge of the nearer panel catching a little light
    const line = (from: number, to: number, off: number, finish: Finish) =>
      s.sheet([2.2, 3.6].map((v) => [from, to].map((w) => place(on(8.235 - 0.35 * (v - 2.8) + w, v, off)))), finish);
    line(-0.002, 0.002, 0.0008, { hue: HUE.rubber, open: 0.3 });
    line(-0.0042, -0.002, 0.001, { hue: HUE.roof, open: (p) => 0.62 * deep(p), gloss: 0.2 });
    // The handle: a bar bent back into the wall at both ends, each in a round foot with a rim
    const [w, low, high, away, bend] = [7.97, 2.62, 2.98, 0.045, 0.026];
    const way = new THREE.CurvePath<THREE.Vector3>();
    const at = (v: number, off: number) => place(on(w, v, off));
    way.add(new THREE.LineCurve3(at(low, 0), at(low, away - bend)));
    way.add(new THREE.QuadraticBezierCurve3(at(low, away - bend), at(low, away), at(low + bend, away)));
    way.add(new THREE.LineCurve3(at(low + bend, away), at(high - bend, away)));
    way.add(new THREE.QuadraticBezierCurve3(at(high - bend, away), at(high, away), at(high, away - bend)));
    way.add(new THREE.LineCurve3(at(high, away - bend), at(high, 0)));
    s.add(new THREE.TubeGeometry(way as unknown as THREE.Curve<THREE.Vector3>, 30, 0.0088, 12), new THREE.Matrix4(), { hue: HUE.frame, open, gloss: 0.4 });
    for (const v of [low, high]) s.add(new THREE.CylinderGeometry(0.016, 0.018, 0.005, 28).rotateZ((side * Math.PI) / 2), new THREE.Matrix4().setPosition(at(v, 0.0025)), { hue: HUE.frame, open, gloss: 0.3 });
    yield;
  }
  // The box: a lid on a slightly smaller body, four screws, and a pipe for its wires down to the desk
  const [w, v] = [8.125, 2.66];
  const at = (ahead: number, up: number, off: number) => new THREE.Matrix4().setPosition(place([SIDE.at - off, v + up, w + ahead]));
  const grey = { hue: 0x8b8a84, open, gloss: 0.18 };
  box(s, [0.032, 0.122, 0.082], at(0, 0, 0.016), grey, 0.005);
  box(s, [0.01, 0.13, 0.09], at(0, 0, 0.036), grey, 0.004);
  for (const a of [-1, 1]) for (const b of [-1, 1]) s.add(new THREE.CylinderGeometry(0.0036, 0.0036, 0.002, 16).rotateZ(Math.PI / 2), at(a * 0.036, b * 0.056, 0.0415), { hue: HUE.steel, open, gloss: 0.4, metal: 0.8 });
  bar(s, [SIDE.at - 0.014, v - 0.06, w], [SIDE.at - 0.014, 2.2, w], 0.0075, { ...grey, hue: HUE.plastic });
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
  // Its near edge, rounded off, is seen when the driver looks down or to the side.
  s.sheet([table(0.42), table(0.43, -0.004), table(0.434, -0.014), table(0.434, -0.05)], { hue: HUE.lip, open: 0.45, gloss: 0.15 });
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
  // A few push buttons between the screens on the left, each in a metal ring
  const button = (u: number, down: number, hue: number) => {
    const p = face(u, down);
    const turn = -Math.atan2(FACE.down, FACE.near);
    s.add(new THREE.TorusGeometry(0.0082, 0.0017, 8, 24).rotateX(Math.PI / 2), moved([p[0], p[1] + 0.001, p[2] - 0.002], turn), { hue: HUE.steel, open: 0.8, gloss: 0.5, metal: 0.9 });
    s.add(new THREE.CylinderGeometry(0.0066, 0.0072, 0.006, 24), moved([p[0], p[1] + 0.001, p[2] - 0.0015], turn), { hue, open: 0.75, gloss: 0.35 });
  };
  [0x8c6a22, 0x7b2329, 0xa9a79d, 0xa9a79d].forEach((hue, i) => { button(0.09, 0.03 + 0.032 * i, hue); });
  // The button that answers the alerter
  const [u, v, w] = [0.29, 2.505, 8.42];
  s.add(new THREE.CylinderGeometry(0.014, 0.017, 0.012, 24), moved([u, v, w]), { hue: HUE.steel, gloss: 0.4, metal: 0.9 });
  s.add(new THREE.SphereGeometry(0.019, 24, 10, 0, 2 * Math.PI, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1, 0.4, 1).setPosition(place([u, v + 0.01, w])), { hue: HUE.red, open: 0.6, gloss: 0.3 });
  yield;
  // The blocks that the levers come out of, of dark cast metal, reaching down to the table and back into the desk
  for (const { at, width, length } of Object.values(BLOCKS)) {
    const turn = new THREE.Matrix4().makeRotationX(-TILT);
    const on = (right: number, up: number, ahead: number) => turn.clone().setPosition(place(at).add(new THREE.Vector3(-right, up, ahead).applyMatrix4(turn)));
    const cast = { hue: HUE.cast, open: 0.75, gloss: 0.3 };
    s.add(new RoundedBoxGeometry(width, 0.2, length, 4, 0.009), on(0, -0.1, 0), { ...cast, open: (p) => 0.75 * THREE.MathUtils.clamp((p.y - 2.5) / 0.16, 0.25, 1) });
  }
  yield;
}

/** Less light gets down to where a lever comes out of its slot. */
const reached = (p: THREE.Vector3) => THREE.MathUtils.clamp(0.3 + (p.y - DRUM.radius) * 16, 0.25, 1);
const turned = (s: Shape, profile: [radius: number, along: number][], at: THREE.Matrix4, finish: Finish, sides = 28) =>
  s.add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides), at, finish);
/** The drum that turns in the slot, with a rib along its middle */
function drum(s: Shape, width: number, finish: Finish) {
  s.add(new THREE.CylinderGeometry(DRUM.radius, DRUM.radius, width, 64).rotateZ(Math.PI / 2), new THREE.Matrix4(), finish);
  s.add(new THREE.CylinderGeometry(DRUM.radius + 0.0014, DRUM.radius + 0.0014, width * 0.3, 64).rotateZ(Math.PI / 2), new THREE.Matrix4(), finish);
}
/** A grip across the end of a lever: thickest in the middle, with a rounded edge at both ends */
const crosswise = (s: Shape, half: number, thick: number, at: number, finish: Finish) => turned(s, [
  [0, -half], [thick * 0.62, -half], [thick * 0.72, -half + 0.0012], [thick * 0.76, -half + 0.003], [thick * 0.9, -half * 0.5], [thick, -half * 0.12],
  [thick, half * 0.12], [thick * 0.9, half * 0.5], [thick * 0.76, half - 0.003], [thick * 0.72, half - 0.0012], [thick * 0.62, half], [0, half],
], new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, at, 0), finish);

/** A lever as it stands on the middle of its drum, straight up, or a knob as it stands on its plate, straight ahead. The shader puts it in its place. */
const MADE: Record<Part, (s: Shape, long: number) => void> = {
  // Black plastic: a sleeve, a collar, and a grip that widens to a flat, rounded top
  throttle(s, long) {
    drum(s, 0.017, { hue: HUE.plastic, open: 0.6, gloss: 0.35 });
    turned(s, [[0.0085, DRUM.radius - 0.004], [0.0082, long - 0.03], [0.0098, long - 0.028], [0.0098, long - 0.023], [0.0112, long - 0.021],
      [0.0122, long - 0.012], [0.0142, long + 0.002], [0.0158, long + 0.01], [0.0162, long + 0.014], [0.0154, long + 0.0172], [0.0128, long + 0.019], [0.007, long + 0.0198], [0, long + 0.02]],
    new THREE.Matrix4(), { hue: HUE.plastic, open: reached, gloss: 0.42 });
  },
  // A flat bar out of a drum of bare metal, with a grip of dark red anodised aluminium
  brake(s, long) {
    drum(s, 0.0165, { hue: HUE.steel, open: 0.6, gloss: 0.3, metal: 0.8 });
    s.add(new RoundedBoxGeometry(0.0072, long - DRUM.radius + 0.004, 0.0042, 2, 0.001), new THREE.Matrix4().makeTranslation(0, (long + DRUM.radius) / 2 - 0.002, 0), { hue: HUE.brass, open: reached, gloss: 0.4, metal: 0.8 });
    crosswise(s, 0.032, 0.0092, long, { hue: HUE.red, open: 0.85, gloss: 0.4, metal: 0.5 });
    // Its ends, turned from black plastic
    for (const side of [-1, 1]) s.add(new THREE.CylinderGeometry(0.0074, 0.0074, 0.005, 24).rotateZ(Math.PI / 2), new THREE.Matrix4().makeTranslation(side * 0.0325, long, 0), { hue: HUE.plastic, open: 0.8, gloss: 0.4 });
  },
  independent(s, long) {
    drum(s, 0.0165, { hue: HUE.steel, open: 0.6, gloss: 0.3, metal: 0.8 });
    s.add(new RoundedBoxGeometry(0.0062, long - DRUM.radius + 0.004, 0.004, 2, 0.001), new THREE.Matrix4().makeTranslation(0, (long + DRUM.radius) / 2 - 0.002, 0), { hue: HUE.brass, open: reached, gloss: 0.4, metal: 0.8 });
    crosswise(s, 0.023, 0.0088, long, { hue: HUE.plastic, open: 0.9, gloss: 0.42 });
  },
  // A slim one for two fingers: a round stem with a small, flat grip
  horn(s, long) {
    drum(s, 0.0115, { hue: HUE.plastic, open: 0.6, gloss: 0.35 });
    turned(s, [[0.0042, DRUM.radius - 0.004], [0.004, long - 0.016]], new THREE.Matrix4(), { hue: HUE.steel, open: reached, gloss: 0.45, metal: 0.8 }, 20);
    turned(s, [[0, long - 0.018], [0.0062, long - 0.018], [0.0068, long - 0.016], [0.0082, long - 0.006], [0.0088, long + 0.002], [0.0082, long + 0.0055], [0.006, long + 0.0075], [0, long + 0.008]],
      new THREE.Matrix4().makeScale(1, 1, 0.72), { hue: HUE.plastic, open: 0.9, gloss: 0.42 });
  },
  // A hub of bare metal on a ring, and an arm out of its side with a black ball
  reverser(s, long) {
    const bare = { hue: HUE.steel, open: 0.75, gloss: 0.45, metal: 0.85 };
    turned(s, [[0.0145, 0], [0.0145, 0.0025], [0.0135, 0.0034], [0.0098, 0.0036], [0.0094, 0.012], [0.0084, 0.0136], [0, 0.0142]], new THREE.Matrix4(), bare, 36);
    const out = new THREE.Matrix4().makeRotationX(Math.PI / 2 - 0.2).setPosition(0, 0.0085, 0);
    turned(s, [[0.0036, 0.006], [0.0033, long - 0.006]], out, bare, 18);
    turned(s, [[0.0052, long - 0.0095], [0.0056, long - 0.008], ...Array.from({ length: 15 }, (_, i): [number, number] => {
      const a = 0.6 + ((Math.PI - 0.6) * i) / 14;
      return [0.0096 * Math.sin(a), long - 0.0096 * Math.cos(a)];
    })], out, { hue: HUE.plastic, open: 0.85, gloss: 0.5 }, 32);
  },
  // A round skirt in a metal ring, with a bar across it to turn it by, and a line on its front end
  bell(s, long) {
    turned(s, [[0.0142, 0], [0.0142, 0.0022], [0.013, 0.003], [0.0118, 0.003]], new THREE.Matrix4(), { hue: HUE.steel, open: 0.75, gloss: 0.45, metal: 0.85 }, 36);
    turned(s, [[0.0118, 0], [0.0116, 0.0052], [0.0108, 0.0062], [0, 0.0062]], new THREE.Matrix4(), { hue: HUE.plastic, open: 0.75, gloss: 0.4 }, 36);
    s.add(new RoundedBoxGeometry(0.0078, 0.0125, 2 * long - 0.004, 3, 0.0022), new THREE.Matrix4().makeTranslation(0, 0.0105, 0), { hue: HUE.plastic, open: 0.9, gloss: 0.42 });
    s.add(new THREE.BoxGeometry(0.0014, 0.0004, 0.009), new THREE.Matrix4().makeTranslation(0, 0.0168, long - 0.0085), { hue: 0xc4c6c2, open: 0.9 });
  },
};

/** Where a control stands in the cab at a share of its way, from nothing to full */
export function standing(name: Part, share: number, into = new THREE.Matrix4()): THREE.Matrix4 {
  const { at, from, to } = CONTROLS[name];
  const angle = from + (to - from) * share;
  if (name in KNOBS) into.makeRotationX(-TILT).multiply(new THREE.Matrix4().makeRotationY(angle));
  else into.makeRotationX(angle);
  return into.setPosition(place(at));
}

/** Everything of the cab that is not on a screen: what stands still as one shape, and what the driver moves as another, each part around its own middle. */
export function* shapes(): Generator<undefined, { still: THREE.BufferGeometry; moving: THREE.BufferGeometry }> {
  const s = new Shape();
  yield* shell(s);
  yield* desk(s);
  const moving = new Shape();
  for (const name of Object.keys(CONTROLS) as Part[]) {
    moving.moves++;
    MADE[name](moving, CONTROLS[name].long);
    yield;
  }
  return { still: s.geometry(), moving: moving.geometry() };
}
