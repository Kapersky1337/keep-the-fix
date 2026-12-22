/**
 * Compare the release you published last with the one you are about to publish.
 *
 * keep  Nothing was lost. One rule explains the change and it held on values it had not seen.
 * hold  Something was lost: records, links, cells, or the difference between two values.
 * ask   No rule explains it, or a rule was applied to some records and not to others.
 *       Someone who knows the records has to decide.
 * open  Reported before and still not repaired.
 *
 * The checker reads both releases and writes neither.
 */
import { Table, keyAt, pickKey, renames } from './table.ts';
import { MOST_TIES, SAMPLE, apply, counterexample, peel, say, show, type Counted, type Explained } from './rules.ts';
import { has, labels, places, side, size, type Side } from './profile.ts';
import { links } from './links.ts';
import { n, plural, some } from './words.ts';

export type Verdict = 'hold' | 'ask' | 'keep' | 'open' | 'routine';
export type Kind =
  | 'file-empty' | 'file-gone' | 'file-new' | 'columns-gone' | 'columns-new' | 'column-renamed'
  | 'rows-gone' | 'rows-new' | 'keys-blank' | 'keys-repeated' | 'links-broken' | 'links-still-broken' | 'links-repaired'
  | 'lists-broken' | 'lists-fixed' | 'order' | 'rule' | 'spacing' | 'emptied' | 'filled' | 'first-seen' | 'stamp' | 'edits';

export interface Example { readonly key: string; readonly before: string; readonly after: string }
export interface Finding {
  readonly verdict: Verdict;
  readonly kind: Kind;
  readonly file: string;
  readonly columns: readonly string[];
  /** Records or cells affected. */
  readonly count: number;
  readonly title: string;
  readonly detail: string;
  readonly examples: readonly Example[];
  readonly keys: readonly string[];
  readonly tested?: { readonly learned: number; readonly unseen: number; readonly ties: number; readonly merges: number; readonly unreached: number };
}
export interface Release { readonly name: string; readonly tables: readonly Table[] }
export interface Options { readonly keys?: Readonly<Record<string, readonly string[]>> }
export interface FileSummary {
  readonly name: string;
  readonly before: number;
  readonly after: number;
  /** Columns that identify a record. Empty when only its full text does. */
  readonly key: readonly string[];
  /** Columns that kept their values under a new name: [old, new]. */
  readonly renamed: readonly (readonly [string, string])[];
  readonly matched: number;
  readonly cells: number;
  readonly added: number;
  readonly gone: number;
}
export interface Note {
  readonly before: string;
  readonly after: string;
  readonly findings: readonly Finding[];
  readonly files: readonly FileSummary[];
  /** Changed cells plus records added and removed: what a plain comparison would list. */
  readonly changes: number;
}
export interface Pairing {
  readonly name: string;
  readonly key: readonly string[];
  /** Columns recognised under a new name before the records were matched: [old, new]. Side a is read under the new names. */
  readonly renamed: readonly (readonly [string, string])[];
  readonly a: Side;
  readonly b: Side;
}
type Draft = Omit<Finding, 'examples' | 'keys' | 'detail' | 'columns'> & Partial<Pick<Finding, 'examples' | 'keys' | 'detail' | 'columns'>>;
export type Add = (f: Draft) => void;

/** Losing more than one record in a hundred is a hold, whatever the reason turns out to be. */
const ROWS_LOST = 0.01;
const CELLS_EMPTIED = 20;
/** Fewer than five of anything is an everyday edit. */
const REPEATS = 5;
/** Up to one edit per thousand records, and never fewer than thirty, is a normal day's work. */
const routine = (rows: number): number => Math.max(30, Math.ceil(rows / 1000));
/** A convention is applied everywhere it fits. A rule that skips more than one cell in twenty was applied by choice. */
const SKIPPED = 0.05;
const LIST_ROWS = 100;
const LIST_SHARE = 0.95;

