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
import { MOST_TIES, SAMPLE, SUPPORT, apply, counterexample, losses, peel, say, show, type Counted, type Explained } from './rules.ts';
import { has, labels, places, side, size, type Side } from './profile.ts';
import { connect, copies, links, original, type Copy, type Link } from './links.ts';
import { listed, n, plural, some } from './words.ts';

export type Verdict = 'hold' | 'ask' | 'keep' | 'open' | 'routine';
export type Kind =
  | 'file-empty' | 'file-gone' | 'file-new' | 'columns-gone' | 'columns-new' | 'column-renamed'
  | 'rows-gone' | 'rows-new' | 'keys-blank' | 'keys-repeated' | 'links-broken' | 'links-still-broken' | 'links-repaired'
  | 'copied' | 'contradicts' | 'moved' | 'relocated' | 'usual' | 'placeholder' | 'lists-broken' | 'lists-fixed' | 'order' | 'rule' | 'spacing' | 'emptied' | 'filled'
  | 'garbled' | 'spreadsheet' | 'first-seen' | 'stamp' | 'counter' | 'numbers' | 'edits';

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
  /** When a finding covers several columns: the records it touches in each of them, in the same order as the columns. */
  readonly per?: readonly (readonly string[])[];
  /** For removed records: the file whose own removed records they all belonged to. */
  readonly with?: string;
  readonly tested?: { readonly learned: number; readonly unseen: number; readonly ties: number; readonly merges: number; readonly unreached: number };
}
export interface Release { readonly name: string; readonly tables: readonly Table[] }
export interface Options {
  readonly keys?: Readonly<Record<string, readonly string[]>>;
  /** Tallies of earlier notes on the same files, oldest first. */
  readonly past?: readonly Tally[];
}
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
  /** Edits in each column that no rule explains. The next releases use it to know what is normal here. */
  readonly tally: Tally;
}
export type Tally = Readonly<Record<string, number>>;
export interface Pairing {
  readonly name: string;
  readonly key: readonly string[];
  /** The key was named by the person running the check, not worked out. */
  readonly given: boolean;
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
/** What is normal is the middle of the last twelve releases, once six are known. Three times that is still a normal month. */
const MONTHS = 12;
const ENOUGH = 6;
const USUAL = 3;
/** The tally of removed records, kept beside those of the columns. */
const GONE = '\u0002gone';
const LIST_ROWS = 100;
const LIST_SHARE = 0.95;

const loosely = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const leader = (s: string): string => s.split(/[|;,]/, 1)[0]!.trim();
const isMark = (u: number): boolean => /[\p{P}\p{S}\p{Z}\p{C}]/u.test(String.fromCharCode(u)) && !(u >= 0xd800 && u <= 0xdfff);
/** Marks that ordinary writing brings with it. The first “&” in a column of names is not news. */
const ORDINARY = /[&(),.\-/:;'!_[\]]/;
/** Characters that are rarely meant: tags, invisible spaces, control codes and the mark left by lost letters. */
const SUSPECT = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u00a0\u00ad\u200b-\u200f\u2028-\u202f\u2060\ufeff\ufffd]/;
/** What accents and other scripts turn into when a file is read in the wrong encoding: “Ã©” for “é”, “à¤°” for “र”, or a lost letter. */
const GARBLED = ((c: string) => new RegExp(`\\ufffd|[ÂÃ][${c}]|[à-ï][${c}]{2}`))('\\u0080-\\u00bfŒœŠšŸŽžƒˆ˜–—‘-‚“-„†-•…‰‹›€™');
const SPECIAL = /[\u00a0\u2000-\u200f\u2028-\u202f\u2060\u3000\ufeff]/;
/** Columns that record how often, or when, a record was edited. */
const VERSION = /(^|[^a-z])(version|revision|rev)([^a-z]|$)/i;
const EDITED = /(^|[^a-z])(last)?(updated|modified|edited|timestamp)([^a-z]|$)/i;
/** A date with the time of day. Only a machine writes those, so any column of them that moves forward is bookkeeping, whatever it is called. */
const CLOCK = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/;
const messy = (s: string): boolean => /^\s|\s$|\s\s|\t/.test(s);
/** Values that stand for “we do not know”. */
const PLACEHOLDER = /^(0+(\.0+)?|-+|n\/?a|#n\/a|nan|null|none|nil|unknown|undefined)$/i;
/** What a spreadsheet program puts in place of text it takes for a date, a long number or a formula. */
const REWRITTEN = ((month: string) => new RegExp(`^(\\d{1,2}-(${month})(-\\d\\d)?|(${month})-\\d\\d|[+-]?\\d(\\.\\d+)?e[+-]\\d\\d+|#(n/a|ref!|name\\?|value!|num!|div/0!|null!)|#{4,})$`, 'i'))('jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec');
/** A plain decimal number. “007” is a code, not a number. */
const NUMBER = /^[+-]?(0|[1-9]\d*)(\.\d+)?$/;
const THOUSANDS = /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/;
const decimals = (s: string): number => (s.includes('.') ? s.length - s.indexOf('.') - 1 : 0);
/** The same number with fewer decimals: cut or rounded. */
const shorter = (x: string, y: string): boolean => decimals(y) < decimals(x) && Math.abs(Number(x) - Number(y)) < 10 ** -decimals(y);
/** The same number, written with more or fewer digits. One part in a million is nothing on a map: 34.34260177612305 is 34.342602. */
const alike = (x: string, y: string): boolean => Number(x) === Number(y) || ((shorter(x, y) || shorter(y, x)) && Math.abs(Number(x) - Number(y)) <= 1e-6 * Math.abs(Number(x)));
/** The words are the same and no unusual space has crept in. */
const onlySpacing = (x: string, y: string): boolean => x.replace(/\s+/g, '') === y.replace(/\s+/g, '') && (!SPECIAL.test(y) || SPECIAL.test(x));

const UNSEEN = 'On screen it looks the same, but anything that looks for the old text will miss it.';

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
    pairs.push({ name: a.name, key, given: !!options.keys?.[a.name], renamed, a: side(a, key), b: side(b, key) });
  }
  for (const b of after.tables) {
    if (!before.tables.some((t) => t.name === b.name)) add({ verdict: 'ask', kind: 'file-new', file: b.name, count: b.length, title: `${b.name} is new in this release` });
  }
  const found = connect(pairs);
  const repeats = copies(found);
  const tally: Record<string, number> = {};
  const past = (options.past ?? []).slice(-MONTHS);
  const known = (file: string, what: string): number[] => past.map((t) => t[`${file}\u0002${what}`] ?? 0);
  const books: Books = {
    write: (file, what, k) => { tally[`${file}\u0002${what}`] = k; },
    known: past.length >= ENOUGH,
    normal: (file, what) => (past.length < ENOUGH ? 0 : middle(known(file, what))),
    often: (file, what) => past.length >= ENOUGH && known(file, what).filter((k) => k > 0).length >= past.length / 2,
  };
  const files = pairs.map((p) => compare(p, found, repeats.get(p) ?? new Map(), books, add));
  links(found, add);
  const order: Record<Verdict, number> = { hold: 0, ask: 1, keep: 2, open: 3, routine: 4 };
  findings.sort((x, y) => order[x.verdict] - order[y.verdict] || y.count - x.count);
  return { before: before.name, after: after.name, findings, files, changes: files.reduce((t, f) => t + f.cells + f.added + f.gone, 0), tally };
}

