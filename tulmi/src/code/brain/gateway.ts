/**
 * THE ONE DOOR TO A MODEL: callModel().
 *
 * Everything Xode's brain asks of a model goes through this function
 * and nowhere else, so that the rules about money, privacy and failure are
 * written once:
 *
 * WHICH MODEL. By TIER (tiers.ts) or by a named model. A tier is a ladder: the
 * models are tried in order, and the next is tried only when a call fails before
 * it has answered (an HTTP error, a refused parameter, the tier's timeout, an
 * answer with nothing in it, JSON that could not be made valid). The review
 * tier takes the writer's model too and never picks a model of the writer's own
 * family. Unlike the planner's ladder (agent/llm.ts), nothing here is shown to
 * anyone while it is written, so ANY failure may move on: there is no half a
 * line on a screen to contradict. The answer is read whole, unless the caller
 * asks for its words as they are written (`onText`): then the call streams, each
 * piece goes to onText the moment it comes, and if that model fails after words
 * were shown, `onReset` says they are void before the next model is asked. A
 * streamed call stopped by its caller is charged for what it used: the prompt and
 * the words that came (an estimate, as nothing reports the charge of a cut call).
 *
 * ONE TRANSIENT RETRY. A 429 or a 5xx is tried once more on the same model, after
 * a short random wait (jittered, so a burst of jobs does not come back in step).
 * Only then does the ladder climb. A timeout is not retried: the wait was already
 * the tier's whole allowance.
 *
 * CIRCUIT BREAKERS (guard/breaker.ts). Every request to a model is counted, per model slug and per
 * provider (the slug's vendor), as it worked or failed (an HTTP error, a timeout, an empty answer).
 * A key that fails half of 8 or more calls in 60 seconds is OPEN: the ladder SKIPS the models behind
 * it, without a call, and climbs; the skip is in the trail and one line of the log. After a cooldown
 * one call, the probe, is let through: if it works the breaker closes, if not it opens again. When
 * every model of a ladder is skipped the call fails at once with ModelUnavailable, which is what a
 * breaker is for. `deps.breakers` is the shared set unless a test gives its own, or null for none.
 *
 * JSON. With `json` the answer is parsed (a code fence or a line of preamble
 * is tolerated) and, given a zod schema, checked against it. A bad answer gets
 * ONE repair: the same model is shown what it wrote and what was wrong with it
 * and asked again. If that fails too the ladder moves on.
 *
 * MONEY. Before every call, even a retry or a repair, the worst case is
 * estimated (money.ts) and the call is REFUSED with BudgetExceeded if the job's
 * spend plus that estimate would pass its budget_paise, or if this call's own
 * maxPaise would be passed. A caller that catches BudgetExceeded can ask for
 * less, or stop. After a call, what it cost is read off OpenRouter's answer
 * (usage.cost, in dollars), else estimated from the tokens it reports and the
 * tier's prices, converted to paise at CODE_USD_INR, and added to the job's
 * spent_paise. A call that was billed and then thrown away (an empty answer, a
 * JSON answer that did not hold up) is still added: it cost what it cost.
 * The rounding up to whole paise is done ONCE over a job's calls, not once per
 * call (spend.ts SpendMeter): per call it made a job of cheap calls read about
 * twice what the proxy charged, and the budget with it. The calls of one request
 * that is not a job (a front-door message, a research, an artifact edit, a bot's
 * run) are one scope too, opened with inRequestSpend.
 *
 * PRIVACY. Requests ask OpenRouter for providers that neither keep nor train on
 * what they are sent (data_collection: "deny"), and carry the person as a
 * HASH, never their id. NOTHING THAT WAS SENT OR RECEIVED IS EVER LOGGED OR
 * KEPT: a log line has the model, the purpose, the tokens, the milliseconds and
 * the paise, and an error is logged by its status and kind, never its message.
 *
 * THE LEDGER. When the run ledger is on (AGENT_RUN_LEDGER) every call, failed
 * ones too, is written to agent_calls as a CallRecord under the run id
 * `code:<jobId>`, the same rows the Ask runs write. The column for the surface
 * only allows phone and desktop, so these say desktop; the run id is what tells
 * them apart.
 *
 * Every dependency is injectable (the client, the job store, the ledger, the
 * clock, the wait, the dice), so the tests run it all against a fake OpenRouter.
 */
import { createHash } from "node:crypto";
import type { z } from "zod";
import { temperatureFor, type CallRecord } from "../../agent/llm.js";
import { isReasoningRequiredError, learnReasoningRequired, lowestEffort, maxTokensWithReasoning, reasoningIsOff } from "../../agent/reasoning.js";
import { getConfig } from "../../config.js";
import { modelBreakerKeys, sharedBreakers, type Breakers, type Ticket } from "../../guard/breaker.js";
import { failedAs, noteCall } from "../../insights/calls.js";
import { retryJitter } from "../../guard/timing.js";
import { openrouter } from "../../pipeline/openrouter.js";
import { principleText } from "../../principles/library.js";
import { callRowOf, runStore, type RunStore } from "../../runs/index.js";
import { logEstimated } from "../../usage/cost.js";
import { recordTokens } from "../../usage/tokens.js";
import { jobStore, type JobStore } from "../jobs/store.js";
import { DEFAULT_USD_INR, charsOf, tokensOfChars, usdFor, usdToPaise, worstCasePaise } from "./money.js";
import { chargeCall, countedAbove } from "../../usage/cost.js";
import { quotaBody, usageRefusal } from "../../usage/metering.js";
import { SpendMeter, addJobSpend, currentSpendScope, readJobMoney, sharedSpendMeter } from "./spend.js";
import {
  UNLISTED_MODEL, familyOf, ladderOf, reasoningParam, tierOfModel, tierTable,
  type ModelTier, type Reasoning, type TierSettings,
} from "./tiers.js";
import type { ChatMessage, ToolCall, ToolDef } from "./types.js";

export type { ChatMessage, ToolCall, ToolDef } from "./types.js";

// ---------------------------------------------------------------- the shapes

/**
 * How a call is held to a budget.
 *   "job"         the job's own budget_paise (needs jobId): no extra ceiling
 *   { maxPaise }  this call, all its attempts and repairs together, may cost no
 *                 more than that; with a jobId the job's budget applies as well
 *   "none"        no ceiling, for the bot's own housekeeping with no job behind it
 * With a jobId the job's budget is ALWAYS enforced: it is the person's money.
 */
export type Budget = "job" | "none" | { maxPaise: number };

