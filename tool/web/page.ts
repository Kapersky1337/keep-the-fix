/** The page: a strip of releases, the note for the one you pick, and your decisions on it. */
import type { Finding, Kind, Note, Verdict } from '../src/check.ts';
import { events, type Event } from '../src/events.ts';
import { reversible } from '../src/release.ts';
import { hunks } from '../src/rules.ts';
import { listed, n, plural } from '../src/words.ts';
import type { Input, Order, Reply, Source } from './worker.ts';
import { zip } from './zip.ts';

type Stored = readonly { changes: number; records: number; findings: { verdict: Verdict; kind: Kind; file: string; columns: string[]; count: number; title: string; detail: string; with?: string; examples: [string, string, string][] }[] }[];
interface History { readonly releases: readonly [sha: string, date: string][]; readonly notes: Stored }
type Choice = 'back' | 'keep';

const $ = <T extends Element>(q: string): T => document.querySelector<T>(q)!;
type Child = Node | string | false | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { readonly class?: string } = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { class: name, ...rest } = props;
  if (name) el.className = name;
  Object.assign(el, rest);
  el.append(...children.filter((c): c is Node | string => !!c || c === ''));
  return el;
}
const svg = (markup: string): SVGElement => { const t = document.createElement('template'); t.innerHTML = markup; return t.content.firstElementChild as SVGElement; };

