"""For every hold in the replay, find when the museum's own later releases repaired it.

python3 -I answers.py REPO BLOBS.json REPLAY_DIR OUT.json
"""
import csv, glob, io, json, re, subprocess, sys
from collections import Counter
from datetime import datetime, timezone

repo, blobs, replay, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
csv.field_size_limit(10**9)
R = [b for b in blobs if 'artworks.csv' in b[2]]
N = {r['i']: r for p in sorted(glob.glob(replay + '/*.jsonl')) for r in map(json.loads, open(p))}
day = lambda i: datetime.fromisoformat(R[i][1].replace('Z', '+00:00')).astimezone(timezone.utc)
git = subprocess.Popen(['git', '-C', repo, 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)


def table(i, name):
    git.stdin.write((R[i][2][name][0] + '\n').encode()); git.stdin.flush()
    size = int(git.stdout.readline().split()[2]); data = git.stdout.read(size); git.stdout.read(1)
    rows = csv.reader(io.StringIO(data.decode('utf-8-sig'), newline='')); head = next(rows, [])
    return head, [r for r in rows if r]


watch = []
for i, r in sorted(N.items()):
    for f in r['findings']:
        if f['verdict'] == 'hold': watch.append(dict(i=i, date=r['date'][:10], kind=f['kind'], file=f['file'], columns=f['columns'], count=f['count'], title=f['title'], keys=set(f['keys']), pairs=None, done=[]))
        if f['verdict'] == 'ask' and f['kind'] == 'rows-gone': watch.append(dict(i=i, date=r['date'][:10], kind='rows-gone-few', file=f['file'], columns=[], count=f['count'], title=f['title'], keys=set(f['keys']), pairs=None, done=[]))

start = min(w['i'] for w in watch)
state = {}
seen = set()
for i in range(start - 1, len(R)):
    for name in ('artists.csv', 'artworks.csv'):
        sha = R[i][2][name][0]
        if state.get(name, {}).get('sha') == sha: continue
        head, body = table(i, name)
        count = Counter(r[0].strip() for r in body)
        call = head.index('display_name' if name == 'artists.csv' else 'title') if head else 0
        count.pop('', 0)
        state[name] = dict(sha=sha, head=head, n=len(body), count=count, row={r[0].strip(): r for r in body},
                           blank=Counter(r[call].strip() for r in body if not r[0].strip()), named=Counter(r[call].strip() for r in body if r[0].strip()))
    works, artists = state['artworks.csv'], state['artists.csv']
    if works['head']:
        c = works['head'].index('artist_ids')
        links = {(k, a.strip()) for k, r in works['row'].items() if k for a in re.split(r'[|,;]', r[c]) if a.strip() and a.strip() not in artists['count']}
    for w in watch:
        if w['i'] == i + 1 and w['kind'] == 'keys-blank': w['base'] = state[w['file']]['blank']
        if w['i'] == i and w['kind'] == 'keys-blank': w['names'] = state[w['file']]['blank'] - w['base']; w['at'] = {}
        if w['i'] > i: continue
        t = state[w['file']]
        if w['kind'] == 'links-broken' and w['i'] == i: w['left'] = {p for p in links if p not in seen}
        if w['i'] == i: continue
        if w['kind'] == 'links-broken':
            # A link is whole again when the artist it names is back in the artists file, or when the work no longer names them.
            # A work that leaves with its broken link is no repair.
            for p in list(w['left']):
                if p[1] in artists['count']: how = 'artist back'
                elif p[0] in works['count'] and p not in links: how = 'link removed'
                else: continue
                w['done'].append((i, how)); w['left'].discard(p)
        elif w['kind'] == 'keys-blank':
            # Follow each of them by name. An empty file has no blank numbers either, and that is no repair.
            for name in w['names'] if t['n'] else ():
                if not t['blank'][name]: w['at'].setdefault(name, (i, 'number given' if t['named'][name] else 'row taken out'))
            w['done'] = [w['at'][name] for name, k in w['names'].items() if name in w['at'] for _ in range(k)]
        elif w['kind'] == 'keys-repeated':
            for k in [k for k in w['keys'] if t['count'].get(k, 0) <= 1]: w['done'].append((i, 'unique again')); w['keys'].discard(k)
        elif w['kind'] == 'file-empty':
            if not w['done'] and t['n']: w['done'] = [(i, 'file back')] * w['count']
        elif w['kind'] in ('rows-gone', 'rows-gone-few'):
            back = [k for k in w['keys'] if k in t['count']]
            for k in back: w['done'].append((i, 'record back')); w['keys'].discard(k)
        elif w['kind'] == 'emptied':
            q = t['head'].index(w['columns'][0])
            for k in [k for k in w['keys'] if k in t['row'] and t['row'][k][q].strip()]: w['done'].append((i, 'refilled')); w['keys'].discard(k)
    seen = links

rows = []
for w in watch:
    d = Counter((i, how) for i, how in w['done'])
    rows.append(dict(date=w['date'], sha=R[w['i']][0][:10], kind=w['kind'], file=w['file'], title=w['title'], count=w['count'], repaired=len(w['done']),
                     when=[dict(date=R[i][1][:10], days=(day(i).date() - day(w['i']).date()).days, how=how, n=n) for (i, how), n in sorted(d.items())]))
json.dump(rows, open(out, 'w'), indent=1)
for r in rows:
    if r['kind'] != 'rows-gone-few': print(r['date'], r['kind'], r['file'], r['count'], 'repaired', r['repaired'], [(x['days'], x['how'], x['n']) for x in r['when']][:6])
few = [r for r in rows if r['kind'] == 'rows-gone-few']
print('small removals:', len(few), 'events,', sum(r['count'] for r in few), 'records; events with a record that came back', sum(r['repaired'] > 0 for r in few), 'records that came back', sum(r['repaired'] for r in few))
