# Four labels, four links, two different orders

**Zeel Patel · Keep the Fix · 21 December 2026**

In two Met collection exports, [object 5814](https://www.metmuseum.org/art/collection/search/5814) has the same four tags, in the same order. It also has the same four Wikidata URLs. Compare them one position at a time.

| Tag | June 2021 | December 2026 | Earlier object with just this tag | Earlier single-tag records |
|---|---|---|---|---:|
| Animals | Q729 | Q729 | 2375 | 1,655 |
| Boars | Q58697 | Q58697 | 26144 | 50 |
| Deer | Q144 | Q685795 | 3100 | 245 |
| Dogs | Q685795 | Q144 | 632 | 404 |

The last two links traded places. The later sequence matches what the earlier one-tag objects predict. Counting positions or comparing an unordered collection of links would miss the change.

## Try five objects offline

Run these commands from this directory with Python 3.11 or later. No packages or network access are required.

```sh
python3 -B replay.py --example
python3 -B -m unittest -v test_replay
```

The two small CSVs contain four original fields from the five objects above. The example has one reference per tag. The support counts in the table come from the full earlier export. The example is the shortest assessable reorder, breaking ties by lowest numeric object ID. The choice does not depend on which date matches the prediction.

## Reproduce the full count

Download the [14 June 2021 export at 22:20 UTC](https://media.githubusercontent.com/media/metmuseum/openaccess/26f972959e9555e6eb6ce6a7d8109af23eb56a28/MetObjects.csv) as `earlier.csv` and the [14 December 2026 export](https://media.githubusercontent.com/media/metmuseum/openaccess/db75f3399deff7274a286bee74f7eb966af0411a/MetObjects.csv) as `later.csv`. Allow about 660 MB. Keep the original bytes. The script verifies both SHA-256 digests, checks field counts and rejects missing or duplicate numeric object IDs.

```sh
python3 -B replay.py earlier.csv later.csv > rerun.json
diff -u report.json rerun.json
```

The earlier release contains 128,137 rows with multiple tags. Of these, 414 object IDs disappear from the later export and 38,368 have different tag text. The remaining **89,355 objects** have identical tag strings. Every one has the same number of slots for tags and each URL list at both dates. We split at every pipe and preserve empty positions, duplicate URLs, case and whitespace.

| What happened to the URL list? | Wikidata | Getty AAT |
|---|---:|---:|
| Identical order and contents | 88,913 | 89,354 |
| Same contents, different order | 442 | 0 |
| Different contents | 0 | 1 |

For each vocabulary separately, use only the **80,443 earlier one-tag records** to form a dictionary. A term qualifies only if its observed URLs agree and the one URL is nonblank. Concatenate those predictions in tag order. Withhold the prediction if any term lacks support. Each tested object has multiple tags, so none supplied a training label.

For Wikidata, **277 of 442 reorders** had a prediction. All 277 moved toward the predicted sequence, zero moved away and zero matched neither. These rows represent 267 distinct combinations of tag text, earlier URL list and later URL list. Of the other 165, 163 lacked an unambiguous reference for every tag and two had blank references. Among 72,774 other rows with a complete prediction, the sequence agreed at both dates in every case.

Requiring at least two earlier examples for every tag leaves 228 assessable reorders. Requiring ten leaves 115. Requiring 100 leaves 15. The full report also includes the separate Getty Art & Architecture Thesaurus comparison. One AAT list changed contents and moved away from its earlier single-tag prediction.

## What this tests

This exploratory check followed an earlier study of the same collection. It uses a separate dictionary built from the earlier file. The original short string learner could not infer label-to-URL mappings. The 277 are evidence of agreement with one internal convention. A catalog can deliberately change its conventions. The files cannot establish intent, semantic correctness, the date of an edit between snapshots, or independent confirmation from a second institution. Repeated tag combinations mean the rows are not independent trials. The script never edits an object or assigns a score to the museum.

## Sources and rights

The Metropolitan Museum of Art supplies the public collection metadata through its [Open Access project](https://github.com/metmuseum/openaccess) under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Compare the [earlier revision](https://github.com/metmuseum/openaccess/commit/26f972959e9555e6eb6ce6a7d8109af23eb56a28) with the [later revision](https://github.com/metmuseum/openaccess/commit/db75f3399deff7274a286bee74f7eb966af0411a). Only museum CSV fields enter the audit. The URLs are compared as text, with no calls to Wikidata or Getty. No images or museum marks are included. This is an independent analysis with no institutional endorsement.
