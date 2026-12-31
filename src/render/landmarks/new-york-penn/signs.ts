import { canvas } from '../../textures';
import { PLATFORMS } from './plan';
import type { Skin } from './painter';

const [WIDE, ROW] = [1024, 96];
const HIGH = ROW * (PLATFORMS.length + 1);
const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';

/** A part of the picture of signs, as the corners of a face: left to right, bottom to top */
const part = (x: number, row: number, wide: number): Skin => {
  const [l, r, b, t] = [(x + 0.5) / WIDE, (x + wide - 0.5) / WIDE, 1 - ((row + 1) * ROW - 0.5) / HIGH, 1 - (row * ROW + 0.5) / HIGH];
  return [l, b, r, b, r, t, l, t];
};

/** The board that hangs across a platform, as seen looking east or west: the track to its left and to its right */
export const board = (platform: number, east: boolean) => part(east ? 0 : 512, platform, 512);
export const EXIT = part(0, PLATFORMS.length, 192);
/** The plate on a column */
export const PLATE = part(192, PLATFORMS.length, 384);
export const BRIDGE = part(576, PLATFORMS.length, 256);
export const LIFT = part(832, PLATFORMS.length, 192);
/** How long a board is for its height, as it is drawn */
export const SHAPE = 512 / ROW;

const arrow = (c: CanvasRenderingContext2D, x: number, y: number, size: number, way: number) => {
  c.beginPath();
  c.moveTo(x + way * size, y); c.lineTo(x, y - size * 0.8); c.lineTo(x, y - size * 0.3); c.lineTo(x - way * size, y - size * 0.3);
  c.lineTo(x - way * size, y + size * 0.3); c.lineTo(x, y + size * 0.3); c.lineTo(x, y + size * 0.8);
  c.closePath(); c.fill();
};

/** Every sign of the station in one picture. Their style is the railroad's of 2026, drawn anew: no marks or logos. */
export const signs = () => canvas(WIDE, HIGH, (c) => {
  c.textBaseline = 'middle';
  PLATFORMS.forEach((p, row) => {
    for (const east of [true, false]) {
      const [x, y] = [east ? 0 : 512, row * ROW];
      // Looking east, the track to the north is on the left.
      const [left, right] = east ? [p.tracks[1], p.tracks[0]] : [p.tracks[0], p.tracks[1]];
      c.fillStyle = '#10244a'; c.fillRect(x, y, 512, ROW);
      c.fillStyle = '#1b56b3'; c.fillRect(x, y, 104, ROW); c.fillRect(x + 408, y, 104, ROW);
      c.fillStyle = '#f2b90f'; c.fillRect(x, y + ROW - 7, 512, 7);
      c.fillStyle = '#05080f'; c.fillRect(x, y, 512, 2); c.fillRect(x, y, 2, ROW); c.fillRect(x + 510, y, 2, ROW);
      c.fillStyle = '#ffffff';
      c.textAlign = 'center';
      c.font = `700 15px ${FONT}`;
      c.fillText('New York', x + 256, y + 21);
      c.font = `700 39px ${FONT}`;
      c.fillText('Penn Station', x + 256, y + 56);
      c.font = `500 12px ${FONT}`;
      c.fillText('TRACK', x + 64, y + 16); c.fillText('TRACK', x + 448, y + 16);
      c.font = `700 52px ${FONT}`;
      c.fillText(left, x + 66, y + 55); c.fillText(right, x + 446, y + 55);
      arrow(c, x + 17, y + 54, 10, -1); arrow(c, x + 495, y + 54, 10, 1);
    }
  });
  const y = PLATFORMS.length * ROW;
  c.fillStyle = '#c4161c'; c.fillRect(0, y, 192, ROW);
  c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.font = `700 58px ${FONT}`; c.fillText('EXIT', 96, y + 52);
  c.fillStyle = '#10244a'; c.fillRect(192, y, 384, ROW);
  c.fillStyle = '#f2b90f'; c.fillRect(192, y + ROW - 8, 384, 8);
  c.fillStyle = '#ffffff'; c.font = `700 54px ${FONT}`; c.fillText('Penn Station', 384, y + 46);
  c.fillStyle = '#111111'; c.fillRect(576, y, 256, ROW);
  c.fillStyle = '#f2c200'; c.font = `700 30px ${FONT}`; c.fillText('BRIDGE PLATE', 704, y + 50);
  c.fillStyle = '#1b56b3'; c.fillRect(832, y, 192, ROW);
  c.fillStyle = '#ffffff'; c.font = `700 30px ${FONT}`; c.fillText('Elevator', 928, y + 50);
});
