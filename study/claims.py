"""The single facts quoted in the documents, worked out again from the museums' own files.
python3 -I claims.py WHITNEY.git BLOBS.json MET_DIR OUT.json
MET_DIR holds before.csv, after.csv (14 June 2021) and today.csv (21 December 2026)."""
import csv, hashlib, io, json, re, subprocess, sys
from collections import Counter
from datetime import date

git, blobs, met, out = sys.argv[1:5]
C = {}
csv.field_size_limit(1 << 28)
B = [x for x in json.load(open(blobs)) if 'artworks.csv' in x[2]]
p = subprocess.Popen(['git', '-C', git, 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
def blob(sha):
    p.stdin.write((sha + '\n').encode()); p.stdin.flush()
    n = int(p.stdout.readline().split()[2]); d = p.stdout.read(n); p.stdout.read(1); return d
table = lambda b: list(csv.DictReader(io.StringIO(b.decode('utf-8-sig'), newline='')))
def release(day):
    x = next(x for x in B if x[1].startswith(day)); return x[0], table(blob(x[2]['artworks.csv'][0])), table(blob(x[2]['artists.csv'][0]))

# The hundred days.
s0, w0, a0 = release('2025-12-21'); s1, w1, a1 = release('2025-12-28'); s2, w2, a2 = release('2026-04-07')
name = {a['id']: a['display_name'] for a in a0}
ids = lambda w: [x.strip() for x in re.split(r'[,;|]', w['artist_ids']) if x.strip()]
had, has = Counter(i for w in w0 for i in set(ids(w))), Counter(i for w in w1 for i in set(ids(w)))
gone = {w['id'] for w in w0} - {w['id'] for w in w1}
C['notch'] = dict(before=len(w0), after=len(w1), gone=len(gone), back=len(gone & {w['id'] for w in w2}), next=len(w2), share=round(len(gone) / len(w0), 4), artistsGone=len({a['id'] for a in a0} - {a['id'] for a in a1}), days=(date(2026, 4, 7) - date(2025, 12, 28)).days, shas=[s0, s1, s2])
C['notchArtists'] = [[name.get(i, i), n, has.get(i, 0)] for i, n in had.most_common() if has.get(i, 0) == 0][:12]
# By the first artist's last name, leaving out “Jr.” and the like.
def initial(w):
    words = [x for x in name.get((ids(w) or [''])[0], '').split() if x.lower().strip('.') not in ('jr', 'sr', 'ii', 'iii')]
    return words[-1][0].upper() if words else ''
C['notchM'] = [sum(initial(w) == 'M' for w in w0), sum(initial(w) == 'M' for w in w0 if w['id'] in gone)]
C['hopper'] = [[name[i], had[i], has.get(i, 0)] for i in had if 'Hopper' in name.get(i, '') and had[i] > 1000]
for s, k in ((s0, 'readmeBefore'), (s1, 'readmeAfter'), (s2, 'readmeBack')):
    t = subprocess.run(['git', '-C', git, 'show', s + ':README.md'], capture_output=True, text=True).stdout
    C[k] = re.search(r'includes (over [\d,]+ works created by more than [\d,]+ artists)', t)[1]

# The credit lines of 7 April 2026, counted without the checker.
old, new = {w['id']: w['credit_line'] for w in w1}, {w['id']: w['credit_line'] for w in w2}
changed = [(old[k], new[k]) for k in old if k in new and old[k] != new[k]]
start = 'Whitney Museum of American Art, New York; '
plainly = lambda s: s[len(start):][:1].upper() + s[len(start):][1:] if s.startswith(start) else s
C['credit'] = dict(changed=len(changed), rule=sum(plainly(x) == y for x, y in changed), distinct=len({x for x, y in changed if plainly(x) == y}), rest=sum(plainly(x) != y for x, y in changed), spaces=sum('\u00a0' in y and '\u00a0' not in x for x, y in changed), shear=sum('Promised gift of Jack Shear' in x and y == 'Gift of Jack Shear' for x, y in changed))

# One famous work, in every release.
seen, cache = [], {}
for sha, day, files in B:
    b = files['artworks.csv'][0]
    if b not in cache: cache[b] = bool(re.search(rb'(?m)^5488,', blob(b)))
    if not seen or seen[-1][1] != cache[b]: seen.append([day[:10], cache[b]])
C['circus'] = dict(runs=seen)
d = [x[0] for x in seen]
C['circus']['days'] = (date.fromisoformat(d[2]) - date.fromisoformat(d[1])).days

# The last release.
sha, day, files = B[-1]
w, a = table(blob(files['artworks.csv'][0])), table(blob(files['artists.csv'][0]))
C['last'] = dict(sha=sha, date=day, works=len(w), artists=len(a), missing=[[x['id'], x['title'], i] for x in w for i in ids(x) if i not in {y['id'] for y in a}])
C['circus'] |= {k: x[k] for x in w if x['id'] == '5488' for k in ('title', 'accession_number', 'display_date')}
plain = 'Fisher Landau Collection'
C['landau'] = dict(found=sum(plain in x['credit_line'] for x in w), hidden=sum(plain not in x['credit_line'] and plain in x['credit_line'].replace('\u00a0', ' ') for x in w))
p.stdin.close()

# The Met.
sums = {}
def objects(f, cols):
    h = hashlib.sha256(); path = f'{met}/{f}.csv'
    with open(path, 'rb') as g:
        while chunk := g.read(1 << 24): h.update(chunk)
    sums[f] = h.hexdigest()
    with open(path, encoding='utf-8-sig', newline='') as g:
        r = csv.reader(g); head = next(r); at = [head.index(c) for c in cols]; o = head.index('Object ID')
        return head, {x[o]: tuple(x[i] for i in at) for x in r}
cols = ['Constituent ID', 'Artist Display Name', 'Artist Nationality', 'Title', 'Object Name']
h, one = objects('before', cols); _, two = objects('after', cols); _, now = objects('today', cols)
cut = lambda s: s.replace('|', '')[:-1]
C['met'] = dict(records=len(one), columns=len(h), sha256=sums, bench=dict(before=one['462'], after=two['462'], today=now['462']))
# Nationality lists that line up with the makers only after the update. The bench’s is one of those with something written in it.
fits = lambda v: v[2].count('|') == v[1].count('|')
fixed = [k for k, v in one.items() if k in two and v[2] != two[k][2] and not fits(v) and fits(two[k])]
C['metNationality'] = dict(several=len(fixed), written=sum(bool(one[k][2].strip('| ')) for k in fixed), spaces=sum(k in two and v[2] == '' and two[k][2] == ' ' for k, v in one.items()))
filled = [k for k, v in now.items() if v[0].strip()]
several = [k for k in filled if '|' in now[k][1]]
back = [k for k in filled if k in one and one[k][0] and cut(one[k][0]) == now[k][0]]
C['metToday'] = dict(objects=len(now), withId=len(filled), several=len(several), withSeparator=sum('|' in now[k][0] for k in filled), restorable=len(back), severalRestorable=sum('|' in one[k][0].strip('|') for k in back),
                     added=sum(k not in one for k in filled), changed=sum(k in one and bool(one[k][0]) and cut(one[k][0]) != now[k][0] for k in filled), blankBefore=sum(k in one and not one[k][0] for k in filled), undamaged=sum(k in one and one[k][0] == now[k][0] for k in filled))
many = Counter(); first = {}
for k in back: first.setdefault(now[k][0], set()).add(one[k][0])
C['metToday']['ambiguous'] = sum(len(v) > 1 for v in first.values())
# One number, ten artists. What each of them was called before, and how many of today's objects carry the shared number.
shared = {v[0]: v[1] for v in one.values() if v[0].isdigit() and cut(v[0]) == '16229'}
C['metShared'] = dict(number='16229', was=dict(sorted(shared.items())), today=Counter(v[1] for v in now.values() if v[0] == '16229').most_common())
api = [json.loads(l) for l in open(__file__.replace('claims.py', 'results/met_api_60.jsonl'))]
C['metApi'] = dict(objects=len(api))
json.dump(C, open(out, 'w'), indent=1, ensure_ascii=False)
print(json.dumps(C, indent=1, ensure_ascii=False))
