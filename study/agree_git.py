"""Do the checker and the independent recount give the same numbers? python3 -I agree_git.py RUN_DIR RECOUNT_DIR"""
import glob, json, sys

load = lambda d: {r['i']: r for p in glob.glob(f'{d}/*.jsonl') for l in open(p) for r in [json.loads(l)]}
run, count = load(sys.argv[1]), load(sys.argv[2])
assert run and run.keys() == count.keys(), f'{len(run)} comparisons in one folder and {len(count)} in the other'
same = 0; differ = []
def match(where, a, b):
    global same
    if a == b: same += 1
    else: differ.append((*where, 'checker', a, 'recount', b))
for i, r in sorted(run.items()):
    if 'files' not in r: continue
    for f in r['files']:
        g = count[i]['files'][f['name']]; where = (r['date'][:10], f['name'])
        for k in ('before', 'after', 'gone', 'added'): match((*where, k), f[k], g[k])
        match((*where, 'cells'), f['cells'], sum(g['cells'].values()))
        tell = lambda kind: sum(x['count'] for x in r['findings'] if x['file'] == f['name'] and x['kind'] == kind)
        if f['key'] and f['before']:
            match((*where, 'blank keys'), tell('keys-blank'), max(0, g['blank'][1] - g['blank'][0]))
            match((*where, 'repeated keys'), tell('keys-repeated'), g['repeated'])
print(len(run), 'comparisons,', f'{same:,}', 'counts agree,', len(differ), 'differ')
for d in differ[:40]: print(*d)
