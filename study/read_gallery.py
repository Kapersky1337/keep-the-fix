"""Sort every Hold and Ask of the sealed gallery run into three, as protocol 3 defines them: a real loss, a real change to confirm, or noise.

Written after the run, from the raw files and from what the gallery's own data dictionary says its columns mean.
Each line gets its label from the first of these that applies:

  noise    it is only the date of the last edit
  noise    the removed records went with an object, a person or a room whose removal is another line of the same note
  noise    the same records are already named on a larger line of the same note that is not noise itself
  noise    the old value still stands in the same record
  noise    a repeated value in a column that the dictionary does not call an identifier, in rows that differ elsewhere
  noise    a work that left the wall has no public location any more, which is what a blank in locationid says
  confirm  a pixel limit was lifted from an image, a room left the list of public rooms, or an image was given to another object
  loss     it was on Hold and none of the above holds
  confirm  everything else

python3 -I read_gallery.py REPO PLAN.json RUN_DIR FROM TO OUT.csv
"""
import csv, glob, io, json, subprocess, sys
from collections import Counter

repo, plan, run, first, last, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6]
csv.field_size_limit(10**9)
notes = {r['i']: r for p in glob.glob(run + '/*.jsonl') for l in open(p) for r in [json.loads(l)]}
CLOCKS = {'lastdetectedmodification', 'lastmodified', 'modified', 'created'}
cache = {}


def table(i, name):
    """[header, {key: [rows]}] with the key the checker reported, so that every line of the note can be looked up."""
    if (i, name) not in cache:
        raw = subprocess.run(['git', '-C', repo, 'cat-file', 'blob', plan[i][2][name][0]], capture_output=True, check=True).stdout
        rows = [r for r in csv.reader(io.StringIO(raw.decode('utf-8-sig'), newline='')) if r]
        cache[i, name] = rows[0], rows[1:]
    return cache[i, name]


def by(i, name, columns):
    at = (i, name, *columns)
    if at not in cache:
        head, rows = table(i, name); where = [head.index(c) for c in columns] if columns else range(len(head)); found = {}
        for r in rows: found.setdefault(' · '.join([r[k].strip() for k in where]), []).append(r)
        cache[at] = head, found
    return cache[at]


def column(i, name, c):
    at = (i, name, 'values of', c)
    if at not in cache:
        head, rows = table(i, name) if name in plan[i][2] else ([], [])
        cache[at] = {r[head.index(c)] for r in rows} if c in head else set()
    return cache[at]


OWNER = {'objects_constituents.csv': 'objectid', 'objects_dimensions.csv': 'objectid', 'objects_historical_data.csv': 'objectid', 'objects_terms.csv': 'objectid', 'objects_text_entries.csv': 'objectid',
         'published_images.csv': 'depictstmsobjectid', 'object_associations.csv': 'childobjectid', 'constituents_altnames.csv': 'constituentid', 'constituents_text_entries.csv': 'constituentid',
         'alternative_identifiers.csv': 'uuid', 'objects_altnums.csv': 'objectid', 'preferred_locations_tms_locations.csv': 'tmslocationid'}
HOME = {'objectid': ('objects.csv', 'objectid'), 'depictstmsobjectid': ('objects.csv', 'objectid'), 'childobjectid': ('objects.csv', 'objectid'), 'constituentid': ('constituents.csv', 'constituentid'), 'tmslocationid': ('locations.csv', 'locationid')}

