/**
 * A DRAWN CALLOUT THAT ONLY SAYS THE ANSWER AGAIN (docs/show.md). The small model that draws under an answer sometimes boxes
 * the answer's own instruction ("To order: say …") so the person reads it twice. Such a callout adds nothing and is dropped.
 */
import type { Shown } from "./types.js";

/** The words that count: lower-case, no punctuation or quotes, three letters or more. */
const wordsOf = (s: string): string[] => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter((w) => w.length >= 3);

/** True when the block's words are mostly the answer's own: at least four words, and 70% of them are in the answer. */
export function restates(blockText: string, answer: string): boolean {
  const mine = wordsOf(blockText);
  if (mine.length < 4) return false;
  const theirs = new Set(wordsOf(answer));
  return mine.filter((w) => theirs.has(w)).length / mine.length >= 0.7;
}

/** The drawing without its callouts that restate `answer`; null when nothing is left (nothing worth drawing). Only callouts go. */
export function withoutRestated(shown: Shown, answer: string): Shown | null {
  const blocks = shown.blocks.filter((b) => !(b.type === "callout" && restates(b.text, answer)));
  if (blocks.length === shown.blocks.length) return shown;
  return blocks.length ? { ...shown, blocks } : null;
}
