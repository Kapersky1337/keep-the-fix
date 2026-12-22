# Protocol for the sealed test

Written on 2026-12-22 15:02 UTC, before any of the files below were opened. Only their names and sizes had been seen.

## Question

The checker was built while looking at two museums. Does it still give a useful note on data it has never seen, from another country, another field and another script?

## What is frozen

The seven source files of the checker, at these SHA-256 values. Nothing in them may change between this protocol and the run.

    937836792dbb585136c1fb8491f1fe44db1df9665ae5ecfdf564009b5bf411e8  src/table.ts
    8f6a901ea3949563c56b44ab13ab52be82440558d70fec67c554a5bed7d93d3b  src/rules.ts
    b255bda2dee30e79eaff4ad371deca2f4a2a6c6a1759be3423695a16d0eb236a  src/profile.ts
    0e2595d0d2efde1e81f79c9570617ade018e28bbb3e50c5cd093c707133189b5  src/links.ts
    e5e189e879284bc40b9b5aec485d180029f732ec550a56f3dba726fb2bcd2af6  src/check.ts
    f5d2c9cf29d844414e5f97def824eaf24132cf511520137cbfe2cdb4ed72f163  src/release.ts
    e47c4444075d6385c73be5af445017c95c054a824cd3bd06e59d4d49a06114d9  src/words.ts

Everything the checker knows was set on the Met's two releases of 14 June 2021 and on the Whitney's 367 releases.

## Data

India's Local Government Directory, the government's register of states, districts, subdistricts, blocks, villages, village councils and towns. The copies come from Ram Seraph's independent daily archive (github.com/ramSeraph/opendata, releases lgd-archive, lgd-archive-extra1 and lgd-latest).

Seven files per release: states, districts, subdistricts, blocks, villages, pri_local_bodies, urban_local_bodies.

One release per month, January 2022 to December 2026: the earliest day of the month on which all seven files exist. Each month is compared with the month before. That is 60 releases and 59 comparisons. Files are used exactly as archived.

## Run

One run with no options, so the checker has to find the keys, the links between files and the rules without help. If it crashes or a file cannot be read, that is a result and is reported. If the code has to change, the first result is still reported next to the second.

## What is measured

1. Comparisons with something held, with a question, and with neither.
2. Whether a separate Python program, sharing no code, gets the same counts of records and cells.
3. For everything held: whether the directory's own later releases repaired it, and after how many days. This uses the same program as for the Whitney.
4. Time and memory.
5. A reading of every Hold and Ask line, sorted into three: a real loss, a real change someone should confirm, or noise. The list is published with the reasons.

A poor result is reported as a poor result.
