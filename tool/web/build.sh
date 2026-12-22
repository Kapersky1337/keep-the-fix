#!/bin/sh
# Builds the page into one file. sh build.sh ESBUILD NOTES.json OUT.html
set -e
here="$(cd "$(dirname "$0")" && pwd)"
notes="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
out="$(cd "$(dirname "$3")" && pwd)/$(basename "$3")"
cd "$here"
part="$(mktemp -d)"
trap 'rm -rf "$part"' EXIT
"$1" worker.ts --bundle --minify --format=iife --target=es2022 --outfile="$part/worker.js" --log-level=warning
"$1" page.ts --bundle --minify --format=iife --target=es2022 --outfile="$part/page.js" --log-level=warning
python3 -I - "$notes" "$out" "$part" <<'P'
import sys
page = open('page.html', encoding='utf-8').read()
safe = lambda s: s.replace('</script', '<\\/script').replace('<!--', '<\\!--')
for mark, path, wrap in (('/*STYLE*/', 'page.css', str), ('/*HISTORY*/', sys.argv[1], lambda s: s.replace('<', '\\u003c')), ('/*WORKER*/', sys.argv[3] + '/worker.js', safe), ('/*PAGE*/', sys.argv[3] + '/page.js', safe)):
    assert page.count(mark) == 1, mark
    page = page.replace(mark, wrap(open(path, encoding='utf-8').read()))
open(sys.argv[2], 'w', encoding='utf-8').write(page)
print(f'{len(page.encode()):,} bytes')
P
