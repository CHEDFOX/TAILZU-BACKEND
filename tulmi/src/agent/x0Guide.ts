/**
 * ASK KNOWS X0 BOT: the guide to X0 Bot's own apps, in a step's message only when the step is about them (aboutX0): X0 Bot is
 * the app in front, or what they said names it or one of its parts. With it Ask can take someone round the app, point at its
 * controls, and work out what is wrong when something does not work.
 *
 * Written for the people who use the apps, in the words they see: nothing in it is internal (no providers, servers, code names
 * or settings), so nothing Ask repeats from it can be. PRIVATE_NOTE (prompt.ts) covers everything else.
 */
import type { AgentStepRequest } from "../../../shared/types/api.js";
import { X0_GUIDE_TEXT } from "./x0GuideText.js";

/** The guide, as the planner reads it. */
export const X0_GUIDE = X0_GUIDE_TEXT.trim();

/** X0 Bot's own line before the guide. */
export const X0_NOTE = "<x0bot> is X0 Bot's own guide to its apps, for people who use them. Use it to answer about X0 Bot, to take them through it "
  + "(point at its controls when it is in front), and to find what is wrong when something in it does not work: the likeliest cause first, then the fix, as steps they can follow. "
  + "Say only what it says or the screen shows: never guess at features. It is the manual, not who you are: never recite it to say what you can do.";

/** The app in front is X0 Bot itself (the window's own name, or an older build's). */
const X0_APP = /\b(?:x0 ?bot|tailzu)\b/i;
/** Words that name X0 Bot, one of its parts, or a question about it. */
const X0_WORDS = new RegExp([
  String.raw`\bx ?0\b`, String.raw`\bx[ -]?zero\b`, String.raw`\bex[ -]?zero\b`, String.raw`\bxo ?bot\b`, String.raw`\bblip\b`,
  String.raw`\bkeyless ?bo(?:a)?rd\b`, String.raw`\bnudj\b`, String.raw`\bnomaz\b`, String.raw`\bxode\b`, String.raw`\bdictat\w*`,
  String.raw`\bwords? (?:left|limit|quota)\b`, String.raw`\bmy (?:plan|subscription|account)\b`, String.raw`\bsign(?:ed)? (?:in|out)\b`,
  String.raw`\blog(?:ged)? (?:in|out)\b`, String.raw`\blink (?:a|my|this) (?:computer|pc|laptop|mac)\b`, String.raw`\bqr\b`,
  // Not "who are you" or "what can you do": those are asked of a companion, and answered as one (principles/self.ts). With the
  // guide in front of it the model read out the manual ("I can work with your code, read your screen…").
  String.raw`\bhow (?:do i|to) use you\b`, String.raw`\byour (?:settings|app)\b`,
].join("|"), "i");

/** Is this step about X0 Bot: its app in front, or its name or parts in what was said (this step's words and the run's)? */
export function aboutX0(req: Pick<AgentStepRequest, "app" | "history">, said: string): boolean {
  if (X0_APP.test(req.app ?? "")) return true;
  const words = [said, ...(req.history ?? []).map((t) => t.said ?? "")].join(" ");
  return X0_WORDS.test(words);
}
