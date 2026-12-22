/** References from one file to another, worked out from the data rather than declared. */
import { has, labels, size, type Side } from './profile.ts';
import { keyAt } from './table.ts';
import { n, plural, some } from './words.ts';
import type { Add, Example, Pairing } from './check.ts';

/** A column is a link when at least 98% of its entries are keys of another file and it uses at least half of those keys. */
const SHARE = 0.98;
const COVER = 0.5;
type Missing = [record: string, entry: string];

const items = (s: string): string[] => s.split(/[|,;]/).map((x) => x.trim()).filter(Boolean);

function follow(from: Side, column: number, to: Side): { real: boolean; missing: Missing[] } | undefined {
  const { table } = from;
  if (!table.length) return undefined;
  if (size(to.index)) {
    const step = Math.max(1, Math.floor(table.length / 1500));
    let tried = 0;
    let found = 0;
    for (let i = 0; i < table.length; i += step) for (const t of items(table.cell(i, column))) { tried++; if (has(to.index, t)) found++; }
    if (tried < 50 || found / tried < 0.9) return { real: false, missing: [] };
  }
  const missing: Missing[] = [];
  const used = new Set<string>();
  let total = 0;
  for (let i = 0; i < table.length; i++) {
    for (const t of items(table.cell(i, column))) {
      total++;
      if (has(to.index, t)) used.add(t);
      else missing.push([keyAt(table, i, from.index.columns), t]);
    }
  }
  const real = total >= 50 && size(to.index) > 0 && (total - missing.length) / total >= SHARE && used.size / size(to.index) >= COVER;
  return { real, missing };
}

export function links(pairs: readonly Pairing[], add: Add): void {
  for (const from of pairs) {
    for (const to of pairs) {
      if (from === to || to.key.length !== 1) continue;
      from.b.table.header.forEach((column, cb) => {
        if (from.key.length === 1 && column === from.key[0]) return;
        const ca = from.a.table.header.indexOf(column);
        const then = ca < 0 ? undefined : follow(from.a, ca, to.a);
        const now = follow(from.b, cb, to.b);
        if (!then?.real && !now?.real) return;
        const id = (x: Missing): string => `${x[0]}\u0002${x[1]}`;
        const missing = now?.missing ?? [];
        const old = new Set((then?.missing ?? []).map(id));
        const current = new Set(missing.map(id));
        const fresh = missing.filter((x) => !old.has(id(x)));
        const still = missing.filter((x) => old.has(id(x)));
        const repaired = (then?.missing ?? []).filter((x) => !current.has(id(x)) && has(from.b.index, x[0]));
        const examples = (list: readonly Missing[]): Example[] => {
          const few = some(list);
          const name = labels(from.b, few.map((x) => x[0]));
          return few.map(([k, v]) => ({ key: k, before: name(k), after: v }));
        };
        const common = { file: from.name, columns: [column] };
        const about = `“${column}” points to ${to.name}.`;
        if (fresh.length) {
          const entries = new Set(fresh.map((x) => x[1])).size;
          add({ ...common, verdict: 'hold', kind: 'links-broken', count: fresh.length, keys: fresh.map((x) => x[0]), title: `${plural(fresh.length, 'link points', 'links point')} to a record that is not there`, detail: `${about} ${n(entries)} ${entries === 1 ? 'entry is' : 'entries are'} missing from it. Joining the two files on this column loses these records.`, examples: examples(fresh) });
        }
        if (still.length) add({ ...common, verdict: 'open', kind: 'links-still-broken', count: still.length, keys: still.map((x) => x[0]), title: `${plural(still.length, 'link was', 'links were')} already broken in the last release`, detail: about, examples: examples(still) });
        if (repaired.length) add({ ...common, verdict: 'keep', kind: 'links-repaired', count: repaired.length, keys: repaired.map((x) => x[0]), title: `${plural(repaired.length, 'broken link')} repaired`, detail: about, examples: examples(repaired) });
      });
    }
  }
}
