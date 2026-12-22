"""List every release in the Whitney Museum's repository, oldest first. python3 -I releases.py WHITNEY.git OUT.json
Get the repository with: git clone --bare https://github.com/whitneymuseum/open-access WHITNEY.git"""
import json, subprocess, sys
repo, out = sys.argv[1:]
git = lambda *a: subprocess.run(['git', '-C', repo, *a], capture_output=True, text=True, check=True).stdout
rows = []
for line in reversed(git('log', '--format=%H %cI').splitlines()):
    sha, day = line.split()
    files = {}
    for f in git('ls-tree', '-rl', sha).splitlines():
        meta, path = f.split('\t')
        files[path] = meta.split()[2:4]
    rows.append([sha, day, files])
json.dump(rows, open(out, 'w'))
print(len(rows), 'commits', sum('artworks.csv' in r[2] for r in rows), 'releases')
