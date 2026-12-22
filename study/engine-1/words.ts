/** Small helpers for writing sentences about counts. */
export const n = (x: number): string => x.toLocaleString('en-GB');
export const plural = (x: number, one: string, many = `${one}s`): string => `${n(x)} ${x === 1 ? one : many}`;

/** A few entries spread evenly through a list. */
export const some = <T>(xs: readonly T[], k = 5): T[] =>
  xs.length <= k ? [...xs] : Array.from({ length: k }, (_, i) => xs[Math.floor((i * (xs.length - 1)) / (k - 1))]!);
