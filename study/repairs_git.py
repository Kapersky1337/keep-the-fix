"""For everything on hold: did a later release put it right, and after how many days?

  a removed record      when its key is in the file again
  a cell                when it shows its old value again
  a repeated key        when no two records share it any more
  a broken link         when it leads to a record again
  a file or a column    when it is there again

python3 -I repairs_git.py REPO PLAN.json RUN_DIR OUT.csv
"""
import csv, glob, io, json, re, subprocess, sys
from datetime import date

repo, plan, run, out = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
csv.field_size_limit(10**9)
notes = {r['i']: r for p in glob.glob(run + '/*.jsonl') for l in open(p) for r in [json.loads(l)]}
clean = lambda h: h.strip().strip('"')


class Sheet:
    def __init__(self, i, name, key):
        raw = subprocess.run(['git', '-C', repo, 'cat-file', 'blob', plan[i][2][name][0]], capture_output=True, check=True).stdout
        rows = csv.reader(io.StringIO(raw.decode('utf-8-sig'), newline=''))
        self.head = [clean(h) for h in next(rows, [])]; self.rows, self.twice = {}, set(); at = [self.head.index(k) for k in key if k in self.head]
        for r in rows:
            if not r: continue
            k = ' · '.join(r[j].strip() for j in at)
            if k in self.rows: self.twice.add(k)
            self.rows[k] = r

    def cell(self, k, c):
        r = self.rows.get(k)
        return None if r is None or c not in self.head else r[self.head.index(c)] if self.head.index(c) < len(r) else ''


def sheet(i, name, key):
    """Every file is read once for each month and key, and forgotten a month later."""
    for old in [k for k in sheets if k[0] < i - 1]: del sheets[old]
    at = (i, name, tuple(key))
    if at not in sheets: sheets[at] = Sheet(i, name, key) if name in plan[i][2] else None
    return sheets[at]


def right(h, i, k, old):
    if h['kind'] == 'file-gone': return k in plan[i][2]
    s = sheet(i, h['file'], h['key'])
    if s is None: return False
    if h['kind'] in ('columns-gone', 'column-renamed'): return k in s.head
    if h['kind'] == 'rows-gone': return k in s.rows
    if h['kind'] == 'keys-repeated': return k not in s.twice
    if h['kind'] == 'links-broken':
        to = sheet(i, *h['to']); value = (s.cell(k, h['columns'][0]) or '').strip()
        return bool(to and value) and any(value in (x.strip() for x in key.split(' · ')) for key in ([value] if value in to.rows else to.rows if len(h['to'][1]) > 1 else []))
    return s.cell(k[0], k[1]) == old


sheets, watch, held = {}, [], []
for i, note in sorted(notes.items()):
    day = date.fromisoformat(plan[i][1][:10]); keyed = {f['name']: [clean(k) for k in f['key']] for f in note['files']}
    for h in watch:
        for k, old in list(h['open'].items()):
            if right(h, i, k, old): h['back'].append((day - h['day']).days); del h['open'][k]
    watch = [h for h in watch if h['open']]
    for f in note['findings']:
        if f['verdict'] != 'hold': continue
        h = dict(kind=f['kind'], file=f['file'], key=keyed.get(f['file'], []), columns=[clean(c) for c in f['columns']], day=day, back=[], line=f)
        if f['kind'] == 'file-gone': h['open'] = {f['file']: None}
        elif f['kind'] == 'columns-gone': h['open'] = dict.fromkeys(h['columns'])
        elif f['kind'] == 'column-renamed': h['open'] = dict.fromkeys(re.findall(r'“([^”]*)” is now', f['detail']))
        elif f['kind'] in ('rows-gone', 'keys-repeated'): h['open'] = dict.fromkeys(f['keys'])
        elif f['kind'] == 'links-broken':
            to = re.search(r'points to (\S+)\. ', f['detail'])[1]; h['to'] = (to, keyed.get(to, [])); h['open'] = dict.fromkeys(f['keys'])
        else:
            now, last = sheet(i, h['file'], h['key']), sheet(i - 1, h['file'], h['key'])
            h['open'] = {(k, c): last.cell(k, c) for k in f['keys'] for c in h['columns'] if last and now and last.cell(k, c) is not None and now.cell(k, c) is not None and last.cell(k, c) != now.cell(k, c)}
        h['size'] = len(h['open']); held.append(h); watch.append(h)
    print(i, note['date'][:10], len(watch), 'still open', flush=True)
rows = []
for h in held:
    f, back = h['line'], sorted(h['back'])
    rows.append([h['day'].isoformat(), f['kind'], f['file'], ' + '.join(h['columns']), f['count'], h['size'], len(back), back[0] if back else '', back[-1] if back else '', f['title']])
with open(out, 'w', newline='') as g: csv.writer(g).writerows([['release', 'kind', 'file', 'columns', 'count', 'followed', 'put right', 'first after days', 'last after days', 'line on the note'], *rows])
print(len(rows), 'held lines;', sum(r[6] > 0 for r in rows), 'at least partly put right;', sum(r[5] > 0 and r[6] == r[5] for r in rows), 'fully')
