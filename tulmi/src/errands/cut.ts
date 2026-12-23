/** Cut at a word, its line breaks kept. */
export function cutAt(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max - 1);
  const at = Math.max(head.lastIndexOf(" "), head.lastIndexOf("\n"));
  return `${(at > max * 0.6 ? head.slice(0, at) : head).trimEnd()}…`;
}
