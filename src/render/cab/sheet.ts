/** Where everything is on the one picture that all screens are cut from, in its pixels, 2,000 for a metre. */
export type Box = [x: number, y: number, width: number, height: number];

export const SHEET = {
  size: 1024,
  letters: ' 0123456789.-ABCDEFGHIJKLMNOPQRSTUVWXYZ', letter: [48, 64], across: 14,
  /** The first row of the data screen and how far apart they are, and the length of its bars */
  rows: [90, 50], bar: 262,
} as const;

export const SPOTS = {
  main: [0, 0, 540, 380], signal: [544, 0, 210, 380], plain: [770, 8, 16, 16],
  throttle: [800, 8, 100, 200], brake: [908, 8, 100, 200], independent: [908, 400, 100, 200], dot: [770, 32, 24, 24],
  reverser: [918, 214, 78, 182], calls: [784, 362, 117, 188], soft: [780, 220, 128, 128],
  data: [0, 384, 330, 350], rear: [340, 384, 400, 300], radio: [0, 738, 340, 280], letters: [346, 744, 672, 256],
} satisfies Record<string, Box>;

export interface Dial { x: number; y: number; radius: number; most: number; step: number; fine: number; name: string }

/** The gauges of the main screen: all turn the same way, from the lower left. */
export const DIALS = {
  from: -2.3, sweep: 4.6,
  all: {
    speed: { x: 266, y: 158, radius: 120, most: 140, step: 20, fine: 5, name: '' },
    pipe: { x: 85, y: 100, radius: 56, most: 150, step: 50, fine: 10, name: 'PIPE' },
    cylinder: { x: 447, y: 100, radius: 56, most: 100, step: 50, fine: 10, name: 'CYL' },
  } satisfies Record<string, Dial>,
};
