"""Compare the checker's replay with the independent Python recount. python3 -I agree.py REPLAY_DIR RECOUNT_DIR"""
import json, sys, glob
load = lambda d: {r['i']: r for p in sorted(glob.glob(d + '/*.jsonl')) for r in map(json.loads, open(p))}
A, B = load(sys.argv[1]), load(sys.argv[2])
assert A and A.keys() == B.keys(), f'{len(A)} comparisons in one folder and {len(B)} in the other'
checked = 0; wrong = []
def same(i, what, x, y):
    global checked
    checked += 1
    if x != y: wrong.append((i, A[i]['date'][:10], what, x, y))
count = lambda r, file, kind: sum(f['count'] for f in r['findings'] if f['file'] == file and f['kind'] == kind)
for i, a in A.items():
    b = B[i]
    for f in a['files']:
        g = b['files'][f['name']]
        for k in ('before', 'after', 'gone', 'added', 'cells'): same(i, f"{f['name']} {k}", f[k], g[k])
        if g['before']:
            same(i, f"{f['name']} blank ids", count(a, f['name'], 'keys-blank'), max(0, g['blank'] - g['blankBefore']))
            same(i, f"{f['name']} repeated ids", count(a, f['name'], 'keys-repeated'), g['repeated'])
    same(i, 'new broken links', count(a, 'artworks.csv', 'links-broken'), b['broken'])
    same(i, 'links still broken', count(a, 'artworks.csv', 'links-still-broken'), b['still'])
print(f'{len(A)} comparisons, {checked:,} counts compared, {len(wrong)} disagree')
for w in wrong[:40]: print(w)
