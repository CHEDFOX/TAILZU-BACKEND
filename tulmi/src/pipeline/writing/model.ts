/**
 * One call to the writing model, and the temperatures and token budgets each kind of writing gets.
 */

import type { ChatCompletion } from "openai/resources/chat/completions";
import { reasoningFor } from "../../agent/llm.js";
import {
  EFFORTS, allowedEffort, type Effort, maxTokensWithReasoning, isReasoningRequiredError, reasoningRequired, learnReasoningRequired,
} from "../../agent/reasoning.js";
import { failureOf, noteCall, noteIfFails } from "../../insights/calls.js";
import { addCostUsd, openRouterUsd } from "../../usage/cost.js";
import { openrouter } from "../openrouter.js";

/**
 * Reasoning effort for every LLM call.
 *
 * CLEANUP_MODEL defaults to a reasoning model, and those REASON before they
 * answer. Nothing here passed a reasoning parameter, so every refine ran at the
 * provider's default effort — spending tokens deliberating before emitting a
 * single word of output. That is the latency, and it buys nothing: rewriting a
 * sentence someone just said is not a problem that needs thinking through.
 *
 * "none" for that reason. Raise it (minimal / low / medium / high) from the env
 * if a harder task ever justifies the wait; the eval harness is the place to
 * settle whether it does.
 */
const REASONING_EFFORT = process.env.LLM_REASONING_EFFORT?.trim() || "none";

/**
 * The reasoning every completion is sent, for the model it goes to. LLM_REASONING_EFFORT "none" means as little as the model allows (reasoningFor,
 * agent/llm.ts): off where it can be turned off, and the model's lowest effort where it cannot. This used to send `{ effort: "none" }` to every model, which
 * a model that requires reasoning answers with a 400 before a word, so the writer path (assist, replies, edits) failed on exactly the models a ladder is
 * made of. "default" sends nothing and the provider decides.
 */
function reasoningOf(model: string): Record<string, unknown> | undefined {
  if (REASONING_EFFORT === "default") return undefined;
  if (REASONING_EFFORT === "none") return { ...reasoningFor(model) };
  return { effort: (EFFORTS as readonly string[]).includes(REASONING_EFFORT) ? allowedEffort(model, REASONING_EFFORT as Effort) : REASONING_EFFORT };
}

/** Models OpenRouter answered "not served any more" this run: skipped from then on. */
const GONE = new Set<string>();
/**
 * THE WRITER'S FALLBACKS, IN ORDER (WRITER_FALLBACK_MODELS, comma-separated): tried after the model asked for when it is gone or not
 * answering, never one already gone. From three providers, so one provider's outage or retirement never stops the writing. In order
 * of how faithfully and how fast each wrote a real dictation on Dec 22 (the same clip, through the whole pipeline): GPT-5.4 mini and
 * Claude Haiku 5.5 word for word in about 1.4 s, Gemini 3.8 Flash word for word in about 4 s. Gemini 3.1 and 3.5 Flash Lite were as
 * fast and dropped words ("Remind me to call Priya" came back "Call Priya"), so they are not in it.
 */
const fallbacks = (): string[] => String(process.env.WRITER_FALLBACK_MODELS ?? "openai/gpt-5.4-mini,anthropic/claude-haiku-5.5,google/gemini-3.8-flash")
  .split(",").map((m) => m.trim()).filter(Boolean);
/** OpenRouter saying a model is not there (retired, renamed, no provider): not a failure of the request itself. */
export function modelGone(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  const msg = String((err as Error)?.message ?? "");
  return status === 404 || /no longer available|no provider serves|not a valid model|no endpoints found|model .* (?:not found|does not exist)/i.test(msg);
}
/** The model asked for could not answer now (busy, down, too slow, cut off): the next one may. A refusal of the request itself
 *  (400, 401, 403) would be the same from every model, and is not passed on. */
export function modelDown(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (typeof status === "number") return status === 408 || status === 429 || status >= 500;
  return /timed? ?out|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket hang up|network|fetch failed|terminated/i.test(String((err as Error)?.message ?? ""));
}
/** The models to try for a request, in order: the one asked for (unless gone), then the fallbacks, none twice. */
export function ladderFor(model: string): string[] {
  const out: string[] = [];
  for (const m of [model, ...fallbacks()]) if (!GONE.has(m) && !out.includes(m)) out.push(m);
  return out.length ? out : [fallbacks()[fallbacks().length - 1] ?? model];
}

/**
 * Every completion here goes through this. Centralised because there are eleven call sites and a latency fix applied to ten of them is not a latency fix.
 *
 * It adds the reasoning for the model, and the room for it: a model that must think spends its thinking out of `max_tokens`, so a 512-token cap that fits a
 * paragraph of answer is gone before the first word (a "length" stop with no content, which every caller here would read as a failed refine). The cap is
 * raised by an allowance for the effort sent (reasoning.ts), and an answer that still comes back empty for length is asked for once more with a larger one.
 * A model not known to need reasoning that answers the 400 for "none" is asked again at once at its lowest effort, and remembered.
 *
 * `purpose` is what the call is for, on the token log and the call log: the keyboard's own writing unless the caller says (a meeting's bot does).
 */
