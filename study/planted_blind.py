"""Summarise plant_blind.ts. python3 -I planted_blind.py DIR
Each cell: runs where more than half of the damage stood in a Hold or a question, of all runs. In brackets: runs where the undamaged release already had that kind of line about the column.
Counts only lines about the damaged column. The sealed runs did not store that, so for them it counts any line that names a damaged record."""
import glob, json, sys
from collections import defaultdict
L = [json.loads(l) for p in glob.glob(sys.argv[1] + '/*.jsonl') for l in open(p)]
seen = 'exact' if all('exact' in r for r in L if 'skipped' not in r) else 'caught'
sizes = sorted({r['size'] for r in L}); faults = list(dict.fromkeys(r['fault'] for r in sorted(L, key=lambda r: (r['base'], ))))
D = defaultdict(list)
for r in L: D[r['fault'], r['size']].append(r)
print(len(L), 'runs,', sum('skipped' in r for r in L), 'left out,', f"{sum(r.get('planted', 0) for r in L):,}", 'faults planted; in the full list:', f"{sum(r.get('listed', 0) for r in L):,}")
print(f"{'':40}" + ''.join(f'{s:>12,}' for s in sizes))
for f in faults:
    cells = []
    for s in sizes:
        x = [r for r in D[f, s] if 'skipped' not in r]
        hit = sum(r[seen] > r['planted'] / 2 and not r['already'] for r in x); old = sum(r[seen] > r['planted'] / 2 and r['already'] for r in x)
        cells.append(f"{hit}{f'(+{old})' if old else ''}/{len(x)}")
    print(f'{f:40}' + ''.join(f'{c:>12}' for c in cells))
big = [r for r in L if r['size'] == 1000 and 'skipped' not in r]; miss = [r for r in big if r[seen] <= r['planted'] / 2]
print(f'damage to 1,000: {len(big)} runs, {len(miss)} missed', [(r['base'], r['fault']) for r in miss])
