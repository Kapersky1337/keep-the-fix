/**
 * What does the checker miss on data it has never seen? Plant known damage in releases spread evenly over a dataset's history.
 *
 * node plant_blind.ts SOURCE PLAN.json RUN_DIR SET PART PARTS OUT.jsonl
 *
 * RUN_DIR holds the notes history.ts wrote for the same plan. Each damaged release is checked with the tallies of the twelve
 * releases before it, as the undamaged one was. SET says which columns to damage. It was written down before the data was opened.
 *
 * The sealed runs used engine-4/run-plant_blind.ts. That version counts a damaged record as caught when any question names the
 * record, even one about another column. This one also counts, as "exact", only the lines about the damaged column.
 */
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Table, index, keyAt } from '../tool/src/table.ts';
import { rank } from '../tool/src/rules.ts';
import { check, type Finding, type Release, type Tally } from '../tool/src/check.ts';
import { release, steps } from './source.ts';

interface Set_ {
  readonly file: string; readonly key: string;
  readonly cut: string; readonly word: string; readonly accent?: string; readonly digit: string; readonly moved: string;
  readonly order: readonly [column: string, mark: string]; readonly emptied: string;
  readonly linked?: { readonly file: string; readonly key: string; readonly from: string };
}
const SETS: Record<string, Set_> = {
  moma: { file: 'Artworks.csv', key: 'ObjectID', cut: 'CreditLine', word: 'Medium', accent: 'Title', digit: 'Date', moved: 'Title', order: ['Artist', ', '], emptied: 'Dimensions', linked: { file: 'Artists.csv', key: 'ConstituentID', from: 'ConstituentID' } },
  genes: { file: 'hgnc_complete_set.txt', key: 'hgnc_id', cut: 'ensembl_gene_id', word: 'name', digit: 'entrez_id', moved: 'name', order: ['alias_symbol', '|'], emptied: 'refseq_accession' },
  // Known data, used only to try this script out.
  airports: { file: 'airports.csv', key: 'ident', cut: 'home_link', word: 'name', accent: 'name', digit: 'elevation_ft', moved: 'name', order: ['keywords', ', '], emptied: 'municipality' },
};
const BASES = 8;
const SIZES = [1, 5, 10, 31, 100, 1000];

const [source, planFile, runDir, name, part, parts, out] = process.argv.slice(2) as [string, string, string, string, string, string, string];
const set = SETS[name]!;
const plan = steps(source, planFile);
interface Line { readonly i: number; readonly findings: readonly Finding[]; readonly tally: Tally }
const notes = new Map(readdirSync(runDir).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readFileSync(join(runDir, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Line)).map((r) => [r.i, r]));
const last = plan.length - 1;
/** Evenly spread over the comparisons, whatever their notes said. */
const bases = Array.from({ length: BASES }, (_, k) => 1 + Math.floor(((k + 0.5) * last) / BASES));

/** The same records every time, chosen by a hash and not by position. */
const choose = (t: Table, key: number, m: number, fits: (cells: string[]) => boolean, salt: string): number[] => {
  const pool: [number, number][] = [];
  for (let i = 0; i < t.length; i++) { const c = t.cells(i); if (c[key]?.trim() && fits(c)) pool.push([rank(salt + c[key]!), i]); }
  return pool.sort((a, b) => a[0] - b[0]).slice(0, m).map((x) => x[1]);
};
const patch = (t: Table, rows: ReadonlyMap<number, readonly string[]>, drop: ReadonlySet<number> = new Set()): Table => {
  const lines = [t.raw(-1)];
  for (let i = 0; i < t.length; i++) if (!drop.has(i)) { const c = rows.get(i); lines.push(c ? t.line(c) : t.raw(i)); }
  return new Table(t.name, `${lines.join('\n')}\n`);
};
const swap = (r: Release, t: Table): Release => ({ name: r.name, tables: r.tables.map((x) => (x.name === t.name ? t : x)) });
const of = (r: Release, file: string): Table => r.tables.find((t) => t.name === file)!;