export async function complete(body0: Record<string, unknown> & { model: string; max_tokens: number }, o: { purpose?: string } = {}): Promise<ChatCompletion> {
  const purpose = o.purpose ?? "keybot";
  let body = body0;
  const send = async (bigger: boolean): Promise<ChatCompletion> => {
    const reasoning = reasoningOf(body.model);
    const t0 = Date.now();
    const res = (await openrouter().chat.completions.create({
      ...body,
      ...(reasoning ? { reasoning } : {}),
      max_tokens: maxTokensWithReasoning(body.max_tokens, reasoning, { retry: bigger }),
      // OpenRouter's usage accounting: what it charged, in dollars, comes back with the answer, for the usage meter (usage/cost.ts).
      usage: { include: true },
    } as never)) as ChatCompletion;
    addCostUsd(openRouterUsd(res, { where: purpose, model: body.model, noted: true }));
    // The team's call log (insights/calls.ts): this model answered, with words or with none. No person and no word of the call.
    const wrote: unknown = res?.choices?.[0]?.message?.content;
    noteCall({
      door: "writer", purpose, model: body.model, outcome: typeof wrote === "string" && wrote.trim() ? "ok" : "empty", fallback: body.model !== body0.model,
      tokensIn: res?.usage?.prompt_tokens, tokensOut: res?.usage?.completion_tokens, usd: (res?.usage as { cost?: number } | undefined)?.cost, ms: Date.now() - t0,
    });
    return res;
  };
  // ONE MODEL OFF NEVER STOPS THE WRITING. The server's CLEANUP_MODEL was google/gemini-2.5-flash, which OpenRouter retired ("no
  // provider serves this model anymore", 404): every dictation was heard and then failed here, "Couldn't write that". Now the
  // model asked for is tried, and on a model gone or not answering the next of the fallbacks (ladderFor), each once.
  const ladder = ladderFor(body0.model);
  let res: ChatCompletion | null = null, last: unknown = null;
  for (const model of ladder) {
    body = { ...body0, model };
    try {
      try {
        res = await send(false);
      } catch (err) {
        if (!isReasoningRequiredError(err) || reasoningRequired(body.model)) throw err;
        learnReasoningRequired(body.model);
        res = await send(false);
      }
      if (model !== body0.model) console.info(`[writing] ${body0.model} could not write; ${model} did`);
      break;
    } catch (err) {
      last = err;
      const gone = modelGone(err);
      noteCall({ door: "writer", purpose, model, ...failureOf(err), ...(gone ? { outcome: "gone" as const } : {}), fallback: model !== body0.model });
      if (gone) GONE.add(model);
      if (!gone && !modelDown(err)) throw err;
      console.error(`[writing] ${model} ${gone ? "is not served any more" : "did not answer"}: ${String((err as Error)?.message ?? "").slice(0, 160)}`);
    }
  }
  if (!res) throw last;
  const choice = res.choices?.[0];
  // Asked once more with more room. An answer notes itself (send); a failure here is nobody's to catch, so it is noted as it passes.
  if (choice?.finish_reason === "length" && !choice.message?.content?.trim()) {
    res = await noteIfFails(send(true), { door: "writer", purpose, model: body.model, fallback: body.model !== body0.model });
  }
  return res;
}

/**
 * Temperature for the writing pass. Faithfulness is the whole job here, and
 * sampling is the opposite of faithful.
 *
 * WHY THIS MOVED FROM 0.2 TO 0. Run the same 79 cases three times against an
 * unchanged server and the answers differ: "mujhe kal subah jaldi uthna hai"
 * came back in Devanagari once in three, with the script stated as a measured
 * fact and transliteration forbidden in the prompt. That is not the prompt
 * losing an argument, it is the sampler picking a less likely token, and no
 * amount of instruction fixes a coin.
 *
 * It is also what made every comparison hard to read: several cases have now
 * printed REGRESSED on a run where nothing changed. A rewrite of a sentence
 * someone just said has one good answer, not a distribution over several.
 *
 * Env-settable so this is a decision that can be measured rather than argued
 * about — CLEANUP_TEMPERATURE=0.2 restores the old behaviour, and the quality
 * harness is the place to settle whether variety was ever worth anything.
 */
export const TEMPERATURE = Number(process.env.CLEANUP_TEMPERATURE ?? 0);
// Drafting a reply from someone else's message is a genuinely open task —
// there are many good replies — so it keeps its latitude.
export const REPLY_TEMPERATURE = Number(process.env.REPLY_TEMPERATURE ?? 0.4);

// Output ceilings. Set explicitly so OpenRouter's per-request credit
// reservation matches what we actually produce (~200 tokens for cleanup,
// ~500 for a reply). Without this, OpenRouter reserves the model's full
// context ceiling (64k+ tokens) upfront and rejects small-balance accounts
// even though the real cost is a fraction of a cent.
//
// Real outputs are almost always shorter than the input — cleanup collapses
// filler, reply drafts hit medium length. These caps leave generous headroom.
export const MAX_TOKENS_CLEANUP = 1024;   // ≈ 750 words of cleaned text
export const MAX_TOKENS_REPLY = 2048;     // ≈ 1500 words — email-length drafts
export const MAX_TOKENS_STYLE = 512;      // small JSON blob
// A screen answer is a sentence or a few by default (the prompt says so), but
// "explain this in detail" has to have room to obey — so this sits well above
// the spoken cap without reaching the email-length ceiling a reply gets.
export const MAX_TOKENS_ANSWER = 512;     // ≈ a paragraph, with headroom for "expand"
