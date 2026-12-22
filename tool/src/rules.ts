/**
 * Learn short editing rules from before-and-after examples.
 *
 * Stage 3 searched 39 fixed edits. This version also reads candidate edits off the examples
 * themselves, so a rule can contain wording it has never been given ("remove “Whitney Museum
 * of American Art, New York; ” from the start"). The search is symbolic: every rule can be
 * read, replayed and refuted, and the same input always gives the same answer.
 */

export interface Edit {
  readonly id: string;
  /** Plain-language description used in the release note. */
  readonly say: string;
  readonly run: (s: string) => string;
  /** Can cut off text that differs from one value to the next. */
  readonly cuts?: boolean;
  /** Can make two words or numbers run together. */
  readonly glues?: boolean;
  /** The wording starts and ends where words do, so it reads better than an equal rule that cuts one in half. */
  readonly whole?: boolean;
}
export type Rule = readonly Edit[];
export interface Pair { readonly before: string; readonly after: string }

export const SAMPLE = 128;
/** A rule must fit at least this many different examples before it is worth telling anyone. */
export const SUPPORT = 8;
/** Longer texts are left to people. */
export const LONGEST = 1200;
export const MOST_TIES = 32;
const STEPS = 4;

const NAMES: Record<string, string> = {
  ' ': 'a space', '\u00a0': 'a non-breaking space', '\n': 'a line break', '\r': 'a line break', '\r\n': 'a line break', '\t': 'a tab',
};

export function show(s: string): string {
  const named = NAMES[s];
  if (named) return named;
  if (/^ {2,}$/.test(s)) return `${s.length} spaces`;
  return `“${s.replace(/\r\n|\n/g, '⏎').replace(/\u00a0/g, '⍽').replace(/\t/g, '⇥')}”`;
}

function fixed(): Edit[] {
  const edits: Edit[] = [
    { id: 'trim', say: 'trim both ends', run: (s) => s.trim() },
    { id: 'lower', say: 'make it lower case', run: (s) => s.toLowerCase() },
    { id: 'upper', say: 'make it upper case', run: (s) => s.toUpperCase() },
    { id: 'drop-leading-zeros', say: 'drop leading zeros', run: (s) => s.replace(/^0+/, '') },
    { id: 'keep-digits', say: 'keep only the digits', cuts: true, run: (s) => s.replace(/[^\p{Nd}]/gu, '') },
    { id: 'remove-whitespace', say: 'remove every space', glues: true, run: (s) => s.replace(/\s+/gu, '') },
  ];
  for (const n of [1, 2, 3]) {
    const what = n === 1 ? 'character' : `${n} characters`;
    edits.push({ id: `drop-left-${n}`, say: `drop the first ${what}`, cuts: true, run: (s) => s.slice(n) });
    edits.push({ id: `drop-right-${n}`, say: `drop the last ${what}`, cuts: true, run: (s) => s.slice(0, Math.max(0, s.length - n)) });
  }
  for (const mark of ['|', ',', ';', ':', '-', '/', '.', '_', ' ']) {
    const name = mark === ' ' ? 'space' : show(mark);
    edits.push({ id: `delete-${mark}`, say: `remove every ${mark === ' ' ? 'space character' : `“${mark}”`}`, glues: true, run: (s) => s.split(mark).join('') });
    edits.push({ id: `first-${mark}`, say: `keep what comes before the first ${name}`, cuts: true, run: (s) => s.split(mark, 1)[0]! });
    edits.push({ id: `last-${mark}`, say: `keep what comes after the last ${name}`, cuts: true, run: (s) => s.slice(s.lastIndexOf(mark) + 1) });
  }
  return edits;
}

