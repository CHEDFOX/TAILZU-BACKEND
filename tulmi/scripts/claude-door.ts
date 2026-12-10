/**
 * THE WHOLE APP ON A CLAUDE KEY, WITHOUT CHANGING THE APP: load this before a live script and every call it makes to
 * OpenRouter's chat door is answered by Claude's own API instead.
 *
 *   npx tsx --import ./scripts/claude-door.ts e2e/smoke/index.ts --tiers default --budget-inr 300
 *   npx tsx --import ./scripts/claude-door.ts scripts/ask-live.ts
 *
 * The product only knows OpenRouter, and so do its harnesses (e2e/, scripts/ask-live.ts, scripts/xode-flow-cases.ts).
 * With ANTROPIC_API_KEY (as it is spelled in the cloud environment), ANTHROPIC_API_KEY or TAILZU_ANTHROPIC_KEY set and
 * no OpenRouter key, this stands at the two places a chat request leaves the process:
 *
 *   - the OpenAI SDK's chat.completions.create, for a client whose base URL is openrouter.ai (pipeline/openrouter.ts);
 *   - the global fetch, for POST openrouter.ai/api/v1/chat/completions (the e2e harness's own door) and GET /key.
 *
 * The product keeps its own ladders and prices: Claude answers IN PLACE of the model it asks for (the small Claude model
 * for the small tiers, the big one for code, strong and review), priced as that model is on OpenRouter's own price list,
 * so budgets and ceilings behave as in production. What Claude really charged is printed when the process ends. A request that asks for a stream gets
 * one, built from the whole answer. Everything else (the price list, speech, pictures) goes out untouched.
 * DOOR_DUMP=<file> writes every request and answer to it, a JSON line each, to read what a model was really told.
 * Without a Claude key, or with a real OpenRouter key, loading this does nothing.
 */
import { appendFileSync } from "node:fs";
import OpenAI from "openai";
import { claudeClient, claudeKey } from "./claude-client.js";

const KEY = claudeKey();
const realFetch = globalThis.fetch;
const hasRouter = !!process.env.OPENROUTER_API_KEY && !/placeholder|unused|claude-door/.test(process.env.OPENROUTER_API_KEY);

/** The calls made through the door, for a script that wants to report them. */
export const doorCalls: Array<{ model: string; asked: string; tokensIn: number; tokensOut: number; usd: number; claudeUsd: number; ms: number }> = [];

const SMALL = process.env.CLAUDE_MODEL ?? "claude-haiku-5-5";
const BIG = process.env.CLAUDE_BIG_MODEL ?? "claude-sonnet-5-5";
const BIG_TIERS = new Set(["code", "strong", "review"]);

/**
 * Whose place Claude takes: the product's own tier table says which tier a model it asks for belongs to and what that
 * tier costs. A model of the code, strong or review tier is answered by the big Claude model, any other by the small
 * one, and the answer is PRICED AS THE MODEL ASKED FOR, so the product's budgets and ceilings behave as they do in
 * production. What Claude itself charged is kept beside it (doorCalls[].claudeUsd).
 */
let standIns: Map<string, { claude: string; usdPerMIn: number; usdPerMOut: number }> | null = null;
async function standIn(asked: string): Promise<{ claude: string; usdPerMIn?: number; usdPerMOut?: number }> {
  if (!standIns) {
    const { buildTierTable } = await import("../src/code/brain/tiers.js");
    const table = buildTierTable({ tiers: process.env.CODE_MODEL_TIERS ?? "" }) as unknown as Record<string, { models: string[]; usdPerMIn: number; usdPerMOut: number }>;
    standIns = new Map();
    // The small tiers first: a model on both a small ladder and a big one keeps the small one's size and price.
    for (const big of [false, true]) for (const [tier, t] of Object.entries(table)) {
      if (BIG_TIERS.has(tier) !== big) continue;
      for (const m of t.models) if (!standIns.has(m)) standIns.set(m, { claude: big ? BIG : SMALL, usdPerMIn: t.usdPerMIn, usdPerMOut: t.usdPerMOut });
    }
  }
  const tier = standIns.get(asked) ?? { claude: /sonnet|opus/.test(asked) ? BIG : SMALL };
  // What the asked-for model itself costs on OpenRouter, from its public price list: that, not the tier's worst rung, is what the product is
  // charged in production (the gateway reads the charge off the answer), so a job's budget lasts here as long as it lasts there.
  const live = (await catalog()).get(asked);
  return live ? { claude: tier.claude, ...live } : tier;
}

