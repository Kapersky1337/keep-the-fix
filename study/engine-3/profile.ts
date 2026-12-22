/** What a release looks like before it is compared with anything: how full each column is and what it is made of. */
import { Table, counts, index, type Index } from './table.ts';
import { about } from './words.ts';

export interface Profile {
  /** Column -> character code -> how many cells use it. Letters, digits and plain spaces are not counted. */
  readonly marks: readonly Map<number, number>[];
  /** Columns that look like identifiers: short codes with digits, mostly different from each other. */
  readonly code: readonly boolean[];
  /** Columns of short codes, all different, that another file could point to: “US-PA”, “4021”. */
  readonly handle: readonly boolean[];
  /** Columns that hold lists separated by a vertical bar. */
  readonly list: readonly boolean[];
  /** Columns that only number the lines of the file. */
  readonly counter: readonly boolean[];
  /** The one value that fills nearly every record of a column, such as an export date. */
  readonly stamp: readonly (string | undefined)[];
}

export interface Side { readonly table: Table; readonly index: Index; readonly profile: Profile }

const LISTS = 100;
/** One short word or number, without spaces. */
const HANDLE = /^[\p{L}\p{N}._/-]{1,20}$/u;
const looksLikeCode = (s: string): boolean => /^(?=.*\d)[A-Za-z0-9._/|,; -]*$/.test(s) && !/[A-Za-z]{4,}/.test(s);

function profile(table: Table): Profile {
  const width = table.header.length;
  const marks = table.header.map(() => new Map<number, number>());
  const seen = table.header.map(() => new Map<string, number>());
  const codes = new Array<number>(width).fill(0);
  const short = new Array<number>(width).fill(0);
  const looked = new Array<number>(width).fill(0);
  const step = Math.max(1, Math.floor(table.length / 4000));
  const rows = Math.ceil(table.length / step);
  const last = new Int32Array(65536).fill(-1);
  for (let i = 0, cell = 0; i < table.length; i++) {
    const cells = table.cells(i);
    const sampled = i % step === 0;
    for (let c = 0; c < width; c++, cell++) {
      const s = cells[c];
      if (!s) continue;
      if (sampled) {
        looked[c]!++;
        seen[c]!.set(s, (seen[c]!.get(s) ?? 0) + 1);
        if (looksLikeCode(s)) codes[c]!++;
        if (HANDLE.test(s)) short[c]!++;
      }
      for (let k = 0; k < s.length; k++) {
        const u = s.charCodeAt(k);
        if ((u >= 97 && u <= 122) || u === 32 || (u >= 48 && u <= 57) || (u >= 65 && u <= 90) || last[u] === cell) continue;
        last[u] = cell;
        marks[c]!.set(u, (marks[c]!.get(u) ?? 0) + 1);
      }
    }
  }
  return {
    marks,
    code: codes.map((x, c) => looked[c]! >= 20 && x / looked[c]! >= 0.95 && seen[c]!.size / looked[c]! >= 0.2),
    handle: short.map((x, c) => looked[c]! >= 20 && looked[c]! >= 0.9 * rows && x / looked[c]! >= 0.98 && seen[c]!.size / looked[c]! >= 0.98),
    list: marks.map((m) => (m.get(124) ?? 0) >= LISTS),
    counter: table.header.map((_, c) => counts(table, c)),
    stamp: seen.map((m) => (rows >= 20 && m.size < rows / 4 ? [...m].find(([, k]) => k >= 0.95 * rows)?.[0] : undefined)),
  };
}

export const side = (table: Table, key: readonly string[]): Side => ({ table, index: index(table, key.map((x) => table.header.indexOf(x)).filter((c) => c >= 0)), profile: profile(table) });
export const has = (ix: Index, key: string): boolean => ix.at.has(key) || ix.repeated.has(key);
export const size = (ix: Index): number => ix.at.size + ix.repeated.size;

/** Number of places in every list of the given columns. 0 means the cell is blank. */
export function places(table: Table, columns: readonly number[]): Map<number, Uint16Array> {
  const out = new Map(columns.map((c) => [c, new Uint16Array(table.length)]));
  if (!columns.length) return out;
  for (let i = 0; i < table.length; i++) {
    const cells = table.cells(i);
    for (const [c, counts] of out) {
      const s = cells[c];
      if (!s) continue;
      let n = 1;
      for (let k = s.indexOf('|'); k >= 0; k = s.indexOf('|', k + 1)) n++;
      counts[i] = n;
    }
  }
  return out;
}

/** Labels for a handful of records, from the column called a title or a name that is about the same thing as the key. */
export function labels(s: Side, keys: readonly string[]): (k: string) => string {
  const { header, name } = s.table;
  const own = new Set(about(`${name} ${s.index.columns.map((c) => header[c]!).join(' ')}`));
  const fit = (x: string): number => (/title|name/i.test(x) && !/type/i.test(x) ? 1 + about(x).filter((w) => own.has(w)).length : 0);
  const best = Math.max(...header.map(fit));
  const c = best ? header.findIndex((x) => fit(x) === best) : -1;
  const found = new Map<string, string>();
  if (c >= 0) for (const k of keys) {
    const i = s.index.at.get(k);
    if (i !== undefined) found.set(k, s.table.cell(i, c));
  }
  return (k) => found.get(k) || k;
}
