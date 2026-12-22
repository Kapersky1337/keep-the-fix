/**
 * The run on India's Local Government Directory. node run-sealed.ts PLAN.json ARCHIVES FROM TO OUT.jsonl
 *
 * Written down again afterwards: the runner of the first test was changed before a copy was kept. It gives the same notes.
 */
import { readFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { Table } from './table.ts';
import { check, type Release } from './check.ts';

interface Day { readonly day: string; readonly files: Record<string, [archive: string, member: string]> }
const [planFile, archives, lo, hi, out] = process.argv.slice(2) as [string, string, string, string, string];
const plan = JSON.parse(readFileSync(planFile, 'utf8')) as Day[];
const release = (d: Day): Release => ({
  name: d.day,
  tables: Object.entries(d.files).map(([name, [archive, member]]) => {
    const r = spawnSync('tar', ['-xOf', join(archives, archive), member], { maxBuffer: 1 << 30 });
    if (r.status !== 0) throw new Error(`${archive} ${member}: ${r.stderr.toString()}`);
    return new Table(`${name}.csv`, r.stdout.toString('utf8'));
  }),
});
const fd = openSync(out, 'w');
let prev: Release | undefined;
for (let i = Math.max(1, Number(lo)); i < Math.min(Number(hi), plan.length); i++) {
  prev ??= release(plan[i - 1]!);
  const now = release(plan[i]!);
  const t = performance.now();
  const note = check(prev, now);
  const ms = Math.round(performance.now() - t);
  writeSync(fd, `${JSON.stringify({ i, date: now.name, prev: prev.name, ms, mb: Math.round(process.memoryUsage().rss / 1e6), changes: note.changes, files: note.files, findings: note.findings.map((f) => ({ ...f, per: undefined, keys: f.verdict === 'routine' || f.keys.length > 20000 ? [] : f.keys, examples: f.examples.slice(0, 5) })) })}\n`);
  prev = now;
}
closeSync(fd);
