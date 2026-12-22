/** A CSV file kept as one string. Records are located once and split into cells only when asked for. */

const QUOTE = 34;
const LF = 10;
const CR = 13;
const TAB = 9;

/**
 * Whether the quotation mark at `at` opens a quoted cell. Most tab-separated files never quote, so there a mark only counts
 * when another one closes the cell right before it ends. “"Blue" period” is a title that starts with a quotation mark.
 */
function opens(text: string, at: number, comma: number, end: number): boolean {
  if (text.charCodeAt(at) !== QUOTE) return false;
  if (comma !== TAB) return true;
  for (let q = at + 1; ; q += 2) {
    q = text.indexOf('"', q);
    if (q < 0 || q >= end) return false;
    const next = q + 1 < end ? text.charCodeAt(q + 1) : LF;
    if (next !== QUOTE) return next === comma || next === LF || next === CR;
  }
}

export class Table {
  readonly header: readonly string[];
  readonly length: number;
  readonly name: string;
  readonly text: string;
  private readonly bounds: Uint32Array;
  private readonly comma: number;

  constructor(name: string, text: string, from?: { table: Table; header: readonly string[] }) {
    this.name = name;
    this.text = text;
    const start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
    this.comma = from ? from.table.comma : delimiter(text, start);
    this.bounds = from ? from.table.bounds : locate(text, start, this.comma);
    // Some files put a space before each quoted heading: id, "name", "date".
    this.header = from ? from.header : this.bounds.length ? this.split(0).map((x) => (/^\s+".*"\s*$/s.test(x) ? x.trim().slice(1, -1) : x)) : [];
    this.length = Math.max(0, this.bounds.length / 2 - 1);
  }

  /** The same file read under other column names. */
  as(header: readonly string[]): Table {
    return new Table(this.name, this.text, { table: this, header });
  }

  /** The untouched text of record i. Equal text means nothing in the record changed. Record -1 is the header. */
  raw(i: number): string {
    return this.text.slice(this.bounds[2 * i + 2], this.bounds[2 * i + 3]);
  }

