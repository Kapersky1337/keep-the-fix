#!/usr/bin/env node
/**
 * keepfix BEFORE AFTER [--write DIR] [--history FILE] [--key column | --key file.csv=column+column] [--json]
 *
 * Each side is a CSV file or a folder of CSV files.
 * --write    also write the new release with every change on hold put back, and the note beside it
 * --history  remember what a normal release looks like, in this file
 * Ends with exit code 1 when something is on hold, so that a publishing script can stop.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Table } from './table.ts';
import { check, type Release, type Tally } from './check.ts';
import { reversible, write } from './release.ts';
import { text } from './say.ts';
import { n, plural } from './words.ts';

const USAGE = 'Usage: keepfix BEFORE AFTER [--write DIR] [--history FILE] [--key column | --key file.csv=column+column] [--json]';
const fail = (why: string): never => {
  console.error(why);
  process.exit(2);
};

function load(path: string, alias?: string): Release {
  if (statSync(path).isDirectory()) {
    const names = readdirSync(path).filter((x) => /\.(csv|tsv)$/i.test(x)).sort();
    if (!names.length) fail(`No CSV files in ${path}`);
    return { name: basename(resolve(path)), tables: names.map((x) => new Table(x, readFileSync(join(path, x), 'utf8'))) };
  }
  return { name: basename(path), tables: [new Table(alias ?? basename(path), readFileSync(path, 'utf8'))] };
}

const paths: string[] = [];
const keys: Record<string, string[]> = {};
const options = new Map<string, string>();
let json = false;
const args = process.argv.slice(2);
while (args.length) {
  const a = args.shift()!;
  if (a === '--json') json = true;
  else if (a === '--key') {
    const v = args.shift() ?? fail(USAGE);
    const at = v.indexOf('=');
    keys[at < 0 ? '*' : v.slice(0, at)] = v.slice(at + 1).split('+');
  } else if (a === '--write' || a === '--history') options.set(a, args.shift() ?? fail(USAGE));
  else if (a.startsWith('--')) fail(`${a}?\n${USAGE}`);
  else paths.push(a);
}
if (paths.length !== 2) fail(USAGE);
for (const p of paths) if (!existsSync(p)) fail(`${p} does not exist`);
const [from, to] = paths as [string, string];
const folder = statSync(from).isDirectory();
if (folder !== statSync(to).isDirectory()) fail('Compare a file with a file, or a folder with a folder.');
const target = options.get('--write');
if (target && paths.some((p) => resolve(p) === resolve(target) || (!folder && resolve(p, '..') === resolve(target)))) fail('--write needs a folder of its own, so that neither release is overwritten.');

/** One file in each release may have two names. It is still the same file. */
const name = folder ? undefined : basename(to);
const before = load(from, name);
const after = load(to, name);
if (keys['*']) for (const t of before.tables) keys[t.name] = keys['*'];
const book = options.get('--history');
interface Entry { readonly after: string; readonly tally: Tally }
const history: Entry[] = book && existsSync(book) ? (JSON.parse(readFileSync(book, 'utf8')) as Entry[]).filter((x) => x.after !== after.name) : [];

const started = performance.now();
const note = check(before, after, { keys, past: history.map((x) => x.tally) });
const seconds = (performance.now() - started) / 1000;
console.log(json ? JSON.stringify(note, null, 2) : text(note));
if (book) writeFileSync(book, `${JSON.stringify([...history, { after: after.name, tally: note.tally }])}\n`);

const held = note.findings.filter((f) => f.verdict === 'hold');
if (target) {
  const back = held.filter(reversible);
  mkdirSync(target, { recursive: true });
  for (const t of write(before, after, note, back).tables) writeFileSync(join(target, t.name), t.text);
  writeFileSync(join(target, 'release-note.txt'), `${text(note)}\n\nWritten on ${new Date().toISOString().slice(0, 16).replace('T', ' at ')} UTC. ${plural(back.length, 'change')} on hold put back. Nobody has decided on them yet.\n`);
  console.error(`Wrote ${target} with ${plural(back.length, 'change')} put back.`);
  for (const f of held) if (!reversible(f)) console.error(`Not put back, because the last release cannot answer it: ${f.file}, ${f.title}`);
}
console.error(`${n(after.tables.reduce((t, x) => t + x.length, 0))} records checked in ${seconds.toFixed(2)} s`);
process.exitCode = held.length ? 1 : 0;
