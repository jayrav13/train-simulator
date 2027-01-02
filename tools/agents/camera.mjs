// npm run camera -- <port, "live" or an address> <folder for the pictures> <plan.json> [--safari] [--first]
// npm run camera -- <port> <folder for the pictures> --region <region> --at <x,y or a place> [--at …] [--from north,south,above] [--high 90] [--eye 4] [--first]
// Opens the game in a silent browser without a window, does what the plan says and takes pictures. plan.json:
//   { "query": "region=new-jersey&from=trenton&to=hamilton&pattern=express",   the trip; without it the main menu
//     "size": [1200, 750], "page": "profile.html",                             both can be left out
//     "before": "JavaScript, run once after loading",
//     "shots": [{ "name": "start", "js": "JavaScript, may wait and return something", "wait": 1500 }],
//     "after": "JavaScript, run after each picture",                           what it returns goes into a file beside the picture, as `after` in <name>.json.
//                                                                              Without it that is the camera, for `npm run pick`, if the page has a trip and `sim`
//     "strict": true,                                                          each shot stands for itself: no picture if its js fails, and after a lost browser only the rest is taken
//     "alone": true,                                                           never beside a game that is played: for whatever measures frame times or loading
//     "sheet": 3 }                                                             also all of them on one picture, so many beside each other
// If the browser is lost, it begins again once by itself, and says so.
// --safari takes them in Safari's engine, on a Mac. --first goes before all that wait.
// With up to 12 shots it is a short run, which goes before rides and games.
// --at needs no plan: it looks at places beside the line from the nearest main track, as a train going that way sees them, and from above (spots.mjs).
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Lost, open } from './browser.mjs';
import { CAMERA } from './places.mjs';
import { turn } from './queue.mjs';
import { program } from './webkit.mjs';

/** A browser that is at work for longer than this is stopped, ms */
const LONGEST = 4 * 60_000;
/** With so many shots at most it is a short run */
const SHORT = 12;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The address of the game or of another `page`: on a port of this computer, on the published site, or below an address as it is */
export function addressOf(where, page = '') {
  // A development server has its other pages at the root. In a folder it shows the game, whatever is asked for.
  if (/^\d+$/.test(where)) return `http://localhost:${where}/${page || 'train-simulator/'}`;
  if (where !== 'live') return where + page;
  return execFileSync('gh', ['api', 'repos/{owner}/{repo}/pages', '-q', '.html_url'], { encoding: 'utf8', timeout: 30_000, cwd: fileURLToPath(new URL('.', import.meta.url)) }).trim().replace(/^http:/, 'https:') + page;
}

/** In the page: null while it loads, '' when a trip or the main menu is there, or what went wrong */
export const LOADED = `const on = (s) => !!document.querySelector(s)?.checkVisibility();
  if (on('#loading')) { const t = document.querySelector('#loading-title').textContent; return /^(Could not|The graphics)/.test(t) ? document.querySelector('#loading').innerText : null; }
  return on('#trips') || (on('#menu-button') && !document.body.classList.contains('waiting')) ? '' : null;`;

/** Waits until the game is there. */
export async function loaded(run, page) {
  const js = page ? `return document.readyState === 'complete' ? '' : null` : LOADED;
  for (const until = Date.now() + 90_000; Date.now() < until; await sleep(400)) {
    const said = await run(js).catch((e) => { if (e instanceof Lost) throw e; return null; });
    if (said === '') return;
    if (said) throw new Error(`the game did not load: ${said.replace(/\s+/g, ' ')}`);
  }
  throw new Error('the game did not load within 90 s');
}

const escaped = (t) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** A page with small copies of all pictures, each with its name */
export const sheetOf = (pictures, across) => `<!doctype html><style>body{margin:0;display:grid;grid-template-columns:repeat(${across},1fr);gap:4px;background:#111;color:#fff;font:600 13px system-ui}img{width:100%;display:block}p{margin:2px 4px}</style>${
  pictures.map(({ name, said, data }) => `<div><p>${escaped(said ? `${name}: ${said}` : name)}</p><img src="data:image/jpeg;base64,${data.toString('base64')}"></div>`).join('')}`;

/** The camera of an earlier picture of this name, which would say wrong places for a new one */
const forget = (out, name) => rmSync(join(out, `${name}.json`), { force: true });

