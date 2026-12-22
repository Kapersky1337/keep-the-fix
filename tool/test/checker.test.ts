import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, index, pickKey } from '../src/table.ts';
import { FIXED, STAGE3, apply, counterexample, hunks, learn, peel, say, type Counted } from '../src/rules.ts';
import { check, reordered, type Finding, type Note, type Release, type Tally } from '../src/check.ts';
import { write } from '../src/release.ts';
import { events } from '../src/events.ts';

const csv = (rows: readonly (readonly string[])[]): string =>
  rows.map((r) => r.map((c) => (/[",\n\r]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(',')).join('\n') + '\n';
const compare = (a: readonly (readonly string[])[], b: readonly (readonly string[])[]): Note =>
  check({ name: 'a', tables: [new Table('t.csv', csv(a))] }, { name: 'b', tables: [new Table('t.csv', csv(b))] });
const only = (note: Note, kind: Finding['kind']): Finding => {
  const found = note.findings.filter((f) => f.kind === kind);
  assert.equal(found.length, 1, `${kind}: ${JSON.stringify(note.findings.map((f) => [f.verdict, f.kind, f.title]))}`);
  return found[0]!;
};
const word = (i: number): string => `${['oak', 'ash', 'elm', 'fir', 'yew', 'box', 'bay'][i % 7]} ${(i * 7919) % 10007}`;

test('CSV: quotes, commas, line breaks, CRLF, blank lines and a byte-order mark', () => {
  const t = new Table('t', '\ufeffid,name,note\r\n1,"a, b","say ""hi"""\r\n\r\n2,"two\nlines",\r\n3,5" x 7",end');
  assert.deepEqual(t.header, ['id', 'name', 'note']);
  assert.equal(t.length, 3);
  assert.deepEqual(t.cells(0), ['1', 'a, b', 'say "hi"']);
  assert.deepEqual(t.cells(1), ['2', 'two\nlines', '']);
  assert.deepEqual(t.cells(2), ['3', '5" x 7"', 'end']);
  assert.equal(new Table('t', '').length, 0);
});

test('keys: repeated and blank keys are counted and never paired', () => {
  const t = new Table('t', 'x,id\na,1\nb,2\nc,2\nd,\ne,3\n');
  const ix = index(t, [1]);
  assert.deepEqual([...ix.at.keys()], ['1', '3']);
  assert.equal(ix.repeated.get('2'), 2);
  assert.equal(ix.blank, 1);
  assert.deepEqual(pickKey(new Table('t', 'x,id\na,1\nb,2\nc,3\n'), new Table('t', 'x,id\na,1\n')), ['id']);
});

test('keys: two columns together, the whole record when nothing else will do, and never the line number', () => {
  const pairs = Array.from({ length: 400 }, (_, i) => [`${i + 1}`, `${100 + Math.floor(i / 20)}`, `${i % 20}`, `Ward ${i % 7}`]);
  const table = (rows: string[][]): Table => new Table('t.csv', csv([['S.No.', 'Town code', 'Ward code', 'Name'], ...rows]));
  const renumber = (rows: string[][]): string[][] => rows.map((r, i) => [`${i + 1}`, ...r.slice(1)]);
  assert.deepEqual(pickKey(table(pairs), table(pairs)), ['Town code', 'Ward code']);
  // One record removed near the top moves every line number below it. That is not 399 changes.
  const note = check({ name: 'a', tables: [table(pairs)] }, { name: 'b', tables: [table(renumber(pairs.filter((_, i) => i !== 3)))] });
  assert.equal(note.changes, 1);
  assert.deepEqual(note.findings.map((f) => [f.kind, f.count]), [['rows-gone', 1]]);
  const plain = compare([['a', 'b'], ...pairs.map((r) => [r[1]!, r[3]!])], [['a', 'b'], ...pairs.slice(1).map((r) => [r[1]!, r[3]!])]);
  assert.deepEqual(plain.files[0]!.key, []);
});

test('an export date written into every record is one line, not one change per record', () => {
  const rows = Array.from({ length: 900 }, (_, i) => [`${i}`, word(i), '2026-11-01']);
  const after = rows.map(([id, s], i) => [id!, i === 5 ? 'oak 1' : s!, '2026-12-01']);
  const note = compare([['id', 'v', 'exported'], ...rows], [['id', 'v', 'exported'], ...after]);
  assert.deepEqual(note.findings.map((f) => [f.verdict, f.kind, f.count]), [['routine', 'stamp', 900], ['routine', 'edits', 1]]);
});

test('the 39 edits of Stage 3 are all still here', () => {
  assert.equal(STAGE3.length, 39);
  assert.equal(new Set(STAGE3.map((e) => e.id)).size, 39);
  assert.equal(FIXED.length, 42);
});

test('Stage 3 result: four rules tie on the Met IDs and a counterexample separates them', () => {
  const sample = Array.from({ length: 128 }, (_, i) => {
    const before = i % 3 ? `${162000 + i}|${4000 + 7 * i}` : `${1000 + i}`;
    return { before, after: before.replaceAll('|', '').slice(0, -1) };
  });
  const found = learn(sample, STAGE3, false)!;
  assert.equal(found.hits, 128);
  assert.deepEqual(found.rules.map((r) => r.map((e) => e.id).join(' ')).sort(), ['delete-| drop-right-1', 'drop-right-1 delete-|', 'drop-right-1 keep-digits', 'keep-digits drop-right-1']);
  assert.equal(new Set(counterexample(found.rules)!.answers).size, 4);
  for (const r of found.rules) assert.equal(apply('162541|162542', r), '16254116254');
});

test('differences between two strings are found where they are', () => {
  const [h] = hunks('9 7/8 × 8in. (25 cm)', '9 7/8 × 8 in. (25 cm)');
  assert.equal(h!.ins, ' ');
  assert.equal(h!.right, 'in.');
  assert.deepEqual(hunks('same', 'same'), []);
});

test('a rule can use wording it was never given', () => {
  const pairs: Counted[] = Array.from({ length: 600 }, (_, i) => {
    const s = `${['gift', 'purchase', 'bequest', 'loan'][i % 4]} of ${word(i)}`;
    return { before: `Museum of Trees; ${s}`, after: s.charAt(0).toUpperCase() + s.slice(1), rows: [`${i}`] };
  });
  const { explained, left } = peel(pairs);
  assert.equal(explained.length, 1);
  assert.equal(left.length, 0);
  assert.equal(explained[0]!.unseen, 600 - 128);
  assert.match(say(explained[0]!.rules[0]!), /Museum of Trees; ” from the start, then capitalise/);
});

test('peeling: a hidden minority gets its own rule instead of being averaged away', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => [`${i}`, `${word(i)} in.`]);
  const after = rows.map(([id, s], i) => [id!, i % 20 ? s!.replace(' in.', ' inches') : s!.toUpperCase()]);
  const note = compare([['id', 'size'], ...rows], [['id', 'size'], ...after]);
  const rules = note.findings.filter((f) => f.kind === 'rule');
  assert.equal(rules.length, 2);
  assert.deepEqual(rules.map((r) => r.count).sort((a, b) => a - b), [100, 1900]);
});

test('a rule applied everywhere is a convention, a rule applied to some records is a decision', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => [`${i}`, `Promised gift of ${word(i)}`]);
  const apply = (upTo: number): Finding => only(compare([['id', 'v'], ...rows], [['id', 'v'], ...rows.map(([id, s], i) => [id!, i < upTo ? s!.replace('Promised gift', 'Gift') : s!])]), 'rule');
  assert.equal(apply(2950).verdict, 'keep');
  assert.equal(apply(2950).tested!.unreached, 50);
  assert.equal(apply(2700).verdict, 'ask');
  assert.match(apply(2700).detail, /300 other cells would change under the same rule and did not, so it was not applied everywhere\./);
});