interface Planted { readonly release: Release; readonly file: string; readonly column: string; /** Damaged records, by their place in the sound file. */ readonly rows: readonly number[] }
type Fault = (r: Release, m: number, salt: string) => Planted;
const edit = (column: string, fits: (v: string) => boolean, change: (v: string, i: number) => string): Fault => (r, m, salt) => {
  const t = of(r, set.file);
  const [k, c] = [t.header.indexOf(set.key), t.header.indexOf(column)];
  const rows = c < 0 ? [] : choose(t, k, m, (x) => fits(x[c] ?? ''), salt);
  const next = new Map(rows.map((i) => { const cells = t.cells(i); cells[c] = change(cells[c]!, i); return [i, cells] as const; }));
  return { release: swap(r, patch(t, next)), file: t.name, column, rows };
};
const [ordered, mark] = set.order;
const FAULTS: Record<string, Fault> = {
  'Last character cut off': edit(set.cut, (v) => v.trim().length > 12, (v) => v.trimEnd().slice(0, -1)),
  'Text cut to its first word': edit(set.word, (v) => v.trim().includes(' '), (v) => v.trim().split(' ')[0]!),
  ...(set.accent ? { 'Accents turned to rubbish': edit(set.accent, (v) => /[À-ÖØ-öø-ÿ]/.test(v), (v) => Buffer.from(v, 'utf8').toString('latin1')) } : {}),
  'One digit wrong': edit(set.digit, (v) => /\d{3}/.test(v), (v, i) => v.replace(/\d(?=\D*$)/, (d) => String((Number(d) + 1 + (i % 8)) % 10))),
  'Values moved to the wrong record': (r, m, salt) => {
    const t = of(r, set.file);
    const [k, c] = [t.header.indexOf(set.key), t.header.indexOf(set.moved)];
    const rows = choose(t, k, Math.max(2, m), (x) => !!x[c]?.trim(), salt);
    const values = rows.map((i) => t.cell(i, c));
    const next = new Map(rows.map((i, q) => { const cells = t.cells(i); cells[c] = values[(q + 1) % values.length]!; return [i, cells] as const; }));
    return { release: swap(r, patch(t, next)), file: t.name, column: set.moved, rows };
  },
  'Entries of a list in a new order': edit(ordered, (v) => { const p = v.split(mark); return p.length > 1 && p[0] !== p[1]; }, (v) => { const p = v.split(mark); return [p[1]!, p[0]!, ...p.slice(2)].join(mark); }),
  'Cells emptied': edit(set.emptied, (v) => !!v.trim(), () => ''),
  'Records left out': (r, m, salt) => {
    const t = of(r, set.file);
    const k = t.header.indexOf(set.key);
    const rows = choose(t, k, m, () => true, salt);
    return { release: swap(r, patch(t, new Map(), new Set(rows))), file: t.name, column: '', rows };
  },
  ...(set.linked ? {
    'Records left out of the linked file': ((r, m, salt) => {
      const { file, key, from } = set.linked!;
      const [t, w] = [of(r, file), of(r, set.file)];
      const [k, c] = [t.header.indexOf(key), w.header.indexOf(from)];
      const used = new Set<string>();
      if (c >= 0) for (let i = 0; i < w.length; i++) for (const id of w.cell(i, c).split(/[,|]/)) used.add(id.trim());
      const rows = choose(t, k, m, (x) => used.has(x[k]!.trim()), salt);
      return { release: swap(r, patch(t, new Map(), new Set(rows))), file, column: '', rows };
    }) as Fault,
  } : {}),
};

mkdirSync(dirname(out), { recursive: true });
const fd = openSync(out, 'w');
let job = 0;
for (const b of bases) {
  let before: Release | undefined;
  let after: Release | undefined;
  const past = Array.from({ length: 12 }, (_, k) => notes.get(b - 12 + k)?.tally).filter((t): t is Tally => !!t);
  const loud = (f: Finding): boolean => f.verdict === 'hold' || f.verdict === 'ask';
  for (const [fault, plant] of Object.entries(FAULTS)) for (const m of SIZES) {
    if (job++ % Number(parts) !== Number(part)) continue;
    before ??= release(plan[b - 1]!);
    after ??= release(plan[b]!);
    const { release: damaged, file, column, rows } = plant(after, m, `${b} ${fault} `);
    const head = { base: b, date: after.name, fault, size: m, column };
    if (rows.length < m) { writeSync(fd, `${JSON.stringify({ ...head, skipped: `only ${rows.length} values fit` })}\n`); continue; }
    const id = file === set.file ? set.key : set.linked!.key;
    const at = (r: Release): { t: Table; k: number; ids: ReadonlyMap<string, number> } => { const t = of(r, file); const k = t.header.indexOf(id); return { t, k, ids: index(t, [k]).at }; };
    const [was, sound, now] = [at(before), at(after), at(damaged)];
    const text = (x: { t: Table; ids: ReadonlyMap<string, number> }, key: string): string | undefined => { const i = x.ids.get(key); return i === undefined ? undefined : x.t.cells(i).join('\u0001'); };
    // Only records that existed before can show a change, and “Untitled” moved onto “Untitled” is not a fault.
    const hit = rows.filter((i) => { const key = sound.t.cell(i, sound.k).trim(); return was.ids.has(key) && text(now, key) !== text(sound, key); });
    const note = check(before, damaged, { past });
    // The checker names records by the columns it found, which need not be the ones I would have picked.
    const by = note.files.find((f) => f.name === file)!.key.map((c) => sound.t.header.indexOf(c));
    const planted = new Set(hit.map((i) => keyAt(sound.t, i, by)));
    const mine = note.findings.filter((f) => f.file === file);
    const top = mine.filter((f) => loud(f) && f.keys.some((k) => planted.has(k)))[0];
    const seen = new Set(mine.filter(loud).flatMap((f) => f.keys.filter((k) => planted.has(k))));
    const exact = new Set(mine.filter((f) => loud(f) && (column ? f.columns.includes(column) : f.kind === 'rows-gone' || f.kind === 'file-empty')).flatMap((f) => f.keys.filter((k) => planted.has(k))));
    const listed = new Set(mine.flatMap((f) => f.keys.filter((k) => planted.has(k))));
    // The sound release may already have asked the same thing about this column. Then the damage was only noticed if it doubled that number or made it a Hold.
    const already = !!top && (notes.get(b)?.findings ?? []).some((f) => loud(f) && f.file === file && f.kind === top.kind && (column ? f.columns.includes(column) : !f.columns.length)
      && !(f.verdict === 'ask' && top.verdict === 'hold') && 2 * f.count > top.count);
    writeSync(fd, `${JSON.stringify({ ...head, planted: planted.size, caught: seen.size, exact: exact.size, listed: listed.size, already, verdict: top?.verdict ?? 'routine', kind: top?.kind ?? '', title: top?.title ?? '' })}\n`);
  }
}
closeSync(fd);
