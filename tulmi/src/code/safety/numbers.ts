/**
 * NUMBERS AS A SHORT TEXT, for the run's cursor (limits.ts): "1-40,42" says forty-one numbers in seven letters. As a jsonb list, three hundred of them take half of all
 * the room the cursor has.
 *
 * Pure.
 */

/** Whole numbers, each once and in order. */
export function packed(list: Iterable<number>): string {
  const all = [...new Set(list)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < all.length;) {
    let to = i;
    while (all[to + 1] === all[to]! + 1) to += 1;
    out.push(to > i ? `${all[i]}-${all[to]}` : `${all[i]}`);
    i = to + 1;
  }
  return out.join(",");
}

export function unpacked(s: string | undefined): number[] {
  return (s ?? "").split(",").filter(Boolean).flatMap((x) => {
    const [from, to = from] = x.split("-").map(Number) as [number, number?];
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });
}