const loosely = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const leader = (s: string): string => s.split(/[|;,]/, 1)[0]!.trim();
const isMark = (u: number): boolean => /[\p{P}\p{S}\p{Z}\p{C}]/u.test(String.fromCharCode(u)) && !(u >= 0xd800 && u <= 0xdfff);
/** Characters that are rarely meant: tags, invisible spaces, control codes and the mark left by lost letters. */
const SUSPECT = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u00a0\u00ad\u200b-\u200f\u2028-\u202f\u2060\ufeff\ufffd]/;
const SPECIAL = /[\u00a0\u2000-\u200f\u2028-\u202f\u2060\u3000\ufeff]/;
/** The words are the same and no unusual space has crept in. */
const onlySpacing = (x: string, y: string): boolean => x.replace(/\s+/g, '') === y.replace(/\s+/g, '') && (!SPECIAL.test(y) || SPECIAL.test(x));

export function check(before: Release, after: Release, options: Options = {}): Note {
  const findings: Finding[] = [];
  const add: Add = (f) => { findings.push({ detail: '', columns: [], examples: [], keys: [], ...f }); };
  const pairs: Pairing[] = [];
  for (const old of before.tables) {
    const b = after.tables.find((t) => t.name === old.name);
    if (!b) {
      add({ verdict: 'hold', kind: 'file-gone', file: old.name, count: old.length, title: `${old.name} is missing from this release` });
      continue;
    }
    const renamed = renames(old, b);
    const a = renamed.length ? old.as(old.header.map((x) => renamed.find(([from]) => from === x)?.[1] ?? x)) : old;
    if (!a.length && !b.length) continue;
    if (!b.length) add({ verdict: 'hold', kind: 'file-empty', file: a.name, count: a.length, title: `${a.name} is empty`, detail: `The last release had ${plural(a.length, 'record')}. This file has none.` });
    const key = options.keys?.[a.name] ?? pickKey(a, b);
    pairs.push({ name: a.name, key, renamed, a: side(a, key), b: side(b, key) });
  }
  for (const b of after.tables) {
    if (!before.tables.some((t) => t.name === b.name)) add({ verdict: 'ask', kind: 'file-new', file: b.name, count: b.length, title: `${b.name} is new in this release` });
  }
  const files = pairs.map((p) => compare(p, add));
  links(pairs, add);
  const order: Record<Verdict, number> = { hold: 0, ask: 1, keep: 2, open: 3, routine: 4 };
  findings.sort((x, y) => order[x.verdict] - order[y.verdict] || y.count - x.count);
  return { before: before.name, after: after.name, findings, files, changes: files.reduce((t, f) => t + f.cells + f.added + f.gone, 0) };
}

interface Matched { readonly key: string; readonly i: number; readonly j: number }
interface Pending { readonly ca: number; readonly cb: number; readonly found: Explained; readonly broken: boolean; left: number }

