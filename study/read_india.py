"""Sort every Hold and Ask of the first sealed run into three, as protocol 1 defines them: a real loss, a real change to confirm, or noise.

Written after the run, from the raw files. Each line gets its label from the first of these that applies:

  noise    S.No. is only the number of the row in the file
  noise    a version number counts how often a record was edited, and it is not a link to another file
  noise    it puts back what the release before had changed: nine in ten cells say again what they said two releases ago
  noise    nine in ten cells follow the code beside them or the name in the file above, and that change has a line of its own
  noise    nine in ten of its records are already named on a larger line about the same file that is not noise itself
  noise    the old value still stands in the same record
  others   named one by one in SAID below, with the reason
  loss     it was on Hold and none of the above holds
  confirm  everything else

For every Hold that is not noise it then looks through all later months. A text counts as put right when the record says it again, a removed
record when its code is there again, a repeated code when it is used once again, a renamed column when the old name is back.

python3 -I read_india.py ARCHIVES PLAN.json RUN_DIR OUT.csv
"""
import csv, glob, io, json, re, subprocess, sys
from collections import Counter
from datetime import date

archives, plan, run, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
csv.field_size_limit(10**9)
notes = {r['i']: r for p in glob.glob(run + '/*.jsonl') for l in open(p) for r in [json.loads(l)]}
# The register spells its own headings in several ways: “State Name(In English)”, “State Name”, “Village Name (In Englsih)”.
norm = lambda s: re.sub(r'\(ineng\w+\)|[\s\-.]', '', s.lower().replace(' ', ''))
ABOVE = {'statename': ('states.csv', 'statecode'), 'districtname': ('districts.csv', 'districtcode'), 'subdistrictname': ('subdistricts.csv', 'subdistrictcode')}
SAID = {
    ('villages.csv', 'rule', 'villagename(inlocal)', 1158): ('confirm', 'an abbreviation was written out, “बु.” as “बुद्रुक”'),
    ('villages.csv', 'rule', 'villagename(inlocal)', 663): ('confirm', 'another spelling, “गांव” as “गाव”'),
}


class Sheet:
    """One file of one month: its headings, its first record for each code, and the codes used more than once."""
    def __init__(self, i, name, key):
        archive, member = plan[i]['files'][name[:-4]]
        raw = subprocess.run(['tar', '-xOf', f'{archives}/{archive}', member], capture_output=True, check=True).stdout.decode('utf-8-sig')
        rows = csv.reader(io.StringIO(raw, newline=''))
        self.titles = next(rows); self.head = [norm(h) for h in self.titles]; self.rows, self.twice = {}, set()
        # “Block Code” became “Development Block Code” in March 2024.
        at = [self.head.index(k) if k in self.head else next(j for j, h in enumerate(self.head) if h[-9:] == k[-9:]) for k in map(norm, key)]
        for r in rows:
            if not r: continue
            k = ' · '.join(r[j].strip() for j in at)
            if k in self.rows: self.twice.add(k)
            else: self.rows[k] = [sys.intern(c) for c in r]

    def cell(self, k, column): return self.rows[k][self.head.index(column)]


sheets = {}
def sheet(i, name):
    if (i, name) not in sheets: sheets[i, name] = Sheet(i, name, next(f['key'] for f in notes[max(1, i)]['files'] if f['name'] == name))
    return sheets[i, name]


row_number = lambda columns: columns == ['sno']
counter = lambda columns: bool(columns) and all('version' in c for c in columns)