/** Takes those pictures of a plan that are not in `taken` yet. The names of what went wrong go into `failed`. */
export async function shots({ run, picture }, { plan, out, say, taken, failed, signal }) {
  const wrong = (name, why) => { say(`${name}: FAILED: ${why}`); failed.add(name); };
  const line = (e) => { if (e instanceof Lost) throw e; return e.message.split('\n')[0]; };
  for (const { name, js, wait = 1500, label } of plan.shots.filter((t) => !taken.some((o) => o.name === t.name))) {
    signal.throwIfAborted();
    let said = '';
    try { said = js ? await run(js) ?? '' : ''; } catch (e) {
      wrong(name, line(e));
      if (plan.strict) continue;
    }
    await sleep(wait);
    const data = await picture().catch((e) => { line(e); return null; });
    if (!data) {
      // Is it the page, or only the browser's camera?
      const alive = await run(`let n = 0; const on = () => { n++; requestAnimationFrame(on); }; requestAnimationFrame(on); await new Promise((r) => setTimeout(r, 2000)); return n`, 8000).catch((e) => { line(e); return null; });
      wrong(name, `no picture within 15 s, and the page ${alive === null ? 'does not answer' : `drew ${alive} frames in 2 s`}`);
      continue;
    }
    forget(out, name);
    writeFileSync(join(out, `${name}.jpg`), data);
    try {
      const after = await run(plan.after ?? CAMERA);
      if (plan.after || after) writeFileSync(join(out, `${name}.json`), JSON.stringify({ size: plan.size ?? [1200, 750], after }));
    } catch (e) { wrong(name, `the picture is there, but not what \`after\` says: ${line(e)}`); }
    taken.push({ name, said: label ?? '', data });
    say(`${name}:`, said);
  }
}

async function inChrome({ url, plan, out, say, taken, failed, signal }) {
  const size = plan.size ?? [1200, 750];
  const browser = await open({ size, says: (e) => say(`error: ${e}`) });
  const { run, send } = browser;
  signal.addEventListener('abort', browser.close);
  try {
    signal.throwIfAborted();
    await browser.go(url);
    await loaded(run, plan.page);
    await sleep(plan.page ? 1000 : 3000);
    if (plan.before) { const said = await run(plan.before); if (said !== undefined) say('before:', said); }
    await shots(browser, { plan, out, say, taken, failed, signal });
    if (plan.order) taken.sort((a, b) => plan.order.indexOf(a.name) - plan.order.indexOf(b.name));
    const most = plan.most ?? taken.length;
    for (let i = 0; plan.sheet && i < taken.length; i += most) {
      const own = taken.slice(i, i + most);
      const across = Math.min(plan.sheet, own.length);
      const width = across * 500;
      await send('Page.navigate', { url: 'about:blank' });
      await send('Emulation.setDeviceMetricsOverride', { width, height: Math.ceil(own.length / across) * Math.ceil(500 * size[1] / size[0] + 26), deviceScaleFactor: 1, mobile: false });
      const { frameTree } = await send('Page.getFrameTree');
      await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: sheetOf(own, across) });
      await sleep(500);
      const file = join(out, `${plan.most ? `sheet-${own[0].name}` : plan.name ?? 'sheet'}.jpg`);
      writeFileSync(file, await browser.picture());
      say(`sheet: ${file}`);
    }
  } finally { browser.close(); }
}

/** The same in Safari's engine, by a small program of our own (webkit.swift). */
async function inSafari({ url, plan, out, say, failed, signal }) {
  const [width, height] = plan.size ?? [1200, 750];
  for (const { name } of plan.shots) forget(out, name);
  const file = join(out, '.plan.json');
  writeFileSync(file, JSON.stringify({ ...plan, url, width, height, out, loaded: plan.page ? `return document.readyState === 'complete' ? '' : null` : LOADED }));
  const child = spawn('/usr/bin/nice', ['-n', '15', await program(), file], { stdio: ['ignore', 'pipe', 'inherit'] });
  const kill = () => child.kill('SIGKILL');
  process.on('exit', kill);
  signal.addEventListener('abort', kill);
  child.stdout.setEncoding('utf8').on('data', (t) => say(t.trimEnd()));
  const code = await new Promise((r) => child.on('close', r));
  process.off('exit', kill);
  if (code) failed.add('safari');
}