test('a learned rule is worded in whole words', () => {
  const rows = Array.from({ length: 600 }, (_, i) => [`${i}`, `Ink on cardboard, ${word(i)}`]);
  const after = rows.map(([id, s]) => [id!, s!.replace('cardboard', 'paperboard')]);
  assert.equal(only(compare([['id', 'v'], ...rows], [['id', 'v'], ...after]), 'rule').title, 'Turn “cardboard” into “paperboard”');
});

test('Indian scripts: a rule never starts or ends inside a syllable', () => {
  const names = ['रामपुर', 'सीतापुर', 'कानपुर', 'नागपुर', 'जयपुर'];
  const rows = Array.from({ length: 800 }, (_, i) => [`${i}`, `${names[i % 5]!} ${(i * 7919) % 10007} खुर्द`]);
  const after = rows.map(([id, s]) => [id!, s!.replace(' खुर्द', ' (खुर्द)')]);
  const rule = only(compare([['id', 'v'], ...rows], [['id', 'v'], ...after]), 'rule');
  assert.equal(rule.verdict, 'keep');
  assert.equal(rule.count, 800);
  assert.equal(rule.title, 'Turn “खुर्द” into “(खुर्द)”');
});

test('a placeholder is not a value: blank places are not counted as filled in', () => {
  const rows = Array.from({ length: 500 }, (_, i) => [`${i}`, `${word(i)}|${word(i + 1)}`, i % 4 ? '' : 'after']);
  const after = rows.map(([id, who, role]) => [id!, who!, role ? 'after| ' : ' | ']);
  const note = compare([['object', 'artist name', 'prefix'], ...rows], [['object', 'artist name', 'prefix'], ...after]);
  assert.equal(only(note, 'lists-fixed').count, 500);
  assert.deepEqual(note.findings.map((f) => f.kind), ['lists-fixed']);
});

test('hold: a rule that turns different values into the same value', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => [`${i}`, `${10000 + i}`]);
  const after = rows.map(([id, s]) => [id!, s!.slice(0, -1)]);
  const rule = only(compare([['id', 'maker'], ...rows], [['id', 'maker'], ...after]), 'rule');
  assert.equal(rule.verdict, 'hold');
  assert.equal(rule.tested!.merges, 300);
});

test('hold: lists that no longer line up, keep: lists that now do', () => {
  const rows = Array.from({ length: 400 }, (_, i) => [`${i}`, `${word(i)}|${word(i + 1)}`, `${9000 + i}|${7000 + i}`, word(i)]);
  const after = rows.map(([id, who, ids, from]) => [id!, who!, ids!.replace('|', '').slice(0, -1), ` |${from!}`]);
  const note = compare([['object', 'artists', 'artist ids', 'nation'], ...rows], [['object', 'artists', 'artist ids', 'nation'], ...after]);
  assert.equal(only(note, 'lists-broken').count, 400);
  assert.equal(only(note, 'lists-fixed').count, 400);
  assert.equal(note.findings.find((f) => f.kind === 'rule' && f.columns[0] === 'artist ids')!.verdict, 'hold');
});

test('hold: links that point nowhere, an empty file, a third of the records gone', () => {
  const people = [['id', 'name'], ...Array.from({ length: 200 }, (_, i) => [`${500 + i}`, word(i)])];
  const works = [['id', 'title', 'artist_ids'], ...Array.from({ length: 600 }, (_, i) => [`${i}`, `Work ${i}`, i % 5 ? `${500 + (i % 200)}` : `${500 + (i % 200)}, ${500 + ((i + 1) % 200)}`])];
  const run = (p: string[][], w: string[][]): Note => check({ name: 'a', tables: [new Table('people.csv', csv(people)), new Table('works.csv', csv(works))] }, { name: 'b', tables: [new Table('people.csv', p.length ? csv(p) : ''), new Table('works.csv', csv(w))] });
  assert.equal(run(people, works).findings.length, 0);
  assert.equal(only(run(people.filter((r) => r[0] !== '507'), works), 'links-broken').count, works.filter((r) => /\b507\b/.test(r[2]!)).length);
  assert.equal(only(run([], works), 'file-empty').verdict, 'hold');
  const broken = (name: string) => ({ name, tables: [new Table('people.csv', csv(people.filter((r) => r[0] !== '507'))), new Table('works.csv', csv(works))] });
  assert.deepEqual(check(broken('a'), broken('b')).findings.map((f) => [f.verdict, f.kind]), [['open', 'links-still-broken']]);
  assert.equal(only(run(people, works.filter((_, i) => i === 0 || i % 3)), 'rows-gone').verdict, 'hold');
});

test('ask: the same entries in a new order, and nothing for a single word', () => {
  assert.equal(reordered('Andy Warhol, Rupert Jasen Smith', 'Rupert Jasen Smith, Andy Warhol'), true);
  assert.equal(reordered('Warhol', 'Lohraw'), false);
  const rows = Array.from({ length: 300 }, (_, i) => [`${i}`, `${word(i)}, ${word(i + 3)}`]);
  const after = rows.map(([id, s], i) => [id!, i < 12 ? s!.split(', ').reverse().join(', ') : s!]);
  const order = only(compare([['id', 'who'], ...rows], [['id', 'who'], ...after]), 'order');
  assert.equal(order.verdict, 'ask');
  assert.equal(order.count, 12);
});

test('ask: an invisible character arrives inside a clean-up', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => [`${i}`, `The Museum; gift of the ${word(i % 300)} Collection`]);
  const after = rows.map(([id, s], i) => [id!, (i % 100 ? s! : s!.replace(' Collection', '\u00a0Collection')).replace('The Museum; g', 'G')]);
  const note = compare([['id', 'credit'], ...rows], [['id', 'credit'], ...after]);
  assert.equal(only(note, 'rule').count, 1980);
  const odd = only(note, 'first-seen');
  assert.equal(odd.count, 20);
  assert.match(odd.title, /non-breaking space/i);
});

test('a renamed column is recognised by its values', () => {
  const rows = Array.from({ length: 200 }, (_, i) => [`${i}`, `${1800 + i}`]);
  const f = only(compare([['id', 'birth_date'], ...rows], [['id', 'begin_date'], ...rows]), 'column-renamed');
  assert.match(f.detail, /“birth_date” is now “begin_date”/);
});

test('a few edits by hand stay quiet, and the inputs are never changed', () => {
  const rows = Array.from({ length: 5000 }, (_, i) => [`${i}`, word(i)]);
  const after = rows.map(([id, s], i) => [id!, i % 1000 === 7 ? `old ${s}` : s!]);
  const text = csv([['id', 'v'], ...rows]);
  const a = new Table('t.csv', text);
  const note = check({ name: 'a', tables: [a] }, { name: 'b', tables: [new Table('t.csv', csv([['id', 'v'], ...after]))] });
  assert.deepEqual(note.findings.map((f) => f.verdict), ['routine']);
  assert.equal(a.text, text);
});

