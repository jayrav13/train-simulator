/**
 * Where everything in the driver's cab is. Metres in the locomotive: to the right of its middle, above the rails, and
 * ahead of its middle. The nose, the glass and its slope follow the model of the locomotive; the desk follows photographs,
 * but stands a little higher and further forward than the real one, so that its screens show above the panel of the game.
 */
export type P = [right: number, up: number, ahead: number];

/** The driver's eyes, in the seat on the right */
export const EYE: P = [0.6, 2.98, 7.93];

/** How the windscreen leans back, per metre up, and how each half of it is swept back, per metre from the middle */
export const [LEAN, SWEEP] = [0.5, 0.22];
/** The inside of the glass, m ahead of the middle of the locomotive */
export const glass = (u: number, v: number) => 9.05 - LEAN * (v - 2.4) - SWEEP * Math.abs(u);

/** Each half of the windscreen: its edge at the middle post, at the outer side below and above, and its height */
export const PANE = { post: 0.09, low: 1.29, high: 1.21, bottom: 2.45, top: 3.26 };
/** The window in the door's side of the cab: how far to the side, from and to along the cab, and its height */
export const SIDE = { at: 1.38, from: 7.1, to: 7.75, bottom: 2.42, top: 3.17 };
/** The blind is drawn down to here: no lower than the panels at the top of the screen reach */
export const BLIND = 3.215;

/** The front edge of the desk, which hides what lies below it. It bends around the driver. */
export const edge = (u: number): P => {
  const d = (u - EYE[0]) / 0.75;
  return [u, 2.7, 8.73 - 0.13 * d * d];
};
/** The face of the desk below that edge, which carries the screens: how it falls and comes nearer, per metre */
export const FACE = { down: 0.87, near: 0.493, height: 0.23 };

/** What stands on the face: its middle, width, and height, m, and its upper edge below that of the desk */
export interface Panel { u: number; width: number; height: number; top: number }
export const PANELS = {
  radio: { u: 0.005, width: 0.17, height: 0.14, top: 0.02 },
  data: { u: 0.245, width: 0.165, height: 0.175, top: 0.012 },
  main: { u: 0.6, width: 0.27, height: 0.19, top: 0.012 },
  signal: { u: 0.815, width: 0.105, height: 0.19, top: 0.012 },
  rear: { u: 1.085, width: 0.2, height: 0.15, top: 0.016 },
} satisfies Record<string, Panel>;

/** The levers: where each turns, how long it is, and how far it leans back at nothing and forward at full, radians */
export const LEVERS = {
  throttle: { at: [0.425, 2.535, 8.545], long: 0.165, from: -0.3, to: 0.45 },
  brake: { at: [0.945, 2.57, 8.57], long: 0.2, from: -0.3, to: 0.42 },
  independent: { at: [1.045, 2.57, 8.56], long: 0.185, from: -0.25, to: 0.4 },
} as const satisfies Record<string, { at: P; long: number; from: number; to: number }>;

/** The lowest part of the face that the panel of the game leaves in sight: this far below the edge of the desk */
const SEEN = 0.128;
/** How far below level the driver sees that, radians */
export const SIGHT = (() => {
  const [, up, ahead] = edge(EYE[0]);
  return Math.atan2(EYE[1] - up + SEEN * FACE.down, ahead - SEEN * FACE.near - EYE[2]);
})();

/** Whether the driver sees out in a direction: metres to the right and up for each metre ahead. */
export function clear(right: number, up: number): boolean {
  const out = (share: number): P => [EYE[0] + right * share, EYE[1] + up * share, EYE[2] + share];
  // Where that line meets the glass
  let share = 0.7;
  for (let i = 0; i < 20; i++) { const [u, v] = out(share); share = glass(u, v) - EYE[2]; }
  const [u, v] = out(share);
  const side = Math.abs(u);
  const outer = PANE.low + (PANE.high - PANE.low) * ((v - PANE.bottom) / (PANE.top - PANE.bottom));
  if (side < PANE.post || side > outer || v > BLIND || v < PANE.bottom) return false;
  // And it passes over the edge of the desk.
  let at = 0.7;
  for (let i = 0; i < 20; i++) at = edge(out(at)[0])[2] - EYE[2];
  return out(at)[1] > edge(0)[1];
}