function compare(p: Pairing, add: Add): FileSummary {
  const { a, b, name: file } = p;
  const { gone, fresh } = records(p, add);
  const matched: Matched[] = [];
  for (const [key, j] of b.index.at) { const i = a.index.at.get(key); if (i !== undefined) matched.push({ key, i, j }); }
  const { shared, renamed } = columns(p, matched, add);
  const { edits, cells } = changes(p, matched, shared);
  const limit = routine(a.table.length);
  const aligned = lists(p, matched, shared, edits, add);
  const loose: { column: string; list: readonly Example[] }[] = [];
  const orders: { column: string; list: readonly Example[] }[] = [];
  const pending: Pending[] = [];

  for (const [cb, ca] of shared) {
    const column = b.table.header[cb]!;
    let list: readonly Example[] = edits[cb]!;
    if (!list.length) {
      // New records can still bring characters this column has never held.
      firstSeen(p, ca, cb, [], new Set(), new Set(), add);
      continue;
    }
    const was = a.profile.stamp[ca];
    const is = b.profile.stamp[cb];
    if (was !== undefined && is !== undefined && was !== is && /\d/.test(was) && /\d/.test(is)) {
      // An export date or a version number, written into every record.
      const stamped = list.filter((e) => e.before === was && e.after === is);
      add({ verdict: 'routine', kind: 'stamp', file, columns: [column], count: stamped.length, keys: stamped.map((e) => e.key), title: `Every record now says ${show(is)} instead of ${show(was)}` });
      list = list.filter((e) => e.before !== was || e.after !== is);
      if (!list.length) continue;
    }
    const state = aligned.get(cb);
    const small = (part: readonly Example[]): void => { if (part.length) loose.push({ column, list: part }); };

    const filled = list.filter((e) => blank(e.before) && !blank(e.after));
    if (filled.length >= REPEATS) add({ verdict: 'keep', kind: 'filled', file, columns: [column], count: filled.length, keys: filled.map((e) => e.key), title: `${plural(filled.length, 'blank cell')} filled in`, detail: 'Nothing already published was overwritten. Whether the new values are right is a separate question.', examples: some(filled) });
    else small(filled);

    const emptied = list.filter((e) => !blank(e.before) && blank(e.after));
    if (emptied.length >= REPEATS) add({ verdict: emptied.length >= CELLS_EMPTIED ? 'hold' : 'ask', kind: 'emptied', file, columns: [column], count: emptied.length, keys: emptied.map((e) => e.key), title: `${plural(emptied.length, 'cell')} lost ${emptied.length === 1 ? 'its' : 'their'} value`, examples: some(emptied) });
    else small(emptied);

    let rest = list.filter((e) => blank(e.before) === blank(e.after));
    // Blank places added to a list. The finding about lining up already covers the ones that now fit.
    if (state) {
      const padded = rest.filter((e) => filledPlaces(e.before) === filledPlaces(e.after));
      const extra = padded.filter((e) => !state.mended.has(e.key));
      if (extra.length > limit) add({ verdict: 'ask', kind: 'spacing', file, columns: [column], count: extra.length, keys: extra.map((e) => e.key), title: `${plural(extra.length, 'list')} gained or lost blank places`, detail: 'The entries and their order did not change.', examples: some(extra) });
      else small(extra);
      const out = new Set(padded);
      rest = rest.filter((e) => !out.has(e));
    }
    const swapped = rest.filter((e) => reordered(e.before, e.after));
    if (swapped.length >= REPEATS) {
      orders.push({ column, list: swapped });
      const out = new Set(swapped);
      rest = rest.filter((e) => !out.has(e));
    }
    if (!rest.length) continue;

    const { explained, left } = peel(group(rest));
    for (const found of explained) pending.push({ ca, cb, found, broken: state?.broken ?? false, left: 0 });

    // What the rules leave behind: unusual characters first, then spacing, then edits made by people.
    const ruled = new Set(explained.flatMap((x) => x.members.flatMap((m) => m.rows)));
    const settled = new Set(explained.flatMap((x) => x.members.flatMap((m) => [...new Set(m.after)].filter((u) => !m.before.includes(u) && isMark(u.charCodeAt(0))))));
    const odd = firstSeen(p, ca, cb, list, ruled, settled, add);
    const open = left.filter((g) => !odd.has(g.rows[0]!));
    const spaced = spread(open.filter((g) => onlySpacing(g.before, g.after)));
    if (spaced.length > limit) add({ verdict: 'keep', kind: 'spacing', file, columns: [column], count: spaced.length, keys: spaced.map((e) => e.key), title: 'Only the spacing changed', examples: some(spaced) });
    else small(spaced);
    const facts = open.filter((g) => !onlySpacing(g.before, g.after)).sort((x, y) => y.rows.length - x.rows.length);
    const people = spread(facts);
    if (people.length > limit) add({ verdict: 'ask', kind: 'edits', file, columns: [column], count: people.length, keys: people.map((e) => e.key), title: `${plural(people.length, 'edit')} that no rule explains`, detail: facts.length === 1 ? 'It is the same edit every time.' : `${plural(facts.length, 'different change')}.${facts[0]!.rows.length >= REPEATS ? ` The most common is repeated in ${n(facts[0]!.rows.length)} records.` : ''}`, examples: facts.slice(0, 5).map((g) => ({ key: g.rows[0]!, before: g.before, after: g.after })) });
    else small(people);
  }

  reach(p, matched, pending);
  for (const x of pending) rule(p, x, limit, add);
  reorder(file, orders, add);
  if (loose.length) {
    const by = new Map<string, number>();
    for (const x of loose) by.set(x.column, (by.get(x.column) ?? 0) + x.list.length);
    const all = loose.flatMap((x) => x.list);
    add({ verdict: 'routine', kind: 'edits', file, columns: [...by.keys()], count: all.length, keys: all.map((e) => e.key), title: plural(all.length, 'everyday edit'), detail: [...by].map(([c, k]) => `${c} ${n(k)}`).join(', '), examples: some(all, 8) });
  }
  return { name: file, key: p.key, renamed, before: a.table.length, after: b.table.length, matched: matched.length, cells, added: fresh.length, gone: gone.length };
}

