"""The releases of the National Gallery test: the first commit of every calendar month (UTC), with every CSV file in data/. python3 -I plan_gallery.py REPO PLAN.json BLOBS.txt"""
import json, subprocess, sys
from datetime import datetime, timezone
repo, out, blobs = sys.argv[1:]
git = lambda *a: subprocess.run(['git', '-C', repo, *a], capture_output=True, text=True, check=True).stdout
commits = sorted((datetime.fromisoformat(d).astimezone(timezone.utc), h) for h, d in (l.split() for l in git('log', '--format=%H %cI').splitlines()))
first = {}
for when, h in commits: first.setdefault(when.strftime('%Y-%m'), (when, h))
plan, missing, seen = [], [], None
for m in (f'{y}-{k:02}' for y in range(2021, 2027) for k in range(1, 13)):
    if m < '2021-03': continue
    if m not in first: missing.append(m); continue
    when, h = first[m]
    have = {}
    for l in git('ls-tree', '-r', h).splitlines():
        meta, path = l.split('\t')
        if path.startswith('data/') and path.endswith('.csv'): have[path.split('/')[-1]] = [meta.split()[2], 0]
    if sorted(have) != seen: print(m, len(have), 'files', sorted(set(have) ^ set(seen or []))); seen = sorted(have)
    if not have: missing.append(m + ' (no data files)'); continue
    plan.append([h, when.strftime('%Y-%m-%dT%H:%M:%SZ'), have])
json.dump(plan, open(out, 'w'))
ids = sorted({b[0] for p in plan for b in p[2].values()})
open(blobs, 'w').write('\n'.join(ids) + '\n')
print(len(plan), 'releases', plan[0][1], plan[-1][1], len(ids), 'different files; no commit in', missing)
same = sum(plan[i][2] == plan[i-1][2] for i in range(1, len(plan))); print('months identical to the one before:', same)