/** Does `work` with a limit of time. What was given up says nothing more. */
async function once(work, say) {
  const late = new AbortController();
  let timer;
  const over = new Promise((_, no) => { timer = setTimeout(() => { no(new Error(`stopped, as it took more than ${LONGEST / 60_000} minutes`)); late.abort(); }, LONGEST); });
  const job = work({ signal: late.signal, say: (...words) => { if (!late.signal.aborted) say(...words); } });
  try { await Promise.race([job, over]); } finally { clearTimeout(timer); job.catch(() => {}); }
}

/** Does `work`, and once more if the browser is lost. `before` is called in between. */
export async function again(work, say, before = () => {}) {
  try { return await work(); } catch (e) {
    if (!(e instanceof Lost)) throw e;
    say(`THE BROWSER WAS LOST (${e.message}). That is not the game. Beginning again, once.`);
    before();
  }
  try { return await work(); } catch (e) {
    throw e instanceof Lost ? new Error(`the browser was lost twice (${e.message}). That says nothing about the game yet, and what is missing was not looked at. If it is always lost at the same place, say so`) : e;
  }
}

/** Whether it goes before rides and games: few shots, and no long waits among them */
export const isShort = ({ shots }) => shots.length <= SHORT && shots.reduce((sum, { wait = 1500 }) => sum + wait, 0) <= 60_000;

/** Whether a plan may be done beside a game that stands still: not if it measures something, whether it says so or only looks like it */
export const mayShare = (plan) => !plan.alone && !/measure|reload|performance|Date\.now|requestAnimationFrame|readPixels/.test(JSON.stringify(plan));

/** Waits for its turn, takes the pictures of a plan and lets the next one go. Fails if that takes too long. Those taken in Chrome go into `taken`. With `held` the turn is the caller's. `beside`: it can work beside a game that stands still. */
export async function shoot({ address, plan, out, safari = false, first = false, held = false, beside = false, say = console.log, taken = [] }) {
  mkdirSync(out, { recursive: true });
  for (const { name } of plan.shots) if (!/^[\w.-]+$/.test(name)) throw new Error(`${name}: letters, digits, dots and dashes only, as it names a file`);
  const url = `${addressOf(address, plan.page)}${plan.query ? `?${plan.query}` : ''}`;
  const leave = held ? () => {} : await turn({ first, short: isShort(plan), beside });
  // Shots that build on each other are all taken again.
  const failed = new Set();
  const anew = () => { failed.clear(); if (!plan.strict) taken.length = 0; };
  try { await again(() => once((limits) => (safari ? inSafari : inChrome)({ url, plan, out, taken, failed, ...limits }), say), say, anew); } finally { leave(); if (failed.size) process.exitCode = 1; }
}

/** A run that is cut off, as by a time limit, still takes its browser with it and gives back its ticket. */
export const tidy = () => { for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGALRM']) process.on(s, () => process.exit(1)); };
/** Whether this file is the one that was started, and not only used by another */
export const started = (url) => !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(url);

if (started(import.meta.url)) {
  tidy();
  const args = process.argv.slice(2), places = [], options = {}, rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--safari' || a === '--first') options[a.slice(2)] = true;
    else if (a === '--at') places.push(args[++i]);
    else if (['--region', '--from', '--high', '--eye'].includes(a)) options[a.slice(2)] = args[++i];
    else if (a.startsWith('--')) { rest.length = 0; break; } else rest.push(a);
  }
  const [address, out, file] = rest;
  const { safari, first, region } = options;
  if (places.length ? !out || file || !region || safari : !file || region) {
    console.error(`Usage: npm run camera -- <port, "live" or an address> <folder for the pictures> <plan.json> [--safari] [--first]
       npm run camera -- <port> <folder> --region <region> --at <x,y or "0.5 mi before Trenton"> [--at …] [--from north,south,above] [--high 90] [--eye 4] [--first]`);
    process.exit(1);
  }
  try {
    const { lineOf, spotPlan } = places.length ? await import('./spots.mjs') : {};
    const plan = places.length ? spotPlan(region, await lineOf(region), places, options.from?.split(','), Object.fromEntries(['high', 'eye'].filter((k) => k in options).map((k) => [k, Number(options[k])]))) : JSON.parse(readFileSync(file, 'utf8'));
    await shoot({ address, out, plan, safari, first, beside: !safari && (places.length > 0 || mayShare(plan)) });
  } catch (e) { console.error(`failed: ${e.message}`); process.exitCode = 1; }
  // Nothing may keep it alive after its work.
  process.exit();
}