const past = JSON.parse($('#history').textContent!) as History;
const RAW = 'https://raw.githubusercontent.com/whitneymuseum/open-access/';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const day = (iso: string): string => { const [y, m, d] = iso.split('-') as [string, string, string]; return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`; };
const SMALL = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const word = (x: number): string => SMALL[x] ?? n(x);
const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// Marks made with an editor's pencil: blue at one end, red at the other, graphite for a question.
const MARKS: Record<Verdict, string> = {
  hold: '<svg class="mark red" viewBox="0 0 40 40" aria-hidden="true"><path d="M9 10C15 17 22 24 31 31"/><path d="M31 8C24 15 16 24 8 33"/></svg>',
  ask: '<svg class="mark lead" viewBox="0 0 40 40" aria-hidden="true"><path d="M12 13C12 6 27 4 28 12C29 19 19 19 19 27"/><path d="M19 34L19.6 35"/></svg>',
  keep: '<svg class="mark blue" viewBox="0 0 40 40" aria-hidden="true"><path d="M7 21C10 24 13 28 15 33C19 22 25 13 34 6"/></svg>',
  open: '<svg class="mark red" viewBox="0 0 40 40" aria-hidden="true"><path d="M8 21C16 19 24 20 33 18"/></svg>',
  routine: '<svg class="mark lead" viewBox="0 0 40 40" aria-hidden="true"><path d="M8 21C16 19 24 20 33 18"/></svg>',
};
const RING = '<svg class="ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M20 6C44 0 82 2 93 12C102 24 84 37 52 38C22 39 3 32 5 19C7 8 30 3 60 4"/></svg>';
const GROUPS: readonly [Verdict, string, string][] = [
  ['hold', 'Hold', 'Something was lost. Put it back, or have it fixed before you publish.'],
  ['ask', 'Ask', 'No rule explains it, or it was not applied everywhere. Someone who knows the records has to decide.'],
  ['keep', 'Keep', 'Nothing was lost. Where one edit explains the change, it also held on values it had not seen.'],
  ['open', 'Still open', 'Reported in an earlier release and not repaired yet.'],
  ['routine', 'Everyday', 'Too few to ask about.'],
];

let index = -1;
let note: Note | undefined;
let live = false;
let choices = new Map<number, Choice>();
let own: { before: Input; after: Input } | undefined;

// ---------------------------------------------------------------- worker
const worker = new Worker(URL.createObjectURL(new Blob([$('#worker').textContent!], { type: 'text/javascript' })));
let order = 0;
let waiting: ((files: Extract<Reply, { type: 'files' }>['files']) => void) | undefined;
const send = (o: Order): void => worker.postMessage(o);
worker.onmessage = ({ data }: MessageEvent<Reply>): void => {
  if (data.type === 'files') { waiting?.(data.files); waiting = undefined; return; }
  if (data.id !== order) return;
  if (data.type === 'step') { status(`${data.text}…`); return; }
  if (data.type === 'failed') {
    status(own ? `These files could not be read. ${data.text}` : 'The museum’s files could not be fetched just now, so this is the stored note. Decisions need the files.');
    return;
  }
  note = data.note;
  live = true;
  status(`Checked just now in this browser: ${n(data.records)} records in ${data.seconds < 0.1 ? 'under 0.1' : data.seconds.toFixed(1)} seconds.`);
  draw();
};
const status = (s: string): void => { $('#status').textContent = s; };

// ---------------------------------------------------------------- the strip
const W = 3;
const H = 120;
const held = (i: number): number => events(findings(i).filter((f) => f.verdict === 'hold')).length;
const asked = (i: number): number => events(findings(i).filter((f) => f.verdict === 'ask')).length;
function findings(i: number): Finding[] {
  return past.notes[i - 1]!.findings.map((f) => ({ ...f, keys: [], examples: f.examples.map(([key, before, after]) => ({ key, before, after })) }));
}
const flags = past.notes.map((_, k) => ({ hold: held(k + 1), ask: asked(k + 1) }));
const tall = (changes: number): number => 6 + (H - 6) * Math.min(1, Math.log10(changes + 1) / 5);

function strip(): void {
  const bars = past.notes.map((x, k) => {
    const t = tall(x.changes);
    const kind = flags[k]!.hold ? 'red' : flags[k]!.ask ? 'lead' : 'quiet';
    return `<rect class="${kind}" x="${k * W + (kind === 'quiet' ? 1 : 0.5)}" y="${(H - t).toFixed(1)}" width="${kind === 'quiet' ? 1 : 2}" height="${t.toFixed(1)}"/>`;
  }).join('');
  const width = past.notes.length * W;
  const box = $<HTMLElement>('#strip');
  box.append(svg(`<svg viewBox="0 0 ${width} ${H}" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>`));
  const years = $('#years');
  past.releases.forEach(([, date], i) => {
    if (i && date.slice(0, 4) !== past.releases[i - 1]![1].slice(0, 4)) years.append(h('span', { textContent: date.slice(0, 4), style: `left:${((i - 1) * 100) / past.notes.length}%` as unknown as CSSStyleDeclaration }));
  });
  const at = (e: PointerEvent | MouseEvent): number => {
    const r = box.getBoundingClientRect();
    return Math.max(1, Math.min(past.notes.length, 1 + Math.floor(((e.clientX - r.left) / r.width) * past.notes.length)));
  };
  /** On a narrow screen a bar is thinner than a finger, so the nearest marked release within reach wins. */
  const near = (e: MouseEvent): number => {
    const i = at(e);
    const reach = Math.ceil((8 * past.notes.length) / box.getBoundingClientRect().width);
    for (const wanted of ['hold', 'ask'] as const) for (let d = 0; d <= reach; d++) for (const j of [i - d, i + d]) if (flags[j - 1]?.[wanted]) return j;
    return i;
  };
  box.onpointermove = (e) => legend(near(e));
  box.onpointerleave = () => legend();
  box.onclick = (e) => pick(near(e));
  box.onkeydown = (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10 }[e.key];
    if (!by) return;
    e.preventDefault();
    pick(Math.max(1, Math.min(past.notes.length, (own ? past.notes.length : index) + by)));
  };
}
function sentence(i: number): string {
  const f = flags[i - 1]!;
  const { changes } = past.notes[i - 1]!;
  return `${plural(changes, 'change')}${f.hold ? `, ${word(f.hold)} on hold` : ''}${f.ask ? `, ${plural(f.ask, 'question')}` : ''}`;
}
function legend(i?: number): void {
  $('#legend').textContent = i ? `${day(past.releases[i]![1])}: ${sentence(i)}` : 'One line for each release, taller when more changed. Red: something was lost. Dark: a question for a person.';
}

// ---------------------------------------------------------------- picking a release
function pick(i: number, scroll = false): void {
  own = undefined;
  index = i;
  live = false;
  choices = new Map();
  note = { before: past.releases[i - 1]![1], after: past.releases[i]![1], findings: findings(i), files: [], changes: past.notes[i - 1]!.changes, tally: {} };
  const url = (sha: string): Source[] => ['artists.csv', 'artworks.csv'].map((name) => ({ name, file: `${RAW}${sha}/${name}` }));
  $<HTMLElement>('#pin').style.left = `${((i - 0.5) * 100) / past.notes.length}%`;
  $('#strip').setAttribute('aria-valuenow', `${i}`);
  $('#strip').setAttribute('aria-valuetext', `${day(note.after)}, ${sentence(i)}`);
  history.replaceState(null, '', `#${address(i)}`);
  status('Fetching both releases from the museum’s page on GitHub…');
  draw();
  send({ id: ++order, type: 'check', before: { name: note.before, sources: url(past.releases[i - 1]![0]) }, after: { name: note.after, sources: url(past.releases[i]![0]) } });
  if (scroll) $('#note').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
/** The address of a release: its date, and its place in the history when two were published on one day. */
const address = (i: number): string => {
  const date = past.releases[i]![1];
  return past.releases.filter(([, d]) => d === date).length > 1 ? `${date}-${i}` : date;
};
const marked = (from: number, by: 1 | -1): number | undefined => {
  for (let i = from + by; i >= 1 && i <= past.notes.length; i += by) if (flags[i - 1]!.hold || flags[i - 1]!.ask) return i;
  return undefined;
};

// ---------------------------------------------------------------- the note
const HIDDEN = /[\u00a0\u2000-\u200f\u2028-\u202f\u2060\u3000\ufeff\t]/g;
/** Text with everything a reader could not see made visible. */
const shown = (s: string): string => s.replace(/\r\n|\n/g, '⏎').replace(HIDDEN, (c) => (c === '\t' ? '⇥' : '␣'));
type Span = Pick<ReturnType<typeof hunks>[number], 'at' | 'del' | 'ins'>;
/** A rewritten stretch without the letters both versions end with. */
function trimmed({ at, del, ins }: Span): Span {
  let k = 0;
  while (k < Math.min(del.length, ins.length) && del.at(-1 - k) === ins.at(-1 - k)) k++;
  if (/^[\udc00-\udfff]/.test(del.slice(del.length - k))) k--;
  return { at, del: del.slice(0, del.length - k), ins: ins.slice(0, ins.length - k) };
}
/** Two rewritten stretches with only a few shared letters between them read better as one. */
function joined(before: string, spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  const room = (s: Span): number => (s.del && s.ins ? Math.max(s.del.length, s.ins.length) : -1);
  for (const x of spans.map(trimmed)) {
    const last = out.at(-1);
    const between = last ? before.slice(last.at + last.del.length, x.at) : '';
    if (last && between.length <= Math.min(4, room(last), room(x))) out[out.length - 1] = { at: last.at, del: last.del + between + x.del, ins: last.ins + between + x.ins };
    else out.push(x);
  }
  return out;
}
/** Two versions of a value on one line: what left is struck out in red, what came is written in blue. */
function edit(before: string, after: string): Child[] {
  if (!before || !after) return [h(before ? 'del' : 'ins', {}, shown(before || after))];
  const spans = joined(before, hunks(before, after));
  const out: Child[] = [];
  let at = 0;
  for (const x of spans) {
    if (x.at > at) out.push(shown(before.slice(at, x.at)));
    // An ordinary space that became a special one: showing the new one is enough.
    if (x.del && !(x.del === ' ' && x.ins)) out.push(h('del', {}, trail(x.del, x.at + x.del.length === before.length)));
    if (x.ins) out.push(h('ins', {}, trail(x.ins, x.at + x.del.length === before.length)));
    at = x.at + x.del.length;
  }
  if (at < before.length) out.push(shown(before.slice(at)));
  return out;
}
const trail = (s: string, last: boolean): string => { const t = shown(s); return last ? t.replace(/ +$/, (m) => '·'.repeat(m.length)) : t; };
/** Keeps the changed part of a long value in view. */
function shorten(children: Child[], most = 210): Child[] {
  const size = (c: Child): number => (typeof c === 'string' ? c.length : c instanceof Node ? c.textContent!.length : 0);
  let spare = most - children.filter((c) => typeof c !== 'string').reduce((t, c) => t + Math.min(size(c), 90), 0);
  const plain = children.filter((c) => typeof c === 'string').length;
  return children.map((c, i) => {
    if (typeof c === 'string') {
      const room = Math.max(24, Math.floor(spare / Math.max(1, plain)));
      if (c.length <= room) return c;
      return i === 0 && children.length > 1 ? `…${c.slice(-room)}` : i === children.length - 1 ? `${c.slice(0, room)}…` : `${c.slice(0, room / 2)} … ${c.slice(-room / 2)}`;
    }
    if (c instanceof HTMLElement && size(c) > 90) c.textContent = `${c.textContent!.slice(0, 88)}…`;
    return c;
  });
}

function sample(f: Finding): HTMLElement | false {
  if (!f.examples.length) return false;
  const rows = f.examples.slice(0, 3).map((x) => {
    let body: Child[];
    if (f.kind === 'links-broken' || f.kind === 'links-still-broken' || f.kind === 'links-repaired') body = [x.before && x.before !== x.key ? `${shown(x.before)} ` : '', h('span', { class: 'quiet' }, 'points to '), f.kind === 'links-repaired' ? h('ins', {}, x.after) : h('del', {}, x.after)];
    else if (f.kind === 'contradicts') body = [`${shown(x.before)} there, ${shown(x.after)} here`];
    else body = shorten(edit(x.before, x.after));
    return h('li', {}, h('span', { class: 'key' }, x.key), h('span', { class: 'value' }, ...body));
  });
  return h('ul', { class: 'sample' }, ...rows);
}

/** Lines whose sentence does not say how many cells it is about. */
const COUNTED: ReadonlySet<Kind> = new Set<Kind>(['rule', 'spacing', 'first-seen']);
/** Links that broke because records went missing are mended when those records are put back. */
function mended(e: Event): string | undefined {
  if (e.kind !== 'links-broken') return undefined;
  const target = /points to (.+\.[ct]sv)\./.exec(e.findings[0]!.detail)?.[1];
  const cause = note!.findings.find((f) => f.file === target && f.verdict === 'hold' && (f.kind === 'file-empty' || f.kind === 'file-gone' || f.kind === 'rows-gone'));
  return cause && `Putting ${cause.kind === 'rows-gone' ? 'the missing records' : target} back will mend these.`;
}
const place = (f: Finding): string => (f.columns.length ? `${f.file}, ${f.columns.join(', ')}` : f.file);
function choose(e: Event, at: number[]): HTMLElement | false {
  if (e.verdict !== 'hold' && e.verdict !== 'ask') return false;
  if (!e.findings.some(reversible)) return h('p', { class: 'choice none' }, mended(e) ?? (e.verdict === 'hold' ? 'The last release cannot answer this one. It goes on the note for someone to repair.' : 'Nothing to put back. It goes on the note.'));
  const option = (c: Choice, text: string): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: c, disabled: !live, onclick: () => { for (const i of at) choices.set(i, c); for (const o of box.querySelectorAll('button')) o.setAttribute('aria-pressed', `${o === b}`); tally(); } }, h('span', {}, text), svg(RING));
    b.setAttribute('aria-pressed', `${choices.get(at[0]!) === c}`);
    return b;
  };
  const box = h('div', { class: 'choice' }, option('back', 'Put back'), option('keep', 'Keep'));
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', e.title);
  return box;
}

