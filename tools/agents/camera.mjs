// npm run camera -- <port, "live" or an address> <folder for the pictures> <plan.json> [--safari] [--first]
// Opens the game in a silent browser without a window, does what the plan says and takes pictures. plan.json:
//   { "query": "region=new-jersey&from=trenton&to=hamilton&pattern=express",   the trip; without it the main menu
//     "size": [1200, 750], "page": "profile.html",                             both can be left out
//     "before": "JavaScript, run once after loading",
//     "shots": [{ "name": "start", "js": "JavaScript, may wait and return something", "wait": 1500 }],
//     "sheet": 3 }                                                             also all of them on one picture, so many beside each other
// --safari takes them in Safari's engine, on a Mac. --first goes before all that wait.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from './browser.mjs';
import { turn } from './queue.mjs';
import { program } from './webkit.mjs';

/** A browser that is at work for longer than this is stopped, ms */
const LONGEST = 4 * 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The address of the game or of another `page`: on a port of this computer, on the published site, or below an address as it is */
export function addressOf(where, page = '') {
  // A development server has its other pages at the root. In a folder it shows the game, whatever is asked for.
  if (/^\d+$/.test(where)) return `http://localhost:${where}/${page || 'train-simulator/'}`;
  if (where !== 'live') return where + page;
  return execFileSync('gh', ['api', 'repos/{owner}/{repo}/pages', '-q', '.html_url'], { encoding: 'utf8', timeout: 30_000 }).trim().replace(/^http:/, 'https:') + page;
}

/** In the page: null while it loads, '' when a trip or the main menu is there, or what went wrong */
export const LOADED = `const on = (s) => !!document.querySelector(s)?.checkVisibility();
  if (on('#loading')) { const t = document.querySelector('#loading-title').textContent; return /^(Could not|The graphics)/.test(t) ? document.querySelector('#loading').innerText : null; }
  return on('#trips') || (on('#menu-button') && !document.body.classList.contains('waiting')) ? '' : null;`;

/** Waits until the game is there. */
export async function loaded(run, page) {
  const js = page ? `return document.readyState === 'complete' ? '' : null` : LOADED;
  for (const until = Date.now() + 90_000; Date.now() < until; await sleep(400)) {
    const said = await run(js).catch(() => null);
    if (said === '') return;
    if (said) throw new Error(`the game did not load: ${said.replace(/\s+/g, ' ')}`);
  }
  throw new Error('the game did not load within 90 s');
}

const escaped = (t) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** A page with small copies of all pictures, each with its name */
export const sheetOf = (pictures, across) => `<!doctype html><style>body{margin:0;display:grid;grid-template-columns:repeat(${across},1fr);gap:4px;background:#111;color:#fff;font:600 13px system-ui}img{width:100%;display:block}p{margin:2px 4px}</style>${
  pictures.map(({ name, said, data }) => `<div><p>${escaped(said ? `${name}: ${said}` : name)}</p><img src="data:image/jpeg;base64,${data.toString('base64')}"></div>`).join('')}`;

