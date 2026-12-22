"""The releases of the test on India's Local Government Directory: the earliest day of every month on which all seven files exist.

python3 -I plan_india.py ARCHIVES PLAN.json [--download]

The files come from an independent daily archive, github.com/ramSeraph/opendata, releases lgd-archive, lgd-archive-extra1 and lgd-latest.
They are not included here, because the archive states no licence. Without --download it only says what it would fetch.
"""
import json, re, subprocess, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

folder, out = Path(sys.argv[1]), sys.argv[2]
WHAT = ['states', 'districts', 'subdistricts', 'blocks', 'villages', 'urban_local_bodies', 'pri_local_bodies']
MONTH = {m: i for i, m in enumerate('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(), 1)}


def get(url, seconds): return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'dataset-comparison'}), timeout=seconds).read()


# One archive for each file and month, such as villages.Jan2022.7z. The last month is archived by day.
found = {k: {} for k in WHAT}
for tag in ('lgd-archive', 'lgd-archive-extra1', 'lgd-latest'):
    for a in json.loads(get(f'https://api.github.com/repos/ramSeraph/opendata/releases/tags/{tag}', 60))['assets']:
        kind, when = a['name'].split('.')[:2]
        if kind in found and (m := re.fullmatch(r'(?:01)?([A-Z][a-z]{2})(\d{4})', when)): found[kind][int(m[2]), MONTH[m[1]]] = a
months = sorted(set.intersection(*(set(v) for v in found.values())))
need = [found[k][m] for m in months for k in WHAT]
print(len(months), 'months with all seven,', len(need), 'archives,', round(sum(a['size'] for a in need) / 1e6), 'MB')
if '--download' not in sys.argv: sys.exit()


def fetch(a):
    path = folder / a['name']
    if not path.exists() or path.stat().st_size != a['size']: path.write_bytes(get(a['browser_download_url'], 300))


def days(a):
    """Every day in an archive, and the file of that day."""
    names = subprocess.run(['tar', '-tf', folder / a['name']], capture_output=True, text=True, check=True).stdout.split('\n')
    return {f'{m[3]}-{MONTH[m[2]]:02}-{m[1]}': n for n in names if n.lower().endswith('.csv') and (m := re.search(r'(\d{2})([A-Z][a-z]{2})(\d{4})', n))}


folder.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(5) as pool:
    list(pool.map(fetch, need)); inside = dict(zip((a['name'] for a in need), pool.map(days, need)))
plan = []
for m in months:
    have = {k: inside[found[k][m]['name']] for k in WHAT}
    if both := set.intersection(*(set(d) for d in have.values())): plan.append(dict(day=min(both), files={k: [found[k][m]['name'], have[k][min(both)]] for k in WHAT}))
    else: print(m, 'has no day with all seven')
json.dump(plan, open(out, 'w'), indent=0); print(len(plan), 'releases,', plan[0]['day'], 'to', plan[-1]['day'])
