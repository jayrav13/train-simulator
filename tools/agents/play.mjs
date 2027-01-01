// A silent game to play by hand, without a window. For the player agent, and for anybody who wants to try something with real keys.
//   npm run play -- start <port, "live" or an address> [--size 1200x750] [--query "region=…"]
//   npm run play -- do 'hold A 2; until speed > 40; look'      what can be done is in steps.mjs, and is said when something is not understood
//   npm run play -- text                                       the words on the screen
//   npm run play -- stop                                       also one that still waits for its turn
// A game belongs to the checkout it was started in, and `do`, `text` and `stop` mean that one. --game <number> names another.
// Time stands still in the game between two calls, as thinking takes longer for an agent than for a player. During a call it runs as always, and a new
// alarm ends the call, as a player would look up. It holds the turn of the browser, for 30 minutes at most, and for 6 without a call.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from './browser.mjs';
import { addressOf, loaded, started, tidy } from './camera.mjs';
import { clear, end, enter, games, leave, pick, PLAYED, socketOf } from './games.mjs';
import { turn } from './queue.mjs';
import { miles, steps } from './steps.mjs';

const [LONGEST, IDLE] = [30 * 60_000, 6 * 60_000];
/** One call lasts no longer than this, s */
const CALL = 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** In the page, before its own code: its clock and its frames can be held, and go on as if nothing had been. */
const AHEAD = `{ const clock = performance.now.bind(performance), frame = requestAnimationFrame.bind(window), drop = new Set();
  let held = false, since = 0, lost = 0, n = 0, kept = [];
  performance.now = () => (held ? since : clock()) - lost;
  const ask = (id, f) => frame(() => { if (drop.delete(id)) return; if (held) kept.push([id, f]); else f(performance.now()); });
  window.requestAnimationFrame = (f) => { ask(++n, f); return n; };
  window.cancelAnimationFrame = (id) => { drop.add(id); };
  window.__hold = (on) => { if (on === held) return; if (on) since = clock(); else { lost += clock() - since; } held = on; if (!on) { const all = kept; kept = []; for (const [id, f] of all) ask(id, f); } }; }`;

/** In the page: what it says, as a player can read it. \`asked\` is everything, otherwise only readings and messages. */
const LOOK = `const one = (q) => { const e = document.querySelector(q); return e?.checkVisibility() ? e.innerText.replace(/\\s+/g, ' ').trim() : ''; };
  const messages = [...document.querySelectorAll('[role=alert], [role=status], .countdown')].filter((e) => e.checkVisibility()).map((e) => e.innerText.replace(/\\s+/g, ' ').trim()).filter(Boolean);
  const alarm = document.querySelector('#alarm');
  const urgent = (alarm?.checkVisibility() && alarm.innerText.trim() && alarm.dataset.kind !== 'info' ? alarm.innerText.trim() : '') || (document.querySelector('.countdown[role=alert], .countdown [role=alert]')?.checkVisibility() ? one('.countdown') : '');
  const page = [...document.querySelectorAll('dialog[open]')].at(-1);
  return { speed: one('[data-hud=speed]'), away: one('[data-hud=away]'), power: one('[data-hud=throttleValue]'), brake: one('[data-hud=brakeValue]'), loco: one('[data-hud=independentValue]'), messages: [...new Set(messages)], urgent, page: page?.querySelector('h1')?.textContent ?? '' };`;

const TEXT = `const page = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const lines = new Map();
  const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let t; (t = walk.nextNode()); ) {
    const e = t.parentElement;
    if (!t.data.trim() || /^(SCRIPT|STYLE)$/.test(e.tagName) || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    range.selectNodeContents(t);
    const r = range.getBoundingClientRect();
    let box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    for (let p = e; p; p = p.parentElement) if (getComputedStyle(p).overflowY !== 'visible') { const q = p.getBoundingClientRect(); box = { left: Math.max(box.left, q.left), top: Math.max(box.top, q.top), right: Math.min(box.right, q.right), bottom: Math.min(box.bottom, q.bottom) }; }
    if (r.right < box.left || r.left > box.right || r.bottom < box.top + 2 || r.top > box.bottom - 2) continue;
    const own = e.closest('p, button, label, li, h1, h2, h3, dt, dd, td, th, output, summary, header') ?? e;
    lines.set(own, [...(lines.get(own) ?? []), t.data.trim()]);
  }
  return [...lines.values()].map((l) => l.join(' ').replace(/\\s+/g, ' ')).join('\\n');`;