let prices: Promise<Map<string, { usdPerMIn: number; usdPerMOut: number }>> | null = null;
function catalog(): Promise<Map<string, { usdPerMIn: number; usdPerMOut: number }>> {
  prices ??= (async () => {
    const out = new Map<string, { usdPerMIn: number; usdPerMOut: number }>();
    try {
      const res = await realFetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(15_000) });
      const j = (await res.json()) as { data?: Array<{ id?: string; pricing?: { prompt?: string; completion?: string } }> };
      for (const m of j.data ?? []) {
        const i = Number(m.pricing?.prompt) * 1e6, o = Number(m.pricing?.completion) * 1e6;
        if (m.id && Number.isFinite(i) && Number.isFinite(o) && i > 0) out.set(m.id, { usdPerMIn: i, usdPerMOut: o });
      }
    } catch { /* no price list: the tier's own prices stand */ }
    return out;
  })();
  return prices;
}

type Completion = { model: string; choices: Array<{ message: { content: string; tool_calls?: Array<{ id: string; type: string; function: { name: string; arguments: string } }> }; finish_reason: string }>; usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number; cost: number } };

async function answer(body: Record<string, unknown>, signal?: AbortSignal): Promise<Completion> {
  const asked = String(body.model ?? "");
  const t0 = Date.now();
  const as = await standIn(asked);
  const dump = (what: string, v: unknown) => { if (process.env.DOOR_DUMP) appendFileSync(process.env.DOOR_DUMP, JSON.stringify({ what, n: doorCalls.length + 1, v }) + "\n"); };
  dump("asked", { model: asked, messages: body.messages });
  const r = (await claudeClient(KEY).chat.completions.create({ ...body, model: as.claude }, signal ? { signal } : undefined)) as Completion;
  const claudeUsd = r.usage.cost;
  if (as.usdPerMIn !== undefined) r.usage.cost = (r.usage.prompt_tokens * as.usdPerMIn + r.usage.completion_tokens * as.usdPerMOut!) / 1e6;
  r.model = asked || r.model;
  dump("answered", r.choices[0]?.message);
  doorCalls.push({ model: as.claude, asked, tokensIn: r.usage.prompt_tokens, tokensOut: r.usage.completion_tokens, usd: r.usage.cost, claudeUsd, ms: Date.now() - t0 });
  return { id: `door-${doorCalls.length}`, object: "chat.completion", created: Math.floor(t0 / 1000), ...r } as Completion;
}

/** A whole answer as the pieces of a stream: its words and tool calls, how it ended, then what it used. */
function pieces(r: Completion): Array<Record<string, unknown>> {
  const c = r.choices[0]!;
  const base = { id: (r as { id?: string }).id, object: "chat.completion.chunk", model: r.model };
  const delta = { role: "assistant", content: c.message.content, ...(c.message.tool_calls ? { tool_calls: c.message.tool_calls.map((t, index) => ({ index, ...t })) } : {}) };
  return [
    { ...base, choices: [{ index: 0, delta, finish_reason: null }] },
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: c.finish_reason }] },
    { ...base, choices: [], usage: r.usage },
  ];
}

if (KEY && !hasRouter) {
  process.env.OPENROUTER_API_KEY = "claude-door";
  process.env.NODE_USE_ENV_PROXY ??= "1"; // e2e/fetch.ts then uses the global fetch, which is the one stood in for below

  const proto = OpenAI.Chat.Completions.prototype as unknown as { create: (this: { _client: { baseURL: string } }, body: Record<string, unknown>, opts?: { signal?: AbortSignal }) => unknown };
  const sdkCreate = proto.create;
  proto.create = function (body, opts) {
    if (!/openrouter\.ai/.test(this._client?.baseURL ?? "")) return sdkCreate.call(this, body, opts);
    const whole = answer(body, opts?.signal);
    if (!body.stream) return whole;
    return whole.then((r) => ({ async *[Symbol.asyncIterator]() { yield* pieces(r); } }));
  };

  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (/^https:\/\/openrouter\.ai\/api\/v1\/key\b/.test(url)) return Response.json({ data: { label: "claude-door" } });
    if (!/^https:\/\/openrouter\.ai\/api\/v1\/chat\/completions/.test(url)) return realFetch(input, init);
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    try {
      const r = await answer(body, init?.signal ?? undefined);
      if (!body.stream) return Response.json(r);
      const sse = pieces(r).map((p) => `data: ${JSON.stringify(p)}\n\n`).join("") + "data: [DONE]\n\n";
      return new Response(sse, { headers: { "content-type": "text/event-stream" } });
    } catch (e) {
      const status = (e as { status?: number }).status ?? 502;
      return Response.json({ error: { message: String((e as Error).message), code: status } }, { status });
    }
  }) as typeof fetch;
  console.error("[claude-door] OpenRouter chat calls are answered by Claude's own API");
  process.on("exit", () => {
    const sum = (f: (c: (typeof doorCalls)[number]) => number) => doorCalls.reduce((n, c) => n + f(c), 0);
    console.error(`[claude-door] ${doorCalls.length} calls: Claude charged about $${sum((c) => c.claudeUsd).toFixed(3)}; as the product's own models it is $${sum((c) => c.usd).toFixed(3)}`);
  });
}
