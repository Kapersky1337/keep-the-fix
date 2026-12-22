"""Recount a run with Python's own CSV reader, sharing no code with the checker. The only thing taken from the run is which columns identify a record.

python3 -I recount_all.py REPO|FOLDER PLAN.json RUN_DIR FROM TO OUT.jsonl
"""
import csv, glob, gzip, io, json, os, subprocess, sys
from collections import Counter

repo, plan, run, first, last, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6]
csv.field_size_limit(10**9)
notes = {r['i']: r for p in glob.glob(run + '/*.jsonl') for l in open(p) for r in [json.loads(l)] if 'files' in r}
SEP = '\U0010fffe'  # Cells are joined with a character no text may contain. An earlier version used U+001F, which the Museum of Modern Art's file does contain.


def read(at):
    if isinstance(at, list): raw = subprocess.run(['git', '-C', repo, 'cat-file', 'blob', at[0]], capture_output=True, check=True).stdout
    else: raw = (gzip.open if at.endswith('.gz') else open)(f'{repo}/{at}', 'rb').read()
    text = raw.decode('utf-8-sig')
    assert SEP not in text
    rows = csv.reader(io.StringIO(text, newline=''), skipinitialspace=False, delimiter='\t' if '\t' in text.split('\n', 1)[0] else ',')
    head = next(rows, [])
    head = [h.strip()[1:-1] if h[:1].isspace() and h.strip()[:1] == '"' and h.strip()[-1:] == '"' else h for h in head]
    return head, [SEP.join(r) for r in rows if r]


def keyed(head, rows, key):
    if key:
        at = [head.index(k) for k in key]
        ids = [' · '.join(p) if any(p) else '' for p in ([r.split(SEP)[k].strip() for k in at] for r in rows)]
    else:
        ids = [' · '.join(x.strip() for x in r.split(SEP)) if r.strip(SEP + ' ') else '' for r in rows]
    count = Counter(ids); blank = count.pop('', 0)
    return ids, count, blank


now = None
os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
with open(out, 'w') as f:
    for i in range(max(first, 1) - 1, min(last, len(plan))):
        day, files = (plan[i]['day'], plan[i]['files']) if isinstance(plan[i], dict) else (plan[i][1], plan[i][2])
        old, now = now, {name: read(at) for name, at in files.items()}
        if old is None or i < first or i not in notes: continue
        row = dict(i=i, date=day, files={})
        for file in notes[i]['files']:
            name = file['name']; new = dict(file['renamed'])
            ha, ra = old[name]; hb, rb = now[name]
            ha = [new.get(h, h) for h in ha]
            ia, ca, ba = keyed(ha, ra, file['key']); ib, cb, bb = keyed(hb, rb, file['key'])
            once = {k: r for k, r in zip(ia, ra) if ca.get(k) == 1}
            shared = [(ha.index(c), j, c) for j, c in enumerate(hb) if c in ha and c not in file['key']]
            cells = Counter()
            for k, y in zip(ib, rb):
                if cb.get(k) != 1: continue
                x = once.get(k)
                if x is None or (x == y and ha == hb): continue
                x, y = x.split(SEP), y.split(SEP)
                for p, q, c in shared:
                    if (x[p] if p < len(x) else '') != (y[q] if q < len(y) else ''): cells[c] += 1
            row['files'][name] = dict(before=len(ra), after=len(rb), gone=len(ca.keys() - cb.keys()), added=len(cb.keys() - ca.keys()), blank=[ba, bb], repeated=len([k for k, v in cb.items() if v > 1 and ca.get(k, 0) < 2]), cells=dict(cells))
        f.write(json.dumps(row, ensure_ascii=False) + '\n'); f.flush()
