

/** The layout every prompt has: who it is, its principles, the form of its answer. */
export function layOut(o: { who: string; rules: readonly string[]; form?: string }): string {
  return [o.who, ...(o.rules.length ? [`Principles:\n${o.rules.map((x) => `- ${x}`).join("\n")}`] : []), ...(o.form ? [`Output: ${o.form}`] : [])].join("\n");
}
