import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// `tools/history/save.py` on made-up conversations, in a throwaway repo and a made-up Claude folder.

const temporary = realpathSync(mkdtempSync(join(tmpdir(), 'history-test-')));
afterAll(() => rmSync(temporary, { recursive: true, force: true }));
const mangle = (path: string) => path.replace(/[^A-Za-z0-9]/g, '-');

function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
const read = (path: string) => readFileSync(path, 'utf8');
const said = (uuid: string, content: unknown, minute = 0) =>
  JSON.stringify({ uuid, timestamp: `2026-01-02T03:${String(minute).padStart(2, '0')}:00Z`, message: { role: 'user', content } }) + '\n';

function setup(ignore = '/history/\n.claude/\n') {
  const root = mkdtempSync(join(temporary, 'case-'));
  const repo = join(root, 'sim'), claude = join(root, 'claude');
  // Nothing of this computer's: not its Claude folder, git settings, or being CI.
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: claude, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b',
  };
  mkdirSync(repo);
  const git = (args: string[], extra = {}) => execFileSync('git', args, { cwd: repo, env: { ...env, ...extra }, stdio: 'pipe' });
  git(['init', '-q', '-b', 'main']);
  write(join(repo, '.gitignore'), ignore);
  cpSync('tools/history/save.py', join(repo, 'tools/history/save.py'));
  const run = (args: string[] = [], extra = {}, from = repo) =>
    spawnSync('python3', [join(from, 'tools/history/save.py'), ...args], { env: { ...env, ...extra }, encoding: 'utf8' });
  const save = () => {
    const r = run();
    expect(r.stderr).toBe('');
    return r.stdout;
  };
  const project = (path = repo) => join(claude, 'projects', mangle(path));
  const history = (...path: string[]) => join(repo, 'history', ...path);
  const older = (dir: string) => readdirSync(dir).filter((f) => f.includes('.until-'));
  return { repo, claude, git, run, save, project, history, older };
}

