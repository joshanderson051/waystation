#!/usr/bin/env node
// PreToolUse hook (Bash): refuse a `git commit` in this repository that would include `.claude/launch.json`,
// `.gitignore` or anything under `workers/`. Those are never committed here (CLAUDE.md): the main checkout carries
// uncommitted local edits to them, and `workers/` is a stale copy of the live Workers in the buildtheages repository.
// Exit 2 blocks the call and shows the reason to Claude; any other case exits 0 and changes nothing.
import { execFileSync } from 'node:child_process';

const FORBIDDEN = p => p === '.gitignore' || p === '.claude/launch.json' || p.startsWith('workers/');

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => { raw += d; });
process.stdin.on('end', () => {
  let input;
  try { input = JSON.parse(raw); } catch { process.exit(0); }
  const cmd = String((input && input.tool_input && input.tool_input.command) || '');
  if (!/\bgit\b[^\n;&|]*\bcommit\b/.test(cmd)) process.exit(0);
  const cwd = (input && input.cwd) || process.cwd();
  const git = args => {
    try { return execFileSync('git', args, { cwd, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean); }
    catch { return []; }
  };
  const top = git(['rev-parse', '--show-toplevel'])[0] || '';
  if (!/waystation/i.test(top)) process.exit(0);           // only the waystation repository and its worktrees
  const files = new Set(git(['diff', '--cached', '--name-only']));
  if (/\bcommit\b[^\n;&|]*\s(-a\b|-am\b|--all\b|-[a-zA-Z]*a[a-zA-Z]*\b)/.test(cmd)) {
    for (const f of git(['diff', '--name-only'])) files.add(f); // commit -a also takes every modified tracked file
  }
  const bad = [...files].filter(FORBIDDEN);
  if (!bad.length) process.exit(0);
  process.stderr.write(`Blocked: this commit would include ${bad.join(', ')}. In the waystation repository never commit ` +
    '.claude/launch.json, .gitignore or workers/* (CLAUDE.md). Unstage them (git restore --staged <path>) and commit ' +
    'only your own files, without -a.\n');
  process.exit(2);
});
