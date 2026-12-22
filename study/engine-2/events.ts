/**
 * One event, one question. An edit that was made in eight columns of five files was still one decision by someone,
 * so the note asks about it once. The findings underneath stay separate, because each can be held back on its own.
 */
import type { Finding, Kind, Verdict } from './check.ts';
import { n, plural } from './words.ts';

export interface Event {
  readonly verdict: Verdict;
  readonly kind: Kind;
  readonly title: string;
  /** Records or cells affected, over all columns. */
  readonly count: number;
  /** “8 columns in 5 files”. Empty when there is only one finding. */
  readonly spread: string;
  readonly findings: readonly Finding[];
}

const COUNT = /^[\d,]+ /;
/** Findings with the same shape are the same event. Lost records and edits nobody can explain are never merged. */
function shape(f: Finding, i: number): string {
  switch (f.kind) {
    case 'rule': case 'placeholder': case 'numbers': case 'garbled': case 'spreadsheet': return `${f.verdict} ${f.kind} ${f.title.replace(COUNT, '')}`;
    case 'column-renamed': case 'copied': return `${f.verdict} ${f.kind}`;
    default: return `${i}`;
  }
}

function title(kind: Kind, first: string, count: number): string {
  if (kind === 'column-renamed') return `${plural(count, 'column has', 'columns have')} a new name`;
  if (kind === 'copied') return `${plural(count, 'cell follows', 'cells follow')} another file in this release`;
  return COUNT.test(first) ? `${n(count)} ${first.replace(COUNT, '')}` : first;
}

export function events(findings: readonly Finding[]): Event[] {
  const groups = new Map<string, Finding[]>();
  findings.forEach((f, i) => {
    const id = shape(f, i);
    const g = groups.get(id);
    if (g) g.push(f);
    else groups.set(id, [f]);
  });
  return [...groups.values()].map((list) => {
    const { verdict, kind, title: first } = list[0]!;
    const count = list.reduce((t, f) => t + f.count, 0);
    if (list.length === 1) return { verdict, kind, title: first, count, spread: '', findings: list };
    const columns = new Set(list.flatMap((f) => f.columns.map((c) => `${f.file}\u0002${c}`))).size;
    return { verdict, kind, title: title(kind, first, count), count, spread: `${plural(columns, 'column')} in ${plural(new Set(list.map((f) => f.file)).size, 'file')}`, findings: list };
  });
}
