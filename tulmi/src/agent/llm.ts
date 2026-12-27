/**
 * ONE STREAMED PLANNER CALL, WITH A LADDER UNDER IT.
 *
 * The models are AGENT_MODEL, then each of AGENT_FALLBACK_MODELS, then
 * CLEANUP_MODEL. The next is tried only when a call fails before it has
 * written anything: an HTTP error, a refused parameter, AGENT_TIMEOUT_MS
 * passing in silence (to the first character and then from chunk to chunk, so
 * a steady long answer is not cut in the middle), or an answer that ends with nothing in it. Once a model has written a line, that line may already
 * be on the user's screen, and a second model starting over would contradict
 * it; so this call never starts over: it ends with a chunk that says it was
 * cut (PlanChunk.cut), and the reader, who knows what was said, asks for the
 * rest of it (run.ts follow).
 *
 * Each call is bounded by this module, not the SDK: the client's own timeout
 * stops at the response headers, and a stream that then stalls would hold the
 * guide open forever. No retries either (maxRetries: 0). The ladder is the
 * retry, and it moves on to a different model rather than waiting on the same
 * one twice.
 *
 * Reasoning is as low as each model allows, in OpenRouter's own form,
 * whatever LLM_REASONING_EFFORT says for the writer: a step is one line of
 * protocol, and a model that thinks first spends seconds the user watches go
 * by. Off where it can be turned off; the lowest effort it allows for the
 * models whose thinking cannot be, which refuse "none" with a 400 before
 * writing a word, so every picture question on one of them used to fail and
 * fall back (reasoningFor, reasoning.ts). A model that is not known to be one
 * and answers that exact 400 is asked again at once with its lowest effort,
 * and remembered, so it costs one failed call in the life of the process and
 * not one per step. That thinking comes out of max_tokens too, so a model that
 * must think is given an allowance on top of the answer's own limit
 * (maxTokensWithReasoning), and one whose answer still came back empty because
 * it ran out of room is asked once more at once with a larger allowance. For
 * anthropic/* the system prompt is marked for caching,
 * because there it is opt-in; the other providers cache a repeated prefix on
 * their own.
 *
 * The clip path (a few seconds of the window, PictureCall.video) climbs a
 * ladder of models that watch: AGENT_VIDEO_MODEL, then each of
 * AGENT_VIDEO_FALLBACK_MODELS, by the same rule, with AGENT_VIDEO_TIMEOUT_MS
 * to the first character and between chunks, and the picture's budget and
 * provider preference otherwise. No CLEANUP_MODEL under it: a model that
 * cannot take video would answer about nothing it was shown.
 *
 * The picture path climbs its own ladder: AGENT_VISION_MODEL, then each of
 * AGENT_VISION_FALLBACK_MODELS, then CLEANUP_MODEL, by the same rule, each
 * model once however often the config names it. Asked for the long answer
 * ("step by step", "in detail") it starts at AGENT_VISION_DEEP_MODEL, with
 * more room to write. Its timeout too runs to the first character and then
 * from chunk to chunk, not over the whole call, because a worked answer that
 * is still arriving is not a stall; a ceiling over the whole call still ends
 * one that never stops. Its requests ask OpenRouter for the provider of each
 * model that answers soonest (AGENT_VISION_PROVIDER_SORT): measured, that
 * took the primary's worst first sentence from 4.6 s to 2.4 s.
 *
 * Each model on a ladder may be told something different, and it is told it
 * after the system prompt, never in it: the picture path teaches Gemini models
 * to write places in the picture in their own order (prompt.ts placesNote), so
 * the user message is built per model, as the ladder reaches it, and the
 * system prompt is one stable block for all of them.
 *
 * What a call cost is read off its answer, never asked for: OpenRouter puts
 * its usage, with the charge in dollars, in the last chunk of every streamed
 * call. The request is the same bytes either way, so the prompt cache and the
 * request's tests are untouched by it.
 */