export interface CallInput<T = unknown> {
  /** A tier, or a model, or both (the model first, then the rest of the tier). */
  tier?: ModelTier;
  model?: string;
  messages: ChatMessage[];
  tools?: ToolDef[];
  toolChoice?: "auto" | "none" | "required";
  /** A zod schema to validate against, or true for any JSON. Not together with tools. */
  json?: z.ZodType<T> | true;
  /** The tier's maxTokens when not given. */
  maxTokens?: number;
  /** The job this call is for: its spend grows by what the call costs, and its budget bounds it. */
  jobId?: string;
  /** Whose call it is, when there is no job to say: for the hashed user id and the ledger. */
  userId?: string;
  /** Which step of the job, for the ledger. */
  step?: number;
  /** Why, in a word ("classify", "plan"): for the log and the ledger. Never any of the content. */
  purpose: string;
  budget: Budget;
  /** For the review tier: the model that wrote what is being reviewed. A reviewer of its family is never picked. */
  writerModel?: string;
  /** Instead of the tier's. */
  timeoutMs?: number;
  /** How hard the model thinks, instead of the tier's level (the free-form loop's adaptive effort: agent/effort.ts). */
  reasoning?: Reasoning;
  signal?: AbortSignal;
  /** Stream: each piece of the answer's words as it is written (not with `json`). */
  onText?: (piece: string) => void;
  /** Streaming only: no word by then and this model is given up as a timeout, before anything was shown, and the ladder moves on.
   *  For a voice that must start soon (talk), where one stalled model would otherwise hold the answer for the whole timeoutMs. */
  firstTextMs?: number;
  /** Streaming: the words shown so far are void (that model failed after writing; the next one starts over). */
  onReset?: () => void;
  /**
   * The messages only grow at their end from one call to the next (a tool loop: the free-form job's transcript, the code chat's look). For a model that
   * caches only where it is told (Claude), the conversation up to the last message is marked, so the next call reads it from the cache (PROMPT CACHING below).
   */
  growing?: boolean;
}

export interface CallResult<T = unknown> {
  text: string;
  /** The parsed (and, given a schema, validated) JSON. Undefined without `json`. */
  json: T | undefined;
  toolCalls: ToolCall[];
  /** The model that answered. */
  model: string;
  tier?: ModelTier;
  /** Everything this callModel spent: tokens, dollars and paise over all its calls, retries and repairs included. */
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  paise: number;
  /** "reported" only when OpenRouter named the charge for every call that was billed. */
  costSource: "reported" | "estimated";
  /** The answer stopped because it ran out of maxTokens. */
  truncated: boolean;
  ms: number;
  /** Calls made, failed ones not counted. */
  calls: number;
  /** What happened, model by model. Never any content. */
  trail: TrailEntry[];
}

export interface TrailEntry {
  model: string;
  /** "skipped": its circuit breaker is open (`skipped` says whose), so it was not tried. */
  outcome: "ok" | "failed" | "timeout" | "empty" | "invalid_json" | "skipped";
  skipped?: "breaker";
  status?: number;
  /** A transient retry was made on this model. */
  retried?: boolean;
  /** The JSON was repaired on this model. */
  repaired?: boolean;
  /** The model answered "Reasoning is mandatory": it was asked again at once with its lowest effort, and remembered. */
  reasoningRetried?: boolean;
  /** The answer ran out of room (finish_reason "length") with nothing written, the thinking having taken it all: asked again at once with a larger allowance. */
  grown?: boolean;
  /** The request was refused with the prompt cache's mark on the conversation: asked again at once without it. */
  unmarked?: boolean;
}

/** The job's budget, or this call's own, would be passed by the next call. Catch it to ask for less or to stop. */
export class BudgetExceeded extends Error {
  readonly code = "budget_exceeded";
  readonly needPaise: number;
  readonly spentPaise: number;
  readonly budgetPaise: number;
  readonly scope: "job" | "call";
  readonly purpose: string;
  readonly tier?: ModelTier;
  readonly model?: string;

  constructor(o: { needPaise: number; spentPaise: number; budgetPaise: number; scope: "job" | "call"; purpose: string; tier?: ModelTier; model?: string }) {
    super(`The ${o.scope === "job" ? "job's" : "call's"} budget cannot cover ${o.purpose}: ${o.needPaise} paise needed in the worst case, ${Math.max(0, o.budgetPaise - o.spentPaise)} left.`);
    this.name = "BudgetExceeded";
    this.needPaise = o.needPaise;
    this.spentPaise = o.spentPaise;
    this.budgetPaise = o.budgetPaise;
    this.scope = o.scope;
    this.purpose = o.purpose;
    if (o.tier) this.tier = o.tier;
    if (o.model) this.model = o.model;
  }

  get leftPaise(): number { return Math.max(0, this.budgetPaise - this.spentPaise); }
}

/** The person's plan is used up (or being spent far too fast): new work does not begin. `words` is what they are told, `quota` the 429 body. */
export class PlanUsedUp extends BudgetExceeded {
  constructor(purpose: string, readonly quota: { code: string; message: string }) {
    super({ needPaise: 0, spentPaise: 0, budgetPaise: 0, scope: "call", purpose });
    this.name = "PlanUsedUp";
    this.message = quota.message;
  }
}

/** Whose row on the Usage page a call goes under, by what it is for. */
const botOf = (purpose: string): string =>
  /^cinema/.test(purpose) ? "cinema"
    : /^lingo/.test(purpose) ? "lingo"
      : /^notes/.test(purpose) ? "keybot"
        : /^(?:agent|care|classify|code|flow|localize|project|safety|team|work|web_|front\.code)/.test(purpose) ? "code" : "tailzu";

/** Every model on the ladder failed before it answered (or there was none to try). */
export class ModelUnavailable extends Error {
  readonly code = "model_unavailable";
  constructor(readonly trail: TrailEntry[], readonly causeError: unknown) {
    super("every model for this call failed", causeError !== undefined ? { cause: causeError } : undefined);
    this.name = "ModelUnavailable";
  }
}

/** The log the gateway writes to: pino's shape, as the rest of the server uses it. */
export interface BrainLog {
  info(o: object, msg: string): void;
  warn(o: object, msg: string): void;
}

const consoleLog: BrainLog = {
  info: (o, msg) => console.info(`[code-brain] ${msg} ${JSON.stringify(o)}`),
  warn: (o, msg) => console.warn(`[code-brain] ${msg} ${JSON.stringify(o)}`),
};
let theLog: BrainLog = consoleLog;

