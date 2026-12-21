"""Audit ordered URL lists in two local Met Open Access exports. Python 3.11+."""
from collections import Counter, defaultdict
from hashlib import file_digest
from pathlib import Path
import argparse
import csv
import json

FILES = (
    "418ca33a5b878066e5c3c8efce3a3717bce492b637788e1028489fd83b319dc2",
    "99d96fda7b978afd491516022bc4ad7f1e8d8ccf2620ebdf7827457071a1d288",
)
FIELDS = ("Object ID", "Tags", "Tags Wikidata URL", "Tags AAT URL")
VOCAB = ("Wikidata", "AAT")
LEVELS = (1, 2, 5, 10, 25, 50, 100)


def project(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        data = csv.reader(f, strict=True)
        header = next(data, [])
        if len(set(header)) != len(header) or not set(FIELDS).issubset(header):
            raise ValueError("Expected unique column names and all four audit fields")
        positions = [header.index(k) for k in FIELDS]
        seen = set()
        for number, row in enumerate(data, 2):
            if len(row) != len(header):
                raise ValueError(f"Wrong number of fields at record {number}")
            key, tags, wiki, aat = (row[i] for i in positions)
            if not key.isascii() or not key.isdecimal() or int(key) in seen:
                raise ValueError(f"Invalid or duplicate Object ID at record {number}")
            seen.add(int(key))
            yield int(key), tags, (wiki, aat)


def anchors_for(labels, evidence):
    refs = []
    for label in labels:
        options = evidence.get(label)
        if not options or len(options) != 1:
            return None, "unavailable_or_conflicting"
        url, ids = next(iter(options.items()))
        refs.append((url, len(ids), min(ids)))
    if any(not rec[0].strip() for rec in refs):
        return None, "blank_reference"
    return refs, None


def relation(before, after):
    if before == after:
        return "same_sequence"
    if sorted(before) == sorted(after):
        return "reordered"
    return "different_contents"


def replay(earlier, later):
    # Fit only on earlier single-tag rows. A tag can have several competing URLs.
    mappings = [defaultdict(lambda: defaultdict(list)) for _ in VOCAB]
    multi = {}
    scope = Counter()
    for key, tags, urls in project(earlier):
        scope["earlier_rows"] += 1
        if "|" in tags:
            multi[key] = tags, urls
        elif tags.strip():
            scope["earlier_singletons"] += 1
            for mapping, url in zip(mappings, urls):
                if "|" not in url:
                    mapping[tags][url].append(key)
    scope["earlier_multitag"] = len(multi)
    counts = [Counter() for _ in VOCAB]
    changes = [Counter() for _ in VOCAB]
    by_size = [Counter() for _ in VOCAB]
    support = [Counter() for _ in VOCAB]
    unique = [set() for _ in VOCAB]
    missing = [Counter() for _ in VOCAB]
    witness = [None for _ in VOCAB]
    novel = [Counter() for _ in VOCAB]
    for key, tags, urls in project(later):
        scope["later_rows"] += 1
        if key not in multi:
            continue
        scope["still_present"] += 1
        old_tags, old_urls = multi[key]
        if tags != old_tags:
            scope["changed_tag_text"] += 1
            continue
        scope["same_tag_text"] += 1
        labels = tags.split("|")
        for j, (old, new) in enumerate(zip(old_urls, urls)):
            a, b = old.split("|"), new.split("|")
            counts[j]["equal_lengths_both_dates"] += len(a) == len(b) == len(labels)
            state = relation(a, b)
            counts[j][state] += 1
            refs, problem = anchors_for(labels, mappings[j])
            if state == "reordered":
                by_size[j][len(labels)] += 1
            if problem:
                if state == "reordered":
                    missing[j][problem] += 1
                continue
            expected = [r[0] for r in refs]
            if state != "reordered":
                novel[j]["other_anchored_rows"] += 1
                novel[j]["other_agree_earlier"] += a == expected
                novel[j]["other_agree_later"] += b == expected
                continue
            direction = ("toward" if b == expected else
                         "away" if a == expected else "neither")
            changes[j][direction] += 1
            unique[j].add((tags,old,new))
            for threshold in LEVELS:
                support[j][threshold] += min(r[1] for r in refs) >= threshold
            # Select without regard to whether agreement improved.
            rank = (len(labels), key)
            if witness[j] is None or rank < witness[j][0]:
                witness[j] = (rank, dict(
                    object_id=key, tags=labels, earlier=a, later=b,
                    single_tag_prediction=expected,
                    example_object_ids=[r[2] for r in refs],
                    single_tag_support=[r[1] for r in refs]))
    scope["earlier_multitag_absent_later"] = len(multi)-scope["still_present"]
    out = {"scope": dict(scope)}
    for j, name in enumerate(VOCAB):
        out[name] = dict(
            equal_lengths_both_dates=counts[j]["equal_lengths_both_dates"],
            same_sequence=counts[j]["same_sequence"],
            different_contents=counts[j]["different_contents"],
            reordered=counts[j]["reordered"],
            reordered_by_tag_count=dict(sorted(by_size[j].items())),
            reordered_unresolved=dict(missing[j]),
            reordered_assessable=sum(changes[j].values()),
            distinct_assessable_triples=len(unique[j]),
            agreement_among_reorders={k:changes[j][k] for k in ("toward","away","neither")},
            assessable_at_minimum_support=dict(support[j]),
            comparison_outside_reorders=dict(novel[j]),
            shortest_assessable_reorder=witness[j][1] if witness[j] else None)
        if sum(changes[j].values())+sum(missing[j].values()) != counts[j]["reordered"]:
            raise ValueError("Unaccounted reordering")
    return out


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("files", type=Path, nargs="*", help="Earlier CSV then later CSV")
    p.add_argument("--example", action="store_true", help="Run five local objects only")
    args = p.parse_args()
    if args.example:
        if args.files:
            p.error("Use --example by itself")
        files = [Path(__file__).with_name(f"example-{year}.csv") for year in (2021, 2026)]
    else:
        if len(args.files) != 2:
            p.error("Supply both CSVs or choose --example")
        files = args.files
        for path, digest in zip(files, FILES):
            with path.open("rb") as f:
                if file_digest(f,"sha256").hexdigest() != digest:
                    p.error(f"Wrong snapshot or file order at {path.name}")
    print(json.dumps(replay(*files), indent=2))
