/**
 * Write the release a person decided on: everything new, except the changes they held back.
 *
 * Records nobody held are copied character for character. The two inputs are never written to.
 */
import { Table, index } from './table.ts';
import type { Finding, Kind, Note, Release } from './check.ts';

/** Changes that can be put back from the last release alone. */
const REVERSIBLE: ReadonlySet<Kind> = new Set<Kind>(['file-empty', 'file-gone', 'rows-gone', 'column-renamed', 'rule', 'lists-broken', 'lists-fixed', 'order', 'emptied', 'filled', 'placeholder', 'edits', 'moved', 'copied', 'first-seen', 'spacing', 'stamp', 'counter', 'numbers', 'garbled', 'spreadsheet', 'relocated', 'usual']);
export const reversible = (f: Finding): boolean => REVERSIBLE.has(f.kind);

export function write(before: Release, after: Release, note: Note, held: readonly Finding[]): Release {
  const names = [...new Set([...after.tables, ...before.tables].map((t) => t.name))];
  const tables = names.flatMap((name) => {
    const old = before.tables.find((t) => t.name === name);
    const now = after.tables.find((t) => t.name === name);
    const mine = held.filter((f) => f.file === name && reversible(f));
    if (!old || !mine.length) return now ? [now] : [];
    if (!now || mine.some((f) => f.kind === 'file-empty')) return [old];
    return [restore(old, now, note, mine)];
  });
  return { name: after.name, tables };
}

function restore(old: Table, now: Table, note: Note, held: readonly Finding[]): Table {
  const { key, renamed } = note.files.find((f) => f.name === now.name)!;
  const was = new Map(renamed.map(([from, to]) => [to, from]));
  const from = now.header.map((name) => old.header.indexOf(was.get(name) ?? name));
  const back = new Map<string, Set<number>>();
  for (const f of held) {
    if (f.kind === 'rows-gone' || f.kind === 'column-renamed') continue;
    f.columns.forEach((name, x) => {
      const c = now.header.indexOf(name);
      if (c < 0 || from[c]! < 0) return;
      for (const k of f.per?.[x] ?? f.keys) {
        const set = back.get(k) ?? new Set();
        set.add(c);
        back.set(k, set);
      }
    });
  }
  const columns = (t: Table): number[] => key.map((x) => t.header.indexOf(x));
  const then = index(old, columns(old));
  const here = index(now, columns(now));
  const at = new Map<number, Set<number>>();
  for (const [k, set] of back) { const i = here.at.get(k); if (i !== undefined && then.at.has(k)) at.set(i, set); }

  const same = old.header.length === now.header.length && from.every((c, i) => c === i);
  const renamedBack = held.some((f) => f.kind === 'column-renamed');
  const newline = now.text.includes('\r\n') ? '\r\n' : '\n';
  const out: string[] = [];
  out.push((now.text.charCodeAt(0) === 0xfeff ? '\ufeff' : '') + (renamedBack ? now.line(now.header.map((x) => was.get(x) ?? x)) : now.raw(-1)));
  const keys = new Map<number, string>();
  for (const [k, i] of here.at) if (at.has(i)) keys.set(i, k);
  for (let i = 0; i < now.length; i++) {
    const set = at.get(i);
    if (!set?.size) { out.push(now.raw(i)); continue; }
    const cells = now.cells(i);
    const source = old.cells(then.at.get(keys.get(i)!)!);
    for (const c of set) cells[c] = source[from[c]!] ?? '';
    out.push(now.line(cells));
  }
  for (const f of held) {
    if (f.kind !== 'rows-gone') continue;
    const gone = new Set(f.keys);
    for (const [k, i] of then.at) if (gone.has(k)) {
      out.push(same ? old.raw(i) : now.line(((cells) => from.map((c) => (c < 0 ? '' : cells[c] ?? '')))(old.cells(i))));
    }
  }
  return new Table(now.name, out.join(newline) + newline);
}
