import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as Files from '../src/files';
import { Sections, type Part } from '../src/render/sections';
import { contentOf, survey } from '../tools/publish/contents';

const text = (s: string) => new TextEncoder().encode(s);
/** What the site holds, by path */
let site: Record<string, string>;
/** What the browser has kept, by address */
let kept: Map<string, { status: number; body: string }>;
let asked: string[];
let files: typeof Files;

/** The page as built when the site held this */
async function open(page: Record<string, string>) {
  vi.resetModules();
  vi.stubGlobal('__CONTENTS__', page);
  files = await import('../src/files');
}
const now = () => Object.fromEntries(Object.entries(site).map(([path, body]) => [path, contentOf(body)]));

beforeEach(async () => {
  site = { 'models/a.glb': 'engine', 'route/x/files.json': 'list' };
  kept = new Map();
  asked = [];
  // As a browser does it, long after the host's ten minutes: only `force-cache` still uses what was kept.
  vi.stubGlobal('fetch', (url: string, { cache = 'default' }: RequestInit = {}) => {
    let answer = cache === 'force-cache' ? kept.get(url) : undefined;
    if (!answer) {
      asked.push(url);
      const body = site[url.replace(/^\//, '').split('?')[0]] as string | undefined;
      answer = body === undefined ? { status: 404, body: '' } : { status: 200, body };
      kept.set(url, answer);
    }
    return Promise.resolve(new Response(answer.body, { status: answer.status }));
  });
  await open(now());
});
afterEach(() => { vi.unstubAllGlobals(); });

it('downloads a file once, and again only when what it holds has changed', async () => {
  expect(await files.bytesOf('models/a.glb')).toEqual(text('engine'));
  await open(now()); // published again, with nothing new in it
  await files.bytesOf('models/a.glb');
  expect(asked.length).toBe(1);
  site['models/a.glb'] = 'better engine';
  await open(now());
  expect(await files.bytesOf('models/a.glb')).toEqual(text('better engine'));
  expect(asked.length).toBe(2);
});

it('never hands an old page a file of the new site, and says what helps', async () => {
  site['models/a.glb'] = 'ENGINE'; // just as long
  await expect(files.bytesOf('models/a.glb', 6)).rejects.toBeInstanceOf(files.Outdated);
  delete site['models/a.glb'];
  await expect(files.bytesOf('models/a.glb')).rejects.toBeInstanceOf(files.Outdated);
  // What has not changed still comes.
  expect(await files.bytesOf('route/x/files.json')).toEqual(text('list'));
});

it('gets over a wrong answer that the browser has kept', async () => {
  kept.set(files.addressOf('models/a.glb'), { status: 404, body: '' });
  expect(await files.bytesOf('models/a.glb')).toEqual(text('engine'));
  kept.set(files.addressOf('models/a.glb'), { status: 200, body: 'of before' });
  let heard = 0;
  expect(await files.bytesOf('models/a.glb', 6, (n) => { heard += n; })).toEqual(text('engine'));
  expect(heard).toBe(6);
  expect(await files.bytesOf('models/a.glb')).toEqual(text('engine'));
  expect(asked.length).toBe(2);
});

it('does not take a broken connection or a server in trouble for an update', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 503 })));
  await expect(files.bytesOf('models/a.glb')).rejects.not.toBeInstanceOf(files.Outdated);
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  await expect(files.bytesOf('models/a.glb')).rejects.toBeInstanceOf(TypeError);
});

it('works as before where contents are not known or cannot be checked', async () => {
  await open({});
  expect(files.addressOf('models/a.glb')).toBe('/models/a.glb');
  await files.bytesOf('models/a.glb');
  await files.bytesOf('models/a.glb');
  expect(asked.length).toBe(2);
  await open(now());
  vi.stubGlobal('crypto', {});
  expect(await files.bytesOf('models/a.glb')).toEqual(text('engine'));
});

it('starts early downloads in order, hands each over once, and lets go of the rest', async () => {
  site = Object.fromEntries(['a', 'b', 'c', 'd'].map((k) => [k, k]));
  await open(now());
  const early = new files.Early([{ paths: ['a', 'b'], atOnce: 2 }, { paths: ['c', 'd'], atOnce: 1 }]);
  await vi.waitFor(() => { expect(asked.map((u) => u.slice(1, 2))).toEqual(['a', 'b', 'c', 'd']); });
  expect(await early.take('a')).toEqual(text('a'));
  expect(asked.length).toBe(4);
  kept.clear();
  await early.take('a');
  early.clear();
  await early.take('b');
  expect(asked.length).toBe(6);

  const stopped = new files.Early([{ paths: ['a', 'b'], atOnce: 1 }]);
  stopped.stop();
  await new Promise((r) => { setTimeout(r, 20); });
  expect(asked.length).toBe(6); // the first was still kept
});

