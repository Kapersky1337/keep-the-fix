"""Ask the Met's live catalogue about 60 objects: 40 whose numbers can be put back from the file of 14 June 2021, and 20 added since.

python3 -I met_live.py MET OUT.jsonl            asks once every 1.5 seconds and stops when the museum says no
python3 -I met_live.py MET OUT.jsonl --list     only shows which objects it would ask about
MET holds before.csv (14 June 2021) and today.csv.
"""
import csv, json, random, subprocess, sys, time

met, out = sys.argv[1:3]
csv.field_size_limit(10**9)


def numbers(name):
    with open(f'{met}/{name}.csv', encoding='utf-8-sig', newline='') as f:
        rows = csv.reader(f); head = next(rows); o, c = head.index('Object ID'), head.index('Constituent ID')
        return {r[o]: r[c] for r in rows}


june, today = numbers('before'), numbers('today')
cut = lambda s: s.replace('|', '')[:-1]
back = sorted(k for k, v in today.items() if v.strip() and june.get(k) and cut(june[k]) == v)
new = sorted(k for k, v in today.items() if v.strip() and k not in june)
pick = random.Random(20261222)
ask = [(k, 'restored') for k in pick.sample(back, 40)] + [(k, 'new') for k in pick.sample(new, 20)]
if '--list' in sys.argv: print(*(k for k, _ in ask)); sys.exit()
with open(out, 'w') as f:
    for k, group in ask:
        said = subprocess.run(['curl', '-sS', '-w', '\n%{http_code}', f'https://collectionapi.metmuseum.org/public/collection/v1/objects/{k}'], capture_output=True, text=True, check=True).stdout
        body, code = said.rsplit('\n', 1); row = dict(object=k, group=group, code=code)
        if code == '200': row |= dict(api=[str(c['constituentID']) for c in json.loads(body).get('constituents') or []], june=june.get(k, ''), today=today[k])
        f.write(json.dumps(row) + '\n'); f.flush()
        if code in ('403', '429'): break
        time.sleep(1.5)
