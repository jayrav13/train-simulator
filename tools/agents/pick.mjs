// npm run pick -- <picture.jpg> 640,400 [700,380,6 …]
// npm run pick -- --sheet <sheet.jpg> <picture.jpg> 640,400 [700,380,200 …] [<another.jpg> 300,200 …]
// Says where points of a picture are that `ride` or `camera` took, from the camera saved beside it (<picture>.json): no browser and no server.
// A point is given in pixels of the picture itself, not of a sheet. First what the line of sight meets in the built map, then where the point is if it
// lies at the height of the rails, or so many metres above. Needs the map that the picture shows.
// --sheet puts the surroundings of each point on one sheet, enlarged, 350 pixels of the picture wide or as many as the third number says. It works on any .jpg, .png or .webp.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { open } from './browser.mjs';
import { started, tidy } from './camera.mjs';
import { bundled } from '../roads/bundle.mjs';

/** A place on the line of sight through a point of the picture: east, north and up */
export function through({ size: [width, height], back }, [px, py]) {
  const v = [px / width * 2 - 1, 1 - py / height * 2, 0.5, 1];
  // `back` is a matrix of three.js, column after column, and its y is up.
  const [x, y, z, w] = [0, 1, 2, 3].map((i) => v.reduce((sum, c, k) => sum + c * back[k * 4 + i], 0));
  return [x / w, -z / w, y / w];
}

/** Where that line comes to a height, or null if it never does in front of the camera */
export function level(shot, point, high = 0) {
  const to = through(shot, point);
  const k = (shot.rail + high - shot.eye[2]) / (to[2] - shot.eye[2]);
  return k > 0 && Number.isFinite(k) ? [0, 1, 2].map((i) => shot.eye[i] + (to[i] - shot.eye[i]) * k) : null;
}

/** The code and each region are loaded once, as a ride asks for many pictures. */
let code;
const regions = new Map();

/** Whether a point is in a picture of this size */
export function within([px, py], size) {
  if (!(px >= 0 && py >= 0 && px <= size[0] && py <= size[1])) throw new Error(`${px},${py} is outside the picture, which is ${size.join(' x ')}`);
}

/** All there is to say about points of one picture, a line for each */
export async function pick(picture, points) {
  const file = picture.replace(/\.jpg$/, '.json');
  if (!existsSync(file)) throw new Error(`${file} is not there: only pictures of \`ride\` and \`camera\` of a trip on a development server have their camera beside them, and a copy needs it too`);
  const { size, after } = JSON.parse(readFileSync(file, 'utf8'));
  if (!after?.back) throw new Error(`${file} has no camera in it: its plan has an \`after\` of its own`);
  const shot = { ...after, size };
  for (const p of points) within(p, size);
  code ??= bundled('tools/roads/ray.ts').then((b) => import(b.file));
  const { drawn, meets } = await code;
  if (!regions.has(shot.region)) regions.set(shot.region, await drawn(shot.region));
  const r = regions.get(shot.region);
  shot.direction ??= r.along(shot.x, shot.y).s > r.along(...shot.behind).s ? 'north' : 'south';
  const tell = ([x, y, z], flat) => {
    const [north, south] = ['north', 'south'].map((way) => r.chainage(x, y, way));
    const side = r.along(x, y).left === (shot.direction === 'north') ? 'left' : 'right';
    const away = r.away(x, y);
    return `${x.toFixed(1)}, ${y.toFixed(1)}, ${flat ? '' : `${Math.abs(z - shot.rail).toFixed(1)} m ${z < shot.rail ? 'below' : 'above'} the rails, `}${Math.hypot(x - shot.eye[0], y - shot.eye[1]).toFixed(0)} m from the camera, ${Number.isFinite(away) ? `${away.toFixed(0)} m ${side} of the nearest main track` : `far off, ${side}`}, north s=${north} south s=${south}`;
  };
  return points.map(([px, py, high]) => {
    const [met, flat] = [high === undefined ? meets(r, shot.eye, through(shot, [px, py])) : null, level(shot, [px, py], high)];
    return [`${px},${py}:`, ...(high === undefined ? [`  meets ${met ? `${met.what} at ${tell(met.at)}` : 'nothing that the map has'}`] : []),
      `  ${high ? `if ${high} m above the rails` : 'if level with the rails'}: ${flat ? tell(flat, true) : 'never, it is above the horizon'}`].join('\n');
  });
}

