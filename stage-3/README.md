# Keep the Fix, stage 3

**Zeel Patel · 21 December 2026**

This is the prototype from the third stage of the contest. Only its links have changed since. The final version is [one folder up](../README.md).

[Run the interactive study](https://kapersky1337.github.io/keep-the-fix/stage-3/) or open index.html offline. The four candidate editing programs are learned in your browser from 32 paired records. Choose the counterexample and watch the answers separate. The full-file results come from a separate Python replay.

[The scale test](scale/README.md) covers mixed, noisy files. [The five-object replay](order/README.md) tests link order across releases. [The audit report](report.json) contains counts and the four matching rules.

## Run the tests

Python 3.11 or later and a current Node.js release suffice. There are no external packages.

```sh
python3 -B -m unittest -v
python3 -B demo.py
node --single-threaded test_page.mjs
```

The page test exercises the JavaScript with a small simulated DOM. It checks learning and the inputs. It does not verify visual rendering.

## Replay the public case

[The Met’s Open Access project](https://github.com/metmuseum/openaccess) provides two public CSV releases from 14 June 2021 under CC0. Use the [earlier file](https://media.githubusercontent.com/media/metmuseum/openaccess/117ac604063d2ec5beef39bff30f5da588f87077/MetObjects.csv) as `before.csv` and the [later file](https://media.githubusercontent.com/media/metmuseum/openaccess/26f972959e9555e6eb6ce6a7d8109af23eb56a28/MetObjects.csv) as `after.csv`. Allow about 616 MB. The source checksums are in `releases.sha256`.

```sh
shasum -a 256 -c releases.sha256
sh replay.sh before.csv after.csv > replay.json
diff -u report.json replay.json
```

The paired pass compares 476,014 rows and 54 columns. `column_groups` only counts a row when the anchor field is nonempty and unchanged. Missing counters mean zero. A match in the number of list positions cannot establish that the same person occupies each position. A collision counts a later string with at least two distinct earlier strings, regardless of whether the combination was intended.

The earlier [export investigation](https://github.com/Kapersky1337/the-missing-digit/tree/main/keys/history) predated this retrospective experiment. The learner searches a fixed set of common edits. There was no blind deployment test. `demo-data.json` contains the first 32 distinct populated constituent strings, their first object IDs and paired values, and the bench example. `tiffany.json` is an archived [object response](https://collectionapi.metmuseum.org/public/collection/v1/objects/462). The museum has not endorsed this tool.

## Try another aligned CSV pair

```sh
python3 -B audit.py old.csv new.csv --key 'row_id' --field 'author_ids' --pair 'authors' 'author_ids'
```

The default sample size is 32 distinct nonempty source strings. With fewer distinct inputs the learner leaves the program list empty. Use `--examples 4` for a small example. If no short program matches the examples, the program list is also empty. An empty rule within the list denotes the identity transformation. Later counterexamples are counted for each candidate. Any conflicting training repeats, incomplete rows or unaligned keys require manual inspection.

Inputs stay local. The command prints summary data and may include a row key when a rule fails. Review before sharing output. The local learner searches the file pair you supply. No external model receives the records and no automatic repair is applied.
