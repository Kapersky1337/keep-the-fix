/** Everything that touches the files runs here, away from the page. Nothing is sent anywhere. */
import { Table } from '../src/table.ts';
import { check, type Finding, type Note, type Release } from '../src/check.ts';
import { write } from '../src/release.ts';

export interface Source { readonly name: string; readonly file: File | string }
export interface Input { readonly name: string; readonly sources: readonly Source[] }
export type Order =
  | { readonly id: number; readonly type: 'check'; readonly before: Input; readonly after: Input }
  | { readonly id: number; readonly type: 'write'; readonly held: readonly number[] };
export type Reply =
  | { readonly id: number; readonly type: 'step'; readonly text: string }
  | { readonly id: number; readonly type: 'note'; readonly note: Note; readonly seconds: number; readonly records: number }
  | { readonly id: number; readonly type: 'files'; readonly files: readonly { name: string; text: string; rows: number }[] }
  | { readonly id: number; readonly type: 'failed'; readonly text: string };

const post = (r: Reply): void => { (self as unknown as { postMessage: (m: Reply) => void }).postMessage(r); };

function decode(bytes: ArrayBuffer): string {
  // The mark at the start of some files is kept, so that untouched files are written back exactly as they were.
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

const kept = new Map<string, Promise<Table>>();
function read({ name, file }: Source): Promise<Table> {
  if (typeof file !== 'string') return file.arrayBuffer().then((b) => new Table(name, decode(b)));
  const known = kept.get(file);
  if (known) return known;
  const table = fetch(file).then((r) => {
    if (!r.ok) throw new Error(`${r.status} for ${file}`);
    return r.arrayBuffer();
  }).then((b) => new Table(name, decode(b)));
  kept.set(file, table);
  table.catch(() => kept.delete(file));
  // A few releases stay in memory, so stepping through them is quick.
  if (kept.size > 12) kept.delete(kept.keys().next().value!);
  return table;
}
const release = async (x: Input): Promise<Release> => ({ name: x.name, tables: await Promise.all(x.sources.map(read)) });

let latest = 0;
let open: { before: Release; after: Release; note: Note } | undefined;

/** The page only needs what it shows. Lists of a hundred thousand keys stay here. */
const brief = (f: Finding): Finding => ({ ...f, keys: [], per: [], examples: f.examples.slice(0, 5) });

self.onmessage = async ({ data }: MessageEvent<Order>): Promise<void> => {
  const { id } = data;
  try {
    if (data.type === 'check') {
      latest = id;
      open = undefined;
      const [before, after] = await Promise.all([release(data.before), release(data.after)]);
      if (id !== latest) return;
      post({ id, type: 'step', text: 'Checking' });
      const started = performance.now();
      const note = check(before, after);
      const seconds = (performance.now() - started) / 1000;
      open = { before, after, note };
      post({ id, type: 'note', note: { ...note, findings: note.findings.map(brief), tally: {} }, seconds, records: after.tables.reduce((t, x) => t + x.length, 0) });
    } else if (open) {
      const { before, after, note } = open;
      const { tables } = write(before, after, note, data.held.map((i) => note.findings[i]!));
      post({ id, type: 'files', files: tables.map((t) => ({ name: t.name, text: t.text, rows: t.length })) });
    }
  } catch (error) {
    if (id === latest || data.type === 'write') post({ id, type: 'failed', text: error instanceof Error ? error.message : String(error) });
  }
};
