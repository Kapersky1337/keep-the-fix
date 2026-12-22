/**
 * How small a mistake does the checker notice? Plant known damage in real, quiet releases and count what it reports.
 *
 * node plant.ts REPO BLOBS.json REPLAY_DIR PART PARTS OUT.jsonl
 */
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, writeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { Table, index } from '../tool/src/table.ts';
import { rank } from '../tool/src/rules.ts';
import { check, type Release } from '../tool/src/check.ts';

type Row = [sha: string, date: string, files: Record<string, [blob: string, size: string]>];
const [repo, blobs, replay, part, parts, out] = process.argv.slice(2) as [string, string, string, string, string, string];
const all = (JSON.parse(readFileSync(blobs, 'utf8')) as Row[]).filter((r) => r[2]['artworks.csv']);
const git = (blob: string): string => spawnSync('git', ['-C', repo, 'cat-file', 'blob', blob], { maxBuffer: 1 << 28 }).stdout.toString('utf8');
const release = (r: Row): Release => ({ name: r[1].slice(0, 10), tables: ['artists.csv', 'artworks.csv'].map((f) => new Table(f, git(r[2][f]![0]))) });

const quiet: number[] = [];
for (const f of readdirSync(replay)) for (const line of readFileSync(join(replay, f), 'utf8').trim().split('\n')) {
  const r = JSON.parse(line) as { i: number; findings: { verdict: string }[] };
  if (!r.findings.some((x) => x.verdict === 'hold' || x.verdict === 'ask')) quiet.push(r.i);
}
quiet.sort((a, b) => a - b);
const BASES = 16;
const bases = Array.from({ length: BASES }, (_, k) => quiet[Math.floor(((k + 0.5) * quiet.length) / BASES)]!);
const SIZES = [1, 5, 10, 31, 100, 1000];

/** The same records every time, chosen by a hash and not by position. */
const choose = (table: Table, m: number, fits: (cells: string[]) => boolean, salt: string): number[] => {
  const pool: [number, number][] = [];
  for (let i = 0; i < table.length; i++) { const c = table.cells(i); if (c[0]!.trim() && fits(c)) pool.push([rank(salt + c[0]!), i]); }
  return pool.sort((a, b) => a[0] - b[0]).slice(0, m).map((x) => x[1]);
};
const patch = (table: Table, rows: ReadonlyMap<number, readonly string[]>, drop: ReadonlySet<number> = new Set()): Table => {
  const lines = [table.raw(-1)];
  for (let i = 0; i < table.length; i++) if (!drop.has(i)) { const c = rows.get(i); lines.push(c ? table.line(c) : table.raw(i)); }
  return new Table(table.name, lines.join('\n') + '\n');
};

