# Protocol for the fourth sealed test

Written on 2026-12-22 17:44 UTC, before any of the data below was downloaded or opened. Of the Museum of Modern Art I had seen the repository's name, licence, file names and commit dates. Of the gene register I had seen the names, sizes and dates of the files. The column names in the last section are common knowledge about both. I had not looked at a record of either.

## Why there is a fourth

Protocol 3 says "This is the last sealed test for this entry." The National Gallery failed it: a median of 12 questions a month, and 86 of 192 Holds were noise. I then changed the checker, so the version I am handing in would have had no blind test of its own. I would rather break that sentence, and say so, than hand in a version nobody has tested. The three failures stay on record and stand in the report.

After this test the checker does not change, whatever the test shows. The files below are the ones handed in.

## What changed since the third

All of it is general. Nothing names a dataset, a file or a column.

1. Records removed from several files in one release are one question, and two files that lost the same identifiers are one Hold.
2. A file that loses some records every month gets a question for it and no Hold, up to three times its normal loss.
3. A column whose values come and go gets a question when cells are emptied, and no Hold.
4. Columns edited in the same records are one question. So are all edits made one at a time.
5. Dates with a time of day are bookkeeping, whatever the column is called.
6. Values that said "0", "-" or "n/a" are not lost when the cell is emptied, but somebody is asked.
7. A cut that leaves the old value readable in another cell of the same record is a question and no Hold.
8. Records that point to another record than before are "moved", and the rules for text leave them alone.
9. A letter that was cut off counts as lost even when the same letter happens to stand inside another word.
10. In tab-separated files a quotation mark opens a cell only when another one closes it.

With these changes the months of the three failed tests now give a median of 2 questions (India), 3 (airports) and 4 (gallery). Those numbers prove little, because the changes were written while looking at that data. That is why there is a fourth test.

## What is frozen

The source files of the checker and of the test, at these SHA-256 values.

```
8037d8333219392949d680bb8966f363c4f73be9928edee9f44e4fe7afeee289  check.ts
3dafae3439645d84c178377bfae4e0e48eeba4e3d346d321bc093a1728120b52  events.ts
b8451351564e97ed5a4ae6a8a3c0b93110c735ea5597eddfa77cdf5a6bfdb81d  links.ts
38301ebde0948a11ff01ff6d576dbc827531c2dbe86eb31874be3a5c52ff49e0  profile.ts
9f86601d2c6a8caa805c414314d5bf96d59ae0df9d17b15d1e98545c376031ba  release.ts
433113c8628419882ba9ae3d59ecf7e43db20df29ea04c39d6f2fee05d6d75d0  rules.ts
ecb901f1c99f71bf384a20f2d9fac6e6ca18640e21209a03339c6a0762420524  table.ts
ddb4131cf25e1b5576c0eb9a32aec93c5bbf1e9a9770bd840ea92f029455c435  words.ts
5393b94e8513d8134e1267152bcde1c5ad4e5c196d3ae2e55a9fd299542fe869  run-history.ts
be069b6098ac1276f36785c3dd73aec6a655cc0e7ea6518624b9ac070f625226  run-plant_blind.ts
df92da62a7a9bd59a0b88f716f322be5794fba22dc04ec8c182c92cc58f786b5  run-source.ts
520e1e76aa05d7a020c558888efe99cb7124ec8d01b956fd9883657973ba5e25  run-fetch_blind.py
f158853043ed264fae84c87e53e54003748ddd55d49d4148cc88fd057fd64eb6  run-recount_all.py
```

## Data

1. The collection of the Museum of Modern Art in New York (github.com/MuseumofModernArt/collection, CC0): `Artists.csv` and `Artworks.csv`. One release a month, the first commit of each calendar month (UTC) from December 2024 to December 2026. That is 25 releases and 24 comparisons. The museum keeps these files in Git LFS and pays for the traffic, so I take two years and not ten.
2. The register of human gene names of the HUGO Gene Nomenclature Committee (genenames.org, CC0): `hgnc_complete_set` and `withdrawn` from its public monthly archive, tab-separated. The first day of each month on which both files are there, from March 2021 to December 2026. That is 55 releases and 54 comparisons. Fifteen months are missing from the archive, or lack one of the two files, and are left out.

Neither is a register I have used here before. The second has nothing to do with museums, places or transport.

## Run

One run each, in date order, as the publisher would have used it: each note may look at the tallies of the twelve notes before it. No other options, so the checker has to find the keys, the links between files and the rules without help. If it crashes, runs out of memory or a file cannot be read, that is a result and is reported.

## What is measured

1. Comparisons with something held, with a question, and with neither. Questions a month, counted the way the note shows them: lines shown together under one heading are one question.
2. Whether a separate Python program, sharing no code, gets the same counts of records and cells.
3. Time and memory.
4. A reading of every Hold and Ask against the raw files, sorted into three, and published with the reasons.
   - A real loss: something a reader could look up in the last release cannot be found in the new one, or no longer leads anywhere.
   - A real change that someone who knows the records should confirm.
   - Noise: nothing was lost and nothing needed deciding, because the value means the same as before, still stands in the same record, or is already asked about on another line of the same note.
5. Misses, which the first three tests did not measure on new data. In eight releases of each dataset, spread evenly over its history whatever their notes said, I plant 1, 5, 10, 31, 100 and 1,000 cases of the damage below and check the damaged release with the same twelve tallies. A run counts as caught when more than half of the damaged cells or records stand in a Hold or a question. Where the undamaged release already had the same kind of line about that column, the run is counted apart, unless the damage doubled the number on it or turned a question into a Hold. A kind of damage is left out where fewer values fit it than the size asks for.

| Damage | Museum of Modern Art, Artworks.csv | Genes, hgnc_complete_set |
|---|---|---|
| Last character cut off | CreditLine | ensembl_gene_id |
| Text cut to its first word | Medium | name |
| Accents turned to rubbish | Title | (hardly any accents) |
| One digit wrong | Date | entrez_id |
| Values moved to the wrong record | Title | name |
| Entries of a list in a new order | Artist | alias_symbol |
| Cells emptied | Dimensions | refseq_accession |
| Records left out | all | all |
| Records left out of the linked file | Artists.csv | (no such file) |

## What counts as failing

The same bar as before, for each dataset on its own. A dataset fails if more than one Hold in five is noise, or if half of its months or more need a person to answer over seven questions.

And one more, because a checker that never says anything would pass that: a dataset also fails if damage to 1,000 cells or records is missed in more than one run in twenty.

The test is passed only if neither dataset fails.