async function inChrome({ url, plan, out, say, taken: names, signal }) {
  const size = plan.size ?? [1200, 750];
  const browser = await open({ size, says: (e) => say(`error: ${e}`) });
  const { run, send } = browser;
  signal.addEventListener('abort', browser.close);
  try {
    signal.throwIfAborted();
    await browser.go(url);
    await loaded(run, plan.page);
    await sleep(plan.page ? 1000 : 3000);
    if (plan.before) say('before:', await run(plan.before) ?? '');
    const taken = [];
    for (const { name, js, wait = 1500, label } of plan.shots) {
      signal.throwIfAborted();
      let said = '';
      try { said = js ? await run(js) ?? '' : ''; } catch (e) {
        say(`${name}: FAILED: ${e.message.split('\n')[0]}`);
        process.exitCode = 1;
        if (plan.strict) continue;
      }
      await sleep(wait);
      const data = await browser.picture().catch(() => null);
      if (!data) {
        // Is it the page, or only the browser's camera?
        const alive = await run(`let n = 0; const on = () => { n++; requestAnimationFrame(on); }; requestAnimationFrame(on); await new Promise((r) => setTimeout(r, 2000)); return n`, 8000).catch(() => null);
        say(`${name}: FAILED: no picture within 15 s, and the page ${alive === null ? 'does not answer' : `drew ${alive} frames in 2 s`}`);
        process.exitCode = 1;
        continue;
      }
      writeFileSync(join(out, `${name}.jpg`), data);
      taken.push({ name, said: label ?? '', data });
      names.push(name);
      say(`${name}:`, said);
    }
    if (plan.sheet && taken.length) {
      const across = Math.min(plan.sheet, taken.length);
      const width = across * 500;
      await send('Page.navigate', { url: 'about:blank' });
      await send('Emulation.setDeviceMetricsOverride', { width, height: Math.ceil(taken.length / across) * Math.ceil(500 * size[1] / size[0] + 26), deviceScaleFactor: 1, mobile: false });
      const { frameTree } = await send('Page.getFrameTree');
      await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: sheetOf(taken, across) });
      await sleep(500);
      const file = join(out, `${plan.name ?? 'sheet'}.jpg`);
      writeFileSync(file, await browser.picture());
      say(`sheet: ${file}`);
    }
  } finally { browser.close(); }
}

/** The same in Safari's engine, by a small program of our own (webkit.swift). */
async function inSafari({ url, plan, out, say, signal }) {
  const [width, height] = plan.size ?? [1200, 750];
  const file = join(out, '.plan.json');
  writeFileSync(file, JSON.stringify({ ...plan, url, width, height, out, loaded: plan.page ? `return document.readyState === 'complete' ? '' : null` : LOADED }));
  const child = spawn('/usr/bin/nice', ['-n', '15', await program(), file], { stdio: ['ignore', 'pipe', 'inherit'] });
  const kill = () => child.kill('SIGKILL');
  process.on('exit', kill);
  signal.addEventListener('abort', kill);
  child.stdout.setEncoding('utf8').on('data', (t) => say(t.trimEnd()));
  const code = await new Promise((r) => child.on('close', r));
  process.off('exit', kill);
  if (code) process.exitCode = 1;
}

/** Waits for its turn, takes the pictures of a plan and lets the next one go. Fails if that takes too long. The names of those taken in Chrome go into `taken`. */
export async function shoot({ address, plan, out, safari = false, first = false, say = console.log, taken = [] }) {
  mkdirSync(out, { recursive: true });
  for (const { name } of plan.shots) if (!/^[\w.-]+$/.test(name)) throw new Error(`${name}: letters, digits, dots and dashes only, as it names a file`);
  const url = `${addressOf(address, plan.page)}${plan.query ? `?${plan.query}` : ''}`;
  const leave = await turn({ first });
  const late = new AbortController();
  let timer;
  const over = new Promise((_, no) => { timer = setTimeout(() => { no(new Error(`stopped, as it took more than ${LONGEST / 60_000} minutes`)); late.abort(); }, LONGEST); });
  // What was given up says nothing more.
  const own = (...words) => { if (!late.signal.aborted) say(...words); };
  const work = (safari ? inSafari : inChrome)({ url, plan, out, say: own, taken, signal: late.signal });
  try { await Promise.race([work, over]); } finally { clearTimeout(timer); work.catch(() => {}); leave(); }
}

/** A run that is cut off, as by a time limit, still takes its browser with it and gives back its ticket. */
export const tidy = () => { for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGALRM']) process.on(s, () => process.exit(1)); };
/** Whether this file is the one that was started, and not only used by another */
export const started = (url) => !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(url);

if (started(import.meta.url)) {
  tidy();
  const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
  const [address, out, file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!file || flags.some((f) => !['--safari', '--first'].includes(f))) {
    console.error('Usage: npm run camera -- <port, "live" or an address> <folder for the pictures> <plan.json> [--safari] [--first]');
    process.exit(1);
  }
  try { await shoot({ address, out, plan: JSON.parse(readFileSync(file, 'utf8')), safari: flags.includes('--safari'), first: flags.includes('--first') }); } catch (e) { console.error(`failed: ${e.message}`); process.exitCode = 1; }
  // Nothing may keep it alive after its work.
  process.exit();
}
