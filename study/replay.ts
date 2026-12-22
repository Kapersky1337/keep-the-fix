/** Replay consecutive releases from a git history. node replay.ts REPO BLOBS.json FROM TO OUT.jsonl */
import { closeSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Table } from '../tool/src/table.ts';
import { check, type Release } from '../tool/src/check.ts';
import { events } from '../tool/src/events.ts';

type Row = [sha: string, date: string, files: Record<string, [blob: string, size: string]>];
const [repo, blobs, lo, hi, out] = process.argv.slice(2) as [string, string, string, string, string];
const all = (JSON.parse(readFileSync(blobs, 'utf8')) as Row[]).filter((r) => r[2]['artworks.csv']);
const git = (blob: string): string => {
  const r = spawnSync('git', ['-C', repo, 'cat-file', 'blob', blob], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`git ${blob}`);
  return r.stdout.toString('utf8');
};
const release = (r: Row): Release => ({ name: r[1].slice(0, 10), tables: ['artists.csv', 'artworks.csv'].map((f) => new Table(f, git(r[2][f]![0]))) });
mkdirSync(dirname(out), { recursive: true });
const fd = openSync(out, 'w');
let prev: Release | undefined;
for (let i = Number(lo); i < Math.min(Number(hi), all.length); i++) {
  if (!i) continue;
  const row = all[i]!;
  prev ??= release(all[i - 1]!);
  const now = release(row);
  const t = performance.now();
  const note = check(prev, now);
  const ms = Math.round(performance.now() - t);
  writeSync(fd, `${JSON.stringify({ i, sha: row[0].slice(0, 10), date: row[1], prev: all[i - 1]![1].slice(0, 10), ms, changes: note.changes, files: note.files, events: events(note.findings).map((e) => ({ verdict: e.verdict, kind: e.kind, title: e.title, count: e.count, findings: e.findings.map((f) => note.findings.indexOf(f)) })), findings: note.findings.map((f) => ({ ...f, per: undefined, keys: f.verdict === 'routine' || f.keys.length > 12000 ? [] : f.keys, examples: f.examples.slice(0, 3) })) })}\n`);
  prev = now;
}
closeSync(fd);
