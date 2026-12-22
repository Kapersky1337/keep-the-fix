"""The numbers a sealed run is judged on. python3 -I summary.py RUN_DIR"""
import glob, json, sys
from collections import Counter
R = sorted((r for p in glob.glob(sys.argv[1] + '/*.jsonl') for r in map(json.loads, open(p))), key=lambda r: r['i'])
bad = [r for r in R if 'error' in r]
R = [r for r in R if 'error' not in r]
need = lambda r, v=('hold', 'ask'): [e for e in r.get('events', r['findings']) if e['verdict'] in v]  # The first version did not group lines into questions yet.
mid = lambda xs: sorted(xs)[len(xs) // 2] if len(xs) % 2 else (sorted(xs)[len(xs) // 2 - 1] + sorted(xs)[len(xs) // 2]) / 2
print(len(R), 'comparisons,', len(bad), 'errors', bad[:3])
print('something held', sum(bool(need(r, ('hold',))) for r in R), '| a question', sum(bool(need(r, ('ask',))) for r in R), '| either', sum(bool(need(r)) for r in R), '| neither', sum(not need(r) for r in R))
per = [len(need(r)) for r in R]
print('questions a release: median', mid(per), 'max', max(per), 'total', sum(per), '| more than seven', sum(p > 7 for p in per), 'releases')
print('events:', Counter((e['verdict'], e['kind']) for r in R for e in need(r)).most_common())
print('plain comparison lists', f"{sum(r['changes'] for r in R):,}", 'changes; median', f"{mid([r['changes'] for r in R]):,}", 'a release')
print('records read', f"{sum(f['before'] + f['after'] for r in R for f in r['files']):,}", '| in the last release', f"{sum(f['after'] for f in R[-1]['files']):,}")
print('seconds: median', mid([r['ms'] for r in R]) / 1000, 'max', max(r['ms'] for r in R) / 1000, '| max MB', max(r.get('mb', 0) for r in R))
print('keys found:', {f['name']: f['key'] for f in R[-1]['files']})
print('distribution', sorted(Counter(per).items()))
