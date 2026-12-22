# The studies behind the report

Everything the report says can be counted again from here. The protocols say what was decided before each blind test. `engine-1` to `engine-4` are the checker as it was frozen for them. `engine-4` is the version handed in, the same files as in `../tool/src`. What came out is in `results`.

It needs Node 22.18, Python 3.12 and git, and nothing else. Run the commands in this folder. Capital letters stand for a folder of your own.

## Get the data

    git clone --bare https://github.com/whitneymuseum/open-access WHITNEY
    git clone --bare https://github.com/davidmegginson/ourairports-data AIRPORTS
    git clone --bare https://github.com/NationalGalleryOfArt/opendata GALLERY
    python3 -I fetch_blind.py moma results/moma-sealed-run/chosen.json MOMA
    python3 -I fetch_blind.py genes results/genes-sealed-run/chosen.json GENES
    python3 -I plan_india.py INDIA plan.json --download

The Met keeps every version of its file at the commit that published it. Save these three as `before.csv`, `after.csv` and `today.csv` in one folder, `MET`:

    https://media.githubusercontent.com/media/metmuseum/openaccess/117ac604063d2ec5beef39bff30f5da588f87077/MetObjects.csv
    https://media.githubusercontent.com/media/metmuseum/openaccess/26f972959e9555e6eb6ce6a7d8109af23eb56a28/MetObjects.csv
    https://media.githubusercontent.com/media/metmuseum/openaccess/45c700be6bf38a0af7974a5edf14e86bb0df6480/MetObjects.csv

The archive of India's register states no licence, so its files are not here. The stored notes on it leave out the codes and names they listed. The notes on the airports leave out what visitors had written in the comments file, and one Whitney note leaves out a private address. `ORIGINALS.sha256` in each of those folders has the fingerprints of the complete files.

## The Whitney's 367 releases

    python3 -I releases.py WHITNEY list.json
    node replay.ts WHITNEY list.json 1 367 out/0.jsonl
    python3 -I crosscheck.py WHITNEY list.json 1 367 again/0.jsonl
    python3 -I agree.py out again
    python3 -I answers.py WHITNEY list.json out answers.json
    node plant.ts WHITNEY list.json out 0 1 planted/0.jsonl
    python3 -I planted.py planted

`replay.ts` writes the note for every release. `crosscheck.py` counts the same things again without using the checker, and `agree.py` compares the two. `answers.py` looks up in later releases what became of everything on hold. `plant.ts` damages releases that needed nothing and counts what the checker says about it.

`claims.py` works out the single facts about the Whitney and the Met, `met_live.py` asks the Met's live catalogue about 60 objects, and `node ../tool/src/cli.ts MET/before.csv MET/after.csv` writes the note on the Met's two files.

## The five blind datasets

| Data | Written down first | Version | Plan | Result |
|---|---|---|---|---|
| Local Government Directory, India | `PROTOCOL.md` | `engine-1` | `plan_india.py` | `results/india-sealed-run` |
| OurAirports | `PROTOCOL-2.md` | `engine-2` | `plan_airports.py` | `results/airports-sealed-run` |
| National Gallery of Art | `PROTOCOL-3.md` | `engine-3` | `plan_gallery.py` | `results/gallery-sealed-run` |
| Museum of Modern Art | `PROTOCOL-4.md` | `engine-4` | `results/moma-sealed-run/chosen.json` | `results/moma-sealed-run` |
| Human gene names | `PROTOCOL-4.md` | `engine-4` | `results/genes-sealed-run/chosen.json` | `results/genes-sealed-run` |

With the version handed in, on the genes for example:

    node history.ts dir:GENES GENES/PLAN.json 1 55 run/0.jsonl
    python3 -I summary.py run
    python3 -I recount_all.py GENES GENES/PLAN.json run 1 55 count/0.jsonl
    python3 -I agree_git.py run count
    python3 -I read_last.py GENES GENES/PLAN.json run lines.csv
    python3 -I repairs_last.py GENES GENES/PLAN.json run repairs.csv
    node plant_blind.ts dir:GENES GENES/PLAN.json run genes 0 1 hurt/0.jsonl
    python3 -I planted_blind.py hurt

The other sources are `dir:MOMA`, `git:AIRPORTS`, `git:GALLERY` and `7z:INDIA`, each with its own plan.

To run an older version, copy this repository, put the files of its folder over `../tool/src`, and put its run file (`run-sealed_git.ts` or `run-history.ts`) into this folder. `engine-1/run-sealed.ts` runs where it is.

## What is in `results`

- `*-sealed-run`: the blind runs, each done once, with the time it started and the fingerprints that were checked then.
- `*-final`: the first three again with the version handed in. They prove little, because I had seen the data by then.
- `*-recount`: the counts of the second program.
- `*-lines.csv`: every Hold and every question, with the label I gave it and the reason. The scripts that sort them are `read_india.py`, `read_airports.py`, `read_gallery.py` and `read_last.py`.
- `*-repairs.csv`: whether a later release put right what was on hold, and after how many days.
- `*-planted`, `*-planted-exact`: damage planted on purpose. The first counts a damaged record as noticed when any question names it, which is the rule written down before the test. The second counts only questions about the damaged column.
- `whitney`, `whitney-recount`, `whitney-answers.json`, `planted`: the Whitney.
- `claims*.json`, `met-note.txt`, `met_api_60.jsonl`: the single facts and the Met.