import { getConfig } from "../config.js";
import { modelBreakerKeys, sharedBreakers, type Breakers } from "../guard/breaker.js";
import { openrouter } from "../pipeline/openrouter.js";
import { failedAs, noteCall } from "../insights/calls.js";
import { addCostUsd, openRouterUsd } from "../usage/cost.js";
import { allowedEffort, EFFORTS, isReasoningRequiredError, learnReasoningRequired, lowestEffort, maxTokensWithReasoning, reasoningRequired, type Effort } from "./reasoning.js";

/**
 * Room for an answer to end by itself, in any language: a script like Devanagari takes several times the tokens English does for the
 * same words, and one that runs out of room stops in the middle of a sentence. Spent only when the answer needs it; how long an
 * answer should be is the prompt's to say.
 */
export const AGENT_MAX_TOKENS = 2_000;
const VISION_MAX_TOKENS = 1_200;
/** A worked answer, a step a line, in maths that tokenizes densely. */
const VISION_DEEP_MAX_TOKENS = 2_400;
/** One vision call, however steadily it writes: well inside what the device gives a whole run (desktop.agent.deadlineMs). */
const VISION_CALL_MAX_MS = 75_000;
/** One text call, however steadily it writes, past the time it had to its first character. Long enough for the longest answer
 *  there is room for; one still dripping after this is a model that does not stop. */
const TEXT_CALL_MORE_MS = 60_000;

export interface PlanChunk {
  model: string;
  delta: string;
  /**
   * The last chunk of an answer that was cut off: the model had begun to write, and then its connection dropped, it went silent, or
   * it ran out of room. Its last line may be half a line. The reader may ask for the rest (run.ts follow).
   */
  cut?: true;
}

/** The system prompt for a call: a role's stable block (principles/roles.ts),
 *  the same bytes for every model. */
export type SystemPrompt = string;

/** One part of a user message that carries a picture. */
export type UserPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  // OpenRouter's part for a video, a data: URL of the WebM or MP4 (the clip path).
  | { type: "video_url"; video_url: { url: string } }
  // OpenRouter's part for a sound, base64 with its format (the dubbing director listening to a line: cinema/dub/ask.ts).
  | { type: "input_audio"; input_audio: { data: string; format: "mp3" | "wav" } };

/** A user message: text, or parts when it carries a picture. */
export type UserContent = string | UserPart[];

/** What a call sends after the system prompt: one message for every model, or
 *  built per model as the ladder reaches it (the picture path tells each model
 *  how places in a picture are written, in the order it is trained on). */
export type UserPrompt = UserContent | ((model: string) => UserContent);

/** The picture path's call: which ladder, and how much it may write. */
export interface PictureCall {
  deep: boolean;
  /** A judgement they will act on (askDecide/depth.ts "judge"), or anything else worth thinking over: the model that weighs best goes first. */
  weigh?: boolean;
  /** What it sees is a clip, not a picture: the clip ladder, and its timeout. */
  video?: boolean;
}

/** What one model call did, for the log. Never any of the prompt. */
export interface CallRecord {
  model: string;
  outcome: "ok" | "stopped" | "failed" | "timeout" | "empty";
  ms: number;
  /** Time to the first written character. */
  firstMs?: number;
  promptTokens?: number;
  cachedTokens?: number;
  completionTokens?: number;
  /** The part of completionTokens spent thinking, when the model reports it. */
  reasoningTokens?: number;
  /** Prompt tokens written to the provider's cache on this call, when it says. */
  cacheWriteTokens?: number;
  /** What OpenRouter charged for the call, in US dollars (its usage.cost). */
  costUsd?: number;
  /** Who served it, as OpenRouter names them: the provider, and the model as
   *  that provider calls it. Which one answered is what a slow call is
   *  usually down to. */
  provider?: string;
  served?: string;
  status?: number;
  /** It was asked to think first, at this effort. */
  think?: Effort;
  /** A picture path call: one picture went with it. */
  picture?: true;
  /** A clip path call: one clip went with it (picture is set too). */
  video?: true;
  /** On the deep ladder. */
  deep?: true;
}