test('the note does not depend on the order of the records', () => {
  const rows = Array.from({ length: 1500 }, (_, i) => [`${i}`, `Lot ${word(i)} in. deep`]);
  const after = rows.map(([id, s]) => [id!, s!.replace('in.', ' in.')]);
  const one = compare([['id', 'v'], ...rows], [['id', 'v'], ...after]);
  const two = compare([['id', 'v'], ...[...rows].reverse()], [['id', 'v'], ...after]);
  const brief = (x: Note): unknown => x.findings.map((f) => [f.verdict, f.kind, f.count, f.title]);
  assert.deepEqual(brief(one), brief(two));
});

test('the written release keeps the fixes, puts back what was held, and passes a second check', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => [`${i}`, `${10000 + i}|${50000 + i}`, `${word(i)}, "${i}in."`, `${word(i)}|${word(i + 2)}`]);
  const head = ['id', 'maker ids', 'size', 'maker names'];
  const after = rows.filter((_, i) => i % 50).map(([id, ids, size, who]) => [id!, ids!.replace('|', '').slice(0, -1), size!.replace('in.', ' in.'), who!]);
  const a: Release = { name: 'a', tables: [new Table('t.csv', csv([head, ...rows]))] };
  const b: Release = { name: 'b', tables: [new Table('t.csv', csv([head, ...after]))] };
  const note = check(a, b);
  const held = note.findings.filter((f) => f.verdict === 'hold');
  assert.deepEqual(held.map((f) => f.kind).sort(), ['lists-broken', 'rows-gone', 'rule']);
  const written = write(a, b, note, held);
  const again = check(a, written);
  assert.deepEqual(again.findings.map((f) => [f.verdict, f.kind, f.count]), [['keep', 'rule', 2940]]);
  const t = written.tables[0]!;
  assert.equal(t.length, 3000);
  const at = index(t, [0]).at;
  for (const [id, ids, size] of rows) {
    const cells = t.cells(at.get(id!)!);
    assert.equal(cells[1], ids);
    assert.equal(cells[2], Number(id) % 50 ? size!.replace('in.', ' in.') : size);
  }
});

test('holding nothing back writes the new release character for character', () => {
  const file = (second: string): string => `id,v\r\n1,"a ""b"""\r\n2,${second}\r\n3,"c"\r\n`;
  const a: Release = { name: 'a', tables: [new Table('t.csv', file('y'))] };
  const b: Release = { name: 'b', tables: [new Table('t.csv', file('x'))] };
  const note = check(a, b);
  assert.equal(write(a, b, note, []).tables[0]!.text, file('x'));
  // Holding the one edit rewrites that record and leaves the others exactly as they were typed.
  assert.equal(write(a, b, note, note.findings).tables[0]!.text, file('y'));
});

test('an empty file and a renamed column can both be put back', () => {
  const rows = Array.from({ length: 200 }, (_, i) => [`${i}`, `${1800 + i}`]);
  const release = (name: string, head: string[], text?: string): Release => ({ name, tables: [new Table('t.csv', csv([head, ...rows])), new Table('u.csv', text ?? csv([['id', 'x'], ['1', 'a'], ['2', 'b']]))] });
  const a = release('a', ['id', 'birth_date']);
  const b = release('b', ['id', 'begin_date'], '');
  const note = check(a, b);
  const written = write(a, b, note, note.findings.filter((f) => f.verdict === 'hold'));
  assert.equal(check(a, written).findings.length, 0);
});

test('every heading restyled at once: the columns are recognised, and the names can be put back', () => {
  const rows = Array.from({ length: 700 }, (_, i) => [`${4000 + 3 * i}`, word(i), i % 9 ? 'Valid' : 'Merged']);
  const a: Release = { name: 'a', tables: [new Table('t.csv', csv([['Village Code', 'Village Name (In English)', 'Status'], ...rows]))] };
  const b: Release = { name: 'b', tables: [new Table('t.csv', csv([['village_code', 'villageNameInEnglish', 'state_of_entry'], ...rows]))] };
  const note = check(a, b);
  assert.deepEqual(note.findings.map((f) => [f.verdict, f.kind, f.count]), [['hold', 'column-renamed', 3]]);
  assert.equal(note.changes, 0);
  assert.deepEqual(write(a, b, note, note.findings).tables[0]!.header, ['Village Code', 'Village Name (In English)', 'Status']);
  // An identifier under an unrelated name is found by its values.
  const c: Release = { name: 'c', tables: [new Table('t.csv', csv([['LGD ref', 'Label', 'Status'], ...rows.slice(3)]))] };
  const other = check(a, c);
  assert.equal(only(other, 'rows-gone').count, 3);
  assert.equal(only(other, 'column-renamed').count, 2);
});

/** A small register: villages point to districts and repeat their names, as many real registers do. */
const register = (o: { rename?: boolean; stale?: number; move?: number; drop?: string } = {}): Release => {
  const district = (i: number): string => (o.rename && i === 4 ? 'Ahilyanagar' : i === 4 ? 'Ahmednagar' : `District ${word(i)}`);
  const districts = Array.from({ length: 40 }, (_, i) => [`${i + 1}`, `${1 + (i % 9)}`, district(i)]).filter((r) => r[0] !== o.drop);
  if (o.move) districts.push(['41', '1', 'New District']);
  const villages = Array.from({ length: 4000 }, (_, i) => {
    const d = o.move && i % 40 === 7 && i < o.move * 40 ? 40 : i % 40;
    const name = d === 40 ? 'New District' : o.stale && d === 4 && i < o.stale * 40 ? 'Ahmednagar' : district(d);
    return [`${i + 1}.0`, `${5000 + 3 * i}`, `${1 + (i % 7)}`, word(i), `${d + 1}`, name];
  });
  return { name: 'r', tables: [new Table('districts.csv', csv([['District Code', 'District Version', 'District Name'], ...districts])), new Table('villages.csv', csv([['S.No.', 'Village Code', 'Village Version', 'Village Name', 'District Code', 'District Name'], ...villages]))] };
};

test('a name copied into another file is decided once, where it comes from', () => {
  const note = check(register(), register({ rename: true }));
  const copied = only(note, 'copied');
  assert.deepEqual([copied.verdict, copied.file, copied.count], ['keep', 'villages.csv', 100]);
  assert.match(copied.detail, /“District Name” repeats districts\.csv: 100/);
  assert.deepEqual(note.findings.map((f) => f.kind).sort(), ['copied', 'edits']);
});

test('ask: two files in one release that no longer agree', () => {
  const f = only(check(register(), register({ rename: true, stale: 30 })), 'contradicts');
  assert.deepEqual([f.verdict, f.file, f.count], ['ask', 'villages.csv', 30]);
  assert.deepEqual([f.examples[0]!.before, f.examples[0]!.after], ['Ahilyanagar', 'Ahmednagar']);
});

test('ask: records that moved to another parent are reported as a move', () => {
  const f = only(check(register(), register({ move: 60 })), 'moved');
  assert.deepEqual([f.verdict, f.count, f.columns], ['ask', 60, ['District Code']]);
  assert.equal(f.detail, 'It is the same move every time. They all lead to “41” now, which is new in this release.');
});

test('small numbers are not links, and a removed record says whether anything still points to it', () => {
  // District codes run from 1 to 40, so every version number is one of them by chance.
  assert.equal(check(register(), register()).findings.length, 0);
  const note = check(register(), register({ drop: '7' }));
  assert.deepEqual(note.findings.filter((f) => f.kind === 'links-broken').map((f) => [f.columns[0], f.count]), [['District Code', 100]]);
  // Records are named by their own name, not by their district's.
  assert.match(note.findings.find((f) => f.kind === 'links-broken')!.examples[0]!.before, /^(oak|ash|elm|fir|yew|box|bay) /);
  assert.match(only(note, 'rows-gone').detail, /100 records elsewhere still point to it\./);
});

