// npm run review -- <pull request> <findings.json> [--by "`/code-review high`"] [--commit <full commit>]
// Posts what a review found as one review of kind COMMENT, which neither approves nor blocks. findings.json is a list of [path, line, text], empty if
// nothing was found. What is on a line that the pull request does not show goes into the text, as GitHub refuses it on the line.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { started } from './camera.mjs';

/** The lines of each file, as it is after the change, that a comment may stand on */
export function lines(diff) {
  const found = new Map();
  let own = null, at = 0, before = 0, after = 0;
  for (const line of diff.split('\n')) {
    if (before > 0 || after > 0) {
      // Within a piece its own counts say where it ends, as a changed line can look like the head of a file.
      if (line[0] === '\\') continue;
      if (line[0] !== '-') { own?.add(at++); after--; }
      if (line[0] !== '+') before--;
      continue;
    }
    const piece = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (piece) [before, at, after] = [Number(piece[1] ?? 1), Number(piece[2]), Number(piece[3] ?? 1)];
    else if (line.startsWith('+++ ')) {
      // Names with unusual letters are in quotes.
      const name = line.slice(4).replace(/\t$/, '').replace(/^"(.*)"$/, '$1');
      own = name === '/dev/null' ? null : new Set();
      if (own) found.set(name.replace(/^b\//, ''), own);
    }
  }
  return found;
}

/** The review as GitHub wants it */
export function reviewOf(findings, allowed, commit, by) {
  let body = `Code review by an agent (${by}), of ${commit}. ${findings.length ? `Findings: ${findings.length}.` : 'No important findings.'}`;
  const comments = [];
  for (const [path, line, text] of findings) {
    if (allowed.get(path)?.has(line)) comments.push({ path, line, side: 'RIGHT', body: text });
    else body += `\n\n**\`${path}\`, line ${line}** (not among the lines shown in this pull request)\n\n${text}`;
  }
  return { event: 'COMMENT', commit_id: commit, body, comments };
}

if (started(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const by = option('--by') ?? '`/code-review high`';
  const given = option('--commit');
  const [pr, file] = args;
  if (!/^\d+$/.test(pr ?? '') || !file) {
    console.error('Usage: npm run review -- <pull request> <findings.json> [--by "`/code-review high`"] [--commit <full commit>]');
    process.exit(1);
  }
  const run = (program, list, input) => execFileSync(program, list, { encoding: 'utf8', input, maxBuffer: 1e9, timeout: 120_000 });
  const findings = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(findings) || findings.some((f) => !Array.isArray(f) || f.length !== 3 || typeof f[0] !== 'string' || !Number.isInteger(f[1]) || typeof f[2] !== 'string')) throw new Error(`${file}: a list of [path, line, text] is wanted`);
  const commit = given ?? JSON.parse(run('gh', ['pr', 'view', pr, '--json', 'headRefOid'])).headRefOid;
  // Of an older commit, as when the branch went on while it was being read, the change is taken from git.
  const diff = given ? run('git', ['diff', `origin/main...${commit}`]) : run('gh', ['pr', 'diff', pr]);
  const review = reviewOf(findings, lines(diff), commit, by);
  const posted = JSON.parse(run('gh', ['api', `repos/{owner}/{repo}/pulls/${pr}/reviews`, '--input', '-'], JSON.stringify(review)));
  console.log(`${posted.html_url}, ${review.comments.length} of ${findings.length} on lines`);
}