/** Records that left, records that arrived, and records nothing can refer to. */
function records({ a, b, name: file, key: columns }: Pairing, add: Add): { gone: string[]; fresh: string[] } {
  const minus = (x: Side, y: Side): string[] => [...x.index.at.keys(), ...x.index.repeated.keys()].filter((k) => !has(y.index, k));
  const gone = minus(a, b);
  const fresh = minus(b, a);
  if (gone.length && b.table.length) {
    const few = some(gone);
    const name = labels(a, few);
    add({
      verdict: gone.length / size(a.index) > ROWS_LOST ? 'hold' : 'ask', kind: 'rows-gone', file, count: gone.length, keys: gone,
      title: `${plural(gone.length, 'record is', 'records are')} gone`,
      detail: `${n(size(a.index))} records in the last release, ${n(size(b.index))} in this one.${columns.length ? '' : ' No column identifies the records in this file, so an edited record counts as one gone and one new.'}`,
      examples: few.map((k) => ({ key: k, before: name(k), after: '' })),
    });
  }
  if (fresh.length) {
    const few = some(fresh);
    const name = labels(b, few);
    add({ verdict: 'keep', kind: 'rows-new', file, count: fresh.length, keys: fresh, title: plural(fresh.length, 'new record'), detail: 'Nothing already published was overwritten.', examples: few.map((k) => ({ key: k, before: '', after: name(k) })) });
  }
  if (a.table.length && columns.length) {
    const key = columns.join(' and ');
    const blank = b.index.blank - a.index.blank;
    if (blank > 0) add({ verdict: 'hold', kind: 'keys-blank', file, columns, count: blank, title: `${plural(blank, 'record has', 'records have')} no ${key}`, detail: `Without a value in “${key}” nothing can refer to these records.` });
    const twice = [...b.index.repeated.keys()].filter((k) => !a.index.repeated.has(k));
    if (twice.length) add({ verdict: 'hold', kind: 'keys-repeated', file, columns, count: twice.length, keys: twice, title: `${plural(twice.length, `value of “${key}” is`, `values of “${key}” are`)} used by more than one record`, detail: `For example ${some(twice, 3).join(', ')}.` });
  }
  return { gone, fresh };
}

/** Pair up columns by name, or by content when a column was only renamed: new column -> old column. */
function columns(p: Pairing, matched: readonly Matched[], add: Add): { shared: Map<number, number>; renamed: (readonly [string, string])[] } {
  const { a, b, name: file } = p;
  const old = a.table.header;
  const now = b.table.header;
  const shared = new Map<number, number>();
  const renamed: (readonly [string, string])[] = [...p.renamed];
  now.forEach((name, j) => { const i = old.indexOf(name); if (i >= 0 && !p.key.includes(name) && !(a.profile.counter[i] && b.profile.counter[j])) shared.set(j, i); });
  if (!now.length || !old.length) return { shared, renamed };
  let lost = old.filter((x) => !now.includes(x));
  let arrived = now.filter((x) => !old.includes(x));
  const probe = some(matched, 2000);
  for (const from of lost) {
    const to = arrived.find((name) => {
      let filled = 0;
      let same = 0;
      for (const m of probe) {
        const v = a.table.cell(m.i, old.indexOf(from));
        if (!v) continue;
        filled++;
        if (v === b.table.cell(m.j, now.indexOf(name))) same++;
      }
      return filled >= 50 && same / filled >= 0.95;
    });
    if (!to) continue;
    renamed.push([from, to]);
    arrived = arrived.filter((x) => x !== to);
    shared.set(now.indexOf(to), old.indexOf(from));
  }
  lost = lost.filter((x) => !renamed.some(([from]) => from === x));
  const quoted = (xs: readonly string[]): string => xs.map((x) => `“${x}”`).join(', ');
  if (renamed.length) add({ verdict: 'hold', kind: 'column-renamed', file, columns: renamed.map((x) => x[1]), count: renamed.length, title: `${plural(renamed.length, 'column has', 'columns have')} a new name`, detail: `${renamed.map(([x, y]) => `“${x}” is now “${y}”`).join(', ')}. The values are the same, but anything that reads the old name will stop working.` });
  if (lost.length) add({ verdict: 'hold', kind: 'columns-gone', file, columns: lost, count: lost.length, title: `${quoted(lost)} ${lost.length === 1 ? 'is' : 'are'} no longer in the file` });
  if (arrived.length) add({ verdict: 'keep', kind: 'columns-new', file, columns: arrived, count: arrived.length, title: `New ${arrived.length === 1 ? 'column' : 'columns'}: ${quoted(arrived)}`, detail: 'Existing columns are untouched.' });
  return { shared, renamed };
}

