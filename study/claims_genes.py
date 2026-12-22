"""The gene symbols that were rewritten as amounts of money, counted in the register's own monthly files.
python3 -I claims_genes.py FOLDER PLAN.json OUT.json"""
import csv, gzip, io, json, re, sys
from collections import Counter

folder, plan, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3]
csv.field_size_limit(10**9)
MONEY = re.compile(r'(?:^|\|)([A-Z]{3})\u00a0(\d[\d,]*(?:\.\d\d)?)(?=$|\|)')
COLUMNS = ('symbol', 'alias_symbol', 'prev_symbol')


def release(p):
    text = gzip.open(f'{folder}/{p["files"]["hgnc_complete_set.txt"]}', 'rt', encoding='utf-8-sig', newline='').read()
    return {r['hgnc_id']: r for r in csv.DictReader(io.StringIO(text, newline=''), delimiter='\t')}


C = dict(months=len(plan), money={}); last = {}; codes = Counter(); wrong = {}
for n, p in enumerate(plan):
    now = release(p); hit = {c: [k for k, r in now.items() if MONEY.search(r[c] or '')] for c in COLUMNS}
    if any(hit.values()):
        C['money'][p['day']] = {c: len(v) for c, v in hit.items()} | {'examples': [[now[k]['symbol'], last[k]['symbol'] if k in last else None, now[k]['name'], k] for k in hit['symbol']]}
        for k in hit['symbol']: codes[MONEY.search(now[k]['symbol'])[1]] += 1; wrong.setdefault(p['day'], {})[k] = last.get(k, {}).get('symbol')
    if n and plan[n - 1]['day'] in wrong: C['money'][plan[n - 1]['day']]['repaired'] = [p['day'], sum(now[k]['symbol'] == v for k, v in wrong[plan[n - 1]['day']].items())]
    last = now
C['codes'] = codes.most_common()
json.dump(C, open(out, 'w'), indent=1, ensure_ascii=False)
for d, v in C['money'].items(): print(d, {k: x for k, x in v.items() if k != 'examples'}); print('  ', [(a, b) for a, b, *_ in v['examples']])
print(C['codes'])