  /** Cells as one line of this file, quoted only where they have to be. */
  line(cells: readonly string[]): string {
    const mark = String.fromCharCode(this.comma);
    return cells.map((c) => (c.includes(mark) || /["\r\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(mark);
  }

  cells(i: number): string[] {
    return this.split(i + 1);
  }

  /** One cell, without building the rest of the record. */
  cell(i: number, column: number): string {
    const { text, comma } = this;
    let at = this.bounds[2 * i + 2]!;
    const end = this.bounds[2 * i + 3]!;
    for (let c = 0; c < column; c++) {
      if (at < end && opens(text, at, comma, end)) {
        for (at = text.indexOf('"', at + 1); at >= 0 && at < end && text.charCodeAt(at + 1) === QUOTE; at = text.indexOf('"', at + 2));
        if (at < 0 || at >= end) return '';
      }
      while (at < end && text.charCodeAt(at) !== comma) at++;
      if (at >= end) return '';
      at++;
    }
    if (at < end && opens(text, at, comma, end)) return this.split(i + 1)[column] ?? '';
    let tail = at;
    while (tail < end && text.charCodeAt(tail) !== comma) tail++;
    return text.slice(at, tail);
  }

  private split(record: number): string[] {
    const { text, comma } = this;
    let at = this.bounds[2 * record]!;
    const end = this.bounds[2 * record + 1]!;
    const out: string[] = [];
    for (;;) {
      if (at < end && opens(text, at, comma, end)) {
        let value = '';
        let from = at + 1;
        for (;;) {
          const q = text.indexOf('"', from);
          if (q < 0 || q >= end) {
            value += text.slice(from, end);
            at = end;
            break;
          }
          if (q + 1 < end && text.charCodeAt(q + 1) === QUOTE) {
            value += text.slice(from, q + 1);
            from = q + 2;
            continue;
          }
          value += text.slice(from, q);
          at = q + 1;
          break;
        }
        let tail = at;
        while (tail < end && text.charCodeAt(tail) !== comma) tail++;
        if (tail > at) value += text.slice(at, tail);
        at = tail;
        out.push(value);
      } else {
        let tail = at;
        while (tail < end && text.charCodeAt(tail) !== comma) tail++;
        out.push(text.slice(at, tail));
        at = tail;
      }
      if (at >= end) return out;
      at++;
      if (at >= end) {
        out.push('');
        return out;
      }
    }
  }
}

/** Start and end offsets of every record. Quoted fields may contain line breaks. Blank lines are skipped. */
function locate(text: string, start: number, comma: number): Uint32Array {
  let size = 1024;
  let bounds = new Uint32Array(size);
  let used = 0;
  let at = start;
  const n = text.length;
  while (at < n) {
    const from = at;
    let fieldStart = true;
    let end = n;
    let next = n;
    while (at < n) {
      const c = text.charCodeAt(at);
      if (fieldStart && c === QUOTE && opens(text, at, comma, n)) {
        let q = at + 1;
        for (;;) {
          q = text.indexOf('"', q);
          if (q < 0) { q = n; break; }
          if (text.charCodeAt(q + 1) === QUOTE) { q += 2; continue; }
          break;
        }
        at = q + 1;
        fieldStart = false;
        continue;
      }
      if (c === LF || c === CR) {
        end = at;
        next = c === CR && text.charCodeAt(at + 1) === LF ? at + 2 : at + 1;
        break;
      }
      fieldStart = c === comma;
      at++;
    }
    if (at >= n) { end = n; next = n; }
    if (end > from) {
      if (used + 2 > size) {
        size *= 2;
        const bigger = new Uint32Array(size);
        bigger.set(bounds);
        bounds = bigger;
      }
      bounds[used++] = from;
      bounds[used++] = end;
    }
    at = next;
  }
  return bounds.slice(0, used);
}

function delimiter(text: string, start: number): number {
  const lf = text.indexOf('\n', start);
  const line = text.slice(start, lf < 0 ? text.length : lf);
  let best = ',';
  let most = 0;
  for (const mark of [',', '\t', ';']) {
    const count = line.split(mark).length - 1;
    if (count > most) { most = count; best = mark; }
  }
  return best.charCodeAt(0);
}

export interface Index {
  /** The columns that together identify a record. Empty when a record can only be recognised by its full text. */
  readonly columns: readonly number[];
  /** key -> record, for keys that appear exactly once */
  readonly at: Map<string, number>;
  readonly blank: number;
  /** key -> how often, for keys that appear more than once */
  readonly repeated: Map<string, number>;
}

export function keyAt(table: Table, i: number, columns: readonly number[]): string {
  if (columns.length === 1) return table.cell(i, columns[0]!).trim();
  const parts = columns.length ? columns.map((c) => table.cell(i, c).trim()) : table.cells(i);
  return parts.some(Boolean) ? parts.join(' · ') : '';
}

export function index(table: Table, columns: readonly number[]): Index {
  const at = new Map<string, number>();
  const repeated = new Map<string, number>();
  let blank = 0;
  for (let i = 0; i < table.length; i++) {
    const key = keyAt(table, i, columns);
    if (!key) { blank++; continue; }
    const times = repeated.get(key);
    if (times !== undefined) { repeated.set(key, times + 1); continue; }
    if (at.has(key)) { at.delete(key); repeated.set(key, 2); continue; }
    at.set(key, i);
  }
  return { columns, at, blank, repeated };
}

/**
 * A column that only numbers the lines of the file. It says nothing about the records.
 * When its name says so too, the count may start again, as it does in a file put together from several parts.
 */
export function counts(table: Table, column: number): boolean {
  if (table.length < 20) return false;
  const first = Number(table.cell(0, column) || NaN);
  if (first !== 0 && first !== 1) return false;
  const line = LINE_NAME.test(table.header[column]!);
  const step = Math.max(1, Math.floor(table.length / 500));
  let tried = 0;
  let on = 0;
  for (let i = 0; i + 1 < table.length; i += step) {
    const here = Number(table.cell(i, column) || NaN);
    if (!line && here !== i + first) return false;
    tried++;
    if (Number(table.cell(i + 1, column) || NaN) === here + 1) on++;
  }
  return on >= (line ? 0.95 : 1) * tried;
}

const KEY_NAME = /(^|[ _-])(id|code|key|number|no)$/i;
/** “S.No.”, “Sr No”, “#”, “Row”, “Unnamed: 0” and the like. An “id” that happens to run in order is still an id. */
const LINE_NAME = /^(s|sr|sl|serial|row|line|index|unnamed)?[\s._:-]*(no|num|number|index|\d+|#)?[\s._:-]*$/i;
const UNIQUE = 0.98;

/**
 * The columns that identify records: unique, present in both releases, and preferably named like a key.
 * One column when there is one, else two that are unique together, else none.
 */
export function pickKey(before: Table, after: Table): string[] {
  const table = before.length ? before : after;
  const other = before.length ? after : before;
  const step = Math.max(1, Math.floor(table.length / 5000));
  const seen = table.header.map(() => new Set<string>());
  const filled = table.header.map(() => 0);
  const rows: string[][] = [];
  for (let i = 0; i < table.length; i += step) {
    const cells = table.cells(i).map((x) => x.trim());
    rows.push(cells);
    cells.forEach((v, c) => { if (v && seen[c]) { filled[c]!++; seen[c]!.add(v); } });
  }
  const usable = table.header
    .map((name, c) => ({ name, c, named: KEY_NAME.test(name) }))
    .filter(({ name, c }) => filled[c]! >= rows.length / 2 && (!other.header.length || other.header.includes(name)) && !(LINE_NAME.test(name) && counts(table, c)));

  /** Share of keys that are used once, and share of them that the other release also has. */
  const judge = (names: readonly string[]): { unique: number; kept: number } => {
    const own = index(table, names.map((x) => table.header.indexOf(x)));
    const unique = own.at.size / Math.max(1, own.at.size + own.repeated.size);
    if (!other.length || unique < UNIQUE) return { unique, kept: 1 };
    const there = index(other, names.map((x) => other.header.indexOf(x)));
    let both = 0;
    for (const k of own.at.keys()) if (there.at.has(k)) both++;
    return { unique, kept: both / Math.max(1, Math.min(own.at.size, there.at.size)) };
  };
  const best = (options: readonly { names: string[]; named: boolean }[]): string[] | undefined => options
    .map((o) => ({ ...o, ...judge(o.names) }))
    .filter((o) => o.unique >= UNIQUE)
    .map((o) => ({ ...o, score: (o.kept >= 0.5 ? 4 : 0) + (o.unique >= 0.999 ? 2 : 0) + (o.named ? 1 : 0) }))
    .sort((x, y) => y.score - x.score)[0]?.names;

  const one = best(usable.filter(({ c }) => seen[c]!.size >= UNIQUE * filled[c]!).map((x) => ({ names: [x.name], named: x.named })));
  if (one) return one;

  const parts = usable.filter(({ c }) => filled[c]! >= 0.9 * rows.length).sort((x, y) => Number(y.named) - Number(x.named) || seen[y.c]!.size - seen[x.c]!.size).slice(0, 10);
  const two: { names: string[]; named: boolean }[] = [];
  parts.forEach((x, i) => parts.slice(i + 1).forEach((y) => {
    if (new Set(rows.map((r) => `${r[x.c]}\u001f${r[y.c]}`)).size >= UNIQUE * rows.length) two.push({ names: [x.name, y.name].sort((p, q) => table.header.indexOf(p) - table.header.indexOf(q)), named: x.named && y.named });
  }));
  return best(two.sort((x, y) => Number(y.named) - Number(x.named)).slice(0, 6)) ?? [];
}

/**
 * Columns that kept their content under a new name: [old, new]. First by spelling, so “Village Code” is “village_code”.
 * Then, for columns that identify records, by the values themselves.
 */
export function renames(before: Table, after: Table): [string, string][] {
  const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '');
  let lost = before.header.filter((x) => !after.header.includes(x));
  let arrived = after.header.filter((x) => !before.header.includes(x));
  const out: [string, string][] = [];
  const pair = (from: string, to: string | undefined): void => {
    if (to === undefined) return;
    out.push([from, to]);
    lost = lost.filter((x) => x !== from);
    arrived = arrived.filter((x) => x !== to);
  };
  for (const from of [...lost]) {
    const same = arrived.filter((x) => plain(x) && plain(x) === plain(from));
    if (same.length === 1 && lost.filter((x) => plain(x) === plain(from)).length === 1) pair(from, same[0]);
  }
  if (!lost.length || !arrived.length || !before.length || !after.length) return out;
  /** Values of a column, when nearly all of them are different. */
  const values = (t: Table, name: string): Set<string> | undefined => {
    const c = t.header.indexOf(name);
    if (LINE_NAME.test(name) && counts(t, c)) return undefined;
    const set = new Set<string>();
    for (let i = 0; i < t.length; i++) {
      set.add(t.cell(i, c).trim());
      if (i === 200 && set.size < 190) return undefined;
    }
    return set.size >= UNIQUE * t.length ? set : undefined;
  };
  const now = arrived.map((name) => ({ name, set: values(after, name) }));
  for (const from of [...lost]) {
    const old = values(before, from);
    if (!old) continue;
    const match = now.find(({ name, set }) => {
      if (!set || !arrived.includes(name)) return false;
      let both = 0;
      for (const v of old) if (set.has(v)) both++;
      return both >= 0.9 * Math.min(old.size, set.size);
    });
    pair(from, match?.name);
  }
  return out;
}
