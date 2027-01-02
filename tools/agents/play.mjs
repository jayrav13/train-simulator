// A silent game to play by hand, without a window. For the player agent, and for anybody who wants to try something with real keys.
//   npm run play -- start <port, "live" or an address> [--wait [minutes]] [--size 1200x750] [--query "region=…"]
//                                                              with --wait it keeps its place when the minutes are over, and the same again waits on
//   npm run play -- do 'hold A 2; until speed > 40; look'      what can be done is in steps.mjs, and is said when something is not understood
//   npm run play -- text                                       the words on the screen
//   npm run play -- stop                                       also one that still waits for its turn
// It can be called from any folder by its full path. A game belongs to the checkout the tool is in, and `do`, `text` and `stop` mean that one. --game <number> names another.
// Time stands still in the game between two calls, as thinking takes longer for an agent than for a player. During a call it runs as always, and a new
// alarm ends the call, as a player would look up. It holds the turn of the browser, for 30 minutes at most, and for 6 without a call. While it stands
// still, another run may work beside it, and the next call waits for that (queue.mjs).
// If the browser is lost, the trip is gone too, so a game does not begin again by itself. Whatever ends it is said to the next call.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Lost, open } from './browser.mjs';
import { addressOf, loaded, started, tidy } from './camera.mjs';
import { anew, clear, end, ended, enter, farewell, games, HOME, leave, pick, PLAYED, socketOf } from './games.mjs';
import { before, stand, turn, wake } from './queue.mjs';
import { Heard, keyOf, reading, steps } from './steps.mjs';

const [LONGEST, IDLE] = [30 * 60_000, 6 * 60_000];
/** One call lasts no longer than this, s */
const CALL = 100;
/** To wait for a place ends when the train has stood for so long, s */
const STANDS = 10;
/** A call may wait so long for another run, s. Then it does nothing, and says so. */
const OTHERS = 5 * 60;
/** And so long for its steps, s. The last of them may be a click that loads something, which `CALL` does not cut off. */
const STEPS = CALL + 120;
/** How long a command waits for the answer, ms */
const LISTENS = (OTHERS + STEPS) * 1000;
/** A game that has waited so long in all gives way no more, ms, so that nobody else waits for it longer than 40 minutes */
const MORE = 5 * 60_000;
/** `start --wait` is back after so many minutes, as an agent's command may take 10 */
const WAIT = 9;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** In the page, before its own code: its clock and its frames can be held, and go on as if nothing had been. */
export const AHEAD = `{ const clock = performance.now.bind(performance), frame = requestAnimationFrame.bind(window), drop = new Set();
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
  const alerter = alarm?.dataset.kind !== 'penalty' && /move a lever/.test(one('[data-hud=ack]'));
  const page = [...document.querySelectorAll('dialog[open]')].at(-1);
  return { alerter, speed: one('[data-hud=speed]'), away: one('[data-hud=away]'), place: one('[data-hud=place]'), score: one('[data-hud=scoring]'), power: one('[data-hud=throttleValue]'), brake: one('[data-hud=brakeValue]'), loco: one('[data-hud=independentValue]'), messages: [...new Set(messages)].filter((m, i, all) => !all.some((o) => o !== m && o.includes(m))), urgent, page: page?.querySelector('h1')?.textContent ?? '' };`;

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

/** In the page: the middle of what has this text and can be clicked, or why not. With `near` a list is moved to it first. */
const FIND = (text, near) => `const want = ${JSON.stringify(text.toLowerCase())};
  const page = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const all = [...page.querySelectorAll('button, label, a, summary, input:not([type=hidden]), select, [role=button], [role=switch]')].filter((e) => e.checkVisibility());
  const names = (e) => [e.innerText, e.getAttribute('aria-label'), e.title].filter(Boolean).map((t) => t.replace(/\\s+/g, ' ').trim().toLowerCase());
  const exact = all.filter((e) => names(e).includes(want));
  const fits = exact.length ? exact : all.filter((e) => names(e).some((t) => t.startsWith(want)));
  // A label and the button in it are one thing.
  const found = fits.filter((e) => !fits.includes(e.control));
  const middle = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  if (found.length > 1) return { no: found.length + ' things are called that. Click one by its place: ' + found.slice(0, 12).map((e) => '"' + names(e).at(-1).slice(0, 50) + '" at ' + middle(e).map(Math.round).join(',')).join(' | ') };
  if (!found.length) return { no: 'nothing that can be clicked is called that. There are: ' + [...new Set(all.map((e) => names(e)[0]).filter(Boolean))].slice(0, 40).join(' | ') };
  if (${!!near}) found[0].scrollIntoView({ block: 'nearest' });
  const [x, y] = middle(found[0]);
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { no: 'it is outside the window: scroll to it' };
  const top = document.elementFromPoint(x, y);
  if (!top || !(found[0].contains(top) || top.contains(found[0]) || found[0].control === top)) return { no: 'it is COVERED by ' + (top?.id || top?.className || top?.tagName) };
  return { at: [x, y] };`;

