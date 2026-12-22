"""Sort every Hold and Ask of the sealed airport run into three: a real loss, a real change to confirm, or noise.

Written after the run, from reading the raw files. Each line gets its label from the first of these that applies:

  noise    the value means the same to one part in a million
  noise    the value still stands in the same record
  noise    the cell only follows airports.csv, where the change is asked about already
  noise    the same records are already named on a larger line of the same note that is not noise itself
  noise    no more than three times the changes this column sees in a median month
  loss     it was on Hold and none of the above holds
  confirm  everything else

python3 -I read_airports.py REPO PLAN.json RUN_DIR RECOUNT_DIR OUT.csv
"""
import csv, glob, io, json, re, subprocess, sys
from collections import Counter
from statistics import median

repo, plan, run, recount, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4], sys.argv[5]
csv.field_size_limit(10**9)
load = lambda d: {r['i']: r for p in glob.glob(d + '/*.jsonl') for l in open(p) for r in [json.loads(l)]}
notes, counts = load(run), load(recount)
usual = {}
for f in {f for r in counts.values() for f in r['files']}:
    columns = {c for r in counts.values() for c in r['files'].get(f, {}).get('cells', {})}
    usual[f] = {c: median([r['files'][f]['cells'].get(c, 0) for r in counts.values() if f in r['files']]) for c in columns}


def table(i, name):
    raw = subprocess.run(['git', '-C', repo, 'cat-file', 'blob', plan[i][2][name][0]], capture_output=True, check=True).stdout
    rows = [r for r in csv.reader(io.StringIO(raw.decode('utf-8-sig'), newline='')) if r]
    return {r[0].strip(): r + [''] * (len(rows[0]) - len(r)) for r in rows}


def alike(x, y):
    try: a, b = float(x), float(y)
    except ValueError: return False
    return abs(a - b) <= 1e-6 * abs(a)


def stands(row, c, text):
    return any(k != c and (v.strip() == text or text in [t.strip() for t in re.split(r'[|,;]', v)]) for k, v in enumerate(row))


rows = []
for i, note in sorted(notes.items()):
    lines = [f for f in note['findings'] if f['verdict'] in ('hold', 'ask')]
    need = {f['file'] for f in lines} | {'airports.csv'}
    a = {n: table(i - 1, n) for n in need if n in plan[i - 1][2]}; b = {n: table(i, n) for n in need if n in plan[i][2]}
    gone = {k for k in a['airports.csv'] if k not in b['airports.csv']}
    real = []  # The lines another one can be a repeat of.
    for f in sorted(lines, key=lambda f: (f['count'], f['columns']), reverse=True):
        name, kind, keys = f['file'], f['kind'], f['keys']
        head = [h.strip().strip('"') for h in b[name]['id']] if name in b and 'id' in b[name] else []
        ref = head.index('airport_ref') if 'airport_ref' in head else head.index('airportRef') if 'airportRef' in head else None
        was = [h.strip().strip('"') for h in a[name]['id']] if 'id' in a.get(name, {}) else []
        cells = [(k, c, a[name][k][o], b[name][k][c]) for col in (x.strip().strip('"') for x in f['columns']) if col in head and col in was for c, o in [(head.index(col), was.index(col))] for k in keys if k in a[name] and k in b[name] and a[name][k][o] != b[name][k][c]]
        share = lambda test: sum(map(test, cells)) / len(cells) if cells else 0
        label = reason = None
        if kind == 'rows-gone':
            if name != 'airports.csv' and ref is not None and keys and all(a[name][k][ref].strip() in gone for k in keys): label, reason = 'noise', 'they went with their airports, which another line asks about'
        elif cells and kind != 'file-new':
            if share(lambda x: alike(x[2], x[3])) >= .9: label, reason = 'noise', 'the same value to one part in a million'
            elif share(lambda x: stands(b[name][x[0]], x[1], x[2].strip()) if not x[3].strip() else all(t.strip() in x[3] or stands(b[name][x[0]], x[1], t.strip()) for t in x[2].split(','))) >= .9: label, reason = 'noise', 'the old value still stands in the same record'
            elif ref is not None and share(lambda x: 'ident' in head[x[1]].lower() and b[name][x[0]][ref].strip() in b['airports.csv'] and x[3] == b['airports.csv'][b[name][x[0]][ref].strip()][1]) >= .9: label, reason = 'noise', 'it follows airports.csv'
        if label is None and kind in ('emptied', 'edits', 'numbers', 'rule'):
            twin = next((g for g in real if g['file'] == name and g['kind'] == kind and len(set(keys) & set(g['keys'])) >= .9 * len(set(keys))), None)
            if twin and keys: label, reason = 'noise', 'the same records are on the line about ' + ' and '.join(twin['columns'])
        if label is None and kind in ('emptied', 'edits') and f['columns']:
            per = Counter(head[c] for _, c, _, _ in cells)
            if per and all(v <= 3 * usual[name].get(c, usual[name].get(f' "{c}"', 0)) for c, v in per.items()): label, reason = 'noise', 'a normal month for ' + (f['columns'][0].strip().strip('"') if len(per) == 1 else 'these columns')
        if label is None: label, reason = ('loss', 'not found anywhere in the new record') if f['verdict'] == 'hold' else ('confirm', 'a real change')
        if kind == 'rows-gone' and label != 'noise': reason = 'records removed'
        if label != 'noise' or reason.startswith('the same records'): real.append(f)
        rows.append([note['date'][:10], f['verdict'], kind, name, ' + '.join(c.strip().strip('"') for c in f['columns']), f['count'], label, reason, f['title']])
with open(out, 'w', newline='') as h: csv.writer(h).writerows([['release', 'verdict', 'kind', 'file', 'columns', 'count', 'label', 'reason', 'line on the note'], *rows])
for v in ('hold', 'ask'):
    mine = [r for r in rows if r[1] == v]
    print(v, len(mine), Counter(r[6] for r in mine), Counter((r[6], r[7].split(' the line about')[0].split(' for ')[0]) for r in mine).most_common())