export interface PlanOptions {
  signal?: AbortSignal;
  models?: string[];
  timeoutMs?: number;
  log?: (call: CallRecord) => void;
  /** The picture path: the vision ladder, its timeout and its budget. */
  picture?: PictureCall;
  /** The picture path's provider preference, in place of
   *  AGENT_VISION_PROVIDER_SORT ("" for none). The timing script measures
   *  with and without it. */
  providerSort?: string;
  /** The circuit breakers (guard/breaker.ts): the process's shared ones when left out, none at all when null. */
  breakers?: Breakers | null;
  /** This call thinks first, at this effort (run.ts thinkFor): it may then take AGENT_THINK_TIMEOUT_MS to write. */
  think?: Effort;
  /** The answer's own limit, for an answer longer than a step's (a lesson on the board: lesson.ts). */
  maxTokens?: number;
}

/** Thrown when every model in the ladder failed before writing anything. */
export class PlannerUnavailable extends Error {
  constructor(readonly causeError: unknown) {
    super("every agent model failed", causeError !== undefined ? { cause: causeError } : undefined);
  }
}

const ladder = (models: string[]) => {
  const all = models.map((m) => m.trim()).filter(Boolean);
  return all.filter((m, i) => all.indexOf(m) === i);
};

export function modelLadder(): string[] {
  const cfg = getConfig();
  return ladder([cfg.AGENT_MODEL, ...cfg.AGENT_FALLBACK_MODELS.split(","), cfg.CLEANUP_MODEL]);
}

/** The picture path's models, the deep one first when they asked for depth. */
export function visionLadder(deep = false, weigh = false): string[] {
  const cfg = getConfig();
  return ladder([
    ...(weigh ? [cfg.AGENT_VISION_WEIGH_MODEL] : []),
    ...(deep ? [cfg.AGENT_VISION_DEEP_MODEL] : []),
    cfg.AGENT_VISION_MODEL,
    ...cfg.AGENT_VISION_FALLBACK_MODELS.split(","),
    cfg.CLEANUP_MODEL,
  ]);
}

/** The clip path's models: each one must take video (OpenRouter lists
 *  "video" among its input modalities). */
export function videoLadder(): string[] {
  const cfg = getConfig();
  return ladder([cfg.AGENT_VIDEO_MODEL, ...cfg.AGENT_VIDEO_FALLBACK_MODELS.split(",")]);
}

const isAnthropic = (model: string) => model.startsWith("anthropic/");
export const isGemini = (model: string) => model.startsWith("google/gemini-");

/** Gemini 3 and later: a major version of 3 or more, whatever follows it. */
const geminiMajor = (model: string) => Number(/^google\/gemini-(\d+)/.exec(model)?.[1] ?? NaN);
const isGemini3Up = (model: string) => geminiMajor(model) >= 3;

/**
 * The reasoning setting for one model: as little thinking as it allows.
 *
 * "none" is cleanup.common()'s way of saying off, and for Anthropic it comes
 * with OpenRouter's explicit off switch too, since its models think by
 * default. A model whose reasoning is mandatory (reasoning.ts: the catalog
 * says so, or the short list of those found refusing, or Gemini 3 and later and
 * 2.5 Pro, or it answered the 400 once) is NEVER sent "none" or `enabled:
 * false`: OpenRouter refuses both before a word is written, and the step paid
 * for that call before its fallback. It is sent its lowest allowed effort.
 */
export function reasoningFor(model: string, think?: Effort): { effort: "none" | Effort; enabled?: false } {
  // A step that is to think (run.ts thinkFor) asks for that effort, made one the model takes, and never below its lowest.
  if (think) {
    const lo = reasoningRequired(model) ? lowestEffort(model) : think;
    return { effort: allowedEffort(model, EFFORTS.indexOf(think) < EFFORTS.indexOf(lo) ? lo : think) };
  }
  if (reasoningRequired(model)) return { effort: lowestEffort(model) };
  if (isAnthropic(model)) return { effort: "none", enabled: false };
  return { effort: "none" };
}

/**
 * The temperature for one model, or undefined to send none and keep its own.
 *
 * None for anthropic/*: its newest models refuse a sampling setting other
 * than the default with a 400, which on this ladder would make every step pay
 * for a failed call before the fallback. None for Gemini 3 and later either:
 * Google's guidance is to keep their default, since a low one can make them
 * loop. Every other model answers the same question the same way at 0.
 */
