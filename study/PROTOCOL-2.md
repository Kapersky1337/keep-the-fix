# Protocol for the second sealed test

Written on 2026-12-22 15:54 UTC, before any of the data below was downloaded or opened. Only the repository's name, licence, file names, file sizes and commit dates had been seen. What an airport list contains in general is common knowledge, so the test is blind to the data and not to the subject.

## Why a second test

The first sealed test went badly. On India's Local Government Directory the checker held something in 47 of 59 months and asked a person to read a median of 13 lines a month, most of them noise. The causes were found and fixed as general rules, and the same 59 months now give a median of 4 questions. That second number proves little, because the fixes were written while looking at that register. Do they hold on data that had no part in any of it?

## What is frozen

The eight source files of the checker, at these SHA-256 values. Nothing in them may change between this protocol and the run.

    6468adcdd589a72e4dad3e810972ef109e38261ea9431db72bc317613dfda98d  check.ts
    43ab01426abb0ea85c528eb0d3b1f4874cf2571b5e1cc08897814d749c81cb46  events.ts
    d3068ed917b5c40f07220739fcd6647e5d0d1dd5183ba97e8b65f5b94d7a803d  links.ts
    b4f01e3589ca1e5bde1a8aff234d1350feb532374f7d45cad2e011d193f7d68a  profile.ts
    0e165859a29fa3a1d3afbdee73c976085952c5242555f13eefa97ef0025ae30f  release.ts
    3387d7d13e8c3a6aa221571a0276a12f4633dbae1898be23004a24085ebbbabd  rules.ts
    b511fe8fe654c0e34b84d8ca25c4d42f8ad313380be9fcbd884f1d386cbea4ee  table.ts
    ddb4131cf25e1b5576c0eb9a32aec93c5bbf1e9a9770bd840ea92f029455c435  words.ts

Everything the checker knows was set on the Met's two releases of 14 June 2021, the Whitney's 367 releases and India's register.

## Data

OurAirports, the public-domain list of the world's airports kept up by volunteers (github.com/davidmegginson/ourairports-data). Seven files per release: airports, runways, navaids, airport-frequencies, airport-comments, countries, regions.

One release a month: the first commit of each calendar month (UTC) from December 2021 to December 2026. That is 61 releases and 60 comparisons. Files are used exactly as published. A month without a commit is left out and reported.

## Run

One run with no options, so the checker has to find the keys, the links between files and the rules without help. If it crashes or a file cannot be read, that is a result and is reported. If the code has to change afterwards, this first result is still the one reported.

## What is measured

1. Comparisons with something held, with a question, and with neither. Questions a month, where the same edit made in several columns counts once.
2. Whether a separate Python program, sharing no code, gets the same counts of records and cells.
3. For everything held: whether later releases repaired it, and after how many days.
4. Time and memory.
5. A reading of every Hold and Ask, sorted into three: a real loss, a real change someone should confirm, or noise. The list is published with the reasons.

## What counts as failing

The test fails if more than one Hold in five is noise, or if half of the months or more need a person to answer over seven questions, which is one for each file.

A poor result is reported as a poor result.
