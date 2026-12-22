"""Sort every Hold and Ask of the fourth sealed test into three, as protocol 4 defines them: a real loss, a real change to confirm, or noise.

Written after the run, from the raw files. Each line gets its label from the first of these that applies:

  noise    the entries of ccds_id come in another order every month, and the register gives that order no meaning
  noise    it puts back what the release before had changed: nine in ten cells say again what they said two releases ago
  noise    only a space at the end or between entries changed
  noise    the removed genes now stand in the register's own list of withdrawn ones
  noise    a work that left the wall has no room any more
  noise    the artist's details follow Artists.csv, which has its own line for the same change
  noise    nine in ten of its records are already named on a larger line about the same file that is not noise itself
  noise    the rest of the same column is on Hold
  noise    the old value still stands in the same record, in another column or inside the text of the measurements
  others   named one by one in SAID below, with the reason
  loss     it was on Hold and none of the above holds
  confirm  everything else

python3 -I read_last.py FOLDER PLAN.json RUN_DIR OUT.csv
"""
import csv, glob, gzip, io, json, re, sys

folder, plan, run, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
csv.field_size_limit(10**9)
notes = {r['i']: r for p in glob.glob(run + '/*.jsonl') for l in open(p) for r in [json.loads(l)]}
SAID = {
    ('Artworks.csv', 'emptied', 'URL'): ('confirm', 'the link to the work’s own page was taken out'),
    ('Artworks.csv', 'keys-repeated', 'AccessionNumber'): ('confirm', 'two works now share one accession number'),
    ('hgnc_complete_set.txt', 'column-renamed', 'gene_group + gene_group_id'): ('confirm', 'the values are there under another name'),
    ('hgnc_complete_set.txt', 'emptied', 'location_sortable'): ('confirm', 'the whole column was emptied; “location” still says the place, written another way'),
    ('hgnc_complete_set.txt', 'columns-gone', 'location_sortable'): ('confirm', 'the column was dropped; “location” still says the place, written another way'),
    ('hgnc_complete_set.txt', 'first-seen', 'symbol'): ('loss', 'gene symbols rewritten as amounts of money, “AMD1” as “AMD 1.00”'),
    ('hgnc_complete_set.txt', 'first-seen', 'alias_symbol'): ('loss', 'gene symbols rewritten as amounts of money, “ARP2” as “ARP 2.00”'),
    ('hgnc_complete_set.txt', 'first-seen', 'prev_symbol'): ('loss', 'gene symbols rewritten as amounts of money, “PTE1” as “PTE 1.00”'),
}
PEOPLE = {'ArtistBio', 'Nationality', 'BeginDate', 'EndDate', 'Gender'}
cache = {}


def table(i, name):
    if (i, name) not in cache:
        text = gzip.open(f'{folder}/{plan[i]["files"][name]}', 'rt', encoding='utf-8-sig', newline='').read()
        rows = [r for r in csv.reader(io.StringIO(text, newline=''), delimiter='\t' if '\t' in text.split('\n', 1)[0] else ',') if r]
        cache[i, name] = rows[0], rows[1:]
    return cache[i, name]


def by(i, name, key):
    if (i, name, *key) not in cache:
        head, rows = table(i, name); at = [head.index(k) for k in key]; found = {}
        for r in rows: found.setdefault(' · '.join(r[k].strip() for k in at), r)
        cache[(i, name, *key)] = head, found
    return cache[(i, name, *key)]


numbers = lambda s: {float(x) for x in re.findall(r'\d+(?:\.\d+)?', s)}
def stands(value, column, head, row):
    value = value.strip()
    for j, v in enumerate(row):
        if j == head.index(column): continue
        if v.strip() == value or value in (t.strip() for t in v.split('|')): return True
        if head[j] == 'Dimensions' and re.fullmatch(r'\d+(\.\d+)?', value) and round(float(value), 1) in {round(x, 1) for x in numbers(v)}: return True
    return False