/** What this release did to a column, what that column normally sees, and in how many of the earlier releases it happened at all. */
interface Books {
  /** Enough earlier releases are known to say what is normal. */
  readonly known: boolean;
  readonly write: (file: string, what: string, k: number) => void;
  readonly normal: (file: string, what: string) => number;
  readonly often: (file: string, what: string) => boolean;
}
const middle = (xs: readonly number[]): number => { const s = [...xs].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)] ?? 0; };

interface Matched { readonly key: string; readonly i: number; readonly j: number }
interface Part { readonly column: string; readonly list: readonly Example[] }
/** Edits no rule explains, with the different ones first by how often each was made. */
interface Edited extends Part { readonly facts: readonly Counted[] }
interface Pending { readonly ca: number; readonly cb: number; readonly found: Explained; readonly broken: boolean; readonly alone: boolean; left: number }

function compare(p: Pairing, linked: readonly Link[], repeats: ReadonlyMap<number, Copy>, books: Books, add: Add): FileSummary {
  const { a, b, name: file } = p;
  const { gone, fresh } = records(p, linked, books, add);
  const matched: Matched[] = [];
  for (const [key, j] of b.index.at) { const i = a.index.at.get(key); if (i !== undefined) matched.push({ key, i, j }); }
  const { shared, renamed } = columns(p, matched, add);
  const { edits, cells } = changes(p, matched, shared);
  const limit = routine(a.table.length);
  const many = limit + 1;
  const aligned = lists(p, matched, shared, edits, add);
  const loose: Part[] = [];
  const orders: Part[] = [];
  const hand: Edited[] = [];
  const loud: Edited[] = [];
  const usual: (Part & { normal: number; how: string })[] = [];
  const gaps: Part[] = [];
  const turning: (Part & { why: string })[] = [];
  /** Whether a column normally sees this many changes of this sort. Then they are listed and nobody is asked. */
  const everyday = (column: string, how: string, list: readonly Example[], least: number, most = Infinity): boolean => {
    books.write(file, `${column}\u0002${how}`, list.length);
    const normal = books.normal(file, `${column}\u0002${how}`);
    if (list.length < least || list.length >= most || list.length > USUAL * normal) return false;
    usual.push({ column, how, list, normal });
    return true;
  };
  const pending: Pending[] = [];
  const copied: (Part & { from: string })[] = [];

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
    /** A group of changes gets a line of its own when there are enough of them. Otherwise it stays with the everyday edits. */
    const tell = (part: readonly Example[], least: number, f: Pick<Finding, 'verdict' | 'kind' | 'title'> & Partial<Finding>): void => {
      if (part.length >= least) add({ file, columns: [column], count: part.length, keys: part.map((e) => e.key), examples: some(part), ...f });
      else if (part.length) loose.push({ column, list: part });
    };
    const source = repeats.get(cb);
    if (source) {
      // The linked file already says this. The decision belongs there, once, and not here again for every record.
      const same = list.filter((e) => original(source, true, b.index.at.get(e.key)!) === e.after.trim());
      if (same.length) copied.push({ column, from: source.link.to.name, list: same });
      list = without(list, same);
    }
    list = counters(file, column, list, add) ?? list;

    const arrived = list.filter((e) => blank(e.before) && !blank(e.after));
    // “NA” in a column that already says “NA” thousands of times is a value like any other.
    const vague = arrived.filter((e) => PLACEHOLDER.test(e.after.trim()));
    const dummies = vague.length >= REPEATS && uses(a.table, ca, new Set(vague.map((e) => e.after))) >= vague.length ? [] : vague;
    const filled = without(arrived, dummies);
    const empty = list.filter((e) => !blank(e.before) && blank(e.after));
    const { kept, where } = empty.length ? relocated(p, cb, empty) : { kept: [], where: '' };
    const emptied = without(empty, kept);
    if (!everyday(column, 'moved to another column', kept, many)) tell(kept, many, { verdict: 'ask', kind: 'relocated', title: `${plural(kept.length, 'value')} left this column but still stand in the same record`, detail: `Most of them can now be read in “${where}”. Nothing was lost, but anything that reads this column will miss them.` });
    tell(dummies, REPEATS, { verdict: 'ask', kind: 'placeholder', title: `${plural(dummies.length, 'blank cell')} now say ${listed([...new Set(dummies.map((e) => show(e.after.trim())))].slice(0, 3))}`, detail: 'A blank says the value is not known. This can be read as a real one.' });
    tell(filled, REPEATS, { verdict: 'keep', kind: 'filled', title: `${plural(filled.length, 'blank cell')} filled in`, detail: 'Nothing already published was overwritten. Whether the new values are right is a separate question.' });
    // A few cleared cells can be a normal month. Twenty are held however often it happens, unless the column loses and gains values all the time,
    // as the room a painting hangs in does. Before enough releases are known, this one has to show it: some records lost a value while others got one.
    books.write(file, `${column}\u0002filled`, filled.length);
    const turns = books.known ? books.often(file, `${column}\u0002emptied`) && books.often(file, `${column}\u0002filled`) : filled.length >= REPEATS && emptied.length <= USUAL * filled.length;
    const lost = books.normal(file, `${column}\u0002emptied`);
    const dashes = new Set(emptied.filter((e) => PLACEHOLDER.test(e.before.trim())).map((e) => e.before.trim()));
    const empties = dashes.size > 0 && emptied.filter((e) => dashes.has(e.before.trim())).length >= 0.9 * emptied.length;
    if (!everyday(column, 'emptied', emptied, REPEATS, turns ? Infinity : CELLS_EMPTIED) && emptied.length) {
      if (emptied.length < REPEATS) loose.push({ column, list: emptied });
      else if (empties && emptied.length >= CELLS_EMPTIED) turning.push({ column, list: emptied, why: `They said ${listed([...dashes].slice(0, 3).map(show))}. If that only stood for “not known”, nothing was lost.` });
      else if (turns) turning.push({ column, list: emptied, why: books.known ? `Values come and go in this column. ${lost ? `It normally loses ${n(lost)}` : 'Some months it loses none'}.` : `Values come and go in this column. ${plural(filled.length, 'other cell')} got one in this release.` });
      else gaps.push({ column, list: emptied });
    }

    let rest: readonly Example[] = list.filter((e) => blank(e.before) === blank(e.after));
    const state = aligned.get(cb);
    if (state) {
      // Blank places added to a list. The finding about lining up already covers the ones that now fit.
      const padded = rest.filter((e) => filledPlaces(e.before) === filledPlaces(e.after));
      const extra = padded.filter((e) => !state.mended.has(e.key));
      tell(extra, many, { verdict: 'ask', kind: 'spacing', title: `${plural(extra.length, 'list')} gained or lost blank places`, detail: 'The entries and their order did not change.' });
      rest = without(rest, padded);
    }
    const garbled = rest.filter((e) => GARBLED.test(e.after) && !GARBLED.test(e.before));
    if (garbled.length >= REPEATS) {
      tell(garbled, REPEATS, { verdict: 'hold', kind: 'garbled', title: `${plural(garbled.length, 'value')} are garbled`, detail: 'Letters or signs were replaced, as happens when a file is read or saved in the wrong encoding.' });
      rest = without(rest, garbled);
    }
    const rewritten = rest.filter((e) => REWRITTEN.test(e.after) && !REWRITTEN.test(e.before));
    if (rewritten.length >= REPEATS) {
      tell(rewritten, REPEATS, { verdict: 'hold', kind: 'spreadsheet', title: `${plural(rewritten.length, 'value')} look rewritten by a spreadsheet`, detail: 'Codes turn into dates or rounded numbers when a file is opened in a spreadsheet and saved again.' });
      rest = without(rest, rewritten);
    }
    const swapped = rest.filter((e) => reordered(e.before, e.after));
    if (swapped.length >= REPEATS) {
      orders.push({ column, list: swapped });
      rest = without(rest, swapped);
    }
    // The number of another record is not text. When the new one leads somewhere as well, the record moved, and cutting characters off it explains nothing.
    const link = rest.some((e) => /[|,;]/.test(e.before + e.after)) ? undefined : linked.find((l) => l.from === p && l.cb === cb && l.now?.real);
    const moved = link ? rest.filter(({ before, after }) => has(link.ib, after.trim()) && (has(link.ib, before.trim()) || has(link.ia, after.trim()))) : [];
    const led = moved.length > 0 && moved.length >= 0.9 * rest.length;
    // “1,234” and “1234” are the same number too. Numbers are never handed to the rules for text, which would see letters being cut off.
    const plain = (s: string): string => (THOUSANDS.test(s) ? s.replaceAll(',', '') : s);
    const equal = rest.filter((e) => NUMBER.test(plain(e.before)) && NUMBER.test(plain(e.after)) && alike(plain(e.before), plain(e.after)));
    const cut = without(rest, equal).filter((e) => NUMBER.test(e.before) && NUMBER.test(e.after) && shorter(e.before, e.after));
    tell(equal, many, { verdict: 'keep', kind: 'numbers', title: `${plural(equal.length, 'number')} are written differently`, detail: equal.every((e) => Number(plain(e.before)) === Number(plain(e.after))) ? 'Their values did not change.' : 'None of them changed by more than one part in a million.' });
    tell(cut, many, { verdict: 'hold', kind: 'numbers', title: `${plural(cut.length, 'number')} lost decimals`, detail: 'The digits that were cut off cannot be put back from this file.' });
    rest = without(without(rest, equal), cut);
    if (!rest.length) continue;

    const { explained, left } = led ? { explained: [], left: group(rest) } : peel(group(rest));
    for (const found of explained) pending.push({ ca, cb, found, broken: state?.broken ?? false, alone: !left.length && explained.length === 1, left: 0 });

    // What the rules leave behind: unusual characters first, then spacing, then edits made by people.
    const ruled = new Set(explained.flatMap((x) => x.members.flatMap((m) => m.rows)));
    const settled = new Set(explained.flatMap((x) => x.members.flatMap((m) => [...new Set(m.after)].filter((u) => !m.before.includes(u) && isMark(u.charCodeAt(0))))));
    const odd = firstSeen(p, ca, cb, list, ruled, settled, add);
    const open = left.filter((g) => !odd.has(g.rows[0]!));
    const spaced = spread(open.filter((g) => onlySpacing(g.before, g.after)));
    const stray = spaced.filter((e) => messy(e.after) && !messy(e.before));
    tell(without(spaced, stray), many, { verdict: 'keep', kind: 'spacing', title: 'Only the spacing changed' });
    tell(stray, many, { verdict: 'ask', kind: 'spacing', title: `${plural(stray.length, 'value')} gained spaces nobody can see`, detail: UNSEEN });

    const facts = open.filter((g) => !onlySpacing(g.before, g.after)).sort((x, y) => y.rows.length - x.rows.length);
    const people = spread(facts);
    if (everyday(column, '', people, many) || !people.length) continue;
    if (people.length >= many && !link) (facts.length >= 0.9 * people.length ? hand : loud).push({ column, list: people, facts });
    else tell(people, many, { verdict: 'ask', examples: facts.slice(0, 5).map((g) => ({ key: g.rows[0]!, before: g.before, after: g.after })), ...(link ? moves(link, people.length, facts) : edited(people.length, facts)) });
  }

  reach(p, matched, pending);
  for (const x of pending) rule(p, x, limit, add);
  reorder(file, orders, add);
  // Twenty or more are a loss of their own. A few cells here and there are one question for the whole file.
  const holes = twins(gaps);
  const big = holes.filter((g) => g.some((x) => x.list.length >= CELLS_EMPTIED));
  const small = holes.filter((g) => !big.includes(g)).flat().sort((x, y) => y.list.length - x.list.length);
  for (const parts of small.length ? [...big, small] : big) {
    const total = parts.reduce((t, x) => t + x.list.length, 0);
    const records = new Set(parts.flatMap((x) => x.list.map((e) => e.key))).size;
    add({ verdict: parts === small ? 'ask' : 'hold', kind: 'emptied', file, count: total, ...together(parts), title: `${plural(total, 'cell')} lost their value`, detail: parts.length > 1 ? `They belong to ${plural(records, 'record')}. ${tally(parts)}.` : '', examples: some(parts.flatMap((x) => x.list)) });
  }
  for (const { column, list, why } of turning) add({ verdict: 'ask', kind: 'emptied', file, columns: [column], count: list.length, keys: list.map((e) => e.key), title: `${plural(list.length, 'cell')} lost their value`, detail: why, examples: some(list) });
  repeated(p, copied, repeats, matched, add);
  // A new date changes the year, the period and the text beside them. Columns edited in the same records are one question,
  // and so are all edits made one at a time, where hardly any two are alike.
  const sets = twins([...loud, ...hand]);
  const single = sets.filter((g) => g.every((x) => hand.includes(x))).flat().sort((x, y) => y.list.length - x.list.length);
  for (const parts of [...sets.filter((g) => !g.every((x) => hand.includes(x))), ...(single.length ? [single] : [])]) {
    const total = parts.reduce((t, x) => t + x.list.length, 0);
    const top = ({ list, facts }: Edited): Example => { const g = facts[0]!; return { key: list.find((e) => e.before === g.before && e.after === g.after)!.key, before: g.before, after: g.after }; };
    const records = new Set(parts.flatMap((x) => x.list.map((e) => e.key))).size;
    if (parts.length === 1 && parts !== single) add({ verdict: 'ask', file, count: total, ...together(parts), examples: parts[0]!.facts.slice(0, 5).map((g) => ({ key: g.rows[0]!, before: g.before, after: g.after })), ...edited(total, parts[0]!.facts) });
    else add({ verdict: 'ask', kind: 'edits', file, count: total, ...together(parts), title: `${plural(total, 'edit')} that no rule explains`, detail: `${parts === single ? 'Hardly any two are alike.' : `Made together in ${plural(records, 'record')}.`}${parts.length > 1 ? ` ${tally(parts)}.` : ''}`, examples: parts.length > 1 ? parts.slice(0, 5).map(top) : some(parts[0]!.list) });
  }
  if (usual.length) {
    const total = usual.reduce((t, x) => t + x.list.length, 0);
    add({ verdict: 'routine', kind: 'usual', file, count: total, ...together(usual), title: `${plural(total, 'edit')}, no more than usual`, detail: usual.map((x) => `${x.column} ${n(x.list.length)}${x.how && ` ${x.how}`} (normally ${n(x.normal)})`).join(', '), examples: some(usual.flatMap((x) => x.list), 8) });
  }
  if (loose.length) {
    const parts = [...new Set(loose.map((x) => x.column))].map((column) => ({ column, list: loose.filter((x) => x.column === column).flatMap((x) => x.list) }));
    const all = parts.flatMap((x) => x.list);
    add({ verdict: 'routine', kind: 'edits', file, count: all.length, ...together(parts), title: plural(all.length, 'everyday edit'), detail: tally(parts), examples: some(all, 8) });
  }
  return { name: file, key: p.key, renamed, before: a.table.length, after: b.table.length, matched: matched.length, cells, added: fresh.length, gone: gone.length };
}

