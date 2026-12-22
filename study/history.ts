/**
 * Walk through the releases of a dataset in order, the way its publisher would have, and write one note per release.
 *
 * node history.ts git:REPO|7z:ARCHIVES|dir:FOLDER PLAN.json FROM TO OUT.jsonl [FILE,FILE]
 *
 * Each note may use the tallies of the twelve releases before it, so a part that starts later first reads those twelve again.
 */
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import { check, type Release, type Tally } from '../tool/src/check.ts';
import { events } from '../tool/src/events.ts';
import { release, steps } from './source.ts';

const [source, planFile, lo, hi, out, only] = process.argv.slice(2) as [string, string, string, string, string, string | undefined];
const plan = steps(source, planFile, only?.split(','));
mkdirSync(dirname(out), { recursive: true });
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
      writeSync(fd, `${JSON.stringify({ ...head, ms, mb: Math.round(process.memoryUsage().rss / 1e6), changes: note.changes, files: note.files, events: list, findings: note.findings.map((f) => ({ ...f, per: undefined, keys: f.verdict === 'routine' || f.keys.length > 20000 ? [] : f.keys, examples: f.examples.slice(0, 5) })), tally: note.tally })}\n`);
    }
  } catch (error) {
    if (i >= first) writeSync(fd, `${JSON.stringify({ ...head, error: String(error) })}\n`);
  }
  prev = now;
}
closeSync(fd);