/** In the page: the middle of what has this text and can be clicked, or why not */
const FIND = (text) => `const want = ${JSON.stringify(text.toLowerCase())};
  const page = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const all = [...page.querySelectorAll('button, label, a, summary, input:not([type=hidden]), select, [role=button], [role=switch]')].filter((e) => e.checkVisibility());
  const names = (e) => [e.innerText, e.getAttribute('aria-label'), e.title].filter(Boolean).map((t) => t.replace(/\\s+/g, ' ').trim().toLowerCase());
  const exact = all.filter((e) => names(e).includes(want));
  const found = exact.length ? exact : all.filter((e) => names(e).some((t) => t.startsWith(want)));
  if (found.length !== 1) return { no: found.length ? found.length + ' things are called that: click one by its place' : 'nothing that can be clicked is called that. There are: ' + [...new Set(all.map((e) => names(e)[0]).filter(Boolean))].slice(0, 40).join(' | ') };
  const r = found[0].getBoundingClientRect(), [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { no: 'it is outside the window: scroll to it' };
  const top = document.elementFromPoint(x, y);
  if (!top || !(found[0].contains(top) || top.contains(found[0]) || found[0].control === top)) return { no: 'it is COVERED by ' + (top?.id || top?.className || top?.tagName) };
  return { at: [x, y] };`;

/** One game with its browser, and what is done to it */
class Game {
  constructor(browser, out) { Object.assign(this, { browser, out, errors: [], pictures: 0 }); }