/** In the page: pictures of one screen in several sizes, side by side in rows, each at three quarters and with its size above it */
const SHEET = (shots) => `const all = await Promise.all(${JSON.stringify(shots)}.map(async ({ size, data }) => { const i = new Image(); i.src = 'data:image/jpeg;base64,' + data; await i.decode(); return { size, i, w: size[0] * 0.75, h: size[1] * 0.75 }; }));
  let [x, y, row, wide] = [0, 0, 0, 0];
  for (const a of all) { if (x && x + a.w > 1600) { y += row + 26; x = row = 0; } Object.assign(a, { x, y }); x += a.w + 8; row = Math.max(row, a.h); wide = Math.max(wide, x - 8); }
  const c = Object.assign(document.createElement('canvas'), { width: wide, height: y + row + 26 }), g = c.getContext('2d');
  g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.font = '600 15px system-ui';
  for (const { size, i, x, y, w, h } of all) { g.fillText(size.join(' x '), x + 4, y + 18); g.drawImage(i, x, y + 26, w, h); }
  return c.toDataURL('image/jpeg', 0.9).split(',')[1];`;

/** One game with its browser, and what is done to it */
export class Game {
  constructor(browser, { out, size }) { Object.assign(this, { browser, out, size, errors: [], pictures: 0, played: 0, answers: false, last: null, running: false, unread: '' }); }

