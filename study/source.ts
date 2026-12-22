/**
 * Where the releases of a dataset are kept.
 *
 * git:REPO       [[commit, date, {file: [blob, size]}], ...]
 * 7z:ARCHIVES    [{day, files: {name: [archive, member]}}, ...]
 * dir:FOLDER     [{day, files: {name: path}}, ...], where a file may be compressed with gzip
 */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Table } from '../tool/src/table.ts';
import type { Release } from '../tool/src/check.ts';

export interface Step { readonly name: string; readonly date: string; readonly sha: string; readonly files: readonly (readonly [string, () => string])[] }

const run = (command: string, args: string[]): string => {
  const r = spawnSync(command, args, { maxBuffer: 2 ** 31 - 1 });
  if (r.status !== 0) throw new Error(`${command} ${args.join(' ')}: ${r.stderr.toString()}`);
  return r.stdout.toString('utf8');
};

export function steps(source: string, planFile: string, wanted?: readonly string[]): Step[] {
  const kind = source.slice(0, source.indexOf(':'));
  const place = source.slice(source.indexOf(':') + 1);
  const plan: unknown = JSON.parse(readFileSync(planFile, 'utf8'));
  if (kind === 'git') {
    return (plan as [string, string, Record<string, [string, unknown]>][])
      .filter((r) => !wanted || wanted.every((f) => r[2][f]) || r[2][wanted[wanted.length - 1]!])
      .map(([sha, date, files]) => ({ name: date.slice(0, 10), date, sha: sha.slice(0, 10), files: Object.keys(files).filter((f) => !wanted || wanted.includes(f)).sort().map((f) => [f, () => run('git', ['-C', place, 'cat-file', 'blob', files[f]![0]])] as const) }));
  }
  if (kind === 'dir') {
    const read = (path: string): string => { const raw = readFileSync(join(place, path)); return (path.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8'); };
    return (plan as { day: string; files: Record<string, string> }[]).map(({ day, files }) => ({ name: day, date: day, sha: '', files: Object.entries(files).map(([f, path]) => [f, () => read(path)] as const) }));
  }
  return (plan as { day: string; files: Record<string, [string, string]> }[])
    .map(({ day, files }) => ({ name: day, date: day, sha: '', files: Object.entries(files).map(([f, [archive, member]]) => [`${f}.csv`, () => run('tar', ['-xOf', join(place, archive), member])] as const) }));
}

export const release = (s: Step): Release => ({ name: s.name, tables: s.files.map(([f, read]) => new Table(f, read())) });