/** The part of an OpenAI-shaped client the gateway uses. */
export interface ChatClient {
  chat: {
    completions: {
      create(body: Record<string, unknown>, opts?: { signal?: AbortSignal; timeout?: number; maxRetries?: number }): Promise<unknown>;
    };
  };
}

export interface GatewayDeps {
  /** OpenRouter's client; openrouter() when not given. */
  client?: ChatClient;
  /** The jobs' store; jobStore() when not given. Read only when a jobId is. */
  jobs?: Pick<JobStore, "getJobById" | "casJob">;
  /** Where calls are written: the run ledger's store when AGENT_RUN_LEDGER is on, else nowhere. Null for nowhere. */
  ledger?: Pick<RunStore, "addCalls"> | null;
  log?: BrainLog;
  now?: () => number;
  /** The wait before a transient retry. */
  sleep?: (ms: number) => Promise<void>;
  /** In [0, 1): the jitter. */
  random?: () => number;
  /** Rupees to the dollar, instead of CODE_USD_INR. */
  fx?: number;
  /** The tier table, instead of the one the config makes. */
  tiers?: Record<ModelTier, TierSettings>;
  /** What a job's calls have cost so far, rounded up once and not per call (spend.ts); the process's own when left out. */
  meter?: SpendMeter;
  /** The circuit breakers (guard/breaker.ts): the process's shared ones when left out, none at all when null. */
  breakers?: Breakers | null;
}

// ---------------------------------------------------------------- the pieces

const JSON_NOTE = "Answer with one JSON value only: no prose, no code fences.";
/** The library's own line for it: a prompt that has it needs no second note. */
const JSON_ASKED = principleText("out.json");
/** The longest a retry waits on a 429's Retry-After, whatever it says. */
const RETRY_AFTER_MAX_MS = 5_000;
const RETRY_BASE_MS = 500;
/** The most of a model's JSON problem that is shown back to it. */
const PROBLEM_MAX = 300;

class CallFailure extends Error {
  /**
   * `cause` is the error the SDK threw, so a failure that ends a job still says what the model's side said. `reasoningRequired`: the 400 for turning thinking
   * off in a model that cannot. `cutShort`: the empty answer stopped because it ran out of max_tokens (the thinking took them all).
   */
  constructor(readonly kind: "http" | "timeout" | "empty", readonly status?: number, readonly retryAfterMs?: number, o: { cause?: unknown; reasoningRequired?: boolean; cutShort?: boolean; dropped?: boolean } = {}) {
    super(`model call failed (${kind}${status === undefined ? (o.dropped ? ", connection dropped" : "") : ` ${status}`})`, o.cause !== undefined ? { cause: o.cause } : undefined);
    this.name = "CallFailure";
    this.reasoningRequired = o.reasoningRequired === true;
    this.cutShort = o.cutShort === true;
    this.dropped = o.dropped === true;
  }
  readonly reasoningRequired: boolean;
  readonly cutShort: boolean;
  /** The connection dropped before an answer (droppedConnection): retried once, like a 5xx. */
  readonly dropped: boolean;
}

class JsonInvalid extends Error {
  constructor() {
    super("the model's answer was not the JSON asked for");
    this.name = "JsonInvalid";
  }
}

function abortError(): Error {
  const e = new Error("aborted");
  e.name = "AbortError";
  return e;
}

const sleepFor = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The status an SDK error carries, or undefined for one with none (a dropped connection). */
function statusOf(err: unknown): number | undefined {
  const e = err as { status?: unknown; response?: { status?: unknown } } | null;
  const s = e?.status ?? e?.response?.status;
  return typeof s === "number" ? s : undefined;
}

function retryAfterOf(err: unknown): number | undefined {
  const h = (err as { headers?: unknown } | null)?.headers as { get?: (k: string) => string | null } & Record<string, unknown> | undefined;
  const raw = typeof h?.get === "function" ? h.get("retry-after") : h?.["retry-after"];
  const secs = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  return Number.isFinite(secs) && secs >= 0 ? Math.min(RETRY_AFTER_MAX_MS, secs * 1000) : undefined;
}

const transient = (status: number | undefined): boolean => status !== undefined && (status === 429 || status >= 500);

/**
 * A connection that dropped before any answer came, so it has no status: the SDK's "Connection error.", undici's "terminated" or "fetch failed", a reset
 * socket. A second try mends it as often as it mends a 5xx, so it gets the same one retry. It was treated as final: one dropped socket climbed a ladder
 * whose every rung was the same model, opened its breaker, and the job ended "No model could be reached" (the paid comparison, 2026-10-28). A timeout of
 * our own is not this (a hung call is not retried), nor is any error that carries a status.
 */
export function droppedConnection(err: unknown): boolean {
  if (statusOf(err) !== undefined) return false;
  const e = err as { name?: unknown; message?: unknown; code?: unknown; cause?: { code?: unknown; message?: unknown } | null } | null;
  if (!e || e.name === "AbortError") return false;
  const text = [e.name, e.message, e.code, e.cause?.code, e.cause?.message].map((x) => (typeof x === "string" ? x : "")).join(" ");
  return /APIConnectionError|Connection error|terminated|fetch failed|socket hang up|other side closed|ECONNRESET|ECONNREFUSED|EPIPE|EAI_AGAIN|UND_ERR_SOCKET/i.test(text);
}

/** The breakers a model is behind: its own slug, and its provider (the slug's vendor). */
/** The keys this call is counted under. One definition, in the leaf, so the planner's own ladder counts under the same ones
 *  and the two doors to a model learn from each other (`guard/breaker.ts modelBreakerKeys`). */
const breakerKeys = modelBreakerKeys;

/** The person as OpenRouter sees them: a hash, so their id never leaves. */
export function hashedUser(id: string): string {
  return createHash("sha256").update(`tailzu-code:${id}`).digest("hex").slice(0, 32);
}

/** Our messages in the wire's shape: a tool call is {id, type, function}. */
function toWire(messages: readonly ChatMessage[]): unknown[] {
  return messages.map((m) => {
    if (m.role === "assistant" && m.tool_calls?.length) {
      return {
        role: "assistant", content: m.content,
        tool_calls: m.tool_calls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: t.arguments } })),
      };
    }
    return m;
  });
}

// ------------------------------------------------------------ prompt caching