test('line numbers are ignored even when they start again for every part of the file', () => {
  const rows = Array.from({ length: 900 }, (_, i) => [`${(i % 300) + 1}.0`, `${70000 + 7 * i}`, word(i)]);
  const cut = rows.filter((_, i) => i !== 10).map((r, i) => [`${(i < 299 ? i : (i + 1) % 300) + 1}.0`, r[1]!, r[2]!]);
  const note = compare([['S.No.', 'code', 'name'], ...rows], [['S.No.', 'code', 'name'], ...cut]);
  assert.deepEqual(note.findings.map((f) => [f.kind, f.count]), [['rows-gone', 1]]);
});

test('version numbers are bookkeeping until they run backwards', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => [`${9000 + i}`, word(i), `${3 + (i % 5)}`]);
  const turn = (by: (i: number) => number) => rows.map(([id, v, k], i) => [id!, v!, `${Number(k) + by(i)}`]);
  const run = (by: (i: number) => number): unknown => compare([['id', 'v', 'row_version'], ...rows], [['id', 'v', 'row_version'], ...turn(by)]).findings.map((f) => [f.verdict, f.kind, f.count]);
  assert.deepEqual(run((i) => (i < 400 ? 1 : 0)), [['routine', 'counter', 400]]);
  assert.deepEqual(run((i) => (i < 400 ? 1 : i < 440 ? -1 : 0)), [['ask', 'counter', 40], ['routine', 'counter', 400]]);
});

test('capitals: a whole column restyled is one rule', () => {
  const rows = Array.from({ length: 1200 }, (_, i) => [`${i}`, `NORTH ${word(i)} (EAST)-WARD`.toUpperCase()]);
  const after = rows.map(([id, s]) => [id!, s!.toLowerCase().replace(/(^|[ (-])[a-z]/g, (x) => x.toUpperCase())]);
  const f = only(compare([['id', 'v'], ...rows], [['id', 'v'], ...after]), 'rule');
  assert.deepEqual([f.verdict, f.count, f.title], ['keep', 1200, 'Capitalise every word']);
});

test('hold: text cut off every record, although no two values became the same', () => {
  const rows = Array.from({ length: 1500 }, (_, i) => [`${i}`, `${word(i)} ${'abcdefghijk'[i % 11]}`]);
  const after = rows.map(([id, s]) => [id!, s!.slice(0, -2)]);
  const f = only(compare([['id', 'v'], ...rows], [['id', 'v'], ...after]), 'rule');
  assert.equal(f.verdict, 'hold');
  assert.match(f.detail, /What was cut off differs from record to record/);
  // The same words taken off every record can be put back, so nothing is lost.
  const same = compare([['id', 'v'], ...rows.map(([id, s]) => [id!, `${s} (part)`])], [['id', 'v'], ...rows]);
  assert.equal(only(same, 'rule').verdict, 'keep');
});

test('ask: two spellings that became one are tidying, not a loss', () => {
  const rows = Array.from({ length: 1000 }, (_, i) => [`${i}`, `Station ${word(i >> 1)} ${i % 2 ? 'Rd.' : 'Rd'}`]);
  const after = rows.map(([id, s]) => [id!, s!.replace(/Rd\.?/, 'Road')]);
  const rules = compare([['id', 'v'], ...rows], [['id', 'v'], ...after]).findings.filter((f) => f.kind === 'rule');
  assert.deepEqual(rules.map((f) => f.verdict), ['ask']);
  assert.match(rules[0]!.detail, /500 new values stand for more than one old value/);
});

test('ask: a blank that turns into a zero is not a value', () => {
  const rows = Array.from({ length: 800 }, (_, i) => [`${i}`, i % 4 ? `${40000 + i}` : '']);
  const run = (into: (i: number) => string): Note => compare([['id', 'census'], ...rows], [['id', 'census'], ...rows.map(([id, v], i) => [id!, v || into(i)])]);
  assert.deepEqual(run(() => '0').findings.map((f) => [f.verdict, f.kind, f.count, f.title]), [['ask', 'placeholder', 200, '200 blank cells now say “0”']]);
  assert.deepEqual(run((i) => `${90000 + i}`).findings.map((f) => [f.verdict, f.kind, f.count]), [['keep', 'filled', 200]]);
});

test('spaces nobody can see are a question, tidying them away is not', () => {
  const rows = Array.from({ length: 900 }, (_, i) => [`${i}`, `Village ${word(i)}`]);
  const loose = rows.map(([id, s], i) => [id!, i % 2 ? `${s} ` : s!]);
  const added = only(compare([['id', 'v'], ...rows], [['id', 'v'], ...loose]), 'rule');
  assert.deepEqual([added.verdict, added.count, added.title], ['ask', 450, 'Put a space at the end']);
  assert.equal(only(compare([['id', 'v'], ...loose], [['id', 'v'], ...rows]), 'rule').verdict, 'keep');
});

test('a handful of different changes that one plain edit accounts for is not “unexplained”', () => {
  const rows = Array.from({ length: 600 }, (_, i) => [`${i}`, `0${1 + (i % 9)}`]);
  const f = only(compare([['id', 'zone'], ...rows], [['id', 'zone'], ...rows.map(([id, v]) => [id!, v!.slice(1)])]), 'rule');
  assert.deepEqual([f.verdict, f.count], ['ask', 600]);
  assert.match(f.detail, /^All 9 different changes follow it\./);
});

test('ask: a few titles cut in the same way are noticed among everyday edits', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => [`${i}`, i % 300 ? `Study ${word(i)}` : `Untitled (${word(i)})`]);
  const f = only(compare([['id', 'title'], ...rows], [['id', 'title'], ...rows.map(([id, s]) => [id!, s!.startsWith('Untitled') ? 'Untitled' : s!])]), 'rule');
  assert.deepEqual([f.verdict, f.count, f.title], ['ask', 10, 'Keep what comes before the first space']);
  assert.match(f.detail, /What was cut off differs from record to record/);
});

test('numbers: lost decimals are held, the same number written differently is not', () => {
  const rows = Array.from({ length: 1000 }, (_, i) => [`${7000 + i}`, `${(12.004567 + i * 0.01).toFixed(6)}`, `${i}.50`]);
  const note = compare([['id', 'latitude', 'height'], ...rows], [['id', 'latitude', 'height'], ...rows.map(([id, lat, h]) => [id!, Number(lat).toFixed(2), `${Number(h)}`])]);
  assert.deepEqual(note.findings.map((f) => [f.verdict, f.kind, f.columns[0], f.count]), [['hold', 'numbers', 'latitude', 1000], ['keep', 'numbers', 'height', 1000]]);
});