export function temperatureFor(model: string): number | undefined {
  return isAnthropic(model) || isGemini3Up(model) ? undefined : 0;
}

/**
 * The provider preference a request may carry: one of OpenRouter's three
 * sorts, or "" for none. Anything else ("none", a typo) is sent as no
 * preference rather than passed on: a provider field OpenRouter cannot read
 * is refused with a 400, and on the picture path that would fail every rung
 * of the ladder before a word was written, on every picture question.
 */
export function providerSortOf(value: string | undefined): "" | "latency" | "throughput" | "price" {
  const v = value?.trim().toLowerCase();
  return v === "latency" || v === "throughput" || v === "price" ? v : "";
}

/**
 * The request body for one model. Exported so the tests can hold it to the
 * contract: the same system bytes for every request, cache marking where it
 * is opt-in, as little reasoning as the model allows, and (picture path) the
 * provider preference when there is one.
 */
export function plannerRequest(
  model: string,
  system: string,
  user: UserContent,
  maxTokens = AGENT_MAX_TOKENS,
  opts: { providerSort?: string; bigger?: boolean; think?: Effort } = {},
): Record<string, unknown> {
  const anthropic = isAnthropic(model);
  // An Anthropic model that thinks takes only its default temperature, as every Anthropic call already does.
  const temperature = opts.think ? undefined : temperatureFor(model);
  const sort = providerSortOf(opts.providerSort);
  const reasoning = reasoningFor(model, opts.think);
  return {
    model,
    // OpenRouter's provider routing: among the providers serving this model,
    // the one that sorts first ("latency": soonest to its first token). And
    // only providers that neither keep nor train on what they are sent: a
    // step can carry what a connected app returned, and Google's user data
    // policy forbids it being used to train models.
    provider: { data_collection: "deny", ...(sort ? { sort } : {}) },
    stream: true,
    stream_options: { include_usage: true },
    // The thinking of a model that must think comes out of this limit too: it is given room on top of the answer's. `bigger`: the last try wrote nothing for want of it.
    max_tokens: maxTokensWithReasoning(maxTokens, reasoning, { retry: opts.bigger === true }),
    reasoning,
    ...(temperature === undefined ? {} : { temperature }),
    messages: [
      {
        role: "system",
        content: anthropic ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] : system,
      },
      { role: "user", content: user },
    ],
  };
}

interface StreamChunk {
  choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
    completion_tokens_details?: { reasoning_tokens?: number };
    /** OpenRouter's charge for the call, in US dollars. */
    cost?: number;
  };
  /** OpenRouter's: who served the call, and its name for the model there. */
  provider?: string;
  model?: string;
}

/**
 * The planner's text as it is written, chunk by chunk, each tagged with the
 * model writing it, so the reader knows how that model was told to write.
 * Stopping the iteration early (the step has its action) aborts the upstream
 * call, so the tokens after it are never paid for.
 *
 * `system` is one prompt for every model; `user` is one message for every
 * model, or a function that gives each model its own, so a ladder that moves
 * from Gemini to another model moves to that model's message too.
 */