  hold(on) { return this.browser.run(`__hold(${on})`, 5000); }
  key(type, key) { return this.browser.send('Input.dispatchKeyEvent', { type, ...key, ...(type === 'keyUp' && { text: undefined }) }); }
  mouse(type, [x, y], more = {}) { return this.browser.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more }); }

  /** Where the train was when last looked at, for when there is no more to see */
  get where() {
    const { last } = this;
    return `${(this.played + (this.running ? this.time : 0)).toFixed(0)} s were played${last ? `, and last it was ${last.page ? `at "${last.page}"` : `at ${last.speed} mph, ${last.away} ${last.place}, score ${last.score}`}` : ''}`;
  }

  save(name, data) {
    const file = join(this.out, `${String(++this.pictures).padStart(3, '0')}${name ? `-${name}` : ''}.jpg`);
    writeFileSync(file, data);
    return file;
  }

  resize([width, height]) { return this.browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); }

  /** The screen as it is in several sizes, on one picture, and then again in its own */
  async sheet({ name = 'sheet', sizes }) {
    const shots = [];
    try {
      for (const size of sizes) {
        await this.resize(size);
        const how = await this.watch(0.5);
        if (how !== 'over') return how;
        shots.push({ size, data: (await this.browser.picture()).toString('base64') });
      }
    } finally { await this.resize(this.size); }
    this.said.push(`picture: ${this.save(name, Buffer.from(await this.browser.run(SHEET(shots)), 'base64'))}`);
    return this.watch(0.3);
  }

  /** Whether an alarm is there that was not there before. The same one counting down is one alarm. */
  alarmed({ urgent }) {
    const [was, is] = [this.urgent, urgent.replace(/[\d.:]+/g, '#')];
    this.urgent = is;
    return !!is && is !== was;
  }

  /** Seconds since the call began */
  get time() { return (Date.now() - this.began) / 1000; }
  hear() { const { messages, page, away, place } = this.last; this.heard.note(messages, this.time, page || `${away} ${place}`.trim()); }
  async tap(key) { await this.key(key.text ? 'keyDown' : 'rawKeyDown', key); await sleep(80); await this.key('keyUp', key); }

  /** Looks at the screen. If the alerter is there and the player has asked for that, Z answers it first, whether it is new or not. Says so only if it is gone then. */
  async see() {
    const look = async () => { this.last = await this.browser.run(LOOK, 10_000); this.hear(); };
    await look();
    if (this.answers && this.last.alerter) {
      const at = this.time;
      await this.tap(keyOf('Z'));
      await sleep(100);
      await look();
      if (!this.last.alerter) this.said.push(`The alerter was there at ${at.toFixed(1)} s, and Z answered it.`);
    }
    return this.last;
  }

  /** Waits, and watches what the game says meanwhile. Ends early with the reason if a new alarm comes up. */
  async watch(seconds, done = () => false) {
    for (const end = Date.now() + seconds * 1000; ;) {
      const now = await this.see();
      if (done(now)) return 'done';
      if (this.alarmed(now)) return 'alarm';
      if (this.caller?.gone) return 'gone';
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
      let moved = this.time;
      for (;;) {
        if (s.what && this.last?.page) return `"${this.last.page}" is open, where nothing moves`;
        // A train that stands comes no nearer.
        if (!/^(away|metres)$/.test(s.what) || this.last?.speed !== '0') moved = this.time;
        if (this.time - moved > STANDS) return `the train has been standing for ${STANDS} s`;
        const how = await this.watch(0.25, (now) => (s.what ? (({ sign, value }) => { const is = reading(now, s.what); return sign === '>' ? is > value : is < value; })(s) : false));
        if (how !== 'over') return how;
        if (words && (await browser.run(TEXT)).toLowerCase().includes(words) !== s.gone) return 'done';
      }
    }
    if (s.do === 'look') { this.said.push(`picture: ${this.save(s.name, await browser.picture())}`); return 'done'; }
    if (s.do === 'sheet') return this.sheet(s);
    if (s.do === 'answer') { this.answers = true; return 'done'; }
    if (s.do === 'text') { this.said.push((await browser.run(TEXT)).replaceAll('\n', ' / ')); return 'done'; }
    if (s.do === 'size') { await this.resize(this.size = s.size); return this.watch(0.5); }
    if (s.do === 'scroll') { await this.mouse('mouseWheel', s.at, { button: 'none', buttons: 0, deltaX: 0, deltaY: s.by }); return this.watch(0.4); }
    if (s.do === 'drag') {
      await this.mouse('mousePressed', s.from);
      for (let i = 1; i <= 10; i++) { await this.mouse('mouseMoved', s.from.map((v, k) => v + (s.to[k] - v) * i / 10)); await sleep(20); }
      await this.mouse('mouseReleased', s.to);
      return this.watch(0.2);
    }
    const found = s.at ? { at: s.at } : await browser.run(FIND(s.text, s.near));
    if (found.no) return `"${s.text}": ${found.no}`;
    await this.mouse('mouseMoved', found.at, { button: 'none', buttons: 0 });
    await this.mouse('mousePressed', found.at);
    await this.mouse('mouseReleased', found.at);
    const how = await this.watch(0.3);
    if (how !== 'over') return how;
    await loaded(browser.run);
    return 'done';
  }

  /**
   * Does all steps, or as many as go well, and says what came of it. Another run may work beside the game while that stands still, so it waits for that,
   * but begins no step that `caller` would not hear of: it listens until `by`, or is `gone`. What it was not told is told to the next one.
   */
  async act(text, caller) {
    const all = steps(text);
    const asked = Date.now();
    this.waits(true);
    const free = await wake(caller.by - STEPS * 1000);
    this.waits(false);
    if (caller.gone) return '';
    const waited = Date.now() - asked;
    if (!free || Date.now() > caller.by - STEPS * 1000) return `NOTHING WAS DONE: another run was at work beside the game for ${(waited / 1000).toFixed(0)} s, and the game stood still. No new one is let in, so say the same again`;
    Object.assign(this, { caller, running: true, said: [], heard: new Heard(), began: Date.now(), end: Date.now() + CALL * 1000 });
    await this.hold(false);
    let left = all.length, why = '';
    try {
      for (const s of all) {
        const how = await this.step(s);
        if (how === 'alarm') why = `STOPPED during "${s.said}", as an alarm came up: ${this.last.urgent.replace(/\s+/g, ' ')}`;
        else if (how === 'long') why = `STOPPED during "${s.said}": one call lasts ${CALL} s at most`;
        else if (how === 'gone') why = `STOPPED during "${s.said}", as the command that asked for it was cut off`;
        else if (how !== 'done' && how !== 'over') why = `STOPPED at "${s.said}": ${how}`;
        if (why) break;
        left--;
      }
      await this.see();
      // It is told now, so it does not stop the next call, which may answer it.
      if (this.alarmed(this.last) && !why) why = `An alarm came up at the end: ${this.last.urgent.replace(/\s+/g, ' ')}`;
    } finally {
      this.played += this.time;
      this.running = false;
      await this.hold(true);
      this.rest();
    }
    const { page, speed, away, place, power, brake, loco, score } = this.last;
    const lines = [`${this.time.toFixed(1)} s went by${waited > 1000 ? `, after ${(waited / 1000).toFixed(0)} s of waiting for another run, in which the game stood still` : ''}. ${page ? `Open: ${page}.` : `${speed} mph, ${away} ${place}, power ${power}, brake ${brake}, loco brake ${loco}, score ${score}.`}`, ...this.said];
    const heard = this.heard.lines();
    if (heard.length) lines.push('The screen said:', ...heard);
    if (why) lines.push(`${why}.${left ? ` ${left} of ${all.length} steps not finished` : ''}`);
    if (this.errors.length) lines.push(...this.errors.splice(0).map((e) => `error of the page: ${e.slice(0, 400)}`));
    const before = this.unread && `The call before was cut off. It would have said:\n${this.unread}\n\nAnd this one:\n`;
    this.unread = caller.gone ? before + lines.join('\n') : '';
    return before + lines.join('\n');
  }
}