function changes({ a, b }: Pairing, matched: readonly Matched[], shared: ReadonlyMap<number, number>): { edits: Example[][]; cells: number } {
  const edits: Example[][] = b.table.header.map(() => []);
  const same = a.table.header.length === b.table.header.length && a.table.header.every((x, i) => x === b.table.header[i]);
  let cells = 0;
  for (const { key, i, j } of matched) {
    if (same && a.table.raw(i) === b.table.raw(j)) continue;
    const x = a.table.cells(i);
    const y = b.table.cells(j);
    for (const [cb, ca] of shared) {
      const before = x[ca] ?? '';
      const after = y[cb] ?? '';
      if (before !== after) { edits[cb]!.push({ key, before, after }); cells++; }
    }
  }
  return { edits, cells };
}

function group(list: readonly Example[]): Counted[] {
  const groups = new Map<string, { before: string; after: string; rows: string[] }>();
  for (const e of list) {
    const id = `${e.before}\u0002${e.after}`;
    const g = groups.get(id);
    if (g) g.rows.push(e.key);
    else groups.set(id, { before: e.before, after: e.after, rows: [e.key] });
  }
  return [...groups.values()];
}
const spread = (groups: readonly Counted[]): Example[] => groups.flatMap((g) => g.rows.map((key) => ({ key, before: g.before, after: g.after })));

/** Say what a learned rule does, how it was tested and what it would lose. */
function rule(p: Pairing, x: Pending, limit: number, add: Add): void {
  const { found } = x;
  const { members, rules } = found;
  const merges = merged(members);
  const spacing = members.every((m) => onlySpacing(m.before, m.after));
  const code = p.a.profile.code[x.ca]!;
  const learned = found.pairs - found.unseen;
  const chosen = x.left > SKIPPED * (found.rows + x.left);
  const verdict: Verdict = merges || x.broken ? 'hold' : spacing || (found.unseen >= SAMPLE && !code && !chosen) ? 'keep' : found.rows > limit ? 'ask' : 'routine';
  const parts: string[] = [];
  if (merges) parts.push(`${plural(merges, 'new value stands', 'new values stand')} for more than one old value, so the change cannot be undone from this file.`);
  parts.push(`Learned from ${plural(learned, 'example')}, then matched ${plural(found.unseen, 'value')} it had not seen.`);
  if (spacing) parts.push('Only the spacing changed.');
  if (members.some((m) => m.after.includes('\n') && !m.before.includes('\n'))) parts.push('Cells now contain line breaks, which will trip software that reads the file line by line.');
  if (rules.length > 1) {
    const c = counterexample(rules);
    parts.push(`${rules.length >= MOST_TIES ? `At least ${n(MOST_TIES)}` : n(rules.length)} rules fit equally well and agree on every value here.${c ? ` They would disagree on ${show(c.input)}.` : ''}`);
  }
  if (code && !merges) parts.push('This column looks like an identifier. Anything that stored the old values will stop matching.');
  if (x.left) parts.push(`${plural(x.left, 'other cell')} would change under the same rule and did not.${chosen && !merges ? ' Someone chose which records to change.' : ''}`);
  add({
    verdict, kind: 'rule', file: p.name, columns: [p.b.table.header[x.cb]!], count: found.rows, keys: members.flatMap((m) => m.rows),
    title: say(rules[0]!), detail: parts.join(' '),
    examples: some([...members].sort((u, v) => v.rows.length - u.rows.length), 4).map((m) => ({ key: m.rows[0]!, before: m.before, after: m.after })),
    tested: { learned, unseen: found.unseen, ties: rules.length, merges, unreached: x.left },
  });
}