rows, watch = [], []
for i, note in sorted(notes.items()):
    for old in [k for k in sheets if k[0] < i - 2]: del sheets[old]
    day = date.fromisoformat(note['date'][:10])
    for w in watch:  # Was anything that was held before put right this month?
        if not w['left']: continue
        s = sheet(i, w['file'])
        for k in list(w['left']):
            if (k in s.titles if w['kind'] == 'column-renamed' else k in s.rows and (
                    k not in s.twice if w['kind'] == 'keys-repeated' else w['kind'] == 'rows-gone' or s.cell(k, w['column']).strip() == w['left'][k])):
                del w['left'][k]; w['back'].append((day - w['day']).days)
    lines = sorted((f for f in note['findings'] if f['verdict'] in ('hold', 'ask')), key=lambda f: (f['count'], f['columns']), reverse=True)
    real = []  # The lines another one can be a repeat of.
    asked = {(g['file'], norm(c)) for g in lines for c in g['columns']}
    for f in lines:
        name, kind, columns = f['file'], f['kind'], [norm(c) for c in f['columns']]; label = reason = None
        if row_number(columns): label, reason = 'noise', 'the number of the row in the file'
        elif counter(columns): label, reason = 'noise', 'a version number is not a link' if kind.startswith('links') else 'a counter of edits'
        cells = []
        if label is None and columns and kind not in ('column-renamed', 'keys-repeated'):
            new, old = sheet(i, name), sheet(i - 1, name)
            cells = [(k, c, old.cell(k, c), new.cell(k, c)) for c in columns if c in new.head and c in old.head for k in f['keys'] or new.rows if k in old.rows and k in new.rows and old.cell(k, c) != new.cell(k, c)]
        share = lambda test: sum(map(test, cells)) / len(cells) if cells else 0
        if label is None and i > 1 and cells:
            then = sheet(i - 2, name)
            if share(lambda x: x[0] in then.rows and x[1] in then.head and then.cell(x[0], x[1]) == x[3]) >= .9: label, reason = 'noise', 'it puts back what the release before had changed'
        if label is None and len(columns) == 1 and columns[0] in ABOVE and ABOVE[columns[0]][0] != name and cells:
            c, (above, code) = columns[0], ABOVE[columns[0]]; was, now_above = sheet(i - 1, above), sheet(i, above); moved = named = 0
            for k, _, _, y in cells:
                a, b = old.cell(k, code).strip(), new.cell(k, code).strip()
                if a != b: moved += 1
                elif b in was.rows and b in now_above.rows and was.cell(b, c) != now_above.cell(b, c) == y: named += 1
            told = (moved if (name, code) in asked else 0) + (named if (above, c) in asked else 0)
            if told >= .9 * len(cells): label, reason = 'noise', f'it follows {above}, which has its own line' if named >= moved else 'it follows the code beside it, which has its own line'
            elif moved + named >= .9 * len(cells): label, reason = 'confirm', 'a renamed or moved place, which no other line shows'
        if label is None and f['keys'] and columns:
            twin = next((g for g in real if g['file'] == name and g['columns'] and g['keys'] and len(set(f['keys']) & set(g['keys'])) >= .9 * len(set(f['keys']))), None)
            if twin: label, reason = 'noise', 'the same records are on the line about ' + ' and '.join(twin['columns'])
        if label is None and cells and kind in ('emptied', 'rule', 'relocated') and share(lambda x: any(v.strip() == x[2].strip() for h, v in zip(new.head, new.rows[x[0]]) if h != x[1])) >= .9: label, reason = 'noise', 'the old value still stands in the same record'
        if label is None: label, reason = SAID.get((name, kind, ' + '.join(columns), f['count']), (None, None))
        if label is None and kind == 'column-renamed': label, reason = 'confirm', 'the values are there under another name'
        if label is None and kind == 'keys-repeated': label, reason = 'confirm', 'one code now stands for more than one record'
        if label is None and kind == 'rows-gone': label, reason = 'loss' if f['verdict'] == 'hold' else 'confirm', 'records removed'
        if label is None and kind == 'rule' and f['verdict'] == 'hold':
            bare = lambda s: re.sub(r'[()\[\].\s]', '', s); cut = [x for x in cells if len(bare(x[3])) < len(bare(x[2]))]
            label, reason = ('loss', f'{len(cut)} of {len(cells)} lost words') if cut else ('confirm', 'a real change')
        if label is None: label, reason = ('loss', 'not found in the new record') if f['verdict'] == 'hold' else ('confirm', 'a real change')
        if label != 'noise' or reason.startswith('the same records'): real.append(f)
        row = [note['date'][:10], f['verdict'], kind, name, ' + '.join(f['columns']), f['count'], label, reason, f['title'], '']; rows.append(row)
        if f['verdict'] == 'hold' and label != 'noise':
            left = {k: x.strip() for k, _, x, _ in cells} if kind == 'rule' else dict.fromkeys(re.findall(r'“([^”]*)” is now', f['detail']) if kind == 'column-renamed' else f['keys'])
            watch.append(dict(row=row, file=name, kind=kind, column=columns[0] if columns else '', day=day, left=left, size=len(left), back=[]))
    print(i, note['date'][:10], len(lines), 'lines', dict(Counter(r[6] for r in rows if r[0] == note['date'][:10])), flush=True)
for w in watch: w['row'][9] = f"{len(w['back'])} of {w['size']} put back" + (f", the last after {max(w['back'])} days" if w['back'] else '')
with open(out, 'w', newline='') as h: csv.writer(h).writerows([['release', 'verdict', 'kind', 'file', 'columns', 'count', 'label', 'reason', 'line on the note', 'put right later'], *rows])
for v in ('hold', 'ask'):
    mine = [r for r in rows if r[1] == v]
    print(v, len(mine), dict(Counter(r[6] for r in mine)), Counter((r[6], re.split(r' the line about| lost words', r[7])[0]) for r in mine).most_common())
for w in watch: print(*w['row'], sep=' | ')
