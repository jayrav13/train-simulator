/**
 * Fetching built files: route data, models and maps. On the published site each is asked for with a short form of its
 * content in the address (tools/publish/contents.ts), so what the browser has kept under an address never gets old and
 * is used without asking, for as long as the browser keeps it. The host lets it do so for ten minutes only, and after
 * that would send everything again: its tags change with every publish.
 */
declare const __CONTENTS__: Record<string, string> | null;

export type Bytes = Uint8Array<ArrayBuffer>;

/** The content of each file by its path, as far as known. Nothing on a development server, where files change. */
const contents = new Map(Object.entries(__CONTENTS__ ?? {}));
export const learn = (folder: string, list: Record<string, string>) => { for (const [path, content] of Object.entries(list)) contents.set(`${folder}/${path}`, content); };
/** Whether there is a list to ask for */
export const listed = (path: string) => contents.has(path);

export const addressOf = (path: string) => {
  const content = contents.get(path);
  return `${import.meta.env.BASE_URL}${path}${content ? `?${content}` : ''}`;
};

/** This page is older than what is published now, and a file it needs has changed or gone. Only loading the page again helps. */
export class Outdated extends Error {
  constructor() { super('The simulator was updated while this page was open. Reload the page to go on.'); }
}

/** The same short form as in tools/publish/contents.ts */
async function contentOf(bytes: Bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest.subarray(0, 6), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Without any answer the connection is gone, often for a moment only: asking again at once would fail too. */
const breath = async () => { await new Promise((r) => { setTimeout(r, 1000); }); return null; };

async function read(r: Response, size: number | undefined, heard?: (bytes: number) => void): Promise<Bytes | null> {
  if (!heard || size === undefined) {
    const bytes = new Uint8Array(await r.arrayBuffer());
    return size === undefined || bytes.length === size ? bytes : null;
  }
  // Sizes come from the build, since servers that compress do not say how much is coming.
  const bytes = new Uint8Array(size);
  const reader = r.body!.getReader();
  let at = 0;
  let whole = true;
  for (;;) {
    const { done, value } = await reader.read().catch((e: unknown) => { heard(-at); throw e; });
    if (done) break;
    if (at + value.length > size) { void reader.cancel(); whole = false; break; }
    bytes.set(value, at);
    at += value.length;
    heard(value.length);
  }
  if (whole && at === size) return bytes;
  heard(-at); // it did not count
  return null;
}

/**
 * A file, and never another version of it than the one this page was built with. `heard` is told of each piece as it comes.
 * What the browser kept can be wrong too, such as an answer from the middle of a publish: then it is asked for afresh once.
 * `signal` breaks it off.
 */
export async function bytesOf(path: string, size?: number, heard?: (bytes: number) => void, signal?: AbortSignal): Promise<Bytes> {
  // Browsers only work out contents on safe connections. Without that, nothing is kept beyond what the host allows.
  const content = globalThis.crypto?.subtle ? contents.get(path) : undefined;
  let gone = false;
  if (content) {
    // Whatever is wrong with what was kept, or with keeping it, must not stand in the way.
    const bytes = await attempt('force-cache').catch(breath);
    if (bytes) return bytes;
  }
  const bytes = await attempt(content ? 'reload' : 'default');
  if (bytes) return bytes;
  if (content && gone) throw new Outdated();
  throw new Error(`Missing or wrong file (${path}).${import.meta.env.DEV ? ' Run: npm run route' : ''}`);

  async function attempt(cache: RequestCache) {
    const r = await fetch(addressOf(path), { cache, signal });
    // Vite answers unknown paths with index.html, so a missing file looks like HTML.
    const there = r.ok && !(r.headers.get('content-type') ?? '').includes('text/html');
    gone = there || r.status === 404;
    if (!there) return null;
    const bytes = await read(r, size, heard);
    if (!bytes || !content || await contentOf(bytes) === content) return bytes;
    heard?.(-bytes.length);
    return null;
  }
}

/** A file that Vite named by its content, kept in the same way */
export async function assetOf(url: string) {
  if (import.meta.env.DEV) return fetch(url);
  const r = await fetch(url, { cache: 'force-cache' }).catch(breath);
  return r?.ok ? r : fetch(url, { cache: 'reload' });
}

export const jsonOf = async <T>(path: string) => JSON.parse(new TextDecoder().decode(await bytesOf(path))) as T;

/** Downloads that begin before anybody asks for them, group after group, so that the connection does not stand still while the world is made. */
export class Early {
  private readonly coming = new Map<string, Promise<Bytes>>();
  /** Asked for by somebody before it was begun here */
  private readonly taken = new Set<string>();
  private stopped = false;

  /** `after` is what must have come first. */
  constructor(groups: { paths: string[]; atOnce: number }[], after: Promise<unknown> = Promise.resolve()) {
    // Without that, nothing is begun. Whoever waits for it hears of the error.
    after.then(() => this.run(groups), () => this.stop());
  }

  /** What came early, or is on its way, or else is asked for now */
  take(path: string, size?: number) {
    const early = this.coming.get(path);
    this.coming.delete(path);
    if (!this.stopped) this.taken.add(path);
    return early ?? bytesOf(path, size);
  }

  /** Begin nothing more: from now on everybody asks for what they need. */
  stop() { this.stopped = true; }

  /** Let go of what nobody took. */
  clear() {
    this.stop();
    this.coming.clear();
  }

  private async run(groups: { paths: string[]; atOnce: number }[]) {
    for (const { paths, atOnce } of groups) {
      const left = [...paths];
      await Promise.all(Array.from({ length: atOnce }, async () => {
        for (let path = left.shift(); path !== undefined && !this.stopped; path = left.shift()) {
          if (this.taken.has(path)) continue;
          const file = bytesOf(path);
          this.coming.set(path, file);
          // Whoever has taken it hears of the error. To others it is as if it had not been tried, and nothing more is begun on a bad connection.
          await file.catch(() => {
            this.coming.delete(path!);
            this.stop();
          });
        }
      }));
    }
  }
}
