/**
 * THE FEW LINES AN ANSWER IS GIVEN (docs/portrait.md §5). The whole portrait never rides on a request: it would cost on every one, and most of
 * it has nothing to do with what was just asked. Pure.
 *
 *   pickFor(lines, about)   what matters for these words: how they decide and what they want (nearly always useful), then whatever shares a
 *                           word with the ask or answers its kind of question. What was true of them before, only when the ask is about it.
 *                           None for a greeting or a thank you
 *   asSaid(line)            the line as a model reads it, with how it is known: a guess is told as one, every time
 */
import { wordsOf } from "./fold.js";
import type { From, Part, PortraitLine } from "./types.js";

export const PICKED_MAX = 6;
export const PICKED_CHARS = 600;
/** Of those, how many may be there only for being generally useful. */
const STANDING_MAX = 3;

/** What an ask is about, by its words, English and Hinglish: which part speaks to it. */
const CUES: ReadonlyArray<readonly [RegExp, readonly Part[]]> = [
  [/\b(?:when|time|schedul\w*|plan\w*|tomorrow|tonight|week\w*|slot|remind\w*|morning|evening|busy|routine|habit|kab|kal|subah|shaam|raat)\b/i, ["energy"]],
  [/\b(?:who|message|text|send|call|tell|share|kisko|bhejo|bata\w*)\b/i, ["interacting"]],
  [/\b(?:project|work|job|build|website|app|idea|next|start|launch|business|kaam|banao|banana)\b/i, ["doing", "drivers"]],
  [/\b(?:write|draft|reply|caption|post|email|script|likho|jawab)\b/i, ["saying"]],
  [/\b(?:should|which|choose|pick|decide|better|best|compare|or|recommend|suggest|kaunsa|kya karu\w*)\b/i, ["thinking", "drivers"]],
];
/** What came from one part of X0 speaks to its own kind of question, and to no other. */
const FROM_CUES: Partial<Record<From, RegExp>> = {
  sites: /\b(?:eat|food|hungry|lunch|dinner|breakfast|snack|order|restaurant|khana|khaana|bhook\w*)\b/i,
  travel: /\b(?:trip|travel\w*|holiday|vacation|visit|weekend|getaway|ghumne|ghoom\w*)\b/i,
  lingo: /\b(?:learn\w*|language|practi[cs]e|lesson|translate|seekh\w*)\b/i,
};
const MARK_SAID = { said: "they said so", seen: "seen in what they do", guess: "a guess" } as const;

export const asSaid = (l: Pick<PortraitLine, "text" | "mark" | "past">): string => `${l.text} (${l.past ? "before, and it may have changed" : MARK_SAID[l.mark]})`;

export function pickFor(lines: readonly PortraitLine[], about: string): PortraitLine[] {
  const asked = wordsOf(about), cued = new Set(CUES.filter(([re]) => re.test(about)).flatMap(([, parts]) => parts));
  if (asked.size < 2 && !cued.size && !Object.values(FROM_CUES).some((re) => re.test(about))) return [];
  const scored = lines.map((l, i) => {
    const shares = [...wordsOf(l.text)].filter((w) => asked.has(w)).length;
    const own = FROM_CUES[l.from];
    // True of them before: only when they ask about that very thing.
    if (l.past) return { l, i, near: shares, score: shares >= 2 || (own?.test(about) ?? false) ? shares : 0 };
    const near = shares * 2 + ((own ? own.test(about) : cued.has(l.part)) ? 1.5 : 0);
    const standing = own ? 0 : l.id === "saying.tone" || l.part === "thinking" || l.part === "drivers" ? 1 : 0;
    // Surer first: what they wrote or said, then what is counted, then a guess.
    const sure = l.from === "you" ? 0.6 : l.mark === "said" ? 0.4 : l.mark === "seen" ? 0.3 : 0;
    return { l, i, near, score: near + standing + sure };
  }).filter((x) => x.score >= 1).sort((a, b) => b.score - a.score || a.i - b.i);
  const out: PortraitLine[] = [];
  let standing = 0, chars = 0;
  for (const x of scored) {
    if (out.length >= PICKED_MAX) break;
    if (!x.near && standing >= STANDING_MAX) continue;
    const size = asSaid(x.l).length + 3;
    if (chars + size > PICKED_CHARS) continue;
    if (!x.near) standing += 1;
    chars += size;
    out.push(x.l);
  }
  return out;
}