rows = []
for i, note in sorted(notes.items()):
    if not first <= i < last: continue
    cache = {k: v for k, v in cache.items() if k[0] == i - 1}
    lines = sorted((f for f in note['findings'] if f['verdict'] in ('hold', 'ask')), key=lambda f: (f['count'], f['columns']), reverse=True)
    real = []  # The lines another one can be a repeat of.
    keyed = {f['name']: f['key'] for f in note['files']}
    for f in lines:
        name, kind, keys = f['file'], f['kind'], f['keys']; label = reason = None
        both = name in plan[i][2] and name in plan[i - 1][2]
        if both: head, new = by(i, name, keyed.get(name, [])); was, old = by(i - 1, name, keyed.get(name, []))
        cells = [(k, c, old[k][0][was.index(c)], new[k][0]) for c in f['columns'] if both and c in head and c in was for k in keys if k in old and k in new and old[k][0][was.index(c)] != new[k][0][head.index(c)]]
        if f['columns'] and set(f['columns']) <= CLOCKS and kind in ('edits', 'counter', 'rule'): label, reason = 'noise', 'only the date of the last edit'
        elif kind == 'rows-gone':
            own = OWNER.get(name); lost = [r for k in keys if k in old for r in old[k]]
            if own in was and lost:
                if own == 'uuid': home, left = 'objects.csv and constituents.csv', (column(i - 1, 'objects.csv', 'uuid') | column(i - 1, 'constituents.csv', 'uuid')) - column(i, 'objects.csv', 'uuid') - column(i, 'constituents.csv', 'uuid')
                else: home, c = HOME[own]; left = column(i - 1, home, c) - column(i, home, c)
                if sum(r[was.index(own)] in left for r in lost) >= .9 * len(lost): label, reason = 'noise', f'they went with records of {home}, which another line asks about'
            if label is None and name == 'locations.csv': label, reason = 'confirm', 'the file lists only the rooms that are open to the public now'
            elif label is None: label, reason = ('loss', 'records removed') if f['verdict'] == 'hold' else ('confirm', 'records removed or rewritten')
        elif kind == 'keys-repeated':
            twice = [new[k] for k in keys if k in new and len(new[k]) > 1]
            if name == 'preferred_locations_tms_locations.csv': label, reason = 'noise', 'the dictionary names two columns together as the identifier'
            elif twice and all(len({tuple(r) for r in rs}) == 1 for rs in twice): label, reason = 'confirm', 'the same record stands in the file twice'
            elif name == 'alternative_identifiers.csv':
                s = head.index('idschemelabel')
                if all(len({r[s] for r in rs}) == len(rs) for rs in twice): label, reason = 'noise', 'the same number in two different schemes'
                else: label, reason = 'confirm', 'one outside identifier for two records'
            elif keyed.get(name) == ['locationkey']: label, reason = 'loss', 'the dictionary calls it the primary key'
            elif keyed.get(name) == ['childobjectid']: label, reason = 'noise', 'one work can belong to two others'
            else: label, reason = 'noise', 'the rows differ in another column, so these two are not an identifier'
        elif kind == 'emptied' and f['columns'] == ['locationid']: label, reason = 'noise', 'a work that left the wall has no public location'
        elif kind == 'emptied' and f['columns'] == ['maxpixels']: label, reason = 'confirm', 'a pixel limit was lifted'
        elif kind in ('rule', 'edits') and f['columns'] == ['depictstmsobjectid']: label, reason = 'confirm', 'the images were given to another object'
        if label is None and cells and kind in ('emptied', 'rule', 'relocated'):
            stand = sum(any(v.strip() == x.strip() or x.strip() in (t.strip() for t in v.split('|')) for j, v in enumerate(r) if j != head.index(c)) for _, c, x, r in cells)
            if stand >= .9 * len(cells): label, reason = 'noise', 'the old value still stands in the same record'
        if label is None and kind in ('emptied', 'edits') and keys:
            twin = next((g for g in real if g['file'] == name and g['kind'] == kind and len(set(keys) & set(g['keys'])) >= .9 * len(set(keys))), None)
            if twin: label, reason = 'noise', 'the same records are on the line about ' + ' and '.join(twin['columns'])
        if label is None: label, reason = ('loss', 'not found in the new record') if f['verdict'] == 'hold' else ('confirm', 'a real change')
        if kind == 'links-broken': reason = 'they lead nowhere now'
        if kind in ('file-gone', 'columns-gone'): reason = 'no longer published'
        if label != 'noise' or reason.startswith('the same records'): real.append(f)
        event = next(n for n, e in enumerate(note['events']) if note['findings'].index(f) in e['findings'])
        rows.append([note['date'][:10], f['verdict'], kind, name, ' + '.join(f['columns']), f['count'], label, reason, f['title'], event])
    print(i, note['date'][:10], len(lines), flush=True)
with open(out, 'w', newline='') as h: csv.writer(h).writerows([['release', 'verdict', 'kind', 'file', 'columns', 'count', 'label', 'reason', 'line on the note', 'question'], *rows])
