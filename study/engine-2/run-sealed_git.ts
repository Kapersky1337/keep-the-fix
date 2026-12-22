/**
 * The second sealed run: monthly releases taken from a public git history.
 *
 * node sealed_git.ts REPO PLAN.json FROM TO OUT.jsonl
 * PLAN.json: [[commit, date, {file: [blob, size]}], ...] in order. Every file in it is used, exactly as published.
 */
import { readFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { Table } from '../tool/src/table.ts';
import { check, type Release } from '../tool/src/check.ts';
import { events } from '../tool/src/events.ts';

type Row = [sha: string, date: string, files: Record<string, [blob: string, size: number]>];
const [repo, planFile, lo, hi, out] = process.argv.slice(2) as [string, string, string, string, string];
const plan = JSON.parse(readFileSync(planFile, 'utf8')) as Row[];
const git = (blob: string): string => {
  const r = spawnSync('git', ['-C', repo, 'cat-file', 'blob', blob], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`git ${blob}: ${r.stderr.toString()}`);
  return r.stdout.toString('utf8');
};
const release = (r: Row): Release => ({ name: r[1].slice(0, 10), tables: Object.keys(r[2]).sort().map((f) => new Table(f, git(r[2][f]![0]))) });

const fd = openSync(out, 'w');
let prev: Release | undefined;
for (let i = Math.max(1, Number(lo)); i < Math.min(Number(hi), plan.length); i++) {
  const row = plan[i]!;
  prev ??= release(plan[i - 1]!);
  const now = release(row);
  const head = { i, sha: row[0].slice(0, 10), date: now.name, prev: prev.name };
  const t = performance.now();
  try {
    const note = check(prev, now);
    const ms = Math.round(performance.now() - t);
    writeSync(fd, `${JSON.stringify({ ...head, ms, mb: Math.round(process.memoryUsage().rss / 1e6), changes: note.changes, files: note.files, events: events(note.findings).map((e) => ({ verdict: e.verdict, kind: e.kind, title: e.title, count: e.count, findings: e.findings.map((f) => note.findings.indexOf(f)) })), findings: note.findings.map((f) => ({ ...f, per: undefined, keys: f.verdict === 'routine' || f.keys.length > 20000 ? [] : f.keys, examples: f.examples.slice(0, 5) })) })}\n`);
  } catch (error) {
    writeSync(fd, `${JSON.stringify({ ...head, error: String(error) })}\n`);
  }
  prev = now;
}
closeSync(fd);
