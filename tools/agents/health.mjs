// npm run health: what each agent of this project that is still at work did last, who waits for the browser, and what runs on without an owner.
// It reads Claude Code's own notes on this computer, which are private: nothing of it belongs in an issue.
import { execFileSync } from 'node:child_process';
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { homedir, loadavg, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { started } from './camera.mjs';
import { games } from './games.mjs';
import { waiting } from './queue.mjs';

/** An agent that wrote nothing for longer is not listed, hours */
const RECENT = 2;

/** The name that Claude Code gives the folder of a project */
export const folderOf = (path) => path.replace(/[^a-zA-Z0-9]/g, '-');

/** What the notes of an agent say: its task, its last calls, what it started in the background, and whether it has handed in its report */
export function read(text) {
  const agent = { task: '', calls: [], background: [], done: false };
  for (const line of text.split('\n')) {
    let note;
    try { note = JSON.parse(line); } catch { continue; } // the last one may be half written
    const content = note.message?.content;
    const parts = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
    agent.task ||= parts.map((p) => p.text ?? '').join(' ').replace(/\s+/g, ' ').trim().slice(0, 90);
    for (const p of parts) {
      if (p.type === 'tool_use') {
        agent.calls.push({ at: (note.timestamp ?? '').slice(11, 19), tool: p.name, what: String(p.input?.description ?? p.input?.file_path ?? p.input?.command ?? '').slice(0, 90) });
        agent.done = p.name === 'SubagentHandback';
      } else if (p.type === 'tool_result') {
        for (const [, id] of JSON.stringify(p.content ?? '').matchAll(/running in background with ID: (\w+)/g)) agent.background.push(id);
      }
    }
  }
  return agent;
}

const ago = (ms) => (ms < 120_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
const run = (program, ...args) => { try { return execFileSync(program, args, { encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };

if (started(import.meta.url)) {
  // The first worktree that git names is the project's own folder, whichever this is started in.
  const project = /^worktree (.+)$/m.exec(run('git', 'worktree', 'list', '--porcelain'))?.[1] ?? process.cwd();
  const slug = folderOf(project);
  const notes = globSync(join(homedir(), '.claude/projects', slug, '**/agent-*.jsonl')).map((file) => ({ file, at: statSync(file).mtimeMs })).filter(({ at }) => Date.now() - at < RECENT * 3_600_000).sort((a, b) => a.at - b.at);
  console.log(`${new Date().toTimeString().slice(0, 5)}, load ${loadavg().map((l) => l.toFixed(1)).join(' ')}\n\nAgents at work, the one silent for longest first:`);
  for (const { file, at } of notes) {
    const agent = read(readFileSync(file, 'utf8'));
    if (agent.done) continue;
    console.log(`\n${basename(file, '.jsonl').slice(6)}, last note ${ago(Date.now() - at)} ago: ${agent.task}`);
    for (const c of agent.calls.slice(-3)) console.log(`    ${c.at} UTC ${c.tool}: ${c.what}`);
    const session = basename(dirname(dirname(file)));
    for (const id of agent.background.slice(-3)) {
      const out = [`/private/tmp/claude-${process.getuid?.()}`, join(tmpdir(), `claude-${process.getuid?.()}`), `/tmp/claude-${process.getuid?.()}`].flatMap((t) => globSync(join(t, slug, `{${session},*}`, 'tasks', `${id}.output`))).find(existsSync);
      if (out) console.log(`    in the background ${id}, last output ${ago(Date.now() - statSync(out).mtimeMs)} ago: ${readFileSync(out, 'utf8').slice(-160).replace(/\s+/g, ' ')}`);
    }
  }

  const queue = waiting();
  console.log(`\nWaiting for or using the browser: ${queue.length}`);
  for (const t of queue) console.log(`    ${run('ps', '-o', 'pid=,etime=,command=', '-p', t.split('-')[1]).trim().slice(0, 160) || `${t}: gone, its ticket is skipped`}`);
  const open = games();
  console.log(`\nGames that are played: ${open.length}`);
  for (const g of open) console.log(`    ${g.pid}, ${g.open ? 'open' : 'waits or loads'}, started in ${g.folder}`);
  // pid, parent, time, share of a processor, command
  const all = run('ps', '-axo', 'pid=,ppid=,etime=,pcpu=,command=').split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+(.*)$/.exec(l)).filter(Boolean);
  const lost = all.filter(([, , parent, , , command]) => parent === '1' && command.includes('--headless') && !command.includes('--type='));
  console.log(`\nBrowsers without an owner: ${lost.length}`);
  for (const [, pid, , time] of lost) console.log(`    ${pid}, for ${time}`);
  const busy = all.filter(([, , , time, share, command]) => Number(share) > 50 && /-|^\d+:\d+:|^[2-9]\d:/.test(time) && /node|python|blender|vite|chrom/i.test(command) && (command.includes(project) || /train-simulator/.test(command)));
  console.log(`\nBusy for over 20 minutes: ${busy.length}`);
  for (const [, pid, , time, share, command] of busy) console.log(`    ${pid}, for ${time}, ${share} %: ${command.slice(0, 120)}`);
}
