# The second pass

Run from the repository root with Python 3.11 or later. No packages or remote calls.

```sh
python3 -B scale/test_scale.py
python3 -B scale/minority.py > group-run.json
diff -u scale/minority.json group-run.json
python3 -B scale/stress.py > stress-run.json
diff -u scale/synthetic.json stress-run.json
python3 -B scale/robust.py before.csv after.csv --key 'Object ID' --field 'Constituent ID' > met-run.json
diff -u scale/full.json met-run.json
```

Get the two Met files from the [main instructions](../README.md). The last run needs the files locally. All others run offline with built-in data.

## Decisions

The old alignment test rejects reordered keys. This version streams two selected columns per file into indexed temporary SQLite tables. A join keeps only unique nonblank keys present on both sides. It does not trim, coerce or fuzzy-match keys. Check duplicates, insertions and deletions separately before publishing. Each record must have the header’s field count. Empty source strings stay out of training and testing. A repeated source with multiple destinations never teaches the rule, but it stays in the test.

Take the first 128 distinct unambiguous inputs in a fixed digest order. Each teaches one vote. Evaluate 1,561 short programs. First minimize disagreement, then prefer fewer operations. Retain every tie. On every other populated row, count how often all tied rules concur with the actual new value, disagree with one another or agree on a different value. These counts weight rows, so common strings can dominate.

The prototype returns unresolved with fewer than 128 training or 128 remaining distinct inputs, more than 32 tied best programs or less than 80% agreement on training inputs or test rows. The optional group callback takes the object key and source string and returns a predeclared stratum. Each observed test group needs at least 16 rows and 80% agreement. Up to 256 groups are supported. The guard cannot see an absent group or a split nobody knows to check. These are review thresholds chosen for demonstration. They have no calibrated statistical meaning.

The report contains the first eight example keys needing review and aggregate counts. Keep files and reports on an authorized machine. The test creates local temporary data on disk. It does not encrypt or securely erase that data. No input file is rewritten. Running costs depend on key sizes, disk speed, the number of candidate programs and class balance.

## Two different failure modes

In stress.py, two generated tables of 1,001,001 records each share 988,000 usable keys. The second arrives in a modular permutation. Each side includes 10,000 unmatched unique keys, 1,000 repeated keys and one blank key. The planted rule removes a bar and the last digit. We add 43 to every twentieth result. Seven of 50,000 planted exceptions land in training. The other 49,993 are the exact exceptions among 987,872 held-out rows. The test intentionally makes the rule expressible. This is not a precision estimate for museum data.

In minority.py, one branch keeps both IDs intact on purpose. Only six examples from that branch enter training. On the other 19,872 records, the rule fits all 18,878 main-branch rows and fails on all 994 smaller-branch rows. Both input populations are constructed. A pooled review suggestion can bury a systematic exception. The new guard withholds it.

One local run on an Apple silicon Mac took 14.56 seconds and 56.0 MiB peak resident memory for the generated pair. The Met pair took 11.95 seconds and 55.4 MiB. The timers include Python startup. The synthetic run includes generation, the Met run includes CSV parsing. Disk space is additional. Results were identical on rerun. The trial is a capacity demonstration on narrow fields.
