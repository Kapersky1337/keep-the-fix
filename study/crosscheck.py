"""Recompute the replay in a second language, sharing no code with the checker.

python3 -I crosscheck.py REPO BLOBS.json FROM TO OUT.jsonl

For every comparison this counts, with Python's own CSV reader, the records that left and arrived,
the cells that changed, blank and repeated ids, and links that point nowhere.
"""
import csv, io, json, os, re, subprocess, sys
from collections import Counter

repo, blobs, first, last, out = sys.argv[1], json.load(open(sys.argv[2])), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
csv.field_size_limit(10**9)
git = subprocess.Popen(['git', '-C', repo, 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
FILES = ('artworks.csv', 'artists.csv')
RENAMED = {'birth_date': 'begin_date', 'death_date': 'end_date'}


def blob(sha):
    git.stdin.write((sha + '\n').encode()); git.stdin.flush()
    size = int(git.stdout.readline().split()[2])
    data = git.stdout.read(size); git.stdout.read(1)
    return data


def table(sha):
    rows = csv.reader(io.StringIO(blob(sha).decode('utf-8-sig'), newline=''))
    head = [RENAMED.get(x, x) for x in next(rows, [])]
    body = [r for r in rows if r]
    k = head.index('id') if head else 0
    count = Counter(r[k].strip() for r in body)
    blank = count.pop('', 0)
    once = {r[k].strip(): r for r in body if count.get(r[k].strip()) == 1}
    return dict(head=head, n=len(body), blank=blank, ids=set(count), repeated={x for x, c in count.items() if c > 1}, once=once)


def missing(works, artists):
    if not works['head']: return set()
    c = works['head'].index('artist_ids')
    return {(k, a.strip()) for k, r in works['once'].items() for a in re.split(r'[|,;]', r[c]) if a.strip() and a.strip() not in artists['ids']}


releases = [b for b in blobs if 'artworks.csv' in b[2]]
cache = {}
os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
with open(out, 'w') as f:
    old = None
    for i in range(max(first, 1) - 1, min(last, len(releases))):
        sha, date, files = releases[i]
        now = {}
        for name in FILES:
            if name not in files: continue
            s = files[name][0]
            if s not in cache: cache[s] = table(s)
            now[name] = cache[s]
        cache = {files[n][0]: now[n] for n in now}
        now['missing'] = missing(now['artworks.csv'], now['artists.csv']) if 'artists.csv' in now else set()
        if old is not None and i >= first:
            r = dict(i=i, date=date, sha=sha[:10], files={})
            for name in FILES:
                if name not in now or name not in old: continue
                a, b = old[name], now[name]
                shared = [(a['head'].index(c), b['head'].index(c)) for c in b['head'] if c in a['head'] and c != 'id']
                cells = 0
                for k, y in b['once'].items():
                    x = a['once'].get(k)
                    if x is None or x == y and a['head'] == b['head']: continue
                    cells += sum((x[p] if p < len(x) else '') != (y[q] if q < len(y) else '') for p, q in shared)
                r['files'][name] = dict(before=a['n'], after=b['n'], gone=len(a['ids'] - b['ids']), added=len(b['ids'] - a['ids']), cells=cells, blank=b['blank'], blankBefore=a['blank'], repeated=len(b['repeated'] - a['repeated']))
            r['broken'] = len(now['missing'] - old['missing']); r['still'] = len(now['missing'] & old['missing'])
            r['missing'] = sorted(now['missing'])[:50]; r['missingTotal'] = len(now['missing'])
            f.write(json.dumps(r) + '\n')
        old = now
