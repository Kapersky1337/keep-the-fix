"""For every Hold of the fourth sealed test: did the publisher's own later releases put the old values back?

python3 -I repairs_last.py FOLDER PLAN.json RUN_DIR OUT.csv
A value counts as back when a later release says again, in the same record and column, what it said before the loss.
The order of a list does not count, because the gene register changes it every month."""
import csv, glob, gzip, io, json, sys
folder, plan, run, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
csv.field_size_limit(10**9)
notes = {r['i']: r for p in glob.glob(run + '/*.jsonl') for l in open(p) for r in [json.loads(l)]}


def by(i, name, key):
    text = gzip.open(f'{folder}/{plan[i]["files"][name]}', 'rt', encoding='utf-8-sig', newline='').read()
    rows = [r for r in csv.reader(io.StringIO(text, newline=''), delimiter='\t' if '\t' in text.split('\n', 1)[0] else ',') if r]
    at = [rows[0].index(k) for k in key]; found = {}
    for r in rows[1:]: found.setdefault(' · '.join(r[k].strip() for k in at), r)
    return rows[0], found


same = lambda a, b: a == b or ('|' in a and sorted(a.split('|')) == sorted(b.split('|')))
watch = []
name = {f['name']: f['key'] for f in next(iter(notes.values()))['files']}
last = {}
for i in range(len(plan)):
    now = {f: by(i, f, k) for f, k in name.items()}
    for w in watch:
        head, new = now[w['file']]
        if w['kind'] == 'rows-gone': back = {k for k in w['left'] if k in new}
        elif w['kind'] in ('columns-gone', 'column-renamed'): back = set(w['left']) if all(c in head for c in w['old']) else set()
        else: back = {(k, c) for k, c in w['left'] if c in head and k in new and same(new[k][head.index(c)], w['left'][k, c])}
        for b in back: w['left'].pop(b)
        if back: w['when'].append((plan[i]['day'], len(back)))
    for f in notes[i]['findings'] if i in notes else ():
        if f['verdict'] != 'hold': continue
        was, old = last[f['file']]; head, new = now[f['file']]
        if f['kind'] == 'rows-gone': left = dict.fromkeys(f['keys'])
        elif f['kind'] == 'columns-gone': left = {c: 1 for c in f['columns']}
        elif f['kind'] == 'column-renamed': left = {c: 1 for c in was if c not in head}
        elif f['kind'] == 'keys-repeated': continue
        else: left = {(k, c): old[k][was.index(c)] for c in f['columns'] for k in f['keys'] or [k for k in old if old[k][was.index(c)].strip() and k in new and not new[k][head.index(c)].strip()] if k in old and k in new and old[k][was.index(c)] != new[k][head.index(c)]}
        watch.append(dict(date=plan[i]['day'], file=f['file'], kind=f['kind'], columns=f['columns'], count=len(left), old=list(left) if f['kind'] in ('columns-gone', 'column-renamed') else [], left=left, when=[]))
    last = now
with open(out, 'w', newline='') as h:
    w_ = csv.writer(h); w_.writerow(['release', 'kind', 'file', 'columns', 'lost', 'back', 'when'])
    for w in watch:
        back = sum(n for _, n in w['when'])
        w_.writerow([w['date'], w['kind'], w['file'], ' + '.join(w['columns']), w['count'], back, '; '.join(f'{d}: {n}' for d, n in w['when'])])
        print(w['date'], w['kind'], ' + '.join(w['columns']), w['count'], 'back', back, [f'{d}: {n}' for d, n in w['when']][:4])
