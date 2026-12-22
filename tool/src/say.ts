/** Print a release note as plain text. */
import type { Finding, Note, Verdict } from './check.ts';
import { events, type Event } from './events.ts';
import { n } from './words.ts';

const TITLES: Record<Verdict, string> = { hold: 'HOLD', ask: 'ASK', keep: 'KEEP', open: 'STILL OPEN FROM LAST TIME', routine: 'EVERYDAY EDITS' };
const visible = (s: string, max = 88): string => {
  const t = s.replace(/\r\n|\n/g, '⏎').replace(/\u00a0/g, '⍽');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

const place = (f: Finding): string => (f.columns.length ? `${f.file} · ${f.columns.join(', ')}` : f.file);

function lines(e: Event): string[] {
  const alone = e.findings.length === 1;
  const count = n(e.count);
  const title = e.title.startsWith(`${count} `) ? e.title.slice(count.length + 1) : e.title;
  const out = [`  ${count.padStart(7)}  ${title}${alone ? '' : `. ${e.spread}`}`];
  for (const f of e.findings) {
    out.push(`           ${alone ? '' : `${n(f.count)} in `}${place(f)}`);
    if (f.detail) out.push(`           ${f.detail}`);
    for (const x of f.examples.slice(0, alone ? 3 : 1)) {
      out.push(`           ${x.key}  ${x.before && x.after ? `${visible(x.before)}  →  ${visible(x.after)}` : visible(x.before || x.after)}`);
    }
  }
  return out;
}

export function text(note: Note): string {
  const out = [`${note.before}  →  ${note.after}`, `A plain comparison lists ${n(note.changes)} changes.`, ''];
  for (const verdict of ['hold', 'ask', 'keep', 'open', 'routine'] as const) {
    const list = events(note.findings.filter((f) => f.verdict === verdict));
    if (!list.length) continue;
    out.push(TITLES[verdict]);
    for (const e of list) out.push(...lines(e), '');
  }
  if (!note.findings.length) out.push('No differences.');
  return out.join('\n');
}