it('starts early downloads only after what must come first, and not what somebody asked for meanwhile', async () => {
  site = Object.fromEntries(['a', 'b', 'c'].map((k) => [k, k]));
  await open(now());
  const names = () => asked.map((u) => u.slice(1, 2));
  const pause = () => new Promise((r) => { setTimeout(r, 20); });
  let first = () => {};
  const early = new files.Early([{ paths: ['a', 'b', 'c'], atOnce: 1 }], new Promise<void>((r) => { first = r; }));
  await early.take('b');
  await pause();
  expect(names()).toEqual(['b']);
  first();
  await pause();
  expect(names()).toEqual(['b', 'a', 'c']);

  asked.length = 0;
  kept.clear();
  const never = new files.Early([{ paths: ['a'], atOnce: 1 }], Promise.reject(new Error('gone')));
  await pause();
  expect(asked).toEqual([]);
  expect(await never.take('a')).toEqual(text('a'));
});

it('breaks off what a region needs when nobody wants it any more', async () => {
  const { Base } = await import('../src/render/load');
  const signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) => {
    signals.push(signal!);
    return new Promise((_ok, no) => { signal!.addEventListener('abort', () => { no(new DOMException('', 'AbortError')); }); });
  });
  const base = new Base('x', { files: { 'line.json': 1, 'far.bin': 1, 'photo/far.webp': 1 } } as ConstructorParameters<typeof Base>[1]);
  const ended = expect(base.all).rejects.toThrow();
  expect(signals.map((s) => s.aborted)).toEqual([false, false, false]);
  base.stop();
  await ended;
  expect(signals.every((s) => s.aborted)).toBe(true);
});

it('works out contents from the files themselves, and changes only the addresses of those that changed', () => {
  const root = mkdtempSync(join(tmpdir(), 'contents-'));
  try {
    for (const region of ['x', 'y']) {
      mkdirSync(join(root, 'route', region, 'world'), { recursive: true });
      for (const f of ['route.json', 'line.json', 'world/1_2.bin', '.DS_Store']) writeFileSync(join(root, 'route', region, f), `${region} ${f}`);
    }
    mkdirSync(join(root, 'models'));
    writeFileSync(join(root, 'models/a.glb'), 'engine');
    const before = survey(root);
    expect(Object.keys(before.page).sort()).toEqual(['models/a.glb', 'route/x/files.json', 'route/x/route.json', 'route/y/files.json', 'route/y/route.json']);
    expect(JSON.parse(before.lists['route/x/files.json'])).toEqual({ 'line.json': contentOf('x line.json'), 'world/1_2.bin': contentOf('x world/1_2.bin') });
    // Dates do not matter.
    cpSync(join(root, 'route/y'), join(root, 'route/z'), { recursive: true });
    rmSync(join(root, 'route/y'), { recursive: true });
    cpSync(join(root, 'route/z'), join(root, 'route/y'), { recursive: true });
    rmSync(join(root, 'route/z'), { recursive: true });
    expect(survey(root)).toEqual(before);
    writeFileSync(join(root, 'route/x/world/1_2.bin'), 'other');
    const { page } = survey(root);
    expect(Object.keys(page).filter((k) => page[k] !== before.page[k])).toEqual(['route/x/files.json']);
  } finally {
    rmSync(root, { recursive: true });
  }
});

it('tells when a square near the train cannot come any more, and does not keep asking for it', async () => {
  let clock = 0;
  let tries = 0;
  const { Outdated } = await import('../src/files');
  const part: Part = { reach: 1000, distance: (x) => Math.abs(x), load: () => { tries++; return Promise.reject(new Outdated()); }, *make() {}, leave() {} };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { Sections: Fresh } = await import('../src/render/sections');
  const sections: Sections = new Fresh([part], () => clock);
  const pass = async (ms: number) => { clock += ms; sections.plan(0, 0); await new Promise((r) => { setTimeout(r); }); };
  // The first times it may only be a publish that is not there everywhere yet.
  await pass(0);
  expect(sections.outdated(0, 0)).toBe(false);
  await pass(3000);
  await pass(3000);
  expect(tries).toBe(3);
  expect([sections.outdated(0, 0), sections.outdated(5000, 0)]).toEqual([true, false]);
  await pass(30_000);
  expect(tries).toBe(3);
  await pass(40_000);
  expect(tries).toBe(4);
  // The next trip near it asks again.
  sections.renew();
  expect(sections.outdated(0, 0)).toBe(false);
  await pass(0);
  expect(tries).toBe(5);
});

it('stops early downloads when the connection is lost, and asks again for what failed', async () => {
  site = Object.fromEntries(['a', 'b', 'c'].map((k) => [k, k]));
  await open(now());
  const working = globalThis.fetch;
  let failed = 0;
  vi.stubGlobal('fetch', () => { failed++; return Promise.reject(new TypeError('Failed to fetch')); });
  const early = new files.Early([{ paths: ['a', 'b', 'c'], atOnce: 1 }]);
  await new Promise((r) => { setTimeout(r, 1200); });
  // One file, tried twice, and nothing after that.
  expect(failed).toBe(2);
  vi.stubGlobal('fetch', working);
  expect(await early.take('a')).toEqual(text('a'));
  expect(await early.take('b')).toEqual(text('b'));
});