/** What is said of a game whose browser is gone. It cannot go on, as its trip was only there. */
const lostWords = (e, where) => `THE BROWSER WAS LOST (${e.message}). That is not the game, so it is no finding. ${where}. This trip is gone: begin anew with npm run play -- start, in a fresh browser with an empty Career`;

/**
 * The process that keeps one game, and its only owner: the turn, the browser and the file about it all go when it ends, however that is.
 * It ends when it is told to, when anything goes wrong, when its time is over or nobody calls any more, and, until the game is open, with the
 * `start` that waits for it, unless that said `patient`.
 */
async function serve({ url, size, out, patient }) {
  let ready = false;
  const tell = (m) => new Promise((r) => { if (process.connected) process.send(m, () => r()); else r(); });
  let game;
  const finish = (why) => { farewell(why, ready); process.exit(); };
  const fail = async (e) => {
    const why = e instanceof Lost ? lostWords(e, game?.where ?? 'It was not open yet') : `the game ended: ${e.message}`;
    farewell(why, ready);
    await tell({ failed: why });
    process.exit(1);
  };
  process.on('uncaughtException', fail);
  process.on('unhandledRejection', fail);
  tidy();
  process.on('exit', leave);
  const alone = () => { if (!ready && !patient) process.exit(1); };
  process.on('disconnect', alone);
  if (!process.connected) alone();
  enter({ open: false, url, size, out });
  await turn({ say: (says) => void tell({ says }) });
  // Its time stands still while it waits for others.
  let most, left = LONGEST, waited = 0, at = Date.now();
  const waits = (on) => {
    const now = Date.now();
    if (on) { clearTimeout(most); left -= now - at; } else {
      waited += now - at;
      most = setTimeout(() => finish(`the game ended by itself, as its ${LONGEST / 60_000} minutes were over. ${game?.where ?? ''}. Begin anew with npm run play -- start`), Math.max(left, 0));
    }
    at = now;
  };
  waits(false);
  const errors = [];
  const browser = await open({ size, says: (e) => errors.push(e), ahead: AHEAD, lost: fail });
  game = new Game(browser, { out, size });
  Object.assign(game, { errors, waits, rest: () => { if (waited < MORE) stand(); } });
  await browser.go(url);
  await loaded(browser.run);
  await sleep(1500);
  await game.hold(true);
  game.rest();

  let idle, calls = 0, busy = Promise.resolve();
  /** The time without a call counts only while there is none, and from the end of the last. */
  const rest = (change) => { calls += change; clearTimeout(idle); if (!calls) idle = setTimeout(() => finish(`the game ended by itself, as nobody had called it for ${IDLE / 60_000} minutes. ${game.where}. Begin anew with npm run play -- start`), IDLE); };
  const server = createServer((req, res) => {
    rest(1);
    const caller = { gone: false };
    // Also if whoever called is gone before the answer
    res.on('close', () => { caller.gone = !res.writableEnded; busy.then(() => rest(-1)); });
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      // One after the other, even if two calls come at once.
      busy = busy.then(async () => {
        try {
          const { ask, text, by } = JSON.parse(body);
          res.end(ask === 'text' ? await browser.run(TEXT) : await game.act(text, Object.assign(caller, { by })));
        } catch (e) { res.statusCode = 400; res.end(`FAILED: ${e.message}`); }
      });
    });
  });
  await new Promise((yes, no) => { server.on('error', no).listen(socketOf(process.pid), yes); });
  rest(0);
  ready = true;
  enter({ open: true, url, size, out });
  await tell({ open: true });
}