  hold(on) { return this.browser.run(`__hold(${on})`, 5000); }
  key(type, key) { return this.browser.send('Input.dispatchKeyEvent', { type, ...key, ...(type === 'keyUp' && { text: undefined }) }); }
  mouse(type, [x, y], more = {}) { return this.browser.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more }); }

  async look(name) {
    const file = join(this.out, `${String(++this.pictures).padStart(3, '0')}${name ? `-${name}` : ''}.jpg`);
    writeFileSync(file, await this.browser.picture());
    return file;
  }

  /** Whether an alarm is there that was not there before. The same one counting down is one alarm. */
  alarmed({ urgent }) {
    const [was, is] = [this.urgent, urgent.replace(/[\d.:]+/g, '#')];
    this.urgent = is;
    return !!is && is !== was;
  }

  /** Waits, and watches what the game says meanwhile. Ends early with the reason if a new alarm comes up. */
  async watch(seconds, done = () => false) {
    for (const end = Date.now() + seconds * 1000; ;) {
      const now = await this.browser.run(LOOK, 10_000);
      for (const m of now.messages) {
        const plain = m.replace(/[\d.:]+/g, '#');
        if (!this.heard.has(plain)) this.heard.set(plain, m);
      }
      this.last = now;
      if (done(now)) return 'done';
      if (this.alarmed(now)) return 'alarm';
      if (Date.now() >= end) return 'over';
      if (Date.now() > this.end) return 'long';
      await sleep(Math.min(100, Math.max(end - Date.now(), 0)));
    }
  }

  async step(s) {
    const { browser } = this;
    if (s.do === 'hold') {
      await this.key(s.key.text ? 'keyDown' : 'rawKeyDown', s.key);
      try { return await this.watch(s.seconds); } finally { await this.key('keyUp', s.key); }
    }
    if (s.do === 'wait') return this.watch(s.seconds);
    if (s.do === 'until') {
      const words = s.text && s.text.toLowerCase();
      // Its own text last, as reading the whole screen takes longer.
      for (;;) {
        const how = await this.watch(0.25, (now) => (s.what ? (({ sign, value }) => { const is = s.what === 'away' ? miles(now.away) : parseFloat(now[s.what]); return sign === '>' ? is > value : is < value; })(s) : false));
        if (how !== 'over') return how;
        if (words && (await browser.run(TEXT)).toLowerCase().includes(words) !== s.gone) return 'done';
      }
    }
    if (s.do === 'look') { this.said.push(`picture: ${await this.look(s.name)}`); return 'done'; }
    if (s.do === 'text') { this.said.push((await browser.run(TEXT)).replaceAll('\n', ' / ')); return 'done'; }
    if (s.do === 'size') { await browser.send('Emulation.setDeviceMetricsOverride', { width: s.size[0], height: s.size[1], deviceScaleFactor: 1, mobile: false }); return this.watch(0.5); }
    if (s.do === 'scroll') { await this.mouse('mouseWheel', s.at, { button: 'none', buttons: 0, deltaX: 0, deltaY: s.by }); return this.watch(0.4); }
    if (s.do === 'drag') {
      await this.mouse('mousePressed', s.from);
      for (let i = 1; i <= 10; i++) { await this.mouse('mouseMoved', s.from.map((v, k) => v + (s.to[k] - v) * i / 10)); await sleep(20); }
      await this.mouse('mouseReleased', s.to);
      return this.watch(0.2);
    }
    const found = s.at ? { at: s.at } : await browser.run(FIND(s.text));
    if (found.no) return `"${s.text}": ${found.no}`;
    await this.mouse('mouseMoved', found.at, { button: 'none', buttons: 0 });
    await this.mouse('mousePressed', found.at);
    await this.mouse('mouseReleased', found.at);
    const how = await this.watch(0.3);
    if (how !== 'over') return how;
    await loaded(browser.run);
    return 'done';
  }

  /** Does all steps, or as many as go well, and says what came of it. */
  async act(text) {
    const all = steps(text);
    Object.assign(this, { said: [], heard: new Map(), end: Date.now() + CALL * 1000, last: null });
    const began = Date.now();
    await this.hold(false);
    let left = all.length, why = '';
    try {
      for (const s of all) {
        const how = await this.step(s);
        if (how === 'alarm') why = `STOPPED during "${s.said}", as an alarm came up: ${this.last.urgent.replace(/\s+/g, ' ')}`;
        else if (how === 'long') why = `STOPPED during "${s.said}": one call lasts ${CALL} s at most`;
        else if (how !== 'done' && how !== 'over') why = `STOPPED at "${s.said}": ${how}`;
        if (why) break;
        left--;
      }
      this.last = await this.browser.run(LOOK, 10_000);
      // It is told now, so it does not stop the next call, which may answer it.
      if (this.alarmed(this.last) && !why) why = `An alarm came up at the end: ${this.last.urgent.replace(/\s+/g, ' ')}`;
    } finally { await this.hold(true); }
    const { page, speed, away, power, brake, loco, messages } = this.last;
    const lines = [`${((Date.now() - began) / 1000).toFixed(1)} s went by. ${page ? `Open: ${page}.` : `${speed} mph, ${away} to the next stop, power ${power}, brake ${brake}, loco brake ${loco}.`}`, ...this.said];
    const gone = [...this.heard.values()].filter((m) => !messages.includes(m));
    if (gone.length) lines.push(`Said meanwhile: ${gone.join(' | ')}`);
    if (messages.length) lines.push(`Says now: ${messages.join(' | ')}`);
    if (why) lines.push(`${why}.${left ? ` ${left} of ${all.length} steps not finished` : ''}`);
    if (this.errors.length) lines.push(...this.errors.splice(0).map((e) => `error of the page: ${e.slice(0, 400)}`));
    return lines.join('\n');
  }
}

/**
 * The process that keeps one game, and its only owner: the turn, the browser and the file about it all go when it ends, however that is.
 * It ends when it is told to, when anything goes wrong, when its time is over or nobody calls any more, and, until the game is open, with the
 * `start` that waits for it.
 */