test('hold: text garbled by a wrong encoding, even when it happens to every record in the same way', () => {
  const rows = Array.from({ length: 1200 }, (_, i) => [`${i}`, `${word(i)} × 8 in.`, i % 3 ? `Café ${word(i)}` : `रामपुर ${word(i)}`]);
  const wrong = (s: string): string => Buffer.from(s, 'utf8').toString('latin1');
  const note = compare([['id', 'size', 'name'], ...rows], [['id', 'size', 'name'], ...rows.map(([id, a, b]) => [id!, wrong(a!), wrong(b!)])]);
  assert.deepEqual(note.findings.map((f) => [f.verdict, f.kind, f.columns[0], f.count]), [['hold', 'garbled', 'size', 1200], ['hold', 'garbled', 'name', 1200]]);
  assert.equal(compare([['id', 'v'], ...rows.map(([id, , b]) => [id!, wrong(b!)])], [['id', 'v'], ...rows.map(([id, , b]) => [id!, b!])]).findings.some((f) => f.verdict === 'hold'), false);
});

test('hold: harm that is applied so evenly that it looks like a tidy rule', () => {
  const rows = Array.from({ length: 900 }, (_, i) => [`${i}`, `${word(i)}|${word(i + 5)}`, `Letter from the ${word(i)} estate to ${word(i * 3)} about ${word(i + 9)}`]);
  const note = compare([['id', 'subjects', 'title'], ...rows], [['id', 'subjects', 'title'], ...rows.map(([id, a, b]) => [id!, a!.replace('|', ''), b!.slice(0, 30)])]);
  const [subjects, title] = ['subjects', 'title'].map((c) => note.findings.find((f) => f.kind === 'rule' && f.columns[0] === c)!);
  assert.deepEqual([subjects!.verdict, subjects!.title], ['hold', 'Remove every “|”']);
  assert.match(subjects!.detail, /now run together, and nothing in this file says where one ended/);
  assert.deepEqual([title!.verdict, title!.title, title!.count], ['hold', 'Keep only the first 30 characters', 900]);
});

test('ask: capitals that cannot be worked out again', () => {
  const rows = Array.from({ length: 900 }, (_, i) => [`${i}`, `Portrait of ${['McCoy', 'de Kooning', 'Van Gogh', 'O’Keeffe'][i % 4]} ${(i * 7919) % 10007}`]);
  const lower = (r: string[][]): string[][] => r.map(([id, s]) => [id!, s!.toLowerCase()]);
  assert.equal(only(compare([['id', 'v'], ...rows], [['id', 'v'], ...lower(rows)]), 'rule').verdict, 'ask');
  // All capitals to all small letters can be turned round again.
  const loud = rows.map(([id, s]) => [id!, s!.toUpperCase()]);
  assert.equal(only(compare([['id', 'v'], ...loud], [['id', 'v'], ...lower(rows)]), 'rule').verdict, 'keep');
});

test('numbers: thousands separators are a way of writing', () => {
  const rows = Array.from({ length: 700 }, (_, i) => [`${i}`, (1234 + 7 * i).toLocaleString('en-US')]);
  assert.deepEqual(compare([['id', 'people'], ...rows], [['id', 'people'], ...rows.map(([id, v]) => [id!, v!.replace(',', '')])]).findings.map((f) => [f.verdict, f.kind, f.count]), [['keep', 'numbers', 700]]);
});

test('hold: codes that a spreadsheet turned into dates and rounded numbers', () => {
  const rows = Array.from({ length: 900 }, (_, i) => [`${i}`, i % 60 ? `${word(i)}-${i}` : `${1 + (i / 60) % 12}-${1 + i / 60}`, `${162541000000 + i * 7919}`]);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const spoiled = rows.map(([id, shelf, barcode]) => {
    const date = /^(\d+)-(\d+)$/.exec(shelf!);
    return [id!, date ? `${date[2]}-${months[Number(date[1]) - 1]}` : shelf!, Number(barcode).toExponential(5).replace('e', 'E')];
  });
  const note = compare([['id', 'shelf', 'barcode'], ...rows], [['id', 'shelf', 'barcode'], ...spoiled]);
  assert.deepEqual(note.findings.map((f) => [f.verdict, f.kind, f.columns[0], f.count]), [['hold', 'spreadsheet', 'barcode', 900], ['hold', 'spreadsheet', 'shelf', 15]]);
});

test('“NA” is a value where the column already uses it, and a placeholder where it does not', () => {
  const table = (fill: string, na: number): string[][] => [['id', 'continent'], ...Array.from({ length: 900 }, (_, i) => [`${i}`, i % 45 === 0 ? fill : i % 45 <= na ? 'NA' : 'EU'])];
  assert.equal(compare(table('', 20), table('NA', 20)).findings[0]!.kind, 'filled');
  assert.equal(compare(table('', 0), table('NA', 0)).findings[0]!.kind, 'placeholder');
});

test('edits made one at a time are one question, and holding them back leaves other changes alone', () => {
  const head = ['id', 'title', 'place', 'credit'];
  const rows = Array.from({ length: 2000 }, (_, i) => [`${i}`, `Study of ${word(i)} ${i}`, `${word(i + 3)} ${i * 3}`, `Gift of ${word(i)}`]);
  // Records 0 to 39 have a new title, 20 to 69 a new place, and every credit line loses “Gift of ”.
  const next = rows.map(([id, t, p, c], i) => [id!, i < 40 ? `${word(i * 7)} by ${word(i * 11)} ${i}` : t!, i >= 20 && i < 70 ? `${word(i * 5)}, ${word(i * 13)} ${i}` : p!, c!.slice(8)]);
  const release = (name: string, body: string[][]): Release => ({ name, tables: [new Table('works.csv', csv([head, ...body]))] });
  const before = release('before', rows);
  const after = release('after', next);
  const note = check(before, after);
  const f = only(note, 'edits');
  assert.deepEqual([f.verdict, f.count, f.columns, f.detail], ['ask', 90, ['place', 'title'], 'Hardly any two are alike. place 50, title 40.']);
  const out = write(before, after, note, [f]).tables[0]!;
  // Record 5 gets its old title back. Its credit line, which nobody held, keeps the new wording.
  assert.deepEqual(out.cells(5), [rows[5]![0], rows[5]![1], rows[5]![2], next[5]![3]]);
  assert.equal(check({ name: 'x', tables: [out] }, after).findings.filter((x) => x.kind === 'edits').reduce((t, x) => t + x.count, 0), 90);
});

test('one edit made in several columns and files is one question', () => {
  const rows = (k: number): string[][] => Array.from({ length: 700 }, (_, i) => [`${k}-${i}`, `${20000 * (k - 1) + (37 * i + 5) % 9973}`.padStart(6, '0'), `${200000 * (k - 1) + (91 * i + 3) % 99991}`.padStart(7, '0')]);
  const release = (name: string, change: (s: string) => string): Release => ({ name, tables: [1, 2].map((k) => new Table(`${k}.csv`, csv([['id', 'census a', 'census b'], ...rows(k).map(([id, a, b]) => [id!, change(a!), change(b!)])]))) });
  const note = check(release('before', (s) => s), release('after', (s) => s.replace(/^0+/, '')));
  assert.equal(note.findings.length, 4);
  const list = events(note.findings);
  assert.deepEqual(list.map((e) => [e.verdict, e.title, e.spread, e.findings.length]), [['ask', 'Drop leading zeros', '4 columns in 2 files', 4]]);
  assert.equal(list[0]!.count, note.findings.reduce((t, f) => t + f.count, 0));
});

test('numbers: digits nobody could measure are not a loss', () => {
  const rows = Array.from({ length: 900 }, (_, i) => [`${i}`, `${Math.fround(34.3426 + i * 0.0137)}`]);
  const f = only(compare([['id', 'latitude'], ...rows], [['id', 'latitude'], ...rows.map(([id, v]) => [id!, Number(v).toFixed(6)])]), 'numbers');
  assert.deepEqual([f.verdict, f.detail], ['keep', 'None of them changed by more than one part in a million.']);
});

