"""Pack the 366 Whitney notes for the page. python3 -I notes.py RUN_DIR BLOBS.json OUT.json"""
import glob, json, sys
rows = [b for b in json.load(open(sys.argv[2])) if 'artworks.csv' in b[2]]
R = sorted((r for p in glob.glob(sys.argv[1] + '/*.jsonl') for r in map(json.loads, open(p))), key=lambda r: r['i'])
cut = lambda s: s if len(s) <= 700 else s[:699] + '…'
notes = []
for r in R:
    findings = [{k: v for k, v in dict(verdict=f['verdict'], kind=f['kind'], file=f['file'], columns=f['columns'], count=f['count'], title=f['title'], detail=f['detail'], **({'with': f['with']} if 'with' in f else {}), examples=[[e['key'], cut(e['before']), cut(e['after'])] for e in f['examples'][:3]]).items()} for f in r['findings']]
    notes.append(dict(changes=r['changes'], records=sum(f['after'] for f in r['files']), findings=findings))
json.dump(dict(releases=[[b[0], b[1][:10]] for b in rows], notes=notes), open(sys.argv[3], 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(rows), 'releases', len(notes), 'notes')
