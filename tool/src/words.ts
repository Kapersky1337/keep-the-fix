/** Small helpers for writing sentences, and for reading the names people give to columns and files. */
export const n = (x: number): string => x.toLocaleString('en-GB');
export const plural = (x: number, one: string, many = `${one}s`): string => `${n(x)} ${x === 1 ? one : many}`;

/** “a”, “a and b”, “a, b and c”. */
export const listed = (xs: readonly string[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]!}` : xs[0] ?? '');

const GENERAL = new Set(['id', 'code', 'key', 'no', 'num', 'number', 'ref', 'name', 'version', 'type', 'csv', 'tsv', 'in', 'of', 'the']);
/** The words in a name that say what it is about: “District Code” is about districts. */
export const about = (s: string): string[] => (s.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase().match(/\p{L}+/gu) ?? []).map((w) => w.replace(/s$/, '')).filter((w) => !GENERAL.has(w));

/** A few entries spread evenly through a list. */
export const some = <T>(xs: readonly T[], k = 5): T[] =>
  xs.length <= k ? [...xs] : Array.from({ length: k }, (_, i) => xs[Math.floor((i * (xs.length - 1)) / (k - 1))]!);