test('a value that only moved to another column of its record is not lost', () => {
  const rows = Array.from({ length: 1000 }, (_, i) => [`${i}`, `K${1000 + i}`, i % 5 ? '' : `field ${i}`]);
  const next = rows.map(([id, code, words], i) => [id!, i < 60 ? '' : code!, i < 50 ? [words, code].filter(Boolean).join(', ') : words!]);
  const note = compare([['id', 'gps_code', 'keywords'], ...rows], [['id', 'gps_code', 'keywords'], ...next]);
  const f = only(note, 'relocated');
  assert.deepEqual([f.verdict, f.count, f.title], ['ask', 50, '50 values left this column but still stand in the same record']);
  assert.match(f.detail, /in “keywords”/);
  // The other ten are really gone.
  const lost = only(note, 'emptied');
  assert.deepEqual([lost.verdict, lost.count], ['ask', 10]);
});

test('links: to any unique code, and to a minority of the records when the name says so', () => {
  const airports = Array.from({ length: 1000 }, (_, i) => [`${6000 + 7 * i}`, `K${word(i).slice(0, 1).toUpperCase()}${i}`, `Field ${word(i)}`]);
  // Three hundred of the thousand airports have a runway on file.
  const runways = Array.from({ length: 300 }, (_, i) => [`${90000 + i}`, airports[i * 3]![0]!, airports[i * 3]![1]!, `${900 + (i * 37) % 2000}`]);
  const release = (name: string, a: string[][], r: string[][]): Release => ({ name, tables: [new Table('airports.csv', csv([['id', 'ident', 'name'], ...a])), new Table('runways.csv', csv([['id', 'airport_ref', 'airport_ident', 'length'], ...r]))] });
  // Ninety idents change in both files. Two airports disappear, and the runways of only one of them do.
  const fresh = (s: string): string => `US-${s}`;
  const a = airports.map(([id, ident, name], i) => [id!, i % 11 === 0 ? fresh(ident!) : ident!, name!]).filter((_, i) => i !== 300 && i !== 600);
  const r = runways.map(([id, ref, ident, l], i) => [id!, ref!, (i * 3) % 11 === 0 ? fresh(ident!) : ident!, l!]).filter((_, i) => i !== 100);
  const note = check(release('before', airports, runways), release('after', a, r));
  assert.deepEqual(note.findings.filter((f) => f.kind === 'links-broken').map((f) => [f.verdict, f.columns[0], f.count]), [['hold', 'airport_ref', 1]]);
  assert.equal(only(note, 'copied').verdict, 'keep');
  const gone = note.findings.filter((f) => f.kind === 'rows-gone');
  assert.deepEqual(gone.map((f) => [f.file, f.count, f.with]), [['airports.csv', 2, undefined], ['runways.csv', 1, 'airports.csv']]);
  assert.match(gone[1]!.detail, /They belonged to records that are gone from airports\.csv/);
  assert.equal(events(note.findings).filter((e) => e.kind === 'rows-gone').length, 1);
});

test('a normal month of edits is not a question, an unusual one is, and a loss never becomes normal', () => {
  const rows = Array.from({ length: 5000 }, (_, i) => [`${i}`, `${word(i)} Field ${i}`, `K${i}`]);
  const month = (k: number, edits: number, lost: number): Release => ({ name: `${k}`, tables: [new Table('airports.csv', csv([['id', 'name', 'code'], ...rows.map(([id, name, code], i) => [id!, i % 40 === k && i / 40 < edits ? `${word(i * k + 3)} ${word(i + k)} ${k}` : name!, i % 40 === k && i / 40 < lost ? '' : code!])]))] });
  const past: Tally[] = [];
  for (let k = 1; k <= 8; k++) past.push(check(month(0, 0, 0), month(k, 60, 0)).tally);
  const now = check(month(0, 0, 0), month(9, 100, 0), { past });
  assert.deepEqual(now.findings.map((f) => [f.verdict, f.kind, f.count]), [['routine', 'usual', 100]]);
  assert.equal(now.findings[0]!.detail, 'name 100 (normally 60)');
  assert.equal(only(check(month(0, 0, 0), month(9, 100, 0)), 'edits').verdict, 'ask');
  assert.equal(only(check(month(0, 0, 0), month(9, 100, 0), { past: past.map(() => ({ 'airports.csv\u0002name\u0002': 20 })) }), 'edits').verdict, 'ask');
  assert.equal(only(check(month(0, 0, 0), month(9, 60, 40), { past }), 'emptied').verdict, 'hold');
});

test('headings written with a space before the quote are read without it', () => {
  assert.deepEqual(new Table('t', 'id, "threadRef", "body"\n1,2,"a, b"\n').header, ['id', 'threadRef', 'body']);
});

test('two files that repeat each other: the question is asked once, not passed round in a circle', () => {
  const rows = Array.from({ length: 600 }, (_, i) => [`A${4000 + i}`, `${word(i)} hall ${i}`]);
  const release = (name: string, change: (s: string) => string): Release => ({ name, tables: ['rooms.csv', 'signs.csv'].map((f) => new Table(f, csv([['room code', 'label'], ...rows.map(([c, l]) => [c!, change(l!)])]))) });
  const note = check(release('before', (s) => s), release('after', (s) => `${s} (ground floor)`));
  assert.deepEqual(note.findings.map((f) => [f.kind, f.file, f.count]).sort(), [['copied', 'signs.csv', 600], ['rule', 'rooms.csv', 600]]);
});

test('cells cleared in the same records are one question, and a few a month can be normal', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => [`${i}`, `${900 + i}`, `${20 + i % 9}`, `Surface ${word(i)}`]);
  const cleared = (k: number, from: number) => rows.map(([id, l, w, s], i) => (i >= from && i < from + k ? [id!, '', '', s!] : [id!, l!, w!, s!]));
  const head = ['id', 'length', 'width', 'surface'];
  const f = only(compare([head, ...rows], [head, ...cleared(9, 0)]), 'emptied');
  assert.deepEqual([f.verdict, f.count, f.columns, f.detail], ['ask', 18, ['length', 'width'], 'They belong to 9 records. length 9, width 9.']);
  const past = Array.from({ length: 6 }, () => ({ 'things.csv\u0002length\u0002emptied': 7, 'things.csv\u0002width\u0002emptied': 7 }));
  const release = (name: string, r: string[][]): Release => ({ name, tables: [new Table('things.csv', csv([head, ...r]))] });
  assert.deepEqual(check(release('a', rows), release('b', cleared(9, 0)), { past }).findings.map((x) => [x.verdict, x.kind]), [['routine', 'usual']]);
  assert.equal(only(check(release('a', rows), release('b', cleared(20, 0)), { past }), 'emptied').verdict, 'hold');
});

test('a column with known exceptions may gain a few more, one without may not', () => {
  const countries = Array.from({ length: 40 }, (_, i) => [`${word(i).slice(0, 1).toUpperCase()}${i}`, ['Europe', 'Asia', 'Africa', 'Oceania', 'Antarctica'][i % 5]!]);
  const airports = (exceptions: number) => Array.from({ length: 4000 }, (_, i) => [`${7000 + i}`, countries[i % 40]![0]!, i < exceptions ? 'America' : countries[i % 40]![1]!]);
  const release = (name: string, exceptions: number): Release => ({ name, tables: [new Table('countries.csv', csv([['country', 'continent'], ...countries])), new Table('airports.csv', csv([['id', 'country', 'continent'], ...airports(exceptions)]))] });
  assert.equal(only(check(release('a', 0), release('b', 25)), 'contradicts').verdict, 'ask');
  const f = only(check(release('a', 30), release('b', 55)), 'contradicts');
  assert.deepEqual([f.verdict, f.title], ['routine', '25 more records differ from countries.csv']);
});

