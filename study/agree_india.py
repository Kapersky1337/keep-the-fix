"""Do the checker and the independent recount give the same numbers for India’s register?

python3 -I agree_india.py RUN_DIR RECOUNT_DIR
"""
import glob, json, sys
from collections import Counter

load = lambda d: {r['i']: r for p in glob.glob(f'{d}/*.jsonl') for l in open(p) for r in [json.loads(l)]}
run, count = load(sys.argv[1]), load(sys.argv[2])
same = differ = 0
for i, r in sorted(run.items()):
    c = count[i]
    assert r['date'] == c['date']
    for f in r['files']:
        g = c['files'][f['name']]
        for k in ('before', 'after', 'gone', 'added'):
            if f[k] == g[k]: same += 1
            else: differ += 1; print(r['date'], f['name'], k, 'checker', f[k], 'recount', g[k])
        # The recount does not know about columns that got a new name. The final version does not count the row numbers in S.No., the first one did.
        if f['renamed']: continue
        counted = any(x['file'] == f['name'] and 'S.No.' in x['columns'] and x['kind'] != 'counter' for x in r['findings'])
        want = sum(v for k, v in g['cells'].items() if counted or k != 'S.No.')
        if f['cells'] == want: same += 1
        else: differ += 1; print(r['date'], f['name'], 'cells', f['cells'], 'recount', want)
print(same, 'counts agree,', differ, 'differ')
