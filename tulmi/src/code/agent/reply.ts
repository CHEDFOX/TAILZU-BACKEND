/**
 * WHAT A REPLY TO A PAUSED JOB CHOOSES. A job that stopped with a question offered options ("Try again", "Stop"), and people answer in words: "No problem, go
 * ahead" is a yes with a "no" in it, and "don't skip it" is not a skip. So:
 *
 *   a tap       the option as it was offered, or its letter or number alone: taken as it is, no model
 *   words       one short call on the cheap tier says which option they choose, in any language, or that they choose none
 *   "unclear"   none of them, plainly: whoever asked asks again (askAgain) and does nothing. A push is never made, and a job never ended, on a guess
 *   "unread"    no model could say (down, late, no money left): the caller has its own words for that
 *
 * A yes that needs an approval is not read here: that is a button with an id behind it (orchestrator.ts approve, code/policy.ts).
 */
import { z } from "zod";
import { askJson, cut, fence, forModel, type ModelCtx } from "../work/model.js";
import { LostClaim, Park } from "./run.js";
import type { Waiting } from "./types.js";

export const ReplyOut = z.object({ choice: z.number().int().min(0).max(26) });

const bare = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").replace(/[\s.!]+$/, "").trim();

/** The option tapped: its own words (with its letter or without), or its letter or number alone. */
export function tappedOption(options: readonly string[], answer: string): number | null {
  const a = bare(answer);
  const same = options.findIndex((o) => bare(o) === a || bare(o.replace(/^[A-Z]: /, "")) === a);
  if (same >= 0) return same;
  const one = /^\(?([a-z]|\d{1,2})\)?[\s.:)-]*$/.exec(a)?.[1];
  if (!one) return null;
  const n = /\d/.test(one) ? Number(one) - 1 : one.charCodeAt(0) - 97;
  return n >= 0 && n < options.length ? n : null;
}

/** Which option (from 0) a reply chooses. */
export async function readReply(model: ModelCtx, q: { question: string; options: readonly string[] }, answer: string): Promise<number | "unclear" | "unread"> {
  const tap = tappedOption(q.options, answer);
  if (tap !== null) return tap;
  const r = await askJson(model, {
    tier: "cheap", purpose: "agent.reply", role: "code_reply", schema: ReplyOut, maxTokens: 60, timeoutMs: 8_000,
    user: [
      `<question>\n${fence(cut(forModel(q.question), 1500))}\n</question>`,
      `<options>\n${q.options.map((o, i) => `${i + 1}. ${cut(o, 300)}`).join("\n")}\n</options>`,
      `<reply>\n${fence(cut(forModel(answer), 1500))}\n</reply>`,
    ].join("\n"),
  });
  if (!r.ok) {
    if (r.reason === "aborted") throw new LostClaim();
    return "unread";
  }
  return r.value.choice >= 1 && r.value.choice <= q.options.length ? r.value.choice - 1 : "unclear";
}

const UNSURE = "I wasn't sure which you meant, so I have done nothing yet. ";

/** The same question once more, for a reply that chose nothing. */
export function askAgain(w: Extract<Waiting, { kind: "question" }>, at: number): { waiting: Waiting; park: Park } {
  const question = w.question.startsWith(UNSURE) ? w.question : UNSURE + w.question;
  return { waiting: { ...w, question, answer: undefined, at }, park: new Park("answer", cut(question, 200)) };
}