/** Starts the process of a game, and waits until that says itself that it is open. After so many `minutes` it is back with nothing, and the process keeps its place. */
function begin(what, minutes) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', JSON.stringify({ ...what, patient: !!minutes })], { detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  return new Promise((yes, no) => {
    const leave = (game) => { child.removeAllListeners(); if (child.connected) child.disconnect(); child.unref(); yes(game); };
    if (minutes) setTimeout(leave, minutes * 60_000);
    child.on('message', ({ says, failed, open: there }) => {
      if (says) console.error(says);
      if (failed) { ended(child.pid); no(new Error(`the game did not open: ${failed}`)); }
      if (there) leave({ pid: child.pid, out: what.out });
    });
    child.on('error', no);
    child.on('exit', () => no(new Error('the game ended before it was open')));
  });
}

/** Goes on waiting for a game of this checkout that is not open yet. */
async function wait(pid, minutes) {
  for (const until = Date.now() + minutes * 60_000; Date.now() < until; await sleep(500)) {
    const game = games().find((g) => g.pid === pid);
    if (!game) throw new Error(ended(pid)?.why ?? 'the game ended before it was open');
    if (game.open) return game;
  }
}

/** Asks the process that keeps a game. */
const call = ({ pid, open: there }, ask, text) => new Promise((yes, no) => {
  if (!there) throw new Error(`game ${pid} is not open yet: ${before(pid)}`);
  const req = request({ socketPath: socketOf(pid), method: 'POST', timeout: LISTENS + 10_000 }, (res) => {
    let said = '';
    res.setEncoding('utf8').on('data', (d) => { said += d; }).on('end', () => (res.statusCode === 200 ? yes(said) : no(new Error(ended(pid)?.why ?? said))));
  });
  req.on('timeout', () => req.destroy(new Error('no answer')));
  req.on('error', (e) => no(new Error(ended(pid)?.why ?? `the game ended or does not answer: ${e.message}`)));
  req.end(JSON.stringify({ ask, text, by: Date.now() + LISTENS }));
});

if (started(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const [size, query, folder, number] = [option('--size') ?? '1200x750', option('--query'), option('--out'), option('--game')];
  /** The minutes after --wait, or as many as an agent can wait in one command */
  let minutes = 0;
  const w = args.indexOf('--wait');
  if (w > 0) minutes = Number(args.splice(w, Number(args[w + 1]) > 0 ? 2 : 1)[1] ?? WAIT);
  const [what, ...rest] = args;
  const mine = () => { const all = games(); return pick(all, HOME, number, all.some((g) => (number ? g.pid === Number(number) : g.folder === HOME)) ? '' : ended(number)?.why); };
  if (what === 'serve') await serve(JSON.parse(rest[0]));
  else {
    try {
      if (what === 'start' && rest[0]) {
        const wanted = { url: `${addressOf(rest[0])}${query ? `?${query}` : ''}`, size: size.split('x').map(Number) };
        const own = games().find((g) => g.folder === HOME);
        const other = own && (own.url !== wanted.url || String(own.size) !== String(wanted.size));
        if (own && (other || !minutes)) throw new Error(`this checkout has a game already, ${own.pid}, ${own.open ? 'which is open' : 'which is not open yet'}${other ? `, and it is another one: ${own.url} in ${own.size?.join('x')}` : ''}. If it is yours: npm run play -- stop`);
        const last = own ? null : ended();
        if (last && !last.told) {
          // Waited for in vain: the same would happen again.
          if (!last.open && minutes) throw new Error(`The game that was waited for did not open: ${last.why}. To try once more, say the same again`);
          console.error(`The game before: ${last.why}`);
        }
        let game = own?.open ? own : null;
        if (own && !game) {
          console.error(before(own.pid));
          game = await wait(own.pid, minutes);
        } else if (!own) {
          clear();
          anew();
          const out = resolve(folder ?? join(PLAYED, new Date().toISOString().slice(0, 19).replace(/\D/g, '')));
          mkdirSync(out, { recursive: true });
          game = await begin({ ...wanted, out }, minutes);
        }
        console.log(game ? `Game ${game.pid} is open, and time stands still until the first step. It is a fresh browser with an empty Career. Pictures go to ${game.out}`
          : `NOT OPEN YET, but it keeps its place (${before(games().find((g) => g.folder === HOME)?.pid)}). Say the same again to wait on, or stop`);
      } else if (what === 'do' || what === 'text') console.log(await call(mine(), what, rest.join('; ')));
      else if (what === 'stop') { await end(mine()); console.log('stopped'); }
      else throw new Error('Usage: npm run play -- start <port, "live" or an address> [--wait [minutes]] [--size 1200x750] [--query …] [--out <folder>] | do \'<steps>\' | text | stop, each also with --game <number>');
    } catch (e) { console.error(e.message); process.exitCode = 1; }
    process.exit();
  }
}