/** Records that left, records that arrived, and records nothing can refer to. */
function records(p: Pairing, linked: readonly Link[], books: Books, add: Add): { gone: string[]; fresh: string[] } {
  const { a, b, name: file, key: columns } = p;
  const minus = (x: Side, y: Side): string[] => [...x.index.at.keys(), ...x.index.repeated.keys()].filter((k) => !has(y.index, k));
  const gone = minus(a, b);
  const fresh = minus(b, a);
  books.write(file, GONE, gone.length);
  if (gone.length && b.table.length) {
    // Some files lose a few records in a hundred every month. That is still a question, but no longer an alarm.
    const normal = books.normal(file, GONE);
    const expected = gone.length <= USUAL * normal;
    const few = some(gone);
    const name = labels(a, few);
    const pointing = linked.filter((l) => l.to === p);
    const at = gone.map((k) => a.index.at.get(k)).filter((i) => i !== undefined);
    const still = pointing.reduce((t, l) => {
      const c = a.table.header.indexOf(l.of);
      const left = new Set(at.map((i) => a.table.cell(i, c).trim()));
      return t + (l.now?.missing ?? []).filter(([, k]) => left.has(k)).length;
    }, 0);
    // The runways of an airport that was removed go with it. That is one decision, not two.
    const owner = at.length === gone.length ? linked.find((l) => l.from === p && l.ca >= 0 && l.then?.real && at.every((i) => { const k = a.table.cell(i, l.ca).trim(); return k && has(l.ia, k) && !has(l.ib, k); })) : undefined;
    const orphans = owner ? ` They belonged to records that are gone from ${owner.to.name}.` : !pointing.length ? '' : still ? ` ${plural(still, 'record elsewhere still points', 'records elsewhere still point')} to ${gone.length === 1 ? 'it' : 'them'}.` : ` Nothing in this release still points to ${gone.length === 1 ? 'it' : 'them'}.`;
    add({
      verdict: gone.length / size(a.index) > ROWS_LOST && !expected ? 'hold' : 'ask', kind: 'rows-gone', file, count: gone.length, keys: gone,
      title: `${plural(gone.length, 'record is', 'records are')} gone`,
      detail: `${n(size(a.index))} records in the last release, ${n(size(b.index))} in this one.${columns.length ? '' : ' No column identifies the records in this file, so an edited record counts as one gone and one new.'}${expected ? ` This file normally loses ${n(normal)}.` : ''}${orphans}`,
      examples: few.map((k) => ({ key: k, before: name(k), after: '' })),
      ...(owner ? { with: owner.to.name } : {}),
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
    // An identifier used twice points at two records. Two columns that only happened to tell all records apart are not an identifier.
    // One or two more repeats are not news either in a column that already had some, unless another file leads here by it.
    const strict = p.given || (columns.length === 1 && (!a.index.repeated.size || twice.length >= REPEATS || linked.some((l) => l.to === p)));
    if (twice.length) add({ verdict: strict ? 'hold' : twice.length >= REPEATS ? 'ask' : 'routine', kind: 'keys-repeated', file, columns, count: twice.length, keys: twice, title: `${plural(twice.length, `value of “${key}” is`, `values of “${key}” are`)} used by more than one record`, detail: `For example ${some(twice, 3).join(', ')}.` });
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

/** Version numbers and edit dates are the record's own bookkeeping. They only matter when they run backwards. Undefined for any other column. */
function counters(file: string, column: string, list: readonly Example[], add: Add): readonly Example[] | undefined {
  const name = column.replaceAll('_', ' ');
  const number = VERSION.test(name);
  if (!number && !EDITED.test(name) && !list.every((e) => CLOCK.test(e.before) && CLOCK.test(e.after))) return undefined;
  const fits = (s: string): boolean => (number ? /^\d+(\.0)?$/.test(s) : /^\d{4}-\d\d-\d\d/.test(s));
  const both = list.filter((e) => fits(e.before) && fits(e.after));
  if (both.length < REPEATS || both.length < 0.95 * list.length) return undefined;
  const back = both.filter((e) => (number ? Number(e.after) < Number(e.before) : e.after < e.before));
  const out = new Set(both);
  const on = both.length - back.length;
  if (on) add({ verdict: 'routine', kind: 'counter', file, columns: [column], count: on, keys: both.filter((e) => !back.includes(e)).map((e) => e.key), title: `“${column}” ${number ? 'went up' : 'moved forward'} in ${plural(on, 'record')}` });
  if (back.length >= REPEATS) add({ verdict: 'ask', kind: 'counter', file, columns: [column], count: back.length, keys: back.map((e) => e.key), title: `“${column}” went backwards in ${plural(back.length, 'record')}`, detail: 'Older data may have been copied over newer.', examples: some(back) });
  else back.forEach((e) => out.delete(e));
  return list.filter((e) => !out.has(e));
}

/** Columns that repeat a linked file: what followed it, and what no longer agrees with it. */
function repeated(p: Pairing, copied: readonly (Part & { from: string })[], repeats: ReadonlyMap<number, Copy>, matched: readonly Matched[], add: Add): void {
  const { a, b, name: file } = p;
  const total = copied.reduce((t, c) => t + c.list.length, 0);
  if (total) {
    const files = [...new Set(copied.map((c) => c.from))];
    const examples = [...copied].sort((x, y) => y.list.length - x.list.length).slice(0, 3).flatMap((c) => some(c.list, 2));
    add({ verdict: total >= REPEATS ? 'keep' : 'routine', kind: 'copied', file, count: total, ...together(copied), title: `${plural(total, 'cell follows', 'cells follow')} ${listed(files)}`, detail: `${copied.map((c) => `“${c.column}” repeats ${c.from}: ${n(c.list.length)}`).join('. ')}. They agree with that file, so the decision belongs there.`, examples });
  }
  if (!repeats.size || !b.table.length) return;
  const last = new Map(matched.map((m) => [m.j, m.i]));
  const apart = new Map([...repeats].map(([cb]) => [cb, { known: 0, list: [] as Example[] }]));
  for (let j = 0; j < b.table.length; j++) {
    const cells = b.table.cells(j);
    for (const [cb, copy] of repeats) {
      const says = original(copy, true, j);
      const here = cells[cb]?.trim() ?? '';
      if (says === undefined || says === here) continue;
      const i = last.get(j);
      const ca = a.table.header.indexOf(b.table.header[cb]!);
      const at = apart.get(cb)!;
      if (i !== undefined && ca >= 0) { const said = original(copy, false, i); if (said !== undefined && said !== a.table.cell(i, ca).trim()) { at.known++; continue; } }
      at.list.push({ key: keyAt(b.table, j, b.index.columns), before: says, after: here });
    }
  }
  for (const [cb, { known, list }] of apart) {
    if (list.length < REPEATS) continue;
    const { link, of } = repeats.get(cb)!;
    const column = b.table.header[cb]!;
    const common = { kind: 'contradicts' as const, file, columns: [column], count: list.length, keys: list.map((e) => e.key), examples: some(list) };
    // Hawaii belongs to a country in North America and lies in Oceania. Where exceptions are common, a few more are not news.
    if (known >= list.length) add({ ...common, verdict: 'routine', title: `${plural(list.length, 'more record')} differ from ${link.to.name}`, detail: `“${column}” mostly repeats “${of}” from that file. ${n(known)} records already differed.` });
    else add({ ...common, verdict: 'ask', title: `${plural(list.length, 'record')} no longer agree with ${link.to.name}`, detail: `“${column}” repeats “${of}” from that file. Two files in this release now say different things.` });
  }
}

/** One finding over several columns still knows which records it touches in each. */
const together = (parts: readonly Part[]): Pick<Finding, 'columns' | 'keys' | 'per'> => {
  const per = parts.map((x) => x.list.map((e) => e.key));
  return { columns: parts.map((x) => x.column), keys: [...new Set(per.flat())], per };
};
const tally = (parts: readonly Part[]): string => parts.map((x) => `${x.column} ${n(x.list.length)}`).join(', ');

/** How many cells of a column already hold one of these values. */
function uses(table: Table, column: number, values: ReadonlySet<string>): number {
  let k = 0;
  for (let i = 0; i < table.length; i++) if (values.has(table.cell(i, column))) k++;
  return k;
}

/** Values that left a column and still stand in another cell of the same record, alone or as one entry of a list. They moved. */
function relocated({ b }: Pairing, column: number, list: readonly Example[]): { kept: Example[]; where: string } {
  const by = new Map<number, number>();
  const kept = list.filter((e) => {
    const text = e.before.trim();
    if (text.length < 3) return false;
    let found = false;
    b.table.cells(b.index.at.get(e.key)!).forEach((cell, c) => {
      if (c === column || !(cell.trim() === text || (cell.includes(text) && cell.split(/[|,;]/).some((x) => x.trim() === text)))) return;
      by.set(c, (by.get(c) ?? 0) + 1);
      found = true;
    });
    return found;
  });
  const [best] = [...by].sort((x, y) => y[1] - x[1])[0] ?? [-1];
  return { kept, where: b.table.header[best] ?? '' };
}

function without(list: readonly Example[], part: readonly Example[]): readonly Example[] {
  const out = new Set(part);
  return part.length ? list.filter((e) => !out.has(e)) : list;
}

/** Records that point to another record than before, such as villages given to a new district. */
function moves(link: Link, count: number, facts: readonly Counted[]): Pick<Finding, 'kind' | 'title' | 'detail'> {
  const to = [...new Set(facts.map((g) => g.after.trim()))];
  const opened = to.filter((k) => has(link.ib, k) && !has(link.ia, k)).length;
  const most = facts[0]!.rows.length;
  const kinds = facts.length === 1 ? 'It is the same move every time.' : most === 1 ? 'No two are alike.' : `${plural(facts.length, 'different move')}. The largest covers ${plural(most, 'record')}.`;
  const where = to.length === 1 ? `They all lead to ${show(to[0]!)} now, which ${opened ? 'is new in this release' : 'was already there'}.` : `${n(opened)} of the ${n(to.length)} destinations are new in this release.`;
  return { kind: 'moved', title: `${plural(count, 'record')} moved to another entry in ${link.to.name}`, detail: `${kinds} ${where}` };
}

function edited(count: number, facts: readonly Counted[]): Pick<Finding, 'kind' | 'title' | 'detail'> {
  const top = facts[0]?.rows.length ?? 0;
  return { kind: 'edits', title: `${plural(count, 'edit')} that no rule explains`, detail: facts.length === 1 ? 'It is the same edit every time.' : `${plural(facts.length, 'different change')}.${top >= REPEATS ? ` The most common is repeated in ${n(top)} records.` : ''}` };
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

/** A capital became a small letter in a text that was not all capitals. */
const lowered = (x: string, y: string): boolean => x !== y && x.toLowerCase() === y.toLowerCase() && x !== x.toUpperCase() && [...x].some((c, i) => c !== y[i] && c !== c.toLowerCase());

/** Say what a learned rule does, how it was tested and what it would lose. */
function rule(p: Pairing, x: Pending, limit: number, add: Add): void {
  const { found } = x;
  const { members, rules } = found;
  const merges = merged(members);
  const spacing = members.every((m) => onlySpacing(m.before, m.after));
  const stray = spacing && members.some((m) => messy(m.after) && !messy(m.before));
  const code = p.a.profile.code[x.ca]!;
  const learned = found.pairs - found.unseen;
  const chosen = x.left > SKIPPED * (found.rows + x.left);
  const gone = rules.map((r) => losses(r, members));
  const cut = gone.every((x) => x.cut);
  const glued = gone.every((x) => x.glued);
  // Capitals can be put back when the old text had nothing else. Once “McCoy” is “Mccoy”, nobody can tell.
  const flat = members.filter((m) => lowered(m.before, m.after)).length > SKIPPED * members.length;
  // Two spellings that became one are tidying. Two identifiers that became one are a loss.
  const harm = cut || glued || (merges > 0 && code);
  // Unless the old value can still be read in the same record.
  const probe = harm ? some(spread(members), 2000) : [];
  const { kept, where } = harm ? relocated(p, x.cb, probe) : { kept: [], where: '' };
  const stands = harm && !x.broken && kept.length >= 0.9 * probe.length;
  const lost = x.broken || (harm && !stands);
  const proven = found.unseen >= SAMPLE || (x.alone && found.unseen >= SUPPORT);
  // A rule that could not be tried on values it had not seen may ask, never hold or keep on its own word.
  const verdict: Verdict = lost ? (found.tried || x.broken ? 'hold' : 'ask') : (spacing && !stray) || (proven && !stray && !merges && !flat && !code && !chosen && !stands) ? 'keep' : found.rows > limit ? 'ask' : 'routine';
  const parts: string[] = [];
  if (stands) parts.push(`The old values can still be read in “${where}” of the same record.`);
  else if (cut) parts.push('What was cut off differs from record to record, so it cannot be put back from this file.');
  else if (glued) parts.push('Values that were separate now run together, and nothing in this file says where one ended.');
  if (merges) parts.push(`${plural(merges, 'new value stands', 'new values stand')} for more than one old value${cut || glued || stands ? '' : ', so the change cannot be undone from this file'}.`);
  if (flat) parts.push('Some capitals were lost that nobody can work out from the new text.');
  parts.push(found.tried ? `Learned from ${plural(learned, 'example')}, then matched ${plural(found.unseen, 'value')} it had not seen.` : `All ${n(found.pairs)} different changes follow it.`);
  if (spacing) parts.push(stray ? UNSEEN : 'Only the spacing changed.');
  if (members.some((m) => m.after.includes('\n') && !m.before.includes('\n'))) parts.push('Cells now contain line breaks, which will trip software that reads the file line by line.');
  if (rules.length > 1) {
    const c = counterexample(rules);
    parts.push(`${rules.length >= MOST_TIES ? `At least ${n(MOST_TIES)}` : n(rules.length)} rules fit equally well and agree on every value here.${c ? ` They would disagree on ${show(c.input)}.` : ''}`);
  }
  if (code && !lost) parts.push('This column looks like an identifier. Anything that stored the old values will stop matching.');
  if (x.left) parts.push(`${plural(x.left, 'other cell')} would change under the same rule and did not${chosen && !lost && !spacing ? ', so it was not applied everywhere' : ''}.`);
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

/** Columns that changed in the same way in the same records are one event. */
function twins<P extends Part>(parts: readonly P[]): P[][] {
  const left = [...parts].sort((x, y) => y.list.length - x.list.length);
  const out: P[][] = [];
  while (left.length) {
    const first = left.shift()!;
    const keys = new Set(first.list.map((e) => e.key));
    const same = left.filter((o) => o.list.filter((e) => keys.has(e.key)).length >= 0.9 * o.list.length);
    for (const t of same) left.splice(left.indexOf(t), 1);
    out.push([first, ...same]);
  }
  return out;
}

function reorder(file: string, orders: readonly Part[], add: Add): void {
  for (const parts of twins(orders)) {
    const [first] = parts as [Part];
    const lead = first.list.filter((e) => leader(e.before) !== leader(e.after)).length;
    add({
      verdict: 'ask', kind: 'order', file, count: first.list.length, ...together(parts),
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
  const candidates = [...shared].filter(([cb, ca]) => a.profile.list[ca] || b.profile.list[cb]);
  const moved = candidates.filter(([cb]) => edits[cb]!.length);
  const still = candidates.filter(([cb]) => !edits[cb]!.length);
  if (!moved.length) return out;
  const was = places(a.table, candidates.map(([, ca]) => ca));
  const now = places(b.table, candidates.map(([cb]) => cb));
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
    .filter((u) => !settled.has(u) && (SUSPECT.test(u) || (!ORDINARY.test(u) && edited.filter((e) => !ruled.has(e.key) && e.before && e.after.includes(u)).length >= REPEATS)));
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
  const list = listed(names);
  const one = names.length === 1;
  add({
    verdict: 'ask', kind: 'first-seen', file, columns: [b.table.header[cb]!], count: found.length, keys: found.map((e) => e.key),
    title: `${list.charAt(0).toUpperCase()}${list.slice(1)} ${one ? 'appears' : 'appear'} in this column for the first time`,
    detail: `${plural(found.length, 'record')}. Nothing in the last release used ${one ? 'it' : 'them'} here.`, examples: some(found),
  });
  return new Set(found.map((e) => e.key));
}
