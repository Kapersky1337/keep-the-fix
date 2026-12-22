/** How the files of a release depend on each other, worked out from the data rather than declared. */
import { has, labels, size, type Side } from './profile.ts';
import { keyAt } from './table.ts';
import { about, n, plural, some } from './words.ts';
import type { Add, Example, Pairing } from './check.ts';

/** A column is a link when at least 98% of its entries are keys of another file and it uses at least half of those keys. */
const SHARE = 0.98;
const COVER = 0.5;
const LOOK = 1500;
type Missing = [record: string, entry: string];
interface Followed { readonly real: boolean; readonly missing: readonly Missing[] }

export interface Link {
  readonly from: Pairing;
  readonly to: Pairing;
  readonly column: string;
  readonly ca: number;
  readonly cb: number;
  readonly then: Followed | undefined;
  readonly now: Followed | undefined;
}
/** A column that repeats a column of the file it is linked to, such as a district's name written beside its code. */
export interface Copy { readonly link: Link; readonly of: string; readonly ya: number; readonly yb: number }

const items = (s: string): string[] => s.split(/[|,;]/).map((x) => x.trim()).filter(Boolean);

function follow(from: Side, column: number, to: Side): Followed | undefined {
  const { table } = from;
  if (!table.length) return undefined;
  if (size(to.index)) {
    const step = Math.max(1, Math.floor(table.length / LOOK));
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


/** A name that says it points at something: “artist_ids”, “airport ref”. */
const POINTER = /(^|[ _-]|\p{Ll}(?=[A-Z]))(ids?|ref)$/iu;

/** Keys such as 1 to 38 contain almost any small number by chance. Then the column's name has to speak for the link as well. */
function crowded({ index }: Side): boolean {
  let low = Infinity;
  let high = -Infinity;
  for (const keys of [index.at.keys(), index.repeated.keys()]) for (const k of keys) {
    if (!/^\d{1,9}$/.test(k)) return false;
    low = Math.min(low, Number(k));
    high = Math.max(high, Number(k));
  }
  return low <= 1 && size(index) >= (high - low + 1) / 2;
}

export function connect(pairs: readonly Pairing[]): Link[] {
  const out: Link[] = [];
  for (const to of pairs) {
    if (to.key.length !== 1) continue;
    const tight = crowded(to.b.table.length ? to.b : to.a);
    const names = about(`${to.name} ${to.key[0]!}`);
    for (const from of pairs) {
      if (from === to) continue;
      from.b.table.header.forEach((column, cb) => {
        if (from.key.length === 1 && column === from.key[0]) return;
        if (from.b.profile.counter[cb] || (tight && !POINTER.test(column) && !about(column).some((w) => names.includes(w)))) return;
        const ca = from.a.table.header.indexOf(column);
        const then = ca < 0 ? undefined : follow(from.a, ca, to.a);
        const now = follow(from.b, cb, to.b);
        if (then?.real || now?.real) out.push({ from, to, column, ca, cb, then, now });
      });
    }
  }
  return out;
}

export function links(found: readonly Link[], add: Add): void {
  for (const { from, to, column, then, now } of found) {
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
    const target = `“${column}” points to ${to.name}.`;
    if (fresh.length) {
      const entries = new Set(fresh.map((x) => x[1])).size;
      add({ ...common, verdict: 'hold', kind: 'links-broken', count: fresh.length, keys: fresh.map((x) => x[0]), title: `${plural(fresh.length, 'link points', 'links point')} to a record that is not there`, detail: `${target} ${n(entries)} ${entries === 1 ? 'entry is' : 'entries are'} missing from it. Joining the two files on this column loses these records.`, examples: examples(fresh) });
    }
    if (still.length) add({ ...common, verdict: 'open', kind: 'links-still-broken', count: still.length, keys: still.map((x) => x[0]), title: `${plural(still.length, 'link was', 'links were')} already broken in the last release`, detail: target, examples: examples(still) });
    if (repaired.length) add({ ...common, verdict: 'keep', kind: 'links-repaired', count: repaired.length, keys: repaired.map((x) => x[0]), title: `${plural(repaired.length, 'broken link')} repaired`, detail: target, examples: examples(repaired) });
  }
}

/** What the linked file says for record i, or undefined when the link leads nowhere. */
export function original({ link, ya, yb }: Copy, now: boolean, i: number): string | undefined {
  const from = now ? link.from.b : link.from.a;
  const to = now ? link.to.b : link.to.a;
  const y = now ? yb : ya;
  const column = now ? link.cb : link.ca;
  if (y < 0 || column < 0) return undefined;
  const at = to.index.at.get(from.table.cell(i, column).trim());
  return at === undefined ? undefined : to.table.cell(at, y).trim();
}

/** For every file, the columns that only repeat what a linked file already says: column -> where it comes from. */
export function copies(found: readonly Link[]): Map<Pairing, Map<number, Copy>> {
  interface Option { readonly x: number; readonly copy: Copy; readonly share: number }
  const options = new Map<Pairing, Option[]>();
  for (const link of found) {
    const { from, to } = link;
    const list = options.get(from) ?? [];
    options.set(from, list);
    const agree = (now: boolean): Map<string, number> => {
      const a = now ? from.b : from.a;
      const b = now ? to.b : to.a;
      const column = now ? link.cb : link.ca;
      const out = new Map<string, number>();
      if (column < 0 || !a.table.length || !b.table.length) return out;
      const rows: [string[], string[]][] = [];
      const step = Math.max(1, Math.floor(a.table.length / LOOK));
      for (let i = 0; i < a.table.length; i += step) {
        const at = b.index.at.get(a.table.cell(i, column).trim());
        if (at !== undefined) rows.push([a.table.cells(i), b.table.cells(at)]);
      }
      a.table.header.forEach((name, x) => {
        if (x === column || from.key.includes(name)) return;
        b.table.header.forEach((of, y) => {
          if (to.key.includes(of)) return;
          let tried = 0;
          let same = 0;
          const seen = new Set<string>();
          for (const [p, q] of rows) {
            const value = p[x]?.trim();
            if (!value) continue;
            tried++;
            if (value === q[y]?.trim()) { same++; seen.add(value); }
          }
          if (tried >= 50 && seen.size >= 5 && same >= SHARE * tried) out.set(`${name}\u0002${of}`, same / tried);
        });
      });
      return out;
    };
    const share = agree(false);
    for (const [id, s] of agree(true)) share.set(id, Math.max(s, share.get(id) ?? 0));
    for (const [id, s] of share) {
      const [name, of] = id.split('\u0002') as [string, string];
      const x = from.b.table.header.indexOf(name);
      if (x >= 0) list.push({ x, share: s, copy: { link, of, ya: to.a.table.header.indexOf(of), yb: to.b.table.header.indexOf(of) } });
    }
  }
  const out = new Map<Pairing, Map<number, Copy>>();
  for (const [from, list] of options) {
    // When two files could be the source, take the one that does not repeat the value from somewhere else itself.
    const second = ({ copy }: Option): boolean => (options.get(copy.link.to) ?? []).some((o) => o.x === copy.yb);
    const best = new Map<number, Copy>();
    for (const o of [...list].sort((p, q) => Number(second(p)) - Number(second(q)) || q.share - p.share)) if (!best.has(o.x)) best.set(o.x, o.copy);
    out.set(from, best);
  }
  return out;
}