describe('saved conversations', () => {
  it('follows a log that grows, and keeps the fuller copy of one that is cut short or rewritten', () => {
    const t = setup();
    const log = join(t.project(), 'aaa.jsonl');
    write(log, said('1', 'first'));
    t.save();
    appendFileSync(log, said('2', 'second', 1));
    t.save();
    expect(t.older(t.history('raw'))).toEqual([]);
    expect(read(t.history('raw/aaa.jsonl'))).toBe(read(log));

    const full = read(log);
    writeFileSync(log, said('1', 'first'));
    t.save();
    expect(read(t.history('raw/aaa.jsonl'))).toBe(said('1', 'first'));
    const [kept] = t.older(t.history('raw'));
    expect(read(t.history('raw', kept!))).toBe(full);

    // As long as before, but different.
    writeFileSync(log, said('3', 'other'));
    utimesSync(log, new Date(), new Date(Date.now() + 5000));
    t.save();
    expect(t.older(t.history('raw'))).toHaveLength(2);
    const readable = read(t.history('readable/aaa.md'));
    for (const word of ['first', 'second', 'other']) expect(readable.split(word)).toHaveLength(2);
    expect(readdirSync(t.history('readable')).filter((f) => f.endsWith('.md'))).toEqual(['aaa.md']);
  });

  it('keeps a conversation whose original is deleted, and skips records it cannot read', () => {
    const t = setup();
    const image = { type: 'image', source: { media_type: 'image/png', data: 'aGk=' } };
    write(join(t.project(), 'aaa.jsonl'), said('1', [{ type: 'text', text: 'kept' }, image]));
    write(join(t.project(), 'aaa/subagents/agent-1.jsonl'), said('2', 'helper'));
    write(join(t.project(), 'memory/note.md'), 'one');
    t.save();
    rmSync(join(t.project(), 'aaa.jsonl'));
    write(join(t.project(), 'bbb.jsonl'), 'not json\n[1]\n{"message": "text"}\n' + said('3', [null]) + said('4', 'after'));
    write(join(t.project(), 'memory/note.md'), 'two');
    expect(t.save()).toContain("'skipped records': 4");
    expect(read(t.history('readable/aaa.md'))).toContain('kept');
    expect(existsSync(t.history('readable/images/aaa-001.png'))).toBe(true);
    expect(read(t.history('readable/agents/agent-1.md'))).toContain('helper');
    expect(read(t.history('readable/bbb.md'))).toContain('after');
    expect(read(t.history('raw/memory', t.older(t.history('raw/memory'))[0]!))).toBe('one');
  });

  it('adds typed prompts to those saved before', () => {
    const t = setup();
    const typed = (display: string, timestamp: number, project = t.repo) => JSON.stringify({ display, timestamp, project }) + '\n';
    write(join(t.project(), 'aaa.jsonl'), said('1', 'x'));
    write(join(t.claude, 'history.jsonl'), typed('a', 1) + typed('b', 2) + typed('not ours', 3, t.repo + '-foo'));
    t.save();
    const inWorktree = typed('c', 4, join(t.repo, '.claude/worktrees/w'));
    write(join(t.claude, 'history.jsonl'), typed('b', 2) + inWorktree);
    t.save();
    expect(read(t.history('prompts.jsonl'))).toBe(typed('a', 1) + typed('b', 2) + inWorktree);
  });

  it('takes in worktrees of this repo, and no other folder that starts the same way', () => {
    const t = setup();
    const gone = join(t.repo, '.claude/worktrees/gone');
    const outside = t.repo + '-outside';
    t.git(['commit', '-qm', 'x', '--allow-empty']);
    t.git(['worktree', 'add', '-q', outside]);
    write(join(t.project(), 'aaa.jsonl'), said('1', 'main'));
    write(join(t.project(gone), 'bbb.jsonl'), said('2', 'worktree'));
    write(join(t.project(outside), 'ccc.jsonl'), said('3', 'listed'));
    write(join(t.project(t.repo + '-foo'), 'ddd.jsonl'), said('4', 'unrelated'));
    t.save();
    expect(readdirSync(t.history('raw/worktrees')).sort()).toEqual([mangle(outside), mangle(gone)].sort());
    expect(readdirSync(t.history('readable')).filter((f) => f.endsWith('.md')).sort()).toEqual(['aaa.md', 'bbb.md', 'ccc.md']);
    // Run from a worktree, it saves in the main checkout.
    cpSync(join(t.repo, 'tools'), join(outside, 'tools'), { recursive: true });
    write(join(t.project(), 'eee.jsonl'), said('5', 'from elsewhere'));
    expect(t.run([], {}, outside).status).toBe(0);
    expect(existsSync(t.history('raw/eee.jsonl'))).toBe(true);
  });

  it('saves nothing where history is not git-ignored', () => {
    const t = setup('');
    write(join(t.project(), 'aaa.jsonl'), said('1', 'x'));
    const r = t.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('not git-ignored');
    expect(existsSync(t.history())).toBe(false);
  });

  it('warns only those who switched it on, when saving has failed or fallen behind', () => {
    const t = setup();
    const warns = (extra = {}) => {
      const r = t.run(['--warn'], extra);
      expect(r.status).toBe(0);
      return r.stdout;
    };
    const daysAgo = (days: number) => `${Math.floor(Date.now() / 1000) - days * 86400} +0000`;
    const commit = (days: number) => t.git(['commit', '-qm', 'x', '--allow-empty'], { GIT_COMMITTER_DATE: daysAgo(days) });
    const lastSaved = (days: number) => utimesSync(t.history('last-success'), Date.now() / 1000 - days * 86400, Date.now() / 1000 - days * 86400);

    expect(t.run().status).not.toBe(0); // no conversations: a failure, noted in the log
    expect(warns()).toBe('');
    t.git(['config', 'core.hooksPath', '.githooks']);
    expect(warns()).toContain('failed last time');
    expect(warns({ CI: 'true' })).toBe('');

    write(join(t.project(), 'aaa.jsonl'), said('1', 'x'));
    t.save();
    commit(2);
    expect(warns()).toBe('');
    lastSaved(5);
    expect(warns()).toContain('not been saved');
    lastSaved(2.5);
    expect(warns()).toBe(''); // less than a day behind
    commit(0);
    lastSaved(5);
    expect(warns()).toBe(''); // the newest commit may still be saving
  });

  it('marks a failure that it cannot log, and leaves no partial copy', () => {
    const t = setup();
    write(join(t.project(), 'aaa.jsonl'), said('1', 'x'));
    t.save();
    t.git(['config', 'core.hooksPath', '.githooks']);
    // A log that cannot be written stands for a full disk.
    rmSync(t.history('saves.log'));
    mkdirSync(t.history('saves.log/full'), { recursive: true });
    write(join(t.project(), 'bbb.jsonl'), said('2', 'y'));
    chmodSync(join(t.project(), 'bbb.jsonl'), 0o000);
    const r = t.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('could not copy 1 files');
    expect(statSync(t.history('last-success')).mtimeMs).toBe(0);
    expect(readdirSync(t.history('raw'))).toEqual(['aaa.jsonl']);
    rmSync(t.history('saves.log'), { recursive: true });
    expect(t.run(['--warn']).stdout).toContain('failed last time');
  });

  it('keeps every character of prompts in any locale, and takes them from all its worktrees', () => {
    const t = setup();
    const outside = t.repo + '-outside';
    t.git(['commit', '-qm', 'x', '--allow-empty']);
    t.git(['worktree', 'add', '-q', outside]);
    const typed = JSON.stringify({ display: 'café → 東京', timestamp: 1, project: outside }) + '\n';
    write(join(t.project(), 'aaa.jsonl'), said('1', 'naïve'));
    write(join(t.claude, 'history.jsonl'), typed);
    const ascii = { LC_ALL: 'en_US.US-ASCII', PYTHONUTF8: '0', PYTHONCOERCECLOCALE: '0' };
    expect(t.run([], ascii).status).toBe(0);
    expect(t.run([], ascii).status).toBe(0);
    expect(read(t.history('prompts.jsonl'))).toBe(typed);
    expect(read(t.history('readable/aaa.md'))).toContain('naïve');
  });

  it('rebuilds what has gone from readable, and follows a file that becomes a folder or the reverse', () => {
    const t = setup();
    const image = { type: 'image', source: { media_type: 'image/png', data: 'aGk=' } };
    write(join(t.project(), 'aaa.jsonl'), said('1', [image]));
    write(join(t.project(), 'one'), 'was a file');
    write(join(t.project(), 'two/inside'), 'was a folder');
    t.save();
    rmSync(t.history('readable/images/aaa-001.png'));
    rmSync(join(t.project(), 'one'));
    rmSync(join(t.project(), 'two'), { recursive: true });
    write(join(t.project(), 'one/inside'), 'now a folder');
    write(join(t.project(), 'two'), 'now a file');
    t.save();
    expect(existsSync(t.history('readable/images/aaa-001.png'))).toBe(true);
    expect(read(t.history('raw/one/inside'))).toBe('now a folder');
    expect(read(t.history('raw/two'))).toBe('now a file');
    const kept = t.older(t.history('raw')).sort();
    expect(read(t.history('raw', kept[0]!))).toBe('was a file');
    expect(read(t.history('raw', kept[1]!, 'inside'))).toBe('was a folder');
  });

  it('counts commits on no branch and cherry-picks, and knows when it never worked', () => {
    const t = setup();
    t.git(['config', 'core.hooksPath', '.githooks']);
    const warns = () => t.run(['--warn']).stdout;
    const at = (days: number) => ({ GIT_COMMITTER_DATE: `${Math.floor(Date.now() / 1000) - days * 86400} +0000` });
    const commit = (days: number, message: string) => t.git(['commit', '-qm', message, '--allow-empty'], at(days));
    const savedDaysAgo = (days: number) => utimesSync(t.history('last-success'), Date.now() / 1000 - days * 86400, Date.now() / 1000 - days * 86400);

    // What the hook leaves: under way, a success from before `last-success`, and a death before any log.
    write(t.history('last-run.log'), 'Fri Jan 2\n');
    expect(warns()).toBe('');
    write(t.history('last-run.log'), "Fri Jan 2\n{} 0 agent logs 3 typed prompts\n");
    expect(warns()).toBe('');
    write(t.history('last-run.log'), 'Fri Jan 2\npython3: command not found\n');
    expect(warns()).toContain('failed last time');

    rmSync(t.history('last-run.log'));
    write(join(t.project(), 'aaa.jsonl'), said('1', 'x'));
    commit(9, 'first');
    t.save();
    savedDaysAgo(5);
    t.git(['checkout', '-q', '--detach']);
    commit(2, 'detached');
    expect(warns()).toContain('not been saved');

    savedDaysAgo(1.5);
    expect(warns()).toBe('');
    t.git(['checkout', '-qb', 'side']);
    write(join(t.repo, 'f'), 'f');
    t.git(['add', 'f']);
    t.git(['commit', '-qm', 'f'], at(8));
    t.git(['checkout', '-q', 'main']);
    t.git(['cherry-pick', 'side'], at(0.1));
    expect(warns()).toContain('not been saved');
  });

  it('keeps the log short', () => {
    const t = setup();
    write(join(t.project(), 'aaa.jsonl'), said('1', 'x'));
    write(t.history('saves.log'), 'old\n'.repeat(500));
    t.save();
    expect(read(t.history('saves.log')).trim().split('\n')).toHaveLength(200);
  });
});