/**
 * PROMPT CACHING. Most providers keep a prompt they were just sent and charge a repeat of its start at a fraction, by themselves (OpenAI, DeepSeek,
 * Gemini, Z.AI, Moonshot, Grok). Claude caches only where the request marks it (OpenRouter's `cache_control`, four marks at most; a read costs a tenth
 * of the input price and a write a quarter more; from 512 tokens on the 5.x models; kept five minutes). So for Claude:
 *
 *   - The system block is marked on every call. It is the same bytes for every call of a role (principles/), so the tools and the system block are read
 *     from the cache by every job and every message after the first. Ask has always sent this mark (agent/llm.ts).
 *   - With `growing` (a loop whose messages only grow at their end), the last message before the final one is marked too: the next call finds that place
 *     again and reads everything before it from the cache, paying in full only for what is new. The final message is left out because in the job's
 *     transcript it is the status, written afresh every turn (agent/context.ts). Only a user or a tool message's text is marked; an assistant message is
 *     passed over for the one before it.
 *
 * A request refused with the conversation's mark is asked again at once without it, on the same model; if that works, the model is not sent the mark again
 * while the process lives. The system block's mark is never the reason: it is the one placement every route takes.
 */
export const cachesOnlyWhenMarked = (model: string): boolean => familyOf(model) === "anthropic";

const EPHEMERAL = { type: "ephemeral" } as const;

/** Models that refused a request for the conversation's mark and took it without: not sent one again. */
const marksRefused = new Set<string>();

export function resetCacheMarksForTests(): void {
  marksRefused.clear();
}

const hasText = (content: unknown): boolean =>
  (typeof content === "string" && content.length > 0)
  || (Array.isArray(content) && content.some((p) => (p as { type?: unknown })?.type === "text"));

/** Text content with the cache's mark on its last text part (a string becomes one text part). */
function markText(content: unknown): unknown {
  if (typeof content === "string") return content ? [{ type: "text", text: content, cache_control: EPHEMERAL }] : content;
  if (!Array.isArray(content)) return content;
  let last = -1;
  content.forEach((p, i) => { if ((p as { type?: unknown })?.type === "text") last = i; });
  return last < 0 ? content : content.map((p, i) => (i === last ? { ...(p as object), cache_control: EPHEMERAL } : p));
}

/** Wire messages with Claude's cache marks: the system block, and with `growing` the last user or tool message before the final message. */
export function withCacheMarks(wire: readonly unknown[], o: { growing: boolean }): unknown[] {
  const out = [...wire] as Array<Record<string, unknown>>;
  const sys = out.findIndex((m) => m.role === "system");
  if (sys >= 0) out[sys] = { ...out[sys], content: markText(out[sys]!.content) };
  if (o.growing) {
    for (let i = out.length - 2; i > sys; i -= 1) {
      const m = out[i]!;
      if ((m.role === "user" || m.role === "tool") && hasText(m.content)) {
        out[i] = { ...m, content: markText(m.content) };
        break;
      }
    }
  }
  return out;
}

/**
 * The JSON note, once: a system block composed from a role with a JSON contract already carries the library's out.json line
 * (principles/library.ts), and is sent as it is, so the stable block stays the same bytes on every call.
 */
function withJsonNote(messages: readonly ChatMessage[]): ChatMessage[] {
  const i = messages.findIndex((m) => m.role === "system");
  if (i < 0) return [{ role: "system", content: JSON_NOTE }, ...messages];
  const sys = messages[i] as { role: "system"; content: string };
  if (sys.content.includes(JSON_ASKED)) return [...messages];
  const out = [...messages];
  out[i] = { role: "system", content: `${sys.content}\n\n${JSON_NOTE}` };
  return out;
}

/** The first JSON value in a model's answer: the whole text, or what is in a code fence, or from the first brace or bracket to its last partner. */
export function parseJsonLoose(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const tries: string[] = [text.trim()];
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fence?.[1]) tries.push(fence[1].trim());
  const open = text.search(/[{[]/);
  if (open >= 0) {
    const close = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
    if (close > open) tries.push(text.slice(open, close + 1));
  }
  let last = "it is empty";
  for (const t of tries) {
    if (!t) continue;
    try {
      return { ok: true, value: JSON.parse(t) };
    } catch (err) {
      last = (err as Error).message;
    }
  }
  return { ok: false, error: `it is not valid JSON (${last.slice(0, 120)})` };
}

function checkJson<T>(text: string, schema: z.ZodType<T> | true): { ok: true; value: T } | { ok: false; error: string } {
  const parsed = parseJsonLoose(text);
  if (!parsed.ok) return parsed;
  if (schema === true) return { ok: true, value: parsed.value as T };
  const checked = schema.safeParse(parsed.value);
  if (checked.success) return { ok: true, value: checked.data };
  const why = checked.error.issues.slice(0, 6).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
  return { ok: false, error: `it does not fit the schema (${why})`.slice(0, PROBLEM_MAX) };
}

interface Completion {
  text: string;
  toolCalls: ToolCall[];
  finishReason?: string;
  promptTokens?: number;
  completionTokens?: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  costUsd?: number;
  provider?: string;
  served?: string;
}

/** What came back, read defensively: a field that is not what it should be is as good as absent. */
function readCompletion(raw: unknown, asked: string): Completion {
  const r = (raw ?? {}) as Record<string, any>;
  if (r.error && typeof r.error === "object") {
    // OpenRouter sometimes answers 200 with the upstream's error in the body.
    const code = Number(r.error.code);
    throw new CallFailure("http", Number.isFinite(code) ? code : 502);
  }
  const choice = Array.isArray(r.choices) ? r.choices[0] : undefined;
  const msg = (choice?.message ?? {}) as Record<string, any>;
  const text = typeof msg.content === "string" ? msg.content : "";
  const toolCalls: ToolCall[] = Array.isArray(msg.tool_calls)
    ? msg.tool_calls.flatMap((t: any) =>
      typeof t?.function?.name === "string"
        ? [{ id: String(t.id ?? ""), name: t.function.name as string, arguments: typeof t.function.arguments === "string" ? t.function.arguments : "" }]
        : [])
    : [];
  const u = (r.usage ?? {}) as Record<string, any>;
  const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  return {
    text, toolCalls,
    ...(typeof choice?.finish_reason === "string" ? { finishReason: choice.finish_reason as string } : {}),
    ...(num(u.prompt_tokens) !== undefined ? { promptTokens: num(u.prompt_tokens)! } : {}),
    ...(num(u.completion_tokens) !== undefined ? { completionTokens: num(u.completion_tokens)! } : {}),
    ...(num(u.prompt_tokens_details?.cached_tokens) !== undefined ? { cachedTokens: num(u.prompt_tokens_details.cached_tokens)! } : {}),
    ...(num(u.completion_tokens_details?.reasoning_tokens) !== undefined ? { reasoningTokens: num(u.completion_tokens_details.reasoning_tokens)! } : {}),
    // A charge that is not a plain amount is no charge at all, not a guess (agent/llm.ts).
    ...(num(u.cost) !== undefined ? { costUsd: num(u.cost)! } : {}),
    ...(typeof r.provider === "string" && r.provider ? { provider: r.provider as string } : {}),
    ...(typeof r.model === "string" && r.model && r.model !== asked ? { served: r.model as string } : {}),
  };
}

/** A streamed answer read to its end, each piece of its words handed on as it comes, in the shape readCompletion reads. */
async function drain(stream: AsyncIterable<unknown>, onText: (piece: string) => void): Promise<Record<string, unknown>> {
  let content = "";
  let finish: string | undefined;
  let usage: unknown;
  let model: unknown;
  let provider: unknown;
  let error: unknown;
  const calls: Array<{ id: string; name: string; args: string }> = [];
  for await (const chunk of stream) {
    const c = (chunk ?? {}) as Record<string, any>;
    if (c.error && typeof c.error === "object") { error = c.error; break; }
    if (typeof c.model === "string") model = c.model;
    if (typeof c.provider === "string") provider = c.provider;
    if (c.usage && typeof c.usage === "object") usage = c.usage;
    const choice = Array.isArray(c.choices) ? c.choices[0] : undefined;
    const d = (choice?.delta ?? {}) as Record<string, any>;
    if (typeof d.content === "string" && d.content) { content += d.content; onText(d.content); }
    if (Array.isArray(d.tool_calls)) {
      for (const t of d.tool_calls) {
        const i = typeof t?.index === "number" ? t.index : calls.length;
        const cur = (calls[i] ??= { id: "", name: "", args: "" });
        if (typeof t?.id === "string" && t.id) cur.id = t.id;
        if (typeof t?.function?.name === "string") cur.name += t.function.name;
        if (typeof t?.function?.arguments === "string") cur.args += t.function.arguments;
      }
    }
    if (typeof choice?.finish_reason === "string") finish = choice.finish_reason;
  }
  return {
    ...(error ? { error } : {}), ...(model ? { model } : {}), ...(provider ? { provider } : {}), ...(usage ? { usage } : {}),
    choices: [{
      message: { content, tool_calls: calls.filter((t) => t.name).map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: t.args } })) },
      ...(finish ? { finish_reason: finish } : {}),
    }],
  };
}

