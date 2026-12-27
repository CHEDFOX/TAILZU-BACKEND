/**
 * WHAT THE FRONT DOOR LEFT TO TAP under its words, for Talk (docs/talk-door.md 6f): drawn where a bot's answer puts its links
 * and drawings (`answer.opens`, `answer.show`). Used by POST /v1/ask (routes/ask/front.ts) and by Talk picking up an ask once
 * GitHub is connected (botsBots/talkResume.ts).
 */
import { CONNECT_GITHUB_URL, type Decision, type FrontResult } from "./types.js";
import { shortName } from "./decide.js";
import { checkShown } from "../show/check.js";
import type { Shown } from "../show/types.js";

/** What is drawn under the words. */
export type FrontTaps = { opens?: Array<{ label: string; url: string }>; show?: Shown };

/** The words under an answer about their code, when GitHub is not connected. */
export const CONNECT_GITHUB_LINE = "Connect GitHub and I'll pick this up and make the change in your code myself.";

/**
 * WHAT THE FRONT DOOR LEFT TO TAP, for Talk (`talk`: the caller draws `answer` under the words, as a bot's answer is drawn):
 *   - GitHub not connected, and the ask was about their code: the answer, a line saying what connecting does, and the button
 *     to connect it (Xode's first step, which makes GitHub's link fresh: front/types.ts CONNECT_GITHUB_URL).
 *   - "Which project?": the question as the words, and the projects as a choice to tap. The tap is the project's name; the front
 *     door remembers the ask it was about and runs it, whole, there (front/index.ts).
 *   - Any other question back: the question as the words, and its options to tap.
 * Any other caller gets the words only (and the question in `clarify`, as before).
 */
export function tapsOf(decision: Decision, result: FrontResult, talk: boolean): { result: FrontResult; answer?: FrontTaps } {
  if (decision.connect === "github") {
    const text = result.text?.trim() ? `${result.text.trim()}\n\n${CONNECT_GITHUB_LINE}` : CONNECT_GITHUB_LINE;
    return { result: { ...result, text }, ...(talk ? { answer: { opens: [{ label: "Connect GitHub", url: CONNECT_GITHUB_URL }] } } : {}) };
  }
  if (talk && decision.pickFrom?.length && result.clarify) {
    const show = checkShown({ blocks: [{ type: "choice", options: decision.pickFrom.map((p) => ({ label: shortName(p.name) })), multi: false, send: "Go" }] }, { seen: { has: () => true } });
    return { result: { ...result, text: result.text?.trim() ? result.text : result.clarify.question }, ...(show ? { answer: { show } } : {}) };
  }
  // Any other question back ("What should it do?"): its words, and what it offers to tap. With only `clarify` set, Talk drew the byline and nothing.
  if (talk && result.clarify && !result.text?.trim()) {
    const options = result.clarify.options.map((label) => label.trim()).filter(Boolean);
    const show = options.length > 1 ? checkShown({ blocks: [{ type: "choice", options: options.map((label) => ({ label })), multi: false, send: "Go" }] }, { seen: { has: () => true } }) : null;
    return { result: { ...result, text: result.clarify.question }, ...(show ? { answer: { show } } : {}) };
  }
  return { result };
}