/** The 39 edits of the Stage 3 prototype, unchanged. */
export const STAGE3: readonly Edit[] = fixed();
export const FIXED: readonly Edit[] = [
  // A code of nothing but zeros keeps the last one, as a spreadsheet would write it.
  ...STAGE3.map((e) => (e.id === 'drop-leading-zeros' ? { ...e, run: (s: string) => s.replace(/^0+(?=\d)/, '') } : e)),
  { id: 'title', say: 'capitalise every word', run: (s) => s.toLowerCase().replace(/(?<![\p{L}\p{N}\p{M}'’])\p{L}/gu, (x) => x.toUpperCase()) },
  { id: 'one-space', say: 'turn repeated spaces into one', run: (s) => s.replace(/ {2,}/g, ' ') },
  { id: 'capital', say: 'capitalise the first letter', run: (s) => s.charAt(0).toUpperCase() + s.slice(1) },
];

export const apply = (s: string, rule: Rule): string => {
  let out = s;
  for (const edit of rule) out = edit.run(out);
  return out;
};

/** Whether a piece of text still stands in the result as an entry of its own, and not by chance inside a word. */
const stands = (text: string, piece: string): boolean => {
  for (let at = text.indexOf(piece); at >= 0; at = text.indexOf(piece, at + 1)) {
    if (!/[\p{L}\p{N}\p{M}]$/u.test(text.slice(0, at)) && !/^[\p{L}\p{N}\p{M}]/u.test(text.slice(at + piece.length))) return true;
  }
  return false;
};

const RUN_TOGETHER = /(?<=[\p{L}\p{N}\p{M}])[^\p{L}\p{N}\p{M}]+(?=[\p{L}\p{N}])/gu;

/** What a rule threw away that nobody can work out from the new values alone. */
export function losses(rule: Rule, members: readonly Pair[]): { cut: boolean; glued: boolean } {
  let now = members.map((m) => m.before);
  let glued = false;
  for (const edit of rule) {
    const next = now.map((s) => edit.run(s));
    if (edit.glues) glued ||= now.some((s, i) => (s.match(RUN_TOGETHER)?.length ?? 0) > (next[i]!.match(RUN_TOGETHER)?.length ?? 0));
    if (edit.cuts) {
      const gone = new Set<string>();
      for (let i = 0; i < now.length && gone.size < 2; i++) {
        const s = now[i]!;
        const t = next[i]!;
        const part = s.startsWith(t) ? s.slice(t.length) : s.endsWith(t) ? s.slice(0, s.length - t.length) : s.replace(/\p{Nd}/gu, '');
        // “ETHT, ETHT” that becomes “ETHT” lost nothing.
        if (/[\p{L}\p{N}]/u.test(part) && !stands(t, part.replace(/^[\s|,;]+|[\s|,;]+$/g, ''))) gone.add(part);
      }
      // Text that is the same every time can be put back. Text that differs cannot.
      if (gone.size > 1) return { cut: true, glued };
    }
    now = next;
  }
  return { cut: false, glued };
}

export const say = (rule: Rule): string => {
  const text = rule.map((e) => e.say).join(', then ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** A stable order that does not depend on file order, so the sample can be drawn again by anyone. */
export function rank(s: string): number {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

interface Hunk { readonly at: number; readonly del: string; readonly ins: string; readonly left: string; readonly right: string }

/** Character differences between two strings, with nearby differences joined into one. */
export function hunks(a: string, b: string): Hunk[] {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const x = a.slice(p, a.length - s);
  const y = b.slice(p, b.length - s);
  if (!x && !y) return [];
  const spans: [number, number, number, number][] = [];
  const steps = x && y && x.length <= 400 && y.length <= 400 ? script(x, y) : null;
  if (!steps) spans.push([0, x.length, 0, y.length]);
  else {
    for (const [i0, i1, j0, j1] of steps) {
      const last = spans[spans.length - 1];
      if (last && i0 - last[1] < 3) { last[1] = i1; last[3] = j1; } else spans.push([i0, i1, j0, j1]);
    }
  }
  return spans.map(([i0, i1, j0, j1]) => ({
    at: p + i0,
    del: x.slice(i0, i1),
    ins: y.slice(j0, j1),
    left: a.slice(Math.max(0, p + i0 - 3), p + i0),
    right: a.slice(p + i1, p + i1 + 3),
  }));
}

/** Myers' shortest edit script, given up on when the strings have little in common. */
function script(a: string, b: string): [number, number, number, number][] | null {
  const limit = 80;
  const width = 2 * limit + 3;
  const v = new Int32Array(width);
  const trace: Int32Array[] = [];
  const mid = limit + 1;
  let done = -1;
  outer: for (let d = 0; d <= limit; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let i = k === -d || (k !== d && v[mid + k - 1]! < v[mid + k + 1]!) ? v[mid + k + 1]! : v[mid + k - 1]! + 1;
      let j = i - k;
      while (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
      v[mid + k] = i;
      if (i >= a.length && j >= b.length) { done = d; break outer; }
    }
  }
  if (done < 0) return null;
  const out: [number, number, number, number][] = [];
  let i = a.length;
  let j = b.length;
  for (let d = done; d > 0; d--) {
    const u = trace[d]!;
    const k = i - j;
    const down = k === -d || (k !== d && u[mid + k - 1]! < u[mid + k + 1]!);
    const pk = down ? k + 1 : k - 1;
    const pi = u[mid + pk]!;
    const pj = pi - pk;
    while (i > pi && j > pj && (down ? i > pi : i > pi + 1) && (down ? j > pj + 1 : j > pj)) { i--; j--; }
    if (down) out.push([pi, pi, pj, pj + 1]);
    else out.push([pi, pi + 1, pj, pj]);
    i = pi;
    j = pj;
  }
  out.reverse();
  const joined: [number, number, number, number][] = [];
  for (const e of out) {
    const last = joined[joined.length - 1];
    if (last && last[1] === e[0] && last[3] === e[2]) { last[1] = e[1]; last[3] = e[3]; } else joined.push([...e]);
  }
  return joined;
}

const replaceAll = (from: string, to: string, whole: boolean): Edit => ({
  id: `replace-${from}-${to}`,
  say: to ? `turn ${show(from)} into ${show(to)}` : `remove ${show(from)}`,
  run: (s) => s.split(from).join(to),
  whole,
});

/** True when position i falls inside a word. Vowel signs count as letters, which matters for Indian scripts. */
const inWord = (s: string, i: number): boolean => i > 0 && i < s.length && /[\p{L}\p{N}\p{M}]/u.test(s[i - 1]!) && /[\p{L}\p{N}\p{M}]/u.test(s[i]!);

/** Prefixes that end where a word begins, so a learned prefix is never half a word. */
function heads(s: string): string[] {
  const out: string[] = [];
  for (let i = 1; i <= s.length; i++) if (!inWord(s, i)) out.push(s.slice(0, i));
  return out;
}
const flip = (s: string): string => s.split('').reverse().join('');

/** Read candidate edits off the examples: repeated openings, endings and replacements. */
export function propose(sample: readonly Pair[], most = 36): Edit[] {
  const votes = new Map<string, { edit: Edit; n: number }>();
  const vote = (seen: Set<string>, edit: Edit): void => {
    if (seen.has(edit.id)) return;
    seen.add(edit.id);
    const entry = votes.get(edit.id);
    if (!entry) votes.set(edit.id, { edit, n: 1 });
    else { entry.n++; if (edit.whole) entry.edit = edit; }
  };
  for (const { before, after } of sample) {
    const seen = new Set<string>();
    // A field that became too short cuts every longer value at the same length.
    const size = after.length;
    if (size >= 8 && before.length > size && before.startsWith(after)) vote(seen, { id: `keep-first-${size}`, say: `keep only the first ${size} characters`, cuts: true, run: (s) => s.slice(0, size) });
    /** The stretch from l to r, widened to whole words. */
    const widen = (l: number, r: number): [number, number] => {
      while (inWord(before, l)) l--;
      while (inWord(before, r)) r++;
      return [l, r];
    };
    const found = hunks(before, after);
    if (found.length > 1) {
      // Two marks that belong together, such as a pair of brackets, are one replacement.
      const last = found[found.length - 1]!;
      const [l, r] = widen(found[0]!.at, last.at + last.del.length);
      if (r - l <= 60) vote(seen, replaceAll(before.slice(l, r), after.slice(l, after.length - (before.length - r)), true));
    }
    for (const h of found) {
      if (h.at === 0 && h.del.length > 1) for (const p of heads(h.del).slice(-6)) vote(seen, { id: `cut-start-${p}`, say: `remove ${show(p)} from the start`, run: (s) => (s.startsWith(p) ? s.slice(p.length) : s) });
      if (h.at === 0 && h.ins) for (const p of heads(h.ins).slice(-6)) vote(seen, { id: `put-start-${p}`, say: `put ${show(p)} at the start`, run: (s) => p + s });
      if (h.at + h.del.length === before.length) {
        if (h.del.length > 1) for (const p of heads(flip(h.del)).slice(-6).map(flip)) vote(seen, { id: `cut-end-${p}`, say: `remove ${show(p)} from the end`, run: (s) => (s.endsWith(p) ? s.slice(0, s.length - p.length) : s) });
        if (h.ins) for (const p of heads(flip(h.ins)).slice(-6).map(flip)) vote(seen, { id: `put-end-${p}`, say: `put ${show(p)} at the end`, run: (s) => s + p });
      }
      if (h.del.length > 60 || h.ins.length > 60) continue;
      const end = h.at + h.del.length;
      const swap = (l: number, r: number): void => {
        const left = before.slice(l, h.at);
        const right = before.slice(end, r);
        if (r > l) vote(seen, replaceAll(left + h.del + right, left + h.ins + right, !inWord(before, l) && !inWord(before, r)));
      };
      for (let l = h.left.length; l >= 0; l--) for (let r = h.right.length; r >= 0; r--) swap(h.at - l, end + r);
      // The whole word, then the whole word with its neighbour on either side.
      const [l, r] = widen(h.at, end);
      const [far] = widen(Math.max(0, l - 2), r);
      const [, near] = widen(l, Math.min(before.length, r + 2));
      for (const [p, q] of [[l, r], [far, r], [l, near]] as const) if (q - p <= 60) swap(p, q);
    }
  }
  const floor = Math.min(SUPPORT, Math.max(2, Math.ceil(sample.length * 0.04)));
  const probe = sample.slice(0, 40);
  // A proposal that only repeats what a fixed edit already does would show up as a false tie.
  const known = new Set(FIXED.map((e) => probe.map((x) => e.run(x.before)).join('\u0001')));
  const start = probe.map((x) => gap(x.before, x.after));
  return [...votes.values()]
    .filter((x) => x.n >= floor)
    .sort((x, y) => y.n - x.n || x.edit.id.length - y.edit.id.length)
    .slice(0, 260)
    .map(({ edit, n }) => {
      let gain = 0;
      const out = probe.map((x) => edit.run(x.before));
      if (known.has(out.join('\u0001'))) return { edit, n, gain };
      probe.forEach((x, i) => { gain += start[i]! - gap(out[i]!, x.after); });
      return { edit, n, gain };
    })
    .filter((x) => x.gain > 0)
    .sort((x, y) => y.gain - x.gain || x.edit.id.length - y.edit.id.length)
    .slice(0, most)
    .map((x) => x.edit);
}

const bag = new Int16Array(4096);
/** How far apart two strings are, by the pairs of letters they contain. Cheap, and only used to steer the search. */
export function gap(a: string, b: string): number {
  if (a === b) return 0;
  const slot = (s: string, i: number): number => ((s.charCodeAt(i) * 31 + s.charCodeAt(i + 1)) * 17) & 4095;
  for (let i = 0; i + 1 < a.length; i++) bag[slot(a, i)]!++;
  for (let i = 0; i + 1 < b.length; i++) bag[slot(b, i)]!--;
  let d = 1;
  const settle = (s: string): void => {
    for (let i = 0; i + 1 < s.length; i++) { const k = slot(s, i); d += Math.abs(bag[k]!); bag[k] = 0; }
  };
  settle(a);
  settle(b);
  return d;
}

interface State { readonly out: string[]; readonly rules: Rule[]; readonly hits: number; readonly far: number; readonly steps: number }

export interface Learned {
  /** Rules tied for best, up to 32 of them. They agree on the sample and may disagree elsewhere. */
  readonly rules: Rule[];
  readonly hits: number;
  readonly searched: number;
}

/**
 * Search every program of up to two steps, then extend the most promising ones to four.
 * Programs that behave identically on the sample are explored once and all of them are kept as ties.
 */
export function learn(sample: readonly Pair[], vocabulary: readonly Edit[] = FIXED, proposals = true): Learned | null {
  if (!sample.length) return null;
  const edits = proposals ? [...vocabulary, ...propose(sample)] : [...vocabulary];
  const probe = Math.min(32, sample.length);
  const measure = (out: string[], rules: Rule[], steps: number): State => {
    let hits = 0;
    let far = 0;
    for (let i = 0; i < out.length; i++) if (out[i] === sample[i]!.after) hits++;
    for (let i = 0; i < probe; i++) far += gap(out[i]!, sample[i]!.after);
    return { out, rules, hits, far, steps };
  };
  const seen = new Map<string, State>();
  const root = measure(sample.map((x) => x.before), [[]], 0);
  const sign = (out: string[]): string => {
    let h = '';
    for (let i = 0; i < out.length; i += 16) h += rank(out.slice(i, i + 16).join('\u0001')).toString(36) + '.';
    return h;
  };
  seen.set(sign(root.out), root);
  let best = root;
  let searched = 1;
  // Every step has to earn its place with eight more examples than a shorter rule explains.
  const worth = (s: State): number => s.hits - SUPPORT * s.steps;
  let frontier: State[] = [root];
  for (let step = 1; step <= STEPS; step++) {
    const fresh: State[] = [];
    for (const state of frontier) {
      for (const edit of edits) {
        const out = state.out.map((s) => edit.run(s));
        searched += state.rules.length;
        const key = sign(out);
        const same = seen.get(key);
        if (same) {
          if (same.steps === step) for (const r of state.rules) if (same.rules.length < MOST_TIES) same.rules.push([...r, edit]);
          continue;
        }
        const next = measure(out, state.rules.map((r) => [...r, edit]).slice(0, MOST_TIES), step);
        seen.set(key, next);
        fresh.push(next);
        if (worth(next) > worth(best)) best = next;
      }
    }
    if (best.hits === sample.length || !fresh.length) break;
    if (step === 1) frontier = fresh;
    else frontier = [...fresh.sort((a, b) => b.hits - a.hits || a.far - b.far).slice(0, 8), ...[...fresh].sort((a, b) => a.far - b.far).slice(0, 8)].filter((x, i, all) => all.indexOf(x) === i);
  }
  if (best === root) return null;
  // Of the rules that tie, the plainest wording comes first: whole words, then the one that throws nothing away, then the shortest text.
  const awkward = (r: Rule): number => r.reduce((t, e) => t + e.id.length + (e.whole === false ? 1000 : 0) + (e.cuts ? 100 : 0), 0);
  return { rules: [...best.rules].sort((a, b) => awkward(a) - awkward(b)), hits: best.hits, searched };
}

const PROBES = ['A09|5', '9|01', '02 4', '1||3', '3|', '|3', '9-7', '1.0', 'A3b', 'A3|', '204', '7/12', '0X3'];

/** An input on which tied rules give different answers, if one of the standard probes does. */
export function counterexample(rules: readonly Rule[]): { input: string; answers: string[] } | null {
  let best: { input: string; answers: string[] } | null = null;
  for (const input of PROBES) {
    const answers = rules.map((r) => apply(input, r));
    if (new Set(answers).size > (best ? new Set(best.answers).size : 1)) best = { input, answers };
  }
  return best;
}

export interface Explained {
  readonly rules: Rule[];
  /** Different before-and-after pairs the rule explains. */
  readonly pairs: number;
  /** Records those pairs cover. */
  readonly rows: number;
  /** Of the pairs explained, how many the learner had never seen. */
  readonly unseen: number;
  /** Pairs outside the sample that the rule was tried on while it was the current explanation. */
  readonly tried: number;
  readonly members: Counted[];
}
export interface Counted extends Pair { readonly rows: string[] }

/** Explain the largest group of changes, set it aside, and look again at what is left. */
export function peel(changed: readonly Counted[], rounds = 6): { explained: Explained[]; left: Counted[] } {
  const few = changed.length > 2 && changed.length <= 2 * SUPPORT ? FIXED.filter((e) => changed.every((x) => e.run(x.before) === x.after)) : [];
  // Too few different changes to learn from and test on, but one plain edit accounts for every one of them.
  if (few.length) return { explained: [{ rules: few.map((e) => [e]), pairs: changed.length, rows: changed.reduce((n, x) => n + x.rows.length, 0), unseen: 0, tried: 0, members: [...changed] }], left: [] };
  const explained: Explained[] = [];
  const long = changed.filter((x) => x.before.length > LONGEST || x.after.length > LONGEST);
  let left = changed.filter((x) => x.before.length <= LONGEST && x.after.length <= LONGEST);
  for (let round = 0; round < rounds && left.length > 2 * SUPPORT; round++) {
    const order = left.map((x) => ({ x, r: rank(x.before + '\u0002' + x.after) })).sort((a, b) => a.r - b.r);
    // Learn from at most 128 examples and never from more than half, so there is always something left to test on.
    const sample = order.slice(0, Math.min(SAMPLE, Math.ceil(order.length / 2))).map((o) => o.x);
    const found = learn(sample);
    if (!found) break;
    const fits = (x: Counted): boolean => found.rules.every((rule) => apply(x.before, rule) === x.after);
    const members = left.filter(fits);
    const inSample = sample.filter(fits).length;
    explained.push({
      rules: found.rules,
      pairs: members.length,
      rows: members.reduce((n, x) => n + x.rows.length, 0),
      unseen: members.length - inSample,
      tried: left.length - sample.length,
      members,
    });
    const gone = new Set(members);
    left = left.filter((x) => !gone.has(x));
  }
  return { explained, left: [...left, ...long] };
}