interface Planted { readonly release: Release; readonly keys: readonly string[] }
type Fault = (r: Release, m: number, salt: string) => Planted;
/** Change one column of m artworks. */
const edit = (column: string, fits: (v: string) => boolean, change: (v: string, i: number, table: Table, rows: readonly number[]) => string): Fault => (r, m, salt) => {
  const works = r.tables[1]!;
  const c = works.header.indexOf(column);
  const rows = choose(works, m, (x) => fits(x[c] ?? ''), salt);
  const next = new Map(rows.map((i) => { const cells = works.cells(i); cells[c] = change(cells[c]!, i, works, rows); return [i, cells] as const; }));
  return { release: { name: r.name, tables: [r.tables[0]!, patch(works, next)] }, keys: rows.map((i) => works.cell(i, 0)) };
};
const FAULTS: Record<string, Fault> = {
  'Last character cut off': edit('credit_line', (v) => v.length > 12, (v) => v.slice(0, -1)),
  'Text cut to its first word': edit('medium', (v) => v.trim().includes(' '), (v) => v.trim().split(' ')[0]!),
  'Accents turned to rubbish': edit('dimensions', (v) => /[×]/.test(v), (v) => Buffer.from(v, 'utf8').toString('latin1')),
  'One digit wrong': edit('display_date', (v) => /\d{4}/.test(v), (v, i) => v.replace(/\d(?=\D*$)/, (d) => String((Number(d) + 1 + (i % 8)) % 10))),
  'Values moved to the wrong record': (r, m, salt) => {
    const works = r.tables[1]!;
    const c = works.header.indexOf('title');
    const rows = choose(works, Math.max(2, m), (x) => !!x[c]!.trim(), salt);
    const titles = rows.map((i) => works.cell(i, c));
    const next = new Map(rows.map((i, k) => { const cells = works.cells(i); cells[c] = titles[(k + 1) % titles.length]!; return [i, cells] as const; }));
    return { release: { name: r.name, tables: [r.tables[0]!, patch(works, next)] }, keys: rows.map((i) => works.cell(i, 0)) };
  },
  'Names in a new order': edit('artists', (v) => v.split(', ').length > 1 && v.split(', ')[0] !== v.split(', ')[1], (v) => { const p = v.split(', '); return [p[1]!, p[0]!, ...p.slice(2)].join(', '); }),
  'Cells emptied': edit('dimensions', (v) => !!v.trim(), () => ''),
  'Records left out': (r, m, salt) => {
    const works = r.tables[1]!;
    const rows = choose(works, m, () => true, salt);
    return { release: { name: r.name, tables: [r.tables[0]!, patch(works, new Map(), new Set(rows))] }, keys: rows.map((i) => works.cell(i, 0)) };
  },
  'Artists left out of the linked file': (r, m, salt) => {
    const [artists, works] = r.tables as [Table, Table];
    const c = works.header.indexOf('artist_ids');
    const linked = new Set<string>();
    for (let i = 0; i < works.length; i++) for (const id of works.cell(i, c).split(',')) linked.add(id.trim());
    const rows = choose(artists, m, (x) => linked.has(x[0]!), salt);
    return { release: { name: r.name, tables: [patch(artists, new Map(), new Set(rows)), works] }, keys: rows.map((i) => artists.cell(i, 0)) };
  },
};

mkdirSync(dirname(out), { recursive: true });
const fd = openSync(out, 'w');
let job = 0;
bases.forEach((b) => {
  let before: Release | undefined;
  let after: Release | undefined;
  for (const [fault, plant] of Object.entries(FAULTS)) for (const m of SIZES) {
    if (job++ % Number(parts) !== Number(part)) continue;
    before ??= release(all[b - 1]!);
    after ??= release(all[b]!);
    const { release: damaged, keys } = plant(after, m, `${b} ${fault} `);
    // Only records that existed before can show a change.
    const known = [0, 1].map((k) => index(before!.tables[k]!, [0]).at);
    const side = fault.startsWith('Artists') ? 0 : 1;
    // Moving “Untitled” onto “Untitled” is not a fault, so only records whose text really changed count.
    const now = index(damaged.tables[side]!, [0]).at;
    const was = index(after.tables[side]!, [0]).at;
    const planted = new Set(keys.filter((k) => known[side]!.has(k) && (!now.has(k) || damaged.tables[side]!.cells(now.get(k)!).join('\u0001') !== after!.tables[side]!.cells(was.get(k)!).join('\u0001'))));
    const file = fault.startsWith('Artists') ? 'artists.csv' : 'artworks.csv';
    const note = check(before, damaged);
    const loud = note.findings.filter((f) => (f.verdict === 'hold' || f.verdict === 'ask') && f.file === file);
    const seen = new Set(loud.flatMap((f) => f.keys.filter((k) => planted.has(k))));
    const listed = new Set(note.findings.filter((f) => f.file === file).flatMap((f) => f.keys.filter((k) => planted.has(k))));
    const top = loud.filter((f) => f.keys.some((k) => planted.has(k)))[0];
    writeSync(fd, `${JSON.stringify({ base: b, date: after.name, fault, size: m, planted: planted.size, caught: seen.size, listed: listed.size, verdict: top?.verdict ?? 'routine', kind: top?.kind ?? '', title: top?.title ?? '' })}\n`);
  }
});
closeSync(fd);