test('links: a serial number is not something other files point to', () => {
  // Codes run from 101 with gaps, serial numbers from 1. Dropping two districts shifts every serial number after them.
  const districts = Array.from({ length: 300 }, (_, i) => [`${1 + i + Math.floor(i / 50)}`, `District ${word(i)}`]);
  const villages = Array.from({ length: 3000 }, (_, i) => [`${50000 + i}`, districts[i % 298]![0]!, `Village ${word(i)}`]);
  const release = (name: string, d: string[][]): Release => ({ name, tables: [
    new Table('districts.csv', csv([['S.No.', 'District Code', 'District Name'], ...d.map((r, i) => [`${i + 1}`, ...r])])),
    new Table('villages.csv', csv([['Village Code', 'District Code', 'Village Name'], ...villages])),
  ] });
  const note = check(release('before', districts), release('after', districts.slice(0, 298)));
  assert.deepEqual(note.findings.map((f) => [f.verdict, f.kind, f.count]), [['ask', 'rows-gone', 2]]);
  assert.match(note.findings[0]!.detail, /Nothing in this release still points to them/);
});

test('text cut in the middle of a word is a loss, even when the letter that went also stands elsewhere', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => [`${i}`, `Gift of ${word(i)} and the ${word(i + 5)} estate of ${['Martin', 'Agnes', 'Robert', 'Alma'][i % 4]}`]);
  const cut = (k: number) => rows.map(([id, s], i) => [id!, i % 23 === 0 && i / 23 < k ? s!.slice(0, -1) : s!]);
  const few = only(compare([['id', 'credit'], ...rows], [['id', 'credit'], ...cut(12)]), 'rule');
  assert.deepEqual([few.verdict, few.count], ['ask', 12]);
  const many = only(compare([['id', 'credit'], ...rows], [['id', 'credit'], ...cut(120)]), 'rule');
  assert.deepEqual([many.verdict, many.count], ['hold', 120]);
  // “ETHT, ETHT” that becomes “ETHT” lost nothing.
  const codes = Array.from({ length: 900 }, (_, i) => [`${i}`, i % 3 ? `EX${1000 + i}` : `EX${1000 + i}, EX${1000 + i}`]);
  const f = compare([['id', 'keywords'], ...codes], [['id', 'keywords'], ...codes.map(([id, s]) => [id!, s!.split(', ')[0]!])]).findings;
  assert.equal(f.filter((x) => x.verdict === 'hold').length, 0);
});

test('a time of day that moves forward is bookkeeping, whatever the column is called', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => [`${i}`, `Work ${word(i)}`, `2021-0${1 + (i % 6)}-1${i % 9} 22:01:${10 + (i % 50)}.5-04`]);
  const head = ['id', 'title', 'lastdetectedmodification'];
  const moved = rows.map(([id, t, d], i) => [id!, t!, i < 700 ? `2021-08-0${1 + (i % 9)} 22:01:${10 + (i % 50)}.5-04` : d!]);
  assert.deepEqual(compare([head, ...rows], [head, ...moved]).findings.map((f) => [f.verdict, f.kind, f.count]), [['routine', 'counter', 700]]);
  assert.deepEqual(compare([head, ...moved], [head, ...rows]).findings.map((f) => [f.verdict, f.kind, f.count]), [['ask', 'counter', 700]]);
});

test('an identifier used twice is held, two columns that happened to tell records apart are not an identifier', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => [`${Math.floor(i / 4)}`, `See ${word(i % 97)}`, `${i % 5}`]);
  const head = ['object', 'text', 'place'];
  const twice = (k: number) => [...rows, ...rows.slice(0, k).map(([o, t]) => [o!, t!, '9'])];
  assert.deepEqual(compare([head, ...rows], [head, ...rows]).files[0]!.key, ['object', 'text']);
  assert.equal(only(compare([head, ...rows], [head, ...twice(1)]), 'keys-repeated').verdict, 'routine');
  assert.equal(only(compare([head, ...rows], [head, ...twice(9)]), 'keys-repeated').verdict, 'ask');
  const ids = Array.from({ length: 2000 }, (_, i) => [`V${i}`, word(i)]);
  assert.equal(only(compare([['code', 'name'], ...ids], [['code', 'name'], ...ids, ['V7', 'Second']]), 'keys-repeated').verdict, 'hold');
});

test('records gone from several files are one question, and never routine however often it happens', () => {
  const head = ['id', 'name'];
  const file = (f: string, k: number): Table => new Table(f, csv([head, ...Array.from({ length: 1000 }, (_, i) => [`${f[0]}${i}`, word(i)]).slice(k)]));
  const release = (name: string, k: number): Release => ({ name, tables: ['terms.csv', 'images.csv', 'notes.csv'].map((f) => new Table(f, file(f, k).text)) });
  const small = events(check(release('a', 0), release('b', 4)).findings).filter((e) => e.kind === 'rows-gone');
  assert.deepEqual(small.map((e) => [e.verdict, e.count, e.spread]), [['ask', 12, '3 files']]);
  const past = Array.from({ length: 6 }, () => ({ 'terms.csv\u0002\u0002gone': 20, 'images.csv\u0002\u0002gone': 20 }));
  const large = check(release('a', 0), release('b', 25), { past }).findings.filter((f) => f.kind === 'rows-gone');
  assert.deepEqual(large.map((f) => [f.file, f.verdict]).sort(), [['images.csv', 'ask'], ['notes.csv', 'hold'], ['terms.csv', 'ask']]);
  assert.match(large.find((f) => f.file === 'terms.csv')!.detail, /This file normally loses 20\./);
});

test('a column that loses and gains values all the time is not an alarm when it loses some more', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => [`${i}`, i < 1500 ? `Room ${i % 40}` : '']);
  const cleared = (k: number) => rows.map(([id, r], i) => [id!, i < k ? '' : i >= 2990 ? 'Room 7' : r!]);
  const release = (name: string, r: string[][]): Release => ({ name, tables: [new Table('works.csv', csv([['id', 'room'], ...r]))] });
  const key = (what: string): string => `works.csv\u0002room\u0002${what}`;
  const past = (filled: number): Tally[] => Array.from({ length: 6 }, () => ({ [key('emptied')]: 40, [key('filled')]: filled }));
  const verdict = (k: number, filled: number): string => { const f = check(release('a', rows), release('b', cleared(k)), { past: past(filled) }).findings.filter((x) => x.kind === 'emptied' || x.kind === 'usual'); assert.equal(f.length, 1); return f[0]!.verdict; };
  assert.equal(verdict(60, 30), 'routine');
  assert.equal(verdict(400, 30), 'ask');
  // Nothing ever comes back into this column, so clearing it is a loss each time.
  assert.equal(verdict(60, 0), 'hold');
});

