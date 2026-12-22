/**
 * Walk through the releases of a dataset in order, the way its publisher would have, and write one note per release.
 *
 * node history.ts git:REPO|7z:ARCHIVES PLAN.json FROM TO OUT.jsonl [FILE,FILE]
 *
 * PLAN.json for git: [[commit, date, {file: [blob, size]}], ...]. For archives: [{day, files: {name: [archive, member]}}, ...].
 * Each note may use the tallies of the twelve releases before it, so a part that starts later first reads those twelve again.
 */
import { readFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { Table } from '../tool/src/table.ts';
import { check, type Release, type Tally } from '../tool/src/check.ts';
import { events } from '../tool/src/events.ts';

const [source, planFile, lo, hi, out, only] = process.argv.slice(2) as [string, string, string, string, string, string | undefined];
const kind = source.slice(0, source.indexOf(':'));
const place = source.slice(source.indexOf(':') + 1);
const run = (command: string, args: string[]): string => {
  const r = spawnSync(command, args, { maxBuffer: 2 ** 31 - 1 });
  if (r.status !== 0) throw new Error(`${command} ${args.join(' ')}: ${r.stderr.toString()}`);
  return r.stdout.toString('utf8');
};

interface Step { readonly name: string; readonly date: string; readonly sha: string; readonly files: readonly (readonly [string, () => string])[] }
const wanted = only?.split(',');
const plan: Step[] = kind === 'git'
  ? (JSON.parse(readFileSync(planFile, 'utf8')) as [string, string, Record<string, [string, unknown]>][])
      .filter((r) => !wanted || wanted.every((f) => r[2][f]) || r[2][wanted[wanted.length - 1]!])
      .map(([sha, date, files]) => ({ name: date.slice(0, 10), date, sha: sha.slice(0, 10), files: Object.keys(files).filter((f) => !wanted || wanted.includes(f)).sort().map((f) => [f, () => run('git', ['-C', place, 'cat-file', 'blob', files[f]![0]])] as const) }))
  : (JSON.parse(readFileSync(planFile, 'utf8')) as { day: string; files: Record<string, [string, string]> }[])
      .map(({ day, files }) => ({ name: day, date: day, sha: '', files: Object.entries(files).map(([f, [archive, member]]) => [`${f}.csv`, () => run('tar', ['-xOf', join(place, archive), member])] as const) }));
const release = (s: Step): Release => ({ name: s.name, tables: s.files.map(([f, read]) => new Table(f, read())) });

const fd = openSync(out, 'w');
const first = Math.max(1, Number(lo));
const past: Tally[] = [];
let prev: Release | undefined;
for (let i = Math.max(1, first - 12); i < Math.min(Number(hi), plan.length); i++) {
  const step = plan[i]!;
  prev ??= release(plan[i - 1]!);
  const now = release(step);
  const head = { i, sha: step.sha, date: step.date, prev: prev.name };
  const t = performance.now();
  try {
    const note = check(prev, now, { past });
    const ms = Math.round(performance.now() - t);
    past.push(note.tally);
    if (i >= first) {
      const list = events(note.findings).map((e) => ({ verdict: e.verdict, kind: e.kind, title: e.title, count: e.count, findings: e.findings.map((f) => note.findings.indexOf(f)) }));
      writeSync(fd, `${JSON.stringify({ ...head, ms, mb: Math.round(process.memoryUsage().rss / 1e6), changes: note.changes, files: note.files, events: list, findings: note.findings.map((f) => ({ ...f, per: undefined, keys: f.verdict === 'routine' || f.keys.length > 20000 ? [] : f.keys, examples: f.examples.slice(0, 5) })) })}\n`);
    }
  } catch (error) {
    if (i >= first) writeSync(fd, `${JSON.stringify({ ...head, error: String(error) })}\n`);
  }
  prev = now;
}
closeSync(fd);
