"""Recount the run on India’s register with Python's own CSV reader, sharing no code with the checker.

python3 -I recount_india.py PLAN.json ARCHIVES FROM TO OUT.jsonl
"""
import csv, io, json, subprocess, sys
from collections import Counter

plan, archives, first, last, out = json.load(open(sys.argv[1])), sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
csv.field_size_limit(10**9)
KEY = {'states': 'State Code', 'districts': 'District Code', 'subdistricts': 'Sub-district Code', 'blocks': 'Block Code|Development Block Code', 'villages': 'Village Code', 'urban_local_bodies': 'Local Body Code', 'pri_local_bodies': 'Localbody Code'}


def table(name, archive, member):
    raw = subprocess.run(['tar', '-xOf', f'{archives}/{archive}', member], capture_output=True, check=True).stdout
    rows = csv.reader(io.StringIO(raw.decode('utf-8-sig'), newline=''))
    head = next(rows); body = [r for r in rows if r]
    k = next(head.index(x) for x in KEY[name].split('|') if x in head); count = Counter(r[k].strip() for r in body); blank = count.pop('', 0)
    return dict(head=head, n=len(body), blank=blank, ids=set(count), once={r[k].strip(): '\x1f'.join(r) for r in body if count.get(r[k].strip()) == 1})


old = None
with open(out, 'w') as f:
    for i in range(max(first, 1) - 1, min(last, len(plan))):
        now = {name: table(name, *plan[i]['files'][name]) for name in KEY}
        if old and i >= first:
            row = dict(i=i, date=plan[i]['day'], files={})
            for name in KEY:
                a, b = old[name], now[name]
                shared = [(a['head'].index(c), b['head'].index(c), c) for c in b['head'] if c in a['head'] and c not in KEY[name].split('|')]
                cells = Counter()
                for k, y in b['once'].items():
                    x = a['once'].get(k)
                    if x is None or (x == y and a['head'] == b['head']): continue
                    x, y = x.split('\x1f'), y.split('\x1f')
                    for p, q, c in shared:
                        if (x[p] if p < len(x) else '') != (y[q] if q < len(y) else ''): cells[c] += 1
                row['files'][name + '.csv'] = dict(before=a['n'], after=b['n'], gone=len(a['ids'] - b['ids']), added=len(b['ids'] - a['ids']), cells=dict(cells), heads=[a['head'], b['head']] if a['head'] != b['head'] else None)
            f.write(json.dumps(row, ensure_ascii=False) + '\n'); f.flush()
        old = now
