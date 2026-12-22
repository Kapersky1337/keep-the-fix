"""Download the data of the fourth sealed test. python3 -I fetch_blind.py moma|genes CHOSEN.json FOLDER

moma   [[date, commit], ...]            Artists.csv and Artworks.csv of each commit, from GitHub's file store
genes  [{day, hgnc_complete_set, withdrawn}, ...]   names in the register's public archive
Every file is stored with gzip, and PLAN.json lists what each release consists of, with the SHA-256 of the file as published.
"""
import gzip, hashlib, json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

what, chosen, folder = sys.argv[1], json.load(open(sys.argv[2])), Path(sys.argv[3])
folder.mkdir(parents=True, exist_ok=True)
if what == 'moma':
    jobs = [(day[:10], f, f'https://media.githubusercontent.com/media/MuseumofModernArt/collection/{sha}/{f}') for day, sha in chosen for f in ('Artists.csv', 'Artworks.csv')]
else:
    jobs = [(x['day'], f'{f}.txt', 'https://storage.googleapis.com/public-download-files/' + quote(x[f])) for x in chosen for f in ('hgnc_complete_set', 'withdrawn')]


def get(job):
    day, name, url = job
    path = folder / f'{day}-{name}.gz'
    if not path.exists():
        raw = subprocess.run(['curl', '-sSfL', '--compressed', '--retry', '3', '--max-time', '300', '-A', 'dataset-comparison', url], capture_output=True, check=True).stdout
        part = path.with_suffix('.part'); part.write_bytes(gzip.compress(raw, 6, mtime=0)); part.rename(path)
    raw = gzip.decompress(path.read_bytes())
    return day, name, path.name, len(raw), hashlib.sha256(raw).hexdigest()


with ThreadPoolExecutor(4) as pool: got = list(pool.map(get, jobs))
days = sorted({g[0] for g in got})
json.dump([dict(day=d, files={g[1]: g[2] for g in got if g[0] == d}, sha256={g[1]: g[4] for g in got if g[0] == d}, bytes={g[1]: g[3] for g in got if g[0] == d}) for d in days], open(folder / 'PLAN.json', 'w'), indent=0)
print(len(days), 'releases', len(got), 'files', f'{sum(g[3] for g in got):,} bytes')
