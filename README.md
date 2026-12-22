# Keep the Fix

Compares the release of a dataset you published last with the one you are about to publish, and writes a note for the person who has to approve it.

**[Try it](https://kapersky1337.github.io/keep-the-fix/)** on any of the Whitney Museum's 367 releases, or on two files of your own. They stay in your browser.

- **Hold**: something was lost. Records, links between files, cells, or the difference between two values.
- **Ask**: no rule explains it, or a rule was applied to some records and not to others. Someone who knows the records has to decide.
- **Keep**: nothing was lost. Where one edit explains the change, it also held on values it had not seen.

"Keep" does not mean the new text is true. The checker compares two files. It cannot say why something changed.

## Use it

Node 22.18 or newer. Nothing to install.

    node tool/src/cli.ts LAST-RELEASE NEW-RELEASE

Each side is a CSV file or a folder of CSV files. Which columns identify a record, and which files point to each other, is worked out from the data.

    --write DIR      also write the new release with every change on hold put back, and the note beside it
    --history FILE   remember what a normal release looks like, so ordinary edits stop being questions
    --key COLUMN     name the key yourself. file.csv=column+column for one file or a composite key
    --json           the note as data

It ends with exit code 1 when something is on hold, so a publishing script can stop there. The two inputs are never written to. `npm link` in `tool` gives you the command `keepfix`.

## How it finds the rules

For every column it pairs the old and the new value of each record and reads the edits off up to 128 of them: text removed or added at the ends, text replaced, capitals changed, lists cut or joined. It then searches for the shortest sequences of up to four edits that explain them all. A rule counts only when it also predicts values that were not in the sample. All rules that tie are kept, and where they would disagree, the note says so. What one rule cannot explain is looked at again on its own, so a small group of odd changes cannot hide behind a large ordinary one.

There is no trained model and no network call. The same two files give the same note every time.

## How well it works

| Data | Comparisons | What happened |
|---|---|---|
| Whitney Museum of American Art | 366 | 306 needed nothing, 48 had a question and 18 were held (six had both). The museum has since repaired 15 of the 18. |
| Local government directory, India | 59 | Failed. A median of 13 lines a month, most of them noise. |
| OurAirports | 60 | Failed. A median of 8 questions a month, and 232 of 257 Holds were false alarms. |
| National Gallery of Art, Washington | 57 | Failed. A median of 12 questions a month. |
| Museum of Modern Art, New York | 24 | Failed by one Hold. A median of 3 questions, but 3 of 10 Holds were false alarms. |
| HUGO Gene Nomenclature Committee | 54 | Passed. A median of 3 questions, and 3 of 23 Holds were false alarms. Four more Holds were about a helper column. Counted as false alarms too, they would have made it fail. |

The last five were blind: the code was frozen and the rules for judging it were written down before the files were opened. The checker was changed after each of the first three. The last two ran on the version in `tool/src`, and nothing in it that decides has been changed since: [study/engine-4](study/engine-4) is the copy that was frozen. [study](study) has the protocols, every result and the commands to repeat them.

## What it does not catch

- One wrong digit looks like any ordinary correction. Up to thirty in a column, or one record in a thousand in a larger file, are in the full list and nobody is asked.
- It looks one release back. When an earlier mistake is repaired, it can put the repair on hold.
- With `--history`, a harm that comes back every month begins to look normal.
- A date written in another format, or "Last, First" turned into "First Last", is reported as an edit no rule explains.
- Links from a file to itself are not followed.

## Tests

    node --test tool/test/checker.test.ts

69 tests. `tool/web` builds the page with esbuild, the only tool it needs.

## Also here

[stage-3](stage-3) holds the prototype from the earlier stage of the contest: 39 fixed edits, one column at a time.

Made for the NeuraViz AI Challenge 2026–27 by Zeel Patel, with the help of AI assistants. MIT licence. The museums and registers whose public data is used here were not involved.