function line(e: Event): HTMLElement {
  const at = e.findings.map((f) => note!.findings.indexOf(f));
  const alone = e.findings.length === 1;
  const first = e.findings[0]!;
  return h('article', { class: `line ${e.verdict}` }, svg(MARKS[e.verdict]), h('div', { class: 'text' },
    h('h4', {}, e.title),
    h('p', { class: 'where' }, alone ? place(first) : e.spread, COUNTED.has(e.kind) && `: ${plural(e.count, 'cell')}`),
    alone && first.detail ? h('p', {}, first.detail) : false,
    alone ? sample(first) : false,
    ...(alone ? [] : e.findings.map((f) => h('div', { class: 'part' }, h('p', { class: 'where' }, `${place(f)}: ${n(f.count)}`), f.detail ? h('p', {}, f.detail) : false, sample(f)))),
  ), choose(e, at));
}

function draw(): void {
  const x = note!;
  const lines = events(x.findings);
  const count = (v: Verdict): number => lines.filter((e) => e.verdict === v).length;
  $('#date').textContent = own ? 'Your release' : day(x.after);
  $<SVGElement>('#pin').style.visibility = own ? 'hidden' : 'visible';
  const parts = [count('hold') ? `${upper(word(count('hold')))} on hold.` : '', count('ask') ? `${upper(word(count('ask')))} ${count('ask') === 1 ? 'needs an answer' : 'need an answer'}.` : ''].filter(Boolean);
  $('#lead').textContent = x.findings.length ? `${plural(x.changes, 'change')} since ${own ? 'the last one' : day(x.before)}. ${parts.join(' ') || 'Nothing was lost and nobody has to decide anything.'}` : 'No differences.';
  const back = own ? undefined : marked(index, -1);
  const on = own ? undefined : marked(index, 1);
  const go = (q: string, i: number | undefined): void => { const b = $<HTMLButtonElement>(q); b.hidden = !!own; b.disabled = !i; b.onclick = () => { if (i) pick(i); }; };
  go('#previous', back);
  go('#next', on);
  $('#lines').replaceChildren(...GROUPS.flatMap(([verdict, name, about]) => {
    const list = lines.filter((e) => e.verdict === verdict);
    return list.length ? [h('section', { class: `group ${verdict}` }, h('header', {}, h('h3', {}, name), h('p', {}, about)), h('div', {}, ...list.map(line)))] : [];
  }));
  tally();
}