test('a new date changes four columns of the same record, and that is one question', () => {
  const years = Array.from({ length: 4000 }, (_, i) => 1800 + (i % 90));
  const rows = (from: number, to: number) => years.map((y, i) => { const z = i >= from && i < to ? 1700 + (i % 9) : y; return [`${i}`, `${z}`, `${z + 4}`, i % 2 ? `c. ${z}` : `about ${z}`]; });
  const head = ['id', 'begin', 'end', 'display'];
  const f = only(compare([head, ...rows(0, 0)], [head, ...rows(500, 700)]), 'edits');
  assert.deepEqual([f.verdict, f.count, [...f.columns].sort()], ['ask', 600, ['begin', 'display', 'end']]);
  assert.match(f.detail, /^Made together in 200 records\./);
  // Two sets of records are two questions.
  const mixed = rows(500, 700).map((r, i) => [r[0]!, r[1]!, r[2]!, i >= 2000 && i < 2200 ? `built ${1500 + (i % 7)}` : rows(0, 0)[i]![3]!]);
  assert.equal(compare([head, ...rows(0, 0)], [head, ...mixed]).findings.filter((x) => x.kind === 'edits').length, 2);
});

test('the same identifiers missing from two files are one loss, different ones are two', () => {
  const file = (name: string, column: string, skip: (i: number) => boolean): Table => new Table(name, csv([[column, 'note'], ...Array.from({ length: 900 }, (_, i) => [`R${1000 + i}`, word(i)]).filter((_, i) => !skip(i))]));
  const release = (name: string, x: (i: number) => boolean, y: (i: number) => boolean): Release => ({ name, tables: [file('rooms.csv', 'room', x), file('signs.csv', 'place', y)] });
  const held = (y: (i: number) => boolean) => events(check(release('a', () => false, () => false), release('b', (i) => i < 40, y)).findings).filter((e) => e.kind === 'rows-gone' && e.verdict === 'hold').map((e) => [e.count, e.spread]);
  assert.deepEqual(held((i) => i < 40), [[80, '2 files']]);
  assert.deepEqual(held((i) => i >= 500 && i < 540), [[40, ''], [40, '']]);
});

test('a few cleared cells here and there are one question, twenty in one column are a loss of their own', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => [`${i}`, `C${i}`, `${word(i)} road`, `P${i * 3}`]);
  const head = ['id', 'code', 'address', 'phone'];
  const after = (k: number) => rows.map(([id, c, a, p], i) => [id!, i < 6 ? '' : c!, i >= 100 && i < 107 ? '' : a!, i >= 200 && i < 200 + k ? '' : p!]);
  const lines = (k: number) => compare([head, ...rows], [head, ...after(k)]).findings.filter((f) => f.kind === 'emptied').map((f) => [f.verdict, f.count, f.columns]);
  assert.deepEqual(lines(9), [['ask', 22, ['phone', 'address', 'code']]]);
  assert.deepEqual(lines(25), [['hold', 25, ['phone']], ['ask', 13, ['address', 'code']]]);
});

test('images that now lead to another object have moved, whatever their numbers look like', () => {
  const objects = new Table('objects.csv', csv([['objectid', 'title'], ...Array.from({ length: 3000 }, (_, i) => [`${217000 + i}`, word(i)])]));
  const images = (to: (i: number) => number) => new Table('images.csv', csv([['image', 'depicts'], ...Array.from({ length: 2500 }, (_, i) => [`img-${i}`, `${to(i)}`])]));
  const f = check({ name: 'a', tables: [objects, images((i) => 217000 + i)] }, { name: 'b', tables: [objects, images((i) => (i >= 1200 && i < 1300 ? 219355 : 217000 + i))] }).findings.filter((x) => x.verdict !== 'routine');
  assert.deepEqual(f.map((x) => [x.verdict, x.kind, x.count, x.detail]), [['ask', 'moved', 100, 'No two are alike. They all lead to “219355” now, which was already there.']]);
});

test('a tab-separated file can start a title with a quotation mark, quote a cell properly, and break a line inside it', () => {
  const t = new Table('works.tsv', 'id\ttitle\tnote\n1\t"Blue" period\tx\n2\t"Unclosed\ty\n3\t"said ""no"""\tz\n4\t"two\nlines"\tw\n5\t"\tlast\n');
  assert.equal(t.length, 5);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => t.cells(i)), [['1', '"Blue" period', 'x'], ['2', '"Unclosed', 'y'], ['3', 'said "no"', 'z'], ['4', 'two\nlines', 'w'], ['5', '"', 'last']]);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => t.cell(i, 2)), ['x', 'y', 'z', 'w', 'last']);
  // In a comma-separated file a mark at the start always opens a cell, as every spreadsheet reads it.
  assert.deepEqual(new Table('works.csv', 'id,title,note\n1,"Smith, J." (attributed),x\n').cells(0), ['1', 'Smith, J. (attributed)', 'x']);
});

test('one more repeated number matters where another file leads to it, or where there were none', () => {
  const rows = (twice: readonly number[]) => [['id', 'name'], ...Array.from({ length: 1500 }, (_, i) => [`${3000 + i}`, word(i)]), ...twice.map((k) => [`${3000 + k}`, `${word(k)} again`])];
  const works = new Table('works.csv', csv([['work', 'artist'], ...Array.from({ length: 2000 }, (_, i) => [`W${i}`, `${3000 + (i * 7) % 1500}`])]));
  const verdict = (a: readonly number[], b: readonly number[], beside: readonly Table[]) => check({ name: 'a', tables: [new Table('artists.csv', csv(rows(a))), ...beside] }, { name: 'b', tables: [new Table('artists.csv', csv(rows(b))), ...beside] }).findings.find((f) => f.kind === 'keys-repeated')?.verdict;
  assert.equal(verdict([], [4], []), 'hold');
  assert.equal(verdict([4], [4, 9], []), 'routine');
  assert.equal(verdict([4], [4, 9], [works]), 'hold');
  assert.equal(verdict([4], [4, 9, 10, 11, 12, 13], []), 'hold');
});

test('a loss that can still be read in the same record is a question, not a hold', () => {
  const head = ['id', 'code', 'ident', 'note'];
  const rows = (f: (i: number) => string, also: (i: number) => string) => [head, ...Array.from({ length: 3000 }, (_, i) => [`${i}`, f(i), also(i), word(i)])];
  const old = (i: number): string => `${'KPQ'[i % 3]}${1000 + i}`;
  const cut = (also: (i: number) => string) => only(compare(rows(old, also), rows((i) => (i < 60 ? old(i).slice(1) : old(i)), also)), 'rule');
  assert.equal(cut(() => 'x').verdict, 'hold');
  const kept = cut(old);
  assert.equal(kept.verdict, 'ask');
  assert.match(kept.detail, /still be read in “ident”/);
});

test('before anything is known about a column, one release can show that its values come and go', () => {
  const rows = Array.from({ length: 4000 }, (_, i) => [`${i}`, word(i), i % 2 ? `Room ${i % 40}` : '']);
  const next = (off: number, on: number) => rows.map(([id, w, room], i) => [id!, w!, i % 2 && i < 2 * off ? '' : !(i % 2) && i < 2 * on ? 'Room 7' : room!]);
  const f = (off: number, on: number) => compare([['id', 'title', 'room'], ...rows], [['id', 'title', 'room'], ...next(off, on)]).findings.find((x) => x.kind === 'emptied')!;
  assert.equal(f(60, 0).verdict, 'hold');
  assert.equal(f(60, 45).verdict, 'ask');
  assert.equal(f(300, 45).verdict, 'hold');
});