export async function* planStream(system: SystemPrompt, user: UserPrompt, opts: PlanOptions = {}): AsyncGenerator<PlanChunk> {
  const cfg = getConfig();
  const picture = opts.picture;
  const models = ladder(opts.models ?? (picture?.video ? videoLadder() : picture ? visionLadder(picture.deep, picture.weigh) : modelLadder()));
  const baseTimeoutMs = opts.timeoutMs ?? (picture?.video ? cfg.AGENT_VIDEO_TIMEOUT_MS : picture ? cfg.AGENT_VISION_TIMEOUT_MS : cfg.AGENT_TIMEOUT_MS);
  // Thinking comes before the first written word, so a call that thinks is given the time for it.
  const think = opts.think;
  const timeoutMs = think ? Math.max(baseTimeoutMs, cfg.AGENT_THINK_TIMEOUT_MS) : baseTimeoutMs;
  const maxTokens = opts.maxTokens ?? (!picture ? AGENT_MAX_TOKENS : picture.deep || picture.weigh ? VISION_DEEP_MAX_TOKENS : VISION_MAX_TOKENS);
  // Only the picture path asks for a provider: the text path's calls are
  // short and its models were never measured slow to start.
  const providerSort = picture ? opts.providerSort ?? cfg.AGENT_VISION_PROVIDER_SORT : "";
  const userFor = typeof user === "function" ? user : () => user;
  let lastError: unknown = new Error("no agent model configured");
  // A model answered, with nothing. When the ladder runs out after that, the
  // step had nothing to say, which is not the same as no model being there.
  let answeredEmpty = false;
  // Models whose last answer ended in "length" with nothing written: each is asked once more, at once, with a larger allowance.
  const grown = new Set<string>();
  const queue = [...models];
  const breakers = opts.breakers === null ? null : opts.breakers ?? sharedBreakers();

  for (let at = 0; at < queue.length; at += 1) {
    const model = queue[at]!;
    const bigger = grown.has(model);
    if (opts.signal?.aborted) return;
    /**
     * A MODEL WHOSE BREAKER IS OPEN IS NOT ASKED AT ALL. This ladder counts under the same keys as the brain's gateway
     * (`guard/breaker.ts modelBreakerKeys`), so the two doors to a model learn from each other: a model the bots have just
     * found dead costs a step here nothing, instead of the whole of AGENT_TIMEOUT_MS before the ladder moves on. No
     * CallRecord is written for it, because no call was made — the skip is one line of the log, as it is in the gateway.
     */
    const gate = breakers ? breakers.admit(modelBreakerKeys(model)) : null;
    if (gate && !gate.ok) {
      lastError = new Error(`${model} is cooling off after failures (${gate.by})`);
      console.warn(`[ask] not asking ${model}: its breaker is open (${gate.by}, ${gate.retryInMs}ms to its next probe)`);
      noteCall({ door: "ask", purpose: "ask", model, outcome: "skipped", fallback: model !== models[0] });
      continue;
    }
    const ticket = gate?.ok ? gate.ticket : null;
    const ctrl = new AbortController();
    const cancel = () => ctrl.abort();
    opts.signal?.addEventListener("abort", cancel, { once: true });
    let timedOut = false;
    const expire = () => { timedOut = true; ctrl.abort(); };
    let timer = setTimeout(expire, timeoutMs);
    // An answer's clock starts again with every chunk it writes; this is the
    // bound on the whole of it.
    let overlong = false;
    const ceiling = setTimeout(() => { overlong = true; expire(); }, picture ? Math.max(timeoutMs, VISION_CALL_MAX_MS) : timeoutMs + TEXT_CALL_MORE_MS);
    const t0 = Date.now();
    const call: CallRecord = { model, outcome: "stopped", ms: 0 };
    if (picture) call.picture = true;
    if (picture?.deep) call.deep = true;
    if (picture?.video) call.video = true;
    if (think) call.think = think;
    let wrote = false;
    let ranOut = false;
    let really: "gone" | "none" | undefined;
    try {
      const open = () => openrouter().chat.completions.create(
        plannerRequest(model, system, userFor(model), maxTokens, { providerSort, bigger, ...(think ? { think } : {}) }) as never,
        { signal: ctrl.signal, maxRetries: 0, timeout: timeoutMs },
      );
      let opened: unknown;
      try {
        opened = await open();
      } catch (err) {
        // "Reasoning is mandatory" from a model that was not known to need it: remembered, and asked once more at once at its lowest effort (the request reads
        // what was learned), instead of the ladder moving on. A model that was already sent a level and still gets it is not retried.
        if (!isReasoningRequiredError(err) || reasoningRequired(model)) throw err;
        learnReasoningRequired(model);
        opened = await open();
      }
      const stream = opened as AsyncIterable<StreamChunk>;
      for await (const chunk of stream) {
        if (typeof chunk.provider === "string" && chunk.provider) call.provider ??= chunk.provider;
        if (typeof chunk.model === "string" && chunk.model && chunk.model !== model) call.served ??= chunk.model;
        if (chunk.usage) {
          call.promptTokens = chunk.usage.prompt_tokens;
          call.completionTokens = chunk.usage.completion_tokens;
          call.cachedTokens = chunk.usage.prompt_tokens_details?.cached_tokens;
          const reasoning = chunk.usage.completion_tokens_details?.reasoning_tokens;
          if (typeof reasoning === "number") call.reasoningTokens = reasoning;
          const writes = chunk.usage.prompt_tokens_details?.cache_write_tokens;
          if (typeof writes === "number") call.cacheWriteTokens = writes;
          // A charge that is not a plain amount is no charge at all, not a guess.
          const cost = chunk.usage.cost;
          if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) call.costUsd = cost;
        }
        if (chunk.choices?.[0]?.finish_reason === "length") ranOut = true;
        const delta = chunk.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta) {
          if (!wrote) call.firstMs = Date.now() - t0;
          wrote = true;
          // The reader may take its time over a line (WRITE asks the writer): that is not the model's silence.
          clearTimeout(timer);
          yield { model, delta };
          timer = setTimeout(expire, timeoutMs);
        }
      }
      if (wrote) {
        call.outcome = "ok";
        if (ranOut) yield { model, delta: "", cut: true };
        return;
      }
      // An answer that ended cleanly with nothing in it (a content filter's
      // stop, or every token spent somewhere else) is a failure before any
      // output: the next model may well answer what this one would not.
      call.outcome = "empty";
      if (opts.signal?.aborted) return;
      answeredEmpty = true;
      lastError = new Error(`${model} wrote nothing`);
      // It ran out of room before a word (the thinking took the limit): the same model once more, with more room, before the ladder moves on.
      if (ranOut && !grown.has(model)) {
        grown.add(model);
        queue.splice(at + 1, 0, model);
      }
    } catch (err) {
      call.outcome = timedOut ? "timeout" : "failed";
      const status = (err as { status?: unknown })?.status;
      if (typeof status === "number") call.status = status;
      really = failedAs(err);
      if (opts.signal?.aborted) return;
      // Written to: never started over here. The reader is told it was cut off, unless it was cut for never stopping.
      if (wrote) {
        if (!overlong) yield { model, delta: "", cut: true };
        return;
      }
      lastError = err;
    } finally {
      clearTimeout(timer);
      clearTimeout(ceiling);
      opts.signal?.removeEventListener("abort", cancel);
      ctrl.abort();
      call.ms = Date.now() - t0;
      // How it went, for the breakers. An ANSWER is a success; an empty answer, a timeout and a failure are the model's,
      // as they are in the gateway. A caller that stopped says nothing about the model, so its probe is simply given back.
      if (ticket && breakers) {
        if (call.outcome === "ok") breakers.success(ticket);
        else if (call.outcome === "stopped" || opts.signal?.aborted) breakers.release(ticket);
        else breakers.failure(ticket);
      }
      // What it cost, on the request's tally for the usage meter (usage/cost.ts): OpenRouter's charge, else its tokens, estimated.
      // openRouterUsd also puts the tokens on the person's token log (usage/tokens.ts), so it is always asked; given OpenRouter's own charge
      // it answers with that, and estimates only without one.
      addCostUsd(openRouterUsd({ usage: { cost: call.costUsd, prompt_tokens: call.promptTokens, completion_tokens: call.completionTokens } }, { where: "ask", model, noted: true }));
      // The team's call log (insights/calls.ts): how this try ended, counted. No person and no word of the call. A try the device
      // cancelled is the person stopping it, not the model failing (the breakers are told the same, above).
      noteCall({
        door: "ask", purpose: "ask", model, outcome: call.outcome !== "failed" ? call.outcome : opts.signal?.aborted ? "stopped" : really ?? "failed",
        status: call.status, fallback: model !== models[0], tokensIn: call.promptTokens, tokensOut: call.completionTokens, usd: call.costUsd, ms: call.ms,
      });
      opts.log?.(call);
    }
  }
  if (answeredEmpty) return;
  throw new PlannerUnavailable(lastError);
}