async function serve({ url, size, out }) {
  const tell = (m) => new Promise((r) => { if (process.connected) process.send(m, () => r()); else r(); });
  const fail = async (e) => { await tell({ failed: e.message }); process.exit(1); };
  process.on('uncaughtException', fail);
  process.on('unhandledRejection', fail);
  tidy();
  process.on('exit', leave);
  let ready = false;
  const alone = () => { if (!ready) process.exit(1); };
  process.on('disconnect', alone);
  if (!process.connected) alone();
  enter(false, out);
  await turn({ say: (says) => void tell({ says }) });
  setTimeout(() => process.exit(), LONGEST);
  const errors = [];
  const browser = await open({ size, says: (e) => errors.push(e), ahead: AHEAD, lost: fail });
  const game = new Game(browser, out);
  game.errors = errors;
  await browser.go(url);
  await loaded(browser.run);
  await sleep(1500);
  await game.hold(true);

  let idle, calls = 0, busy = Promise.resolve();
  /** The time without a call counts only while there is none, and from the end of the last. */
  const rest = (change) => { calls += change; clearTimeout(idle); if (!calls) idle = setTimeout(() => process.exit(), IDLE); };
  const server = createServer((req, res) => {
    rest(1);
    // Also if whoever called is gone before the answer
    res.on('close', () => { busy.then(() => rest(-1)); });
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      // One after the other, even if two calls come at once.
      busy = busy.then(async () => {
        try {
          const { ask, text } = JSON.parse(body);
          res.end(ask === 'text' ? await browser.run(TEXT) : await game.act(text));
        } catch (e) { res.statusCode = 400; res.end(`FAILED: ${e.message}`); }
      });
    });
  });
  await new Promise((yes, no) => { server.on('error', no).listen(socketOf(process.pid), yes); });
  rest(0);
  ready = true;
  enter(true, out);
  await tell({ open: true });
}

/** Starts the process of a game, and waits until that says itself that it is open. */
function begin(what) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', JSON.stringify(what)], { detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  return new Promise((yes, no) => {
    child.on('message', ({ says, failed, open: there }) => {
      if (says) console.error(says);
      if (failed) no(new Error(`the game did not open: ${failed}`));
      if (there) { child.disconnect(); child.unref(); yes(child.pid); }
    });
    child.on('error', no);
    child.on('exit', () => no(new Error('the game ended before it was open')));
  });
}

/** Asks the process that keeps a game. */
const call = ({ pid, open: there }, ask, text) => new Promise((yes, no) => {
  if (!there) throw new Error(`game ${pid} is not open yet: it waits for its turn, or loads`);
  const req = request({ socketPath: socketOf(pid), method: 'POST', timeout: (CALL + 120) * 1000 }, (res) => {
    let said = '';
    res.setEncoding('utf8').on('data', (d) => { said += d; }).on('end', () => (res.statusCode === 200 ? yes(said) : no(new Error(said))));
  });
  req.on('timeout', () => req.destroy(new Error('the game does not answer')));
  req.on('error', (e) => no(new Error(`the game ended or does not answer: ${e.message}`)));
  req.end(JSON.stringify({ ask, text }));
});

if (started(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const [size, query, folder, number] = [option('--size') ?? '1200x750', option('--query'), option('--out'), option('--game')];
  const [what, ...rest] = args;
  if (what === 'serve') await serve(JSON.parse(rest[0]));
  else {
    try {
      if (what === 'start' && rest[0]) {
        const own = games().find((g) => g.folder === process.cwd());
        if (own) throw new Error(`this checkout has a game already, ${own.pid}, ${own.open ? 'which is open' : 'which is not open yet'}. If it is yours: npm run play -- stop`);
        clear();
        const out = resolve(folder ?? join(PLAYED, new Date().toISOString().slice(0, 19).replace(/\D/g, '')));
        mkdirSync(out, { recursive: true });
        const pid = await begin({ url: `${addressOf(rest[0])}${query ? `?${query}` : ''}`, size: size.split('x').map(Number), out });
        console.log(`Game ${pid} is open, ${size}, and time stands still until the first step. Pictures go to ${out}`);
      } else if (what === 'do' || what === 'text') console.log(await call(pick(games(), process.cwd(), number), what, rest.join('; ')));
      else if (what === 'stop') { await end(pick(games(), process.cwd(), number)); console.log('stopped'); }
      else throw new Error('Usage: npm run play -- start <port, "live" or an address> [--size 1200x750] [--query …] [--out <folder>] | do \'<steps>\' | text | stop, each also with --game <number>');
    } catch (e) { console.error(e.message); process.exitCode = 1; }
    process.exit();
  }
}