export const pointOf = (text) => {
  const p = text.split(',').map(Number);
  if (p.length < 2 || p.length > 3 || p.some(Number.isNaN)) throw new Error(`"${text}": a point is 640,400 in pixels, or 640,400,6 if it is 6 m above the rails`);
  return p;
};

/** Each enlarged part is so large on a sheet, and so many pixels of its picture wide if nothing else is said */
const [PART, WIDE] = [[700, 440], 350];
const TYPES = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp' };
const typeOf = (file) => TYPES[extname(file).toLowerCase()];

/** What is to go on a sheet: pictures, each followed by its points, as `{ picture, x, y, wide }` */
export function partsOf(args) {
  let picture;
  return args.flatMap((a) => {
    if (typeOf(a)) { picture = a; return []; }
    const [x, y, wide = WIDE] = pointOf(a);
    if (!picture || !(wide > 0)) throw new Error('Say a picture (.jpg, .png or .webp), and after it its points, such as 640,400 or 640,400,200 for a part 200 pixels wide');
    return [{ picture, x, y, wide }];
  });
}

/** Puts enlarged parts on one picture. That needs no turn: the browser draws no game and leaves the graphics card alone. */
async function sheet(out, parts) {
  const across = Math.min(parts.length, 2), [w, h] = PART;
  const browser = await open({ size: [across * w, Math.ceil(parts.length / across) * (h + 24)], says: (e) => console.error(e), gpu: false });
  try {
    const { frameTree } = await browser.send('Page.getFrameTree');
    await browser.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: `<!doctype html><style>body{margin:0;display:grid;grid-template-columns:repeat(${across},${w}px);background:#111;color:#fff;font:600 13px/24px system-ui}p{margin:0 6px}svg{display:block}</style>${
      parts.map(({ picture, x, y, wide }) => `<div><p>${basename(picture).replace(/[&<]/g, '')} ${x},${y}</p><svg width="${w - 4}" height="${h}" viewBox="${x - wide / 2} ${y - wide * h / w / 2} ${wide} ${wide * h / w}"><image href="data:image/${typeOf(picture)};base64,${readFileSync(picture).toString('base64')}"/></svg></div>`).join('')}` });
    const sizes = await browser.run('return Promise.all([...document.querySelectorAll("image")].map(async (i) => { await i.decode(); const { width, height } = i.getBBox(); return [width, height]; }))');
    parts.forEach(({ picture, x, y }, i) => { try { within([x, y], sizes[i]); } catch (e) { throw new Error(`${picture}: ${e.message}`, { cause: e }); } });
    writeFileSync(out, await browser.picture());
  } finally { browser.close(); }
}

if (started(import.meta.url)) {
  tidy();
  const [picture, ...points] = process.argv.slice(2);
  try {
    if (!points.length) throw new Error('Usage: npm run pick -- <picture.jpg> 640,400 [700,380,6 …]   the third number is a height above the rails\n       npm run pick -- --sheet <sheet.jpg> <picture.jpg> 640,400 [700,380,200 …] [<another.jpg> …]   here it is a width in pixels');
    if (picture === '--sheet') {
      const [out, ...rest] = points, parts = partsOf(rest);
      if (!parts.length || parts.length > 12) throw new Error('From 1 to 12 parts fit on a sheet');
      await sheet(out, parts);
      console.log(`sheet: ${out}`);
    } else console.log((await pick(picture, points.map(pointOf))).join('\n'));
  } catch (e) { console.error(`failed: ${e.message}`); process.exit(1); }
  process.exit();
}