// ---------------------------------------------------------------- writing the release
const open = (): number[][] => events(note!.findings).filter((e) => (e.verdict === 'hold' || e.verdict === 'ask') && e.findings.some(reversible)).map((e) => e.findings.map((f) => note!.findings.indexOf(f)));
function tally(): void {
  const all = open();
  const done = all.filter((at) => choices.has(at[0]!)).length;
  $<HTMLElement>('#finish').hidden = !live || !all.length;
  $('#count').textContent = done === all.length ? 'Every question has an answer.' : `${upper(word(done))} of ${word(all.length)} answered`;
  $('#written').textContent = '';
}
function record(files: readonly { name: string; text: string; rows: number }[], back: number, now: Date): string {
  const x = note!;
  const who = $<HTMLInputElement>('#who').value.trim();
  const when = `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()} at ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const out = [own ? 'Release note' : `Whitney Museum of American Art, open access release of ${day(x.after)}`, `Compared with ${own ? x.before : day(x.before)}. ${plural(x.changes, 'change')}. ${plural(back, 'change')} put back.`, `Decided on ${when}${who ? ` by ${who}.` : '. No name was given.'}`, ''];
  for (const [verdict, name] of GROUPS) {
    const list = events(x.findings.filter((f) => f.verdict === verdict));
    if (!list.length) continue;
    out.push(name.toUpperCase());
    for (const e of list) {
      const at = x.findings.indexOf(e.findings[0]!);
      const said = verdict !== 'hold' && verdict !== 'ask' ? '' : !e.findings.some(reversible) ? 'Decision: to be repaired by hand.' : choices.get(at) === 'back' ? 'Decision: put back.' : choices.get(at) === 'keep' ? 'Decision: keep.' : 'Decision: none. Left as it came.';
      out.push(`  ${e.title}. ${e.findings.map((f) => `${place(f)}: ${n(f.count)}`).join('; ')}.`);
      for (const f of e.findings) if (f.detail) out.push(`    ${f.detail}`);
      if (said) out.push(`    ${said}`);
      out.push('');
    }
  }
  out.push('FILES', ...files.map((f) => `  ${f.name}: ${plural(f.rows, 'row')}`), '');
  return out.join('\n');
}
$<HTMLButtonElement>('#write').onclick = (): void => {
  const back = [...choices].filter(([, c]) => c === 'back').map(([i]) => i).filter((i) => reversible(note!.findings[i]!));
  waiting = (files) => {
    const now = new Date();
    const blob = zip([...files, { name: 'release-note.txt', text: record(files, back.length, now) }], now);
    const a = h('a', { href: URL.createObjectURL(blob), download: `${own ? 'release' : `whitney-${note!.after}`}-decided.zip` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    $('#written').textContent = `Saved ${listed(files.map((f) => `${f.name} (${plural(f.rows, 'row')})`))} and the note. ${back.length ? `${plural(back.length, 'change')} put back.` : 'Nothing put back.'} The files you compared were not touched.`;
  };
  send({ id: order, type: 'write', held: back });
};

// ---------------------------------------------------------------- your own files
const mine: { before?: File[]; after?: File[] } = {};
for (const side of ['before', 'after'] as const) {
  const box = $<HTMLLabelElement>(`#${side}`);
  const input = box.querySelector('input')!;
  const take = (list: FileList | null | undefined): void => {
    const files = [...(list ?? [])].filter((f) => /\.(csv|tsv)$/i.test(f.name));
    const said = box.querySelector('.chosen')!;
    if (!files.length) { said.textContent = 'Those are not CSV files.'; return; }
    mine[side] = files;
    said.textContent = listed(files.map((f) => f.name));
    if (!mine.before || !mine.after) return;
    const single = mine.before.length === 1 && mine.after.length === 1;
    const pack = (name: string, xs: File[]): Input => ({ name, sources: xs.map((f) => ({ name: single ? mine.after![0]!.name : f.name, file: f })) });
    own = { before: pack('the last release', mine.before), after: pack('this release', mine.after) };
    note = { before: 'the last release', after: 'this release', findings: [], files: [], changes: 0, tally: {} };
    live = false;
    choices = new Map();
    history.replaceState(null, '', '#yours');
    $('#date').textContent = 'Your release';
    $('#lead').textContent = '';
    $('#lines').replaceChildren();
    $<HTMLElement>('#finish').hidden = true;
    status('Reading your files…');
    send({ id: ++order, type: 'check', ...own });
    $('#note').scrollIntoView({ block: 'start' });
  };
  input.onchange = () => take(input.files);
  box.ondragover = (e) => { e.preventDefault(); box.classList.add('over'); };
  box.ondragleave = () => box.classList.remove('over');
  box.ondrop = (e) => { e.preventDefault(); box.classList.remove('over'); take(e.dataTransfer?.files); };
}

// ---------------------------------------------------------------- start
const START = '2025-12-28';
$('#holds').textContent = n(flags.filter((f) => f.hold).length);
$('#total').textContent = n(past.releases.length);
strip();
legend();
const wanted = (): number => past.releases.findIndex((_, i) => i > 0 && address(i) === location.hash.slice(1));
pick(wanted() > 0 ? wanted() : past.releases.findIndex(([, d]) => d === START));
// The page's name, the Back button and a pasted address change only the hash.
addEventListener('hashchange', () => {
  const i = wanted();
  if (i > 0 && (own || i !== index)) pick(i);
});
