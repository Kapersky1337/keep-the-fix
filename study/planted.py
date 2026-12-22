"""Summarise plant.ts. python3 -I planted.py DIR"""
import glob, json, sys
from collections import defaultdict, Counter
L = [json.loads(l) for p in glob.glob(sys.argv[1] + '/*.jsonl') for l in open(p)]
sizes = sorted({r['size'] for r in L}); faults = list(dict.fromkeys(r['fault'] for r in sorted(L, key=lambda r: r['base'])))
print(len(L), 'runs on', len({r['base'] for r in L}), 'releases;', sum(r['planted'] for r in L), 'planted faults; every one listed somewhere:', sum(r['listed'] == r['planted'] for r in L), 'of', len(L))
print(f"{'':38}" + ''.join(f'{s:>8}' for s in sizes))
for f in faults:
    row = []
    for s in sizes:
        x = [r for r in L if r['fault'] == f and r['size'] == s and r['planted']]
        row.append(f"{sum(r['caught'] > r['planted'] / 2 for r in x)}/{len(x)}")
    print(f'{f:38}' + ''.join(f'{x:>8}' for x in row), Counter((r['verdict'], r['kind']) for r in L if r['fault'] == f and r['size'] >= 100).most_common(3))
