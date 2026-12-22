#!/bin/sh
set -eu
python3 -B audit.py "$1" "$2" --key 'Object ID' --field 'Constituent ID' \
  --pair Tags 'Tags AAT URL' --pair Tags 'Tags Wikidata URL' \
  --pair 'Artist Display Name' 'Constituent ID' --pair 'Artist Display Name' 'Artist Nationality' \
  --pair 'Artist Display Name' 'Artist Begin Date' --pair 'Artist Display Name' 'Artist End Date' \
  --pair 'Artist Display Name' 'Artist Display Bio' --pair 'Artist Display Name' 'Artist Role' \
  --pair 'Artist Display Name' 'Artist ULAN URL' --pair 'Artist Display Name' 'Artist Wikidata URL' \
  --pause "${COOLDOWN:-0}"
