"""The images that left the National Gallery's data in June 2025, counted straight from the museum's files.

python3 -I claims_gallery.py REPO results/gallery-sealed-run/plan.json results/gallery-image-file-sizes.json results/claims-gallery.json
"""
import csv, io, json, subprocess, sys

repo, plan, sizes, out = sys.argv[1], json.load(open(sys.argv[2])), json.load(open(sys.argv[3])), sys.argv[4]
csv.field_size_limit(1 << 28)

def images(day):
    """The identifier of every published image in the release of that day, and the work it shows."""
    sha, _, files = next(x for x in plan if x[1].startswith(day))
    raw = subprocess.run(['git', '-C', repo, 'cat-file', 'blob', files['published_images.csv'][0]], capture_output=True, check=True).stdout
    return sha, {r['uuid']: r['depictstmsobjectid'] for r in csv.DictReader(io.StringIO(raw.decode('utf-8-sig'), newline=''))}

(s0, june), (s1, july), (s2, august) = images('2025-06-01'), images('2025-07-01'), images('2025-08-01')
gone = june.keys() - july.keys()
C = dict(before=len(june), after=len(july), gone=len(gone), back=len(gone & august.keys()), next=len(august), works=len(set(june.values()) - set(july.values())), shas=[s0, s1, s2],
         sizes=[[day[:10], sha, files['published_images.csv']] for day, sha, files in sizes if 'published_images.csv' in files])
full = [x for x in C['sizes'] if x[2] > 36_000_000]
small = [x for x in C['sizes'] if x[2] <= 36_000_000]
C['lastFull'], C['firstSmall'], C['nextFull'] = max(x for x in full if x[0] < small[0][0]), small[0], min(x for x in full if x[0] > small[-1][0])
json.dump(C, open(out, 'w'), indent=1); print(json.dumps(C, indent=1))
