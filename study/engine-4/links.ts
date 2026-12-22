/** How the files of a release depend on each other, worked out from the data rather than declared. */
import { has, labels, size, type Side } from './profile.ts';
import { index, keyAt, type Index } from './table.ts';
import { about, n, plural, some } from './words.ts';
import type { Add, Example, Pairing } from './check.ts';

/** A column is a link when at least 98% of its entries stand in one column of another file, and it uses at least half of what is there or says in its name where it points. */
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
  /** The column of the other file that is pointed at, usually its key, and where each of its values stands. */
  readonly of: string;
  readonly ia: Index;
  readonly ib: Index;
  readonly then: Followed | undefined;
  readonly now: Followed | undefined;
}
/** A column that repeats a column of the file it is linked to, such as a district's name written beside its code. */
export interface Copy { readonly link: Link; readonly of: string; readonly ya: number; readonly yb: number }

const items = (s: string): string[] => s.split(/[|,;]/).map((x) => x.trim()).filter(Boolean);

function follow(from: Side, column: number, to: Index, named: boolean): Followed | undefined {
  const { table } = from;
  if (!table.length) return undefined;
  if (size(to)) {
    const step = Math.max(1, Math.floor(table.length / LOOK));
    let tried = 0;
    let found = 0;
    for (let i = 0; i < table.length; i += step) for (const t of items(table.cell(i, column))) { tried++; if (has(to, t)) found++; }
    if (tried < 50 || found / tried < 0.9) return { real: false, missing: [] };
  }
  const missing: Missing[] = [];
  const used = new Set<string>();
  let total = 0;
  for (let i = 0; i < table.length; i++) {
    for (const t of items(table.cell(i, column))) {
      total++;
      if (has(to, t)) used.add(t);
      else missing.push([keyAt(table, i, from.index.columns), t]);
    }
  }
  const real = total >= 50 && size(to) > 0 && (total - missing.length) / total >= SHARE && (named || used.size / size(to) >= COVER);
  return { real, missing };
}

/** A name that says it points at something: “artist_ids”, “airport ref”. */
const POINTER = /(^|[ _-]|\p{Ll}(?=[A-Z]))(ids?|ref)$/iu;

/** Values such as 1 to 38 contain almost any small number by chance. Then the column's name has to speak for the link as well. */
function crowded(ix: Index): boolean {
  let low = Infinity;
  let high = -Infinity;
  for (const keys of [ix.at.keys(), ix.repeated.keys()]) for (const k of keys) {
    if (!/^\d{1,9}$/.test(k)) return false;
    low = Math.min(low, Number(k));
    high = Math.max(high, Number(k));
  }
  return low <= 1 && size(ix) >= (high - low + 1) / 2;
}

/** The columns of a file that others could point to: its key, and any other column of short codes that are all different. Never its line numbers. */
function targets({ key, a, b }: Pairing): { of: string; ia: Index; ib: Index }[] {
  const out = key.length === 1 ? [{ of: key[0]!, ia: a.index, ib: b.index }] : [];
  b.table.header.forEach((of, c) => {
    const old = a.table.header.indexOf(of);
    if (key.includes(of) || old < 0 || !b.profile.handle[c] || !a.profile.handle[old] || b.profile.counter[c] || a.profile.counter[old]) return;
    const ib = index(b.table, [c]);
    if (ib.repeated.size <= (1 - SHARE) * size(ib)) out.push({ of, ia: index(a.table, [old]), ib });
  });
  return out;
}

export function connect(pairs: readonly Pairing[]): Link[] {
  const out: Link[] = [];
  if (pairs.length < 2) return out;
  for (const to of pairs) {
    const aims = targets(to).map((t) => ({ ...t, tight: crowded(size(t.ib) ? t.ib : t.ia), names: about(`${to.name} ${t.of}`) }));
    for (const from of pairs) {
      if (from === to) continue;
      from.b.table.header.forEach((column, cb) => {
        if (from.b.profile.counter[cb]) return;
        const ca = from.a.table.header.indexOf(column);
        const points = POINTER.test(column);
        const options = aims.flatMap(({ of, ia, ib, tight, names }): Link[] => {
          // Two files about the same records share a key. Its name has to say more than “id” for that to mean anything.
          if (from.key.length === 1 && column === from.key[0] && !(column === of && about(column).length)) return [];
          const speaks = about(column).some((w) => names.includes(w));
          if (tight && !points && !speaks) return [];
          const then = ca < 0 ? undefined : follow(from.a, ca, ia, points && speaks);
          const now = follow(from.b, cb, ib, points && speaks);
          return then?.real || now?.real ? [{ from, to, column, ca, cb, of, ia, ib, then, now }] : [];
        });
        // A column leads to one place in a file: where the fewest entries are missing, and to the key when that makes no difference.
        const lost = (l: Link): number => (l.then?.missing.length ?? 0) + (l.now?.missing.length ?? 0);
        const [best] = options.sort((x, y) => lost(x) - lost(y));
        if (best) out.push(best);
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
  const at = (now ? link.ib : link.ia).at.get(from.table.cell(i, column).trim());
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
        const at = (now ? link.ib : link.ia).at.get(a.table.cell(i, column).trim());
        if (at !== undefined) rows.push([a.table.cells(i), b.table.cells(at)]);
      }
      a.table.header.forEach((name, x) => {
        if (x === column || from.key.includes(name)) return;
        b.table.header.forEach((of, y) => {
          if (to.key.includes(of) || of === link.of) return;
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
    // Two columns that each lead to the other: one of them has to stay the link, or a record that moves would go unnoticed.
    for (const [x, copy] of [...best]) if (best.has(x) && best.get(copy.link.cb)?.link.cb === x) best.delete(from.b.table.header[x] === copy.link.of ? copy.link.cb : x);
    out.set(from, best);
  }
  // Two files that say the same thing about the same records would each send the question to the other. One of them has to answer it.
  for (const [from, best] of [...out].sort(([p], [q]) => (p.name < q.name ? -1 : 1))) for (const [x, copy] of [...best]) {
    const seen = new Set<Copy>();
    for (let at: Copy | undefined = copy; at && !seen.has(at); at = out.get(at.link.to)?.get(at.yb)) {
      seen.add(at);
      if (at.link.to === from && at.yb === x) { best.delete(x); break; }
    }
  }
  return out;
}
