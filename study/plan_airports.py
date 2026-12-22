"""The releases of the airports test: the first commit of every calendar month (UTC). python3 -I plan_airports.py REPO PLAN.json"""
import json, subprocess, sys
from datetime import datetime, timezone
repo, out = sys.argv[1:]
git = lambda *a: subprocess.run(['git', '-C', repo, *a], capture_output=True, text=True, check=True).stdout
FILES = ['airports.csv', 'runways.csv', 'navaids.csv', 'airport-frequencies.csv', 'airport-comments.csv', 'countries.csv', 'regions.csv']
commits = sorted((datetime.fromisoformat(d).astimezone(timezone.utc), h) for h, d in (l.split() for l in git('log', '--format=%H %cI').splitlines()))
first = {}
for when, h in commits: first.setdefault(when.strftime('%Y-%m'), (when, h))
months = [f'{y}-{m:02}' for y in range(2021, 2027) for m in range(1, 13) if '2021-12' <= f'{y}-{m:02}' <= '2026-12']
plan = []
for m in months:
    if m not in first: print('no commit in', m); continue
    when, h = first[m]
    tree = {l.split('\t')[1]: l.split()[2] for l in git('ls-tree', '-r', h).splitlines() if l.split('\t')[1].endswith('.csv')}
    have = {f: [tree[p], 0] for f in FILES for p in tree if p.split('/')[-1] == f}
    if len(have) != 7: print(m, 'has', sorted(have))
    plan.append([h, when.strftime('%Y-%m-%dT%H:%M:%SZ'), have])
json.dump(plan, open(out, 'w'))
print(len(plan), 'releases', plan[0][1], plan[-1][1], len({b[0] for p in plan for b in p[2].values()}), 'different files')
