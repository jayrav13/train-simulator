// Makes the program that looks at a page in Safari's engine, which every Mac has (webkit.swift). Once, and again when it changes.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FOLDER } from './queue.mjs';

export async function program() {
  if (process.platform !== 'darwin') throw new Error("Safari's engine is only on a Mac");
  const source = fileURLToPath(new URL('webkit.swift', import.meta.url));
  const made = join(FOLDER, `webkit-${createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 12)}`);
  if (existsSync(made)) return made;
  mkdirSync(FOLDER, { recursive: true });
  const fresh = `${made}-${process.pid}`;
  try { execFileSync('swiftc', ['-O', source, '-o', fresh], { stdio: ['ignore', 'inherit', 'inherit'], timeout: 180_000 }); } catch (e) {
    throw new Error(`Safari's engine needs the Swift compiler of Apple's command line tools (xcode-select --install): ${e.message}`, { cause: e });
  }
  for (const old of globSync(join(FOLDER, 'webkit-*'))) if (old !== fresh) rmSync(old, { force: true });
  renameSync(fresh, made);
  return made;
}