const isStream = (v: unknown): v is AsyncIterable<unknown> => !!v && typeof (v as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === "function";

// --------------------------------------------------------------- the gateway

interface Plan {
  ladder: string[];
  settings: TierSettings;
}

function planOf(input: CallInput, tiers: Record<ModelTier, TierSettings>): Plan {
  const pinned = input.model?.trim() || undefined;
  if (input.tier) {
    const rest = ladderOf(input.tier, { writerModel: input.writerModel, table: tiers });
    // A pinned model of the writer's own family is no reviewer.
    const fine = pinned && !(input.tier === "review" && input.writerModel && sameFamily(pinned, input.writerModel));
    const ladder = fine ? [pinned, ...rest.filter((m) => m !== pinned)] : rest;
    return { ladder, settings: tiers[input.tier] };
  }
  if (pinned) {
    const t = tierOfModel(pinned, tiers);
    return { ladder: [pinned], settings: t ? tiers[t] : UNLISTED_MODEL };
  }
  throw new TypeError("callModel needs a tier or a model");
}

const sameFamily = (a: string, b: string): boolean => a.split("/")[0]!.toLowerCase() === b.split("/")[0]!.toLowerCase();

export async function callModel<T = unknown>(input: CallInput<T>, deps: GatewayDeps = {}): Promise<CallResult<T>> {
  if (input.json && input.tools?.length) throw new TypeError("callModel: json and tools cannot be used together");
  if (input.budget === "job" && !input.jobId) throw new TypeError('callModel: budget "job" needs a jobId');
  const clock = deps.now ?? Date.now;
  const log = deps.log ?? theLog;
  const fx = deps.fx ?? getConfig().CODE_USD_INR ?? DEFAULT_USD_INR;
  const tiers = deps.tiers ?? tierTable();
  const meter = deps.meter ?? sharedSpendMeter();
  const sleep = deps.sleep ?? sleepFor;
  const random = deps.random ?? Math.random;
  const breakers = deps.breakers === undefined ? sharedBreakers() : deps.breakers;
  const plan = planOf(input, tiers);
  const { settings } = plan;
  const maxTokens = input.maxTokens ?? settings.maxTokens;
  const timeoutMs = input.timeoutMs ?? settings.timeoutMs;
  const cap = typeof input.budget === "object" ? input.budget.maxPaise : null;
  const jobs = input.jobId ? deps.jobs ?? jobStore() : null;
  const ledger = deps.ledger !== undefined ? deps.ledger : getConfig().AGENT_RUN_LEDGER ? runStore() : null;
  const t0 = clock();
  let userId = input.userId;
  /** What the job asked, once read (jobMoney): the name its calls go under on the person's token log. */
  let jobAsked: string | undefined;

  const trail: TrailEntry[] = [];
  const total = { promptTokens: 0, completionTokens: 0, costUsd: 0, paise: 0, calls: 0, allReported: true };
  // Streaming: only for words (never JSON); `shown` is how much of the current try was handed on.
  const onText = input.onText && !input.json ? input.onText : null;
  let shown = 0;

  if (!plan.ladder.length) {
    throw new ModelUnavailable(trail, new Error(input.tier === "review" ? "no reviewer of a different family from the writer" : "no model to try"));
  }

  /** The job's spend and budget now, read fresh before every call. */
  async function jobMoney(): Promise<{ spent: number; budget: number } | null> {
    if (!jobs) return null;
    const m = await readJobMoney(jobs, input.jobId!);
    if (!m) throw new Error("callModel: no such job");
    userId ??= m.job.userId;
    jobAsked ??= m.job.task;
    return { spent: m.spentPaise, budget: m.budgetPaise };
  }

  /** Refuses the call if its worst case would pass the job's budget or this call's own. `tokens`: what this request may write, thinking included. */
  async function guard(model: string, messages: readonly ChatMessage[], tokens: number): Promise<void> {
    const need = worstCasePaise({ chars: charsOf(messages, input.tools), maxTokens: tokens, usdPerMIn: settings.usdPerMIn, usdPerMOut: settings.usdPerMOut }, fx);
    const money = await jobMoney();
    const who = { needPaise: need, purpose: input.purpose, ...(input.tier ? { tier: input.tier } : {}), model };
    if (money && money.spent + need > money.budget) {
      throw new BudgetExceeded({ ...who, spentPaise: money.spent, budgetPaise: money.budget, scope: "job" });
    }
    if (cap !== null && total.paise + need > cap) {
      throw new BudgetExceeded({ ...who, spentPaise: total.paise, budgetPaise: cap, scope: "call" });
    }
  }

  // New work on a plan that is used up does not begin. A job is held where it is made (jobs/router.ts createJob), what a caller counts at
  // that caller's own door, and a request that has already spent finishes.
  if (userId && !input.jobId && !countedAbove()) {
    const scope = currentSpendScope();
    const quota = scope && meter.begun(scope) ? null : await usageRefusal(userId);
    if (quota) throw new PlanUsedUp(input.purpose, quotaBody(quota));
  }

  /** What a call cost, on the person's plan. A job's is the job's money, which the meter reads itself. */
  const onPlan = (usd: number): void => { if (userId && !input.jobId) chargeCall(userId, usd, botOf(input.purpose)); };

  /** A call settled: the line, the ledger row, and (when it was billed) the job's spend. */
  async function settle(rec: CallRecord, paise: number, really?: "gone" | "none"): Promise<void> {
    // The team's call log (insights/calls.ts): how this try ended, counted. No person and no word of the call.
    noteCall({
      door: "brain", purpose: input.purpose, model: rec.model, outcome: rec.outcome === "failed" && really ? really : rec.outcome, status: rec.status,
      fallback: rec.model !== plan.ladder[0], tokensIn: rec.promptTokens, tokensOut: rec.completionTokens, usd: rec.costUsd, ms: rec.ms,
    });
    log.info({
      model: rec.model, ...(input.tier ? { tier: input.tier } : {}), purpose: input.purpose, outcome: rec.outcome,
      ...(rec.promptTokens !== undefined ? { promptTokens: rec.promptTokens } : {}),
      ...(rec.completionTokens !== undefined ? { completionTokens: rec.completionTokens } : {}),
      ...(rec.status !== undefined ? { status: rec.status } : {}),
      ms: rec.ms, paise, ...(input.jobId ? { job: input.jobId } : {}),
    }, "code brain call");
    // The person's token log (usage/tokens.ts): the tokens only, never a word of the call.
    if (rec.promptTokens !== undefined || rec.completionTokens !== undefined) {
      recordTokens({
        ...(userId ? { userId } : {}), purpose: input.purpose, model: rec.model, tokensIn: rec.promptTokens ?? 0, tokensOut: rec.completionTokens ?? 0,
        ...(rec.cachedTokens !== undefined ? { cached: rec.cachedTokens } : {}), ...(rec.reasoningTokens !== undefined ? { reasoning: rec.reasoningTokens } : {}),
        ...(input.jobId ? { job: { id: input.jobId, ...(jobAsked ? { label: jobAsked } : {}), step: input.step ?? 0 } } : {}),
      });
    }
    if (ledger && userId) {
      try {
        const row = callRowOf(rec, { runId: input.jobId ? `code:${input.jobId}` : `code:${input.purpose}`, step: input.step ?? 0, surface: "desktop", at: clock() });
        void Promise.resolve(ledger.addCalls(userId, [row])).catch((err: unknown) => log.warn({ error: (err as Error)?.name }, "code brain: call not written to the ledger"));
      } catch (err) {
        log.warn({ error: (err as Error)?.name }, "code brain: call not written to the ledger");
      }
    }
    if (paise > 0 && jobs) {
      try {
        if ((await addJobSpend(jobs, input.jobId!, paise)) === null) log.warn({ job: input.jobId, paise }, "code brain: spend not added to the job");
      } catch (err) {
        log.warn({ job: input.jobId, paise, error: (err as Error)?.name }, "code brain: spend not added to the job");
      }
    }
  }

  /**
   * One request to one model. Throws CallFailure (climb), BudgetExceeded, or an AbortError. `ticket` is the model's breakers, told how it went.
   * `lowest`: the model has just said it cannot think "none". `bigger`: the last try wrote nothing because the thinking took all the room.
   * `unmarked`: the last try was refused with the cache's mark on the conversation (PROMPT CACHING).
   */
  async function oneCall(model: string, messages: readonly ChatMessage[], ticket: Ticket | null, how: { lowest?: boolean; bigger?: boolean; unmarked?: boolean } = {}): Promise<Completion> {
    if (input.signal?.aborted) throw abortError();
    const reasoning = reasoningOf(model, how.lowest === true);
    const tokens = tokensFor(reasoning, how.bigger === true);
    await guard(model, messages, tokens);
    const body = requestBody(model, messages, reasoning, tokens, how.unmarked === true);
    const offSent = reasoningIsOff(body.reasoning);
    const ctrl = new AbortController();
    let timedOut = false;
    let callerAborted = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => { callerAborted = true; ctrl.abort(); };
    input.signal?.addEventListener("abort", onAbort, { once: true });
    let firstTimer: ReturnType<typeof setTimeout> | undefined;
    const clockOut = new Promise<never>((_, reject) => {
      const out = () => { timedOut = true; reject(new CallFailure("timeout")); ctrl.abort(); };
      timer = setTimeout(out, timeoutMs);
      // No word by firstTextMs: given up as a timeout while nothing was shown, so the next model on the ladder can start clean.
      if (onText && input.firstTextMs) firstTimer = setTimeout(() => { if (!heard) out(); }, input.firstTextMs);
    });
    const started = clock();
    const rec: CallRecord = { model, outcome: "failed", ms: 0 };
    // Streaming: the words this request has handed on (what a stopped call is charged for).
    let heard = "";
    try {
      const pending = (deps.client ?? (openrouter() as unknown as ChatClient)).chat.completions
        .create(onText ? { ...body, stream: true } : body, { signal: ctrl.signal, timeout: timeoutMs, maxRetries: 0 });
      // The stream is read to its end inside the clock; a client that answered whole is read as it is (its words in one piece).
      const read = onText
        ? Promise.resolve(pending).then(async (r) => {
          if (isStream(r)) return drain(r, (piece) => { if (ctrl.signal.aborted) return; heard += piece; shown += piece.length; onText(piece); });
          const whole = readCompletion(r, model);
          if (whole.text) { heard += whole.text; shown += whole.text.length; onText(whole.text); }
          return r;
        })
        : pending;
      // If the clock wins, this one may reject later and nobody is waiting.
      Promise.resolve(read).catch(() => undefined);
      const raw = await Promise.race([read, clockOut]);
      const done = readCompletion(raw, model);
      rec.ms = clock() - started;
      if (done.provider) rec.provider = done.provider;
      if (done.served) rec.served = done.served;
      if (done.promptTokens !== undefined) rec.promptTokens = done.promptTokens;
      if (done.completionTokens !== undefined) rec.completionTokens = done.completionTokens;
      if (done.cachedTokens !== undefined) rec.cachedTokens = done.cachedTokens;
      if (done.reasoningTokens !== undefined) rec.reasoningTokens = done.reasoningTokens;
      // What it cost: OpenRouter's own figure, else the tokens it reports at the tier's prices, else the characters.
      let usd: number;
      let reported = false;
      if (done.costUsd !== undefined) {
        usd = done.costUsd;
        reported = true;
        rec.costUsd = usd;
      } else if (done.promptTokens !== undefined || done.completionTokens !== undefined) {
        // The request asked for usage accounting, so this is rare: said once an hour per model, never per call.
        logEstimated("gateway", model, clock(), (line) => log.warn({ model, purpose: input.purpose }, line));
        usd = usdFor(
          done.promptTokens ?? tokensOfChars(charsOf(messages, input.tools)),
          done.completionTokens ?? tokensOfChars(done.text.length + done.toolCalls.reduce((n, t) => n + t.arguments.length, 0)),
          settings,
        );
      } else {
        logEstimated("gateway", model, clock(), (line) => log.warn({ model, purpose: input.purpose }, line));
        usd = usdFor(tokensOfChars(charsOf(messages, input.tools)), tokensOfChars(done.text.length + done.toolCalls.reduce((n, t) => n + t.arguments.length, 0)), settings);
      }
      // A call of a job is charged against the job's running total, rounded up once for all of them (spend.ts); so is a call of a request that opened a scope
      // (the front door, research, artifacts, bots: inRequestSpend); one with neither, to the next paise.
      const scope = input.jobId ?? currentSpendScope();
      const paise = scope ? meter.charge(scope, usd * fx * 100) : usdToPaise(usd, fx);
      onPlan(usd);
      total.promptTokens += done.promptTokens ?? 0;
      total.completionTokens += done.completionTokens ?? 0;
      total.costUsd += usd;
      total.paise += paise;
      total.calls += 1;
      if (!reported) total.allReported = false;
      const empty = !done.text.trim() && done.toolCalls.length === 0;
      rec.outcome = empty ? "empty" : "ok";
      // An answer with nothing in it is the model failing, as far as the breaker is concerned.
      if (ticket) { if (empty) breakers!.failure(ticket); else breakers!.success(ticket); }
      await settle(rec, paise);
      if (empty) throw new CallFailure("empty", undefined, undefined, { cutShort: done.finishReason === "length" });
      return done;
    } catch (err) {
      if (rec.outcome === "empty" || err instanceof BudgetExceeded) throw err;
      rec.ms = clock() - started;
      if (callerAborted || (input.signal?.aborted && !timedOut)) {
        // Stopped while it streamed: what it used is charged (the prompt, and the words that came), as an estimate.
        if (onText && heard) {
          const usd = usdFor(tokensOfChars(charsOf(messages, input.tools)), tokensOfChars(heard.length), settings);
          const scope = input.jobId ?? currentSpendScope();
          const paise = scope ? meter.charge(scope, usd * fx * 100) : usdToPaise(usd, fx);
          onPlan(usd);
          total.costUsd += usd;
          total.paise += paise;
          total.allReported = false;
          rec.outcome = "stopped";
          await settle(rec, paise).catch(() => undefined);
        }
        throw abortError();
      }
      const failure = err instanceof CallFailure ? err
        : new CallFailure(timedOut ? "timeout" : "http", statusOf(err), transient(statusOf(err)) ? retryAfterOf(err) : undefined, {
          cause: err, reasoningRequired: offSent && !timedOut && isReasoningRequiredError(err), dropped: !timedOut && droppedConnection(err),
        });
      rec.outcome = failure.kind === "timeout" ? "timeout" : "failed";
      if (failure.status !== undefined) rec.status = failure.status;
      if (ticket) breakers!.failure(ticket);
      await settle(rec, 0, failedAs(err));
      throw failure;
    } finally {
      clearTimeout(timer);
      clearTimeout(firstTimer);
      input.signal?.removeEventListener("abort", onAbort);
      ctrl.abort();
    }
  }

  /** The reasoning a request to a model carries. `lowest`: the model has just said it cannot think "none"; whatever the tier asked for, this is the least it allows. */
  function reasoningOf(model: string, lowest: boolean): Record<string, unknown> {
    return lowest ? { effort: lowestEffort(model) } : reasoningParam(model, input.reasoning ?? settings.reasoning);
  }

  /**
   * The most a request may write, thinking included. A tier that asks for "none" gets the model's least effort when the model cannot think less, and that thinking
   * would come out of the answer's own limit (a classifier's 600 tokens, all spent thinking, and an empty answer): so it gets an allowance on top. A tier that
   * chose its level sized its limit for it. `bigger`: the last try ran out of room, so the thinking gets more.
   */
  function tokensFor(reasoning: Record<string, unknown>, bigger: boolean): number {
    const forced = (input.reasoning ?? settings.reasoning) === "none";
    return bigger || forced ? maxTokensWithReasoning(maxTokens, reasoning, { retry: bigger }) : maxTokens;
  }

  /** Whether a request to this model carries the cache's mark on the conversation (PROMPT CACHING). */
  function marksConversation(model: string): boolean {
    return input.growing === true && cachesOnlyWhenMarked(model) && !marksRefused.has(model);
  }

  function requestBody(model: string, messages: readonly ChatMessage[], reasoning: Record<string, unknown>, tokens: number, unmarked: boolean): Record<string, unknown> {
    const temperature = temperatureFor(model);
    const wire = toWire(messages);
    return {
      model,
      // Only providers that neither keep nor train on what they are sent: a job's
      // messages carry the person's code.
      provider: { data_collection: "deny" },
      // OpenRouter's usage accounting: the charge in dollars comes back with the answer.
      usage: { include: true },
      max_tokens: tokens,
      reasoning,
      ...(temperature === undefined ? {} : { temperature }),
      ...(userId ? { user: hashedUser(userId) } : {}),
      messages: cachesOnlyWhenMarked(model) ? withCacheMarks(wire, { growing: !unmarked && marksConversation(model) }) : wire,
      ...(input.tools?.length
        ? {
          tools: input.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })),
          tool_choice: input.toolChoice ?? "auto",
        }
        : {}),
      ...(input.json ? { response_format: { type: "json_object" } } : {}),
    };
  }

  /** One model, start to end: a transient retry, a JSON repair. Throws what makes the ladder climb. */
  async function tryModel(model: string, ticket: Ticket | null): Promise<CallResult<T>> {
    const entry: TrailEntry = { model, outcome: "failed" };
    trail.push(entry);
    let retried = false;
    let reasoningRetried = false;
    let grown = false;

    const attempt = async (messages: readonly ChatMessage[]): Promise<Completion> => {
      const how: { lowest?: boolean; bigger?: boolean; unmarked?: boolean } = {};
      // The failure the larger try was made for: if the money does not cover that try, this is what happened, and the ladder climbs as it always did.
      let cutShort: CallFailure | undefined;
      for (;;) {
        try {
          const done = await oneCall(model, messages, ticket, how);
          if (how.unmarked && marksConversation(model)) {
            marksRefused.add(model);
            log.warn({ model, purpose: input.purpose }, "code brain: a request with the prompt cache's mark on the conversation was refused and worked without it; not sent to this model again");
          }
          return done;
        } catch (err) {
          // Words were shown and this try failed: they are void before anything is tried again.
          if (shown > 0 && (err as { name?: unknown } | null)?.name !== "AbortError") { shown = 0; input.onReset?.(); }
          if (err instanceof BudgetExceeded && cutShort) throw cutShort;
          // "Reasoning is mandatory for this endpoint": remembered for the life of the process (every later call, of any step, sends this model its lowest effort
          // and not "none"), and asked once more at once with the lowest effort, on this model, instead of the ladder climbing.
          if (err instanceof CallFailure && err.reasoningRequired && !reasoningRetried) {
            reasoningRetried = true;
            entry.reasoningRetried = true;
            learnReasoningRequired(model);
            how.lowest = true;
            continue;
          }
          // Nothing written and "length": the model that must think spent the whole limit thinking. Once, on this model, with a larger allowance.
          if (err instanceof CallFailure && err.kind === "empty" && err.cutShort && !grown) {
            grown = true;
            entry.grown = true;
            cutShort = err;
            how.bigger = true;
            continue;
          }
          // Refused (400, 422) with the cache's mark on the conversation: once, on this model, without it. Remembered only if that works, since a request
          // can be refused for something else.
          if (err instanceof CallFailure && err.kind === "http" && (err.status === 400 || err.status === 422) && !how.unmarked && marksConversation(model)) {
            how.unmarked = true;
            entry.unmarked = true;
            continue;
          }
          if (err instanceof CallFailure && err.kind === "http" && (transient(err.status) || err.dropped) && !retried) {
            retried = true;
            entry.retried = true;
            await sleep(retryJitter(err.retryAfterMs ?? RETRY_BASE_MS, random));
            continue;
          }
          throw err;
        }
      }
    };

    try {
      const base = input.json ? withJsonNote(input.messages) : input.messages;
      let answer = await attempt(base);
      let value: T | undefined;
      if (input.json) {
        let checked = checkJson<T>(answer.text, input.json);
        if (!checked.ok) {
          entry.repaired = true;
          const again: ChatMessage[] = [
            ...base,
            { role: "assistant", content: answer.text },
            { role: "user", content: `That answer cannot be used: ${checked.error}. Answer again with only the corrected JSON.` },
          ];
          answer = await attempt(again);
          checked = checkJson<T>(answer.text, input.json);
          if (!checked.ok) {
            entry.outcome = "invalid_json";
            throw new JsonInvalid();
          }
        }
        value = checked.value;
      }
      entry.outcome = "ok";
      return {
        text: answer.text, json: value, toolCalls: answer.toolCalls, model,
        ...(input.tier ? { tier: input.tier } : {}),
        promptTokens: total.promptTokens, completionTokens: total.completionTokens, costUsd: total.costUsd, paise: total.paise,
        costSource: total.allReported ? "reported" : "estimated",
        truncated: answer.finishReason === "length",
        ms: clock() - t0, calls: total.calls, trail,
      };
    } catch (err) {
      if (err instanceof CallFailure) {
        entry.outcome = err.kind === "timeout" ? "timeout" : err.kind === "empty" ? "empty" : "failed";
        if (err.status !== undefined) entry.status = err.status;
      }
      throw err;
    }
  }

  let lastError: unknown = new Error("no model was tried");
  for (const model of plan.ladder) {
    if (input.signal?.aborted) throw abortError();
    // A model whose breaker is open is not asked: the ladder climbs without a call, and the trail and the log say so.
    const gate = breakers ? breakers.admit(breakerKeys(model)) : null;
    if (gate && !gate.ok) {
      trail.push({ model, outcome: "skipped", skipped: "breaker" });
      lastError = new Error("every model on the ladder is cooling off after failures");
      log.info({ model, purpose: input.purpose, breaker: gate.by, retryInMs: gate.retryInMs }, "code brain: skipping a model whose breaker is open");
      noteCall({ door: "brain", purpose: input.purpose, model, outcome: "skipped", fallback: model !== plan.ladder[0] });
      continue;
    }
    const ticket = gate ? gate.ticket : null;
    try {
      return await tryModel(model, ticket);
    } catch (err) {
      // Only a model failing moves the ladder on. A budget, an abort, a job that is not there, a store that is down
      // (the budget cannot be checked, so no call is made) and a bug are the caller's to hear about.
      if (!(err instanceof CallFailure || err instanceof JsonInvalid)) throw err;
      lastError = err;
      if (err instanceof JsonInvalid) noteCall({ door: "brain", purpose: input.purpose, model, outcome: "invalid", fallback: model !== plan.ladder[0] });
      log.info({ model, purpose: input.purpose, ...(err instanceof CallFailure ? { kind: err.kind, ...(err.status !== undefined ? { status: err.status } : {}) } : { kind: "invalid_json" }) }, "code brain: moving on to the next model");
    } finally {
      // A probe that came to nothing (a budget refusal, a stopped caller) must not keep the breaker shut.
      if (ticket) breakers!.release(ticket);
    }
  }
  throw new ModelUnavailable(trail, lastError);
}