rows = []
for i, note in sorted(notes.items()):
    cache = {k: v for k, v in cache.items() if k[0] >= i - 2}
    lines = sorted((f for f in note['findings'] if f['verdict'] in ('hold', 'ask')), key=lambda f: (f['count'], f['columns']), reverse=True)
    real = []  # The lines another one can be a repeat of.
    keyed = {f['name']: f['key'] for f in note['files']}
    for f in lines:
        name, kind, keys, columns = f['file'], f['kind'], f['keys'], f['columns']; label = reason = None; extra = ''
        (head, new), (was, old) = by(i, name, keyed[name]), by(i - 1, name, keyed[name])
        cells = [(k, c, old[k][was.index(c)], new[k]) for c in columns if c in head and c in was for k in keys if k in old and k in new and old[k][was.index(c)] != new[k][head.index(c)]]
        # What the same cells said two releases ago.
        again = 0
        if i > 1 and cells:
            then, before = by(i - 2, name, keyed[name])
            again = sum(k in before and c in then and before[k][then.index(c)] == r[head.index(c)] for k, c, _, r in cells) / len(cells)
        twin = next((g for g in real if g['file'] == name and g['columns'] and columns and len(set(keys) & set(g['keys'])) >= .9 * len(set(keys))), None) if keys else None
        held = next((g for g in lines if g is not f and g['file'] == name and g['columns'] == columns and g['verdict'] == 'hold' and f['verdict'] == 'ask'), None)
        if kind == 'order' and columns == ['ccds_id']: label, reason = 'noise', 'these entries come in another order every month'
        elif again >= .9: label, reason = 'noise', 'it puts back what the release before had changed'
        elif kind == 'spacing': label, reason = 'noise', 'only spaces'
        elif kind == 'rows-gone' and name == 'hgnc_complete_set.txt' and all(k in by(i, 'withdrawn.txt', keyed['withdrawn.txt'])[1] for k in keys): label, reason = 'noise', 'they now stand in the list of withdrawn genes'
        elif kind == 'emptied' and columns == ['OnView']: label, reason = 'noise', 'a work that left the wall has no room'
        elif name == 'Artworks.csv' and columns and set(columns) <= PEOPLE and any(g['file'] == 'Artists.csv' and set(g['columns']) & set(columns) for g in lines):
            artists, mine = by(i, 'Artists.csv', keyed['Artists.csv'])
            follow = [r[head.index(c)] == f"({mine[r[head.index('ConstituentID')].strip()][artists.index(c)]})" for _, c, _, r in cells if r[head.index('ConstituentID')].strip() in mine]
            extra = f'{sum(follow)} of {len(follow)} follow'
            if follow and sum(follow) >= .9 * len(follow): label, reason = 'noise', 'it follows Artists.csv, which has its own line'
        if label is None and twin: label, reason = 'noise', 'the same records are on the line about ' + ' and '.join(twin['columns'])
        if label is None and held: label, reason = 'noise', 'the rest of the same column is on Hold'
        if label is None and cells and kind in ('emptied', 'rule', 'relocated'):
            stand = sum(stands(x, c, head, r) for _, c, x, r in cells)
            if stand >= .9 * len(cells): label, reason = 'noise', 'the old value still stands in the same record'
        if label is None: label, reason = SAID.get((name, kind, ' + '.join(columns)), (None, None))
        if label is None and kind == 'columns-gone': label, reason = 'loss', 'no longer published'
        if label is None and kind == 'rows-gone': label, reason = ('loss' if f['verdict'] == 'hold' else 'confirm'), 'records removed'
        if label is None and kind == 'rule' and columns == ['Date'] and f['verdict'] == 'hold':
            bare = lambda s: re.sub(r'[()\[\].\s]', '', s)
            cut = [(x, r[head.index(c)]) for _, c, x, r in cells if bare(x) != bare(r[head.index(c)])]
            label, reason = ('loss', f'{len(cut)} of {len(cells)} lost words, such as “{cut[0][0].strip()}”; the rest lost only brackets') if cut else ('confirm', 'only brackets went')
        if label is None: label, reason = ('loss', 'not found in the new record') if f['verdict'] == 'hold' else ('confirm', 'a real change')
        if label != 'noise' or reason.startswith('the same records'): real.append(f)
        event = next(n for n, e in enumerate(note['events']) if note['findings'].index(f) in e['findings'])
        rows.append([note['date'][:10], f['verdict'], kind, name, ' + '.join(columns), f['count'], label, reason, f['title'], event])
        if f['verdict'] == 'hold' or '-v' in sys.argv: print(i, note['date'][:10], f['verdict'], kind, ' + '.join(columns), f['count'], '|', label, '|', reason, '|', f'again {again:.2f}', extra, flush=True)
with open(out, 'w', newline='') as h: csv.writer(h).writerows([['release', 'verdict', 'kind', 'file', 'columns', 'count', 'label', 'reason', 'line on the note', 'question'], *rows])