/** Cells a rule would change that were left alone. A half-applied edit shows up here. */
function reach({ a, b }: Pairing, matched: readonly Matched[], pending: readonly Pending[]): void {
  const tasks = pending.filter((x) => x.found.rows >= LIST_ROWS).map((x) => ({ x, known: new Map<string, boolean>() }));
  if (!tasks.length) return;
  for (const { i, j } of matched) {
    const cells = a.table.cells(i);
    for (const { x, known } of tasks) {
      const before = cells[x.ca];
      if (!before) continue;
      let would = known.get(before);
      if (would === undefined) { would = x.found.rules.every((r) => apply(before, r) !== before); known.set(before, would); }
      if (would && b.table.cell(j, x.cb) === before) x.left++;
    }
  }
}

/** The same entries in a different order. A single word never counts as a list. */
export function reordered(x: string, y: string): boolean {
  if (x.length !== y.length) return false;
  const mark = ['|', ', ', ';', ','].find((m) => x.includes(m));
  if (!mark) return false;
  const p = x.split(mark);
  const q = y.split(mark);
  return p.length === q.length && p.some((v, i) => v !== q[i]) && [...p].sort().join(mark) === [...q].sort().join(mark);
}

/** Two columns reordered in the same records are one event. */
function reorder(file: string, orders: { column: string; list: readonly Example[] }[], add: Add): void {
  while (orders.length) {
    const first = orders.shift()!;
    const keys = new Set(first.list.map((e) => e.key));
    const twins = orders.filter((o) => o.list.filter((e) => keys.has(e.key)).length >= 0.9 * Math.min(keys.size, o.list.length));
    for (const t of twins) orders.splice(orders.indexOf(t), 1);
    const lead = first.list.filter((e) => leader(e.before) !== leader(e.after)).length;
    add({
      verdict: 'ask', kind: 'order', file, columns: [first, ...twins].map((o) => o.column), count: first.list.length, keys: [...keys],
      title: `${plural(first.list.length, 'list has', 'lists have')} the same entries in a different order`,
      detail: `${lead ? `In ${n(lead)} of them a different entry now comes first. ` : ''}Counting entries will not show this.`, examples: some(first.list),
    });
  }
}

/** New values that stand for two or more old values differing by more than spacing or capitals. */
function merged(members: readonly Counted[]): number {
  const first = new Map<string, string>();
  const bad = new Set<string>();
  for (const m of members) {
    const old = loosely(m.before);
    const seen = first.get(m.after);
    if (seen === undefined) first.set(m.after, old);
    else if (seen !== old) bad.add(m.after);
  }
  return bad.size;
}

/** Nothing but spaces and separators. */
const blank = (s: string): boolean => !/[^\s|]/.test(s);
const filledPlaces = (s: string): string => s.split('|').map((x) => x.trim()).filter(Boolean).join('|');

