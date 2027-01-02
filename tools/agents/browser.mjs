// A silent Chrome without a window, with an empty profile of its own. It is told what to do through a pipe, so it ends with this process however that ends.
import { spawn } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** What a promise gives, or an error after so many ms */
export const within = (ms, promise, what) => {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`${what}: no answer within ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(timer));
};

/** What is thrown when the browser is gone, which says nothing about the page */
export class Lost extends Error {}

/** Opens it. `says` is called with every error of the page, `ahead` is JavaScript that runs before the page's own, and `lost` is called if the browser ends or the page crashes before `close`. Without `gpu` it leaves the graphics card alone. */
export async function open({ size: [width, height], says, ahead, lost = () => {}, gpu = true }) {
  const chrome = CHROME.find((f) => f && existsSync(f));
  if (!chrome) throw new Error('Chrome is not here. Say where it is with CHROME=<path>');
  const name = join(tmpdir(), 'train-simulator-browser-');
  // Those of runs that were killed
  for (const old of globSync(`${name}*`)) try { if (Date.now() - statSync(old).mtimeMs > 3 * 3_600_000) rmSync(old, { recursive: true, force: true }); } catch { /* gone already */ }
  const profile = mkdtempSync(name);
  // --mute-audio silences all of it, whatever the page's own settings are.
  const child = spawn('/usr/bin/nice', ['-n', '15', chrome, '--headless=new', '--mute-audio', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    ...(!gpu ? ['--disable-gpu'] : process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : ['--enable-gpu']), `--window-size=${width},${height}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [to, from] = [child.stdio[3], child.stdio[4]];
  const asked = new Map();
  let ended = null;
  const end = (why) => { if (!ended) { ended = new Lost(why); lost(ended); } for (const { no } of asked.values()) no(ended); asked.clear(); };
  child.on('error', (e) => end(`Chrome did not start: ${e.message}`));
  child.on('exit', () => end('Chrome ended'));
  to.on('error', () => {});
  const close = () => { process.off('exit', close); ended ??= new Error('Chrome was closed'); end(); child.kill('SIGKILL'); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* the system empties that folder */ } };
  process.on('exit', close);

  let rest = Buffer.alloc(0);
  let session, id = 0;
  const hear = (m) => {
    if (m.id) {
      const { yes, no } = asked.get(m.id) ?? {};
      asked.delete(m.id);
      if (/^Session with given id not found/.test(m.error?.message)) end('Chrome let go of the page');
      if (m.error) no?.(ended ?? new Error(m.error.message)); else yes?.(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') says(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') says(m.params.args.map((a) => a.value ?? a.description).join(' '));
    else if (m.method === 'Inspector.targetCrashed') end('the page crashed');
    // Seen when the computer was moved (#282): Chrome goes on, but the page is gone.
    else if (m.method === 'Target.detachedFromTarget' && m.params.sessionId === session) end('Chrome let go of the page');
  };
  from.on('data', (part) => {
    rest = Buffer.concat([rest, part]);
    for (let i; (i = rest.indexOf(0)) >= 0; rest = rest.subarray(i + 1)) hear(JSON.parse(rest.subarray(0, i).toString()));
  });
  const send = (method, params = {}, wait = 30_000) => within(wait, new Promise((yes, no) => {
    if (ended) return no(ended);
    asked.set(++id, { yes, no });
    to.write(`${JSON.stringify({ id, method, params, ...(session && { sessionId: session }) })}\0`);
  }), method);

  try {
    let page;
    for (let i = 0; i < 50 && !page; i++) {
      page = (await send('Target.getTargets')).targetInfos.find((t) => t.type === 'page');
      if (!page) await sleep(200);
    }
    if (!page) throw new Error('Chrome opened no page');
    session = (await send('Target.attachToTarget', { targetId: page.targetId, flatten: true })).sessionId;
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    if (ahead) await send('Page.addScriptToEvaluateOnNewDocument', { source: ahead });
  } catch (e) { close(); throw e; }

  /** Runs the body of an async function in the page, and gives what it returns. An error in it is thrown here. */
  const run = async (js, wait = 120_000) => {
    const { result, exceptionDetails: e } = await send('Runtime.evaluate', { expression: `(async () => { ${js}\n})()`, awaitPromise: true, returnByValue: true, userGesture: true }, wait);
    if (e) throw new Error(e.exception?.description ?? e.text);
    return result.value;
  };
  return {
    send, run, close,
    go: async (url) => { const { errorText } = await send('Page.navigate', { url }); if (errorText) throw new Error(`${url}: ${errorText}`); },
    picture: async () => Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }, 15_000)).data, 'base64'),
  };
}
