/**
 * WHAT A TEXT HAS TO BE TO BE KEPT (store.ts, migration 0146). Postgres takes no NUL in a text or in jsonb, and no half of a sign: an emoji is two halves in our strings, and
 * whatever cuts at a number of characters can leave one of them standing alone. One such letter in one row, and the write of 500 rows is refused, and the check is
 * refused with it each time it goes on. So everything that is written goes through `sound`, and what we cut ourselves is cut with `cutTo`.
 *
 * SIZES: `check (char_length(x) <= n)` counts letters, of which there are never more than a string is long here. `check (pg_column_size(x) <= n)` counts the bytes jsonb
 * takes in memory, which is not the length of the JSON: a list of small numbers takes four times as many, and Hindi three bytes a letter. `jsonbBytes` says how many, and never too few.
 *
 * Pure.
 */

/** Without NULs and without halves of a sign that stand alone. */
export function sound(s: string): string {
  // eslint-disable-next-line no-control-regex
  return /[\u0000\ud800-\udfff]/.test(s) ? s.replace(/\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "") : s;
}

/** The first `n` characters, and never half a sign at the end. */
export const cutTo = (s: string, n: number): string => (s.length > n ? sound(s.slice(0, Math.max(0, n))) : s);

/** Every text in it, at any depth, the names of fields too. What has nothing to change comes back as it is. */
export function soundAll<T>(x: T): T {
  if (typeof x === "string") return sound(x) as T;
  if (Array.isArray(x)) {
    const out = x.map((y) => soundAll<unknown>(y));
    return (out.some((y, i) => y !== x[i]) ? out : x) as T;
  }
  if (x === null || typeof x !== "object" || (Object.getPrototypeOf(x) !== Object.prototype && Object.getPrototypeOf(x) !== null)) return x;
  const was = Object.entries(x);
  const now = was.map(([k, v]) => [sound(k), soundAll<unknown>(v)] as const);
  return (now.some(([k, v], i) => k !== was[i]![0] || v !== was[i]![1]) ? Object.fromEntries(now) : x) as T;
}

const utf8 = (s: string): number => new TextEncoder().encode(s).length;

/** Four bytes for each entry's place in the list; numbers and nested lists start at a multiple of four. */
function inJsonb(x: unknown): number {
  if (typeof x === "string") return utf8(x);
  // Two bytes for every four digits, on each side of the point, and a head.
  if (typeof x === "number") return Number.isFinite(x) ? 3 + 8 + 2 * (Math.ceil(String(x).replace(/e.*$/, "").length / 4) + 2) + (/e/.test(String(x)) ? 2 * Math.ceil(Math.abs(Math.log10(Math.abs(x))) / 4) : 0) : 0;
  if (Array.isArray(x)) return x.reduce<number>((n, y) => n + 4 + inJsonb(y), 3 + 4);
  if (x && typeof x === "object") return Object.entries(x).filter(([, v]) => v !== undefined).reduce((n, [k, v]) => n + 8 + utf8(k) + inJsonb(v), 3 + 4);
  return 0;
}

/** What `pg_column_size` says of it as a jsonb that was not stored yet, or a little more. */
export const jsonbBytes = (x: unknown): number => 4 + (x !== null && typeof x === "object" ? 0 : 8) + inJsonb(x);