/** Lists that should line up with an unchanged list beside them, such as IDs beside names. */
function lists(p: Pairing, matched: readonly Matched[], shared: ReadonlyMap<number, number>, edits: readonly Example[][], add: Add): Map<number, { broken: boolean; mended: Set<string> }> {
  const { a, b, name: file } = p;
  const out = new Map<number, { broken: boolean; mended: Set<string> }>();
  const listed = [...shared].filter(([cb, ca]) => a.profile.list[ca] || b.profile.list[cb]);
  const moved = listed.filter(([cb]) => edits[cb]!.length);
  const still = listed.filter(([cb]) => !edits[cb]!.length);
  if (!moved.length) return out;
  const was = places(a.table, listed.map(([, ca]) => ca));
  const now = places(b.table, listed.map(([cb]) => cb));
  for (const [cb, ca] of moved) {
    out.set(cb, { broken: false, mended: new Set() });
    let best: { cb: number; ca: number; before: number; after: number; rows: number; share: number } | undefined;
    for (const [jb, ja] of still) {
      let rows = 0;
      let before = 0;
      let after = 0;
      for (const { i, j } of matched) {
        const want = was.get(ja)![i]!;
        if (!want) continue;
        rows++;
        if (was.get(ca)![i] === want) before++;
        if (now.get(cb)![j] === want) after++;
      }
      if (rows < LIST_ROWS) continue;
      // Names make a better yardstick than another code, so they win a draw.
      const share = Math.max(before, after) / rows + (/name/i.test(b.table.header[jb]!) ? 1e-9 : 0);
      if (share >= LIST_SHARE && (!best || share > best.share)) best = { cb: jb, ca: ja, before, after, rows, share };
    }
    if (!best) continue;
    const broken: string[] = [];
    const mended: string[] = [];
    for (const { key, i, j } of matched) {
      const want = was.get(best.ca)![i]!;
      if (!want) continue;
      const u = was.get(ca)![i] === want;
      const v = now.get(cb)![j] === want;
      if (u && !v) broken.push(key);
      if (!u && v) mended.push(key);
    }
    const find = new Map(edits[cb]!.map((e) => [e.key, e]));
    const examples = (keys: readonly string[]): Example[] => some(keys).map((k) => find.get(k)).filter((e): e is Example => !!e);
    const detail = `${n(best.before)} of ${n(best.rows)} lined up in the last release, ${n(best.after)} in this one.`;
    const common = { file, columns: [b.table.header[cb]!] };
    const beside = `“${b.table.header[best.cb]!}”`;
    if (broken.length) add({ ...common, verdict: 'hold', kind: 'lists-broken', count: broken.length, keys: broken, title: `${plural(broken.length, 'list no longer lines', 'lists no longer line')} up with ${beside}`, detail, examples: examples(broken) });
    if (mended.length >= REPEATS) {
      const kept = mended.every((k) => { const e = find.get(k); return !e || filledPlaces(e.before) === filledPlaces(e.after); });
      add({ ...common, verdict: 'keep', kind: 'lists-fixed', count: mended.length, keys: mended, title: `${plural(mended.length, 'list now lines', 'lists now line')} up with ${beside}`, detail: `${detail}${kept ? ' Blank places were added. The entries and their order did not change.' : ''}`, examples: examples(mended) });
    }
    out.set(cb, { broken: broken.length > 0, mended: new Set(mended.length >= REPEATS ? mended : []) });
  }
  return out;
}

/** Punctuation, symbols or special spaces this column had never contained, except where a rule already explains them. */
function firstSeen(p: Pairing, ca: number, cb: number, edited: readonly Example[], ruled: ReadonlySet<string>, settled: ReadonlySet<string>, add: Add): Set<string> {
  const { a, b, name: file } = p;
  const none = new Set<string>();
  if (a.table.length < 1000 || !b.table.length) return none;
  const old = a.profile.marks[ca]!;
  // Ordinary punctuation arrives with ordinary new records. It only counts when it turns up in records that already existed.
  const novel = [...b.profile.marks[cb]!]
    .filter(([u, k]) => k >= REPEATS && !old.has(u) && isMark(u))
    .map(([u]) => String.fromCharCode(u))
    .filter((u) => !settled.has(u) && (SUSPECT.test(u) || edited.filter((e) => !ruled.has(e.key) && e.before && e.after.includes(u)).length >= REPEATS));
  if (!novel.length) return none;
  const found: Example[] = [];
  const used = new Set<string>();
  for (let j = 0; j < b.table.length; j++) {
    const after = b.table.cell(j, cb);
    const marks = novel.filter((u) => after.includes(u));
    if (!marks.length) continue;
    const key = keyAt(b.table, j, b.index.columns);
    if (ruled.has(key)) continue;
    marks.forEach((u) => used.add(u));
    const i = a.index.at.get(key);
    found.push({ key, before: i === undefined ? '' : a.table.cell(i, ca), after });
  }
  if (found.length < REPEATS) return none;
  const names = [...new Set([...used].map(show))];
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!}` : names[0]!;
  const one = names.length === 1;
  add({
    verdict: 'ask', kind: 'first-seen', file, columns: [b.table.header[cb]!], count: found.length, keys: found.map((e) => e.key),
    title: `${list.charAt(0).toUpperCase()}${list.slice(1)} ${one ? 'appears' : 'appear'} in this column for the first time`,
    detail: `${plural(found.length, 'record')}. Nothing in the last release used ${one ? 'it' : 'them'} here.`, examples: some(found),
  });
  return new Set(found.map((e) => e.key));
}
