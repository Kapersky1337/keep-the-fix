# Protocol for the third sealed test

Written on 2026-12-22 16:25 UTC, before any of the data below was downloaded or opened. Only the repository's name, licence, file names, file sizes and commit dates had been seen. The National Gallery of Art is a famous museum and what a museum's tables hold is common knowledge, so the test is blind to the data and not to the subject.

## Why a third test

The first two failed. On India's Local Government Directory the checker held something in 47 of 59 months and asked a person to read a median of 13 lines a month, most of them noise. On the airport list it asked a median of 8 questions a month, and the limit had been set at 7. Both results stay on record, in `results/lgd-first-run` and `results/airports-sealed-run`.

The airport run had four causes, and each was fixed as a general rule:

1. A number written with fewer meaningless digits (34.34260177612305 and 34.342602) was reported as a loss. Now it is not, up to one part in a million.
2. A code that had moved to another column of the same record was reported as lost. Now the checker looks there first.
3. A file that covers only some of the records of another was not recognised as linked to it. Now a column's name can speak for the link, and a column can point to any unique code, not only to the key.
4. The checker had no idea what a normal month looks like. Now it remembers how many edits each column usually sees.

The same airport months now give a median of 3.5 questions, and India's months a median of 4. Those numbers prove little, because the fixes were written while looking at that data.

## What is frozen

The eight source files of the checker and the program that runs the test, at these SHA-256 values. Nothing in them may change between this protocol and the run.

    fc55c4909d25dde966e35c79667ffd2df00e0a6dfd634a1d25d56f1cef8b0b15  check.ts
    82636dc8c0d5a0a2cfb9e0e2838450e5ad1104faf1140ebb515a20bcb10cc6c5  events.ts
    b8451351564e97ed5a4ae6a8a3c0b93110c735ea5597eddfa77cdf5a6bfdb81d  links.ts
    38301ebde0948a11ff01ff6d576dbc827531c2dbe86eb31874be3a5c52ff49e0  profile.ts
    9f86601d2c6a8caa805c414314d5bf96d59ae0df9d17b15d1e98545c376031ba  release.ts
    bce7053608a511cd70e3bc435eef6d2b908103e50305c7c7bc53f1a104e45fa8  rules.ts
    fabf74fdc00d1a1e35df47494b621a430d8115d1202b632cefa422dccb5dbc9a  history.ts (in this folder)
    a6bee5ffcb7e56870c245b24cba061ccf5dd1a219a39602255643eb7a049f123  table.ts
    ddb4131cf25e1b5576c0eb9a32aec93c5bbf1e9a9770bd840ea92f029455c435  words.ts

Everything the checker knows was set on four datasets: the Met's two releases of 14 June 2021, the Whitney's 367 releases, India's register and the airport list.

## Data

The open data of the National Gallery of Art in Washington (github.com/NationalGalleryOfArt/opendata, CC0). Fifteen linked CSV files, 305 MB in the last release: the objects, the people and firms connected to them, their dimensions, terms, texts, locations and images.

One release a month: the first commit of each calendar month (UTC) from the first release in March 2021 to December 2026. All CSV files in its `data` folder are used, exactly as published. A month without a commit is left out and reported.

## Run

One run in date order, as the publisher would have used it: each note may look at the tallies of the twelve notes before it. No other options, so the checker has to find the keys, the links between files and the rules without help. If it crashes, runs out of memory or a file cannot be read, that is a result and is reported. If the code has to change afterwards, this first result is still the one reported.

## What is measured

1. Comparisons with something held, with a question, and with neither. Questions a month, where the same edit made in several columns counts once.
2. Whether a separate Python program, sharing no code, gets the same counts of records and cells.
3. For everything held: whether later releases repaired it, and after how many days.
4. Time and memory.
5. A reading of every Hold and Ask against the raw files, sorted into three, and published with the reasons.
   - A real loss: something a reader could look up in the last release cannot be found in the new one, or no longer leads anywhere.
   - A real change that someone who knows the records should confirm.
   - Noise: nothing was lost and nothing needed deciding, because the value means the same as before, still stands in the same record, or is already asked about on another line of the same note.

## What counts as failing

The same bar as before. The test fails if more than one Hold in five is noise, or if half of the months or more need a person to answer over seven questions. The gallery publishes fifteen files and the airport list seven, but the limit stays at seven.

This is the last sealed test for this entry. A poor result is reported as a poor result.
