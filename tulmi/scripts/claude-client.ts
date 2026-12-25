/**
 * CLAUDE'S OWN API, SHAPED AS THE GATEWAY'S CLIENT, FOR THE LIVE SCRIPTS (wall-live.ts, eval-prompts.ts).
 *
 * The product only knows OpenRouter. These scripts can be pointed at a Claude API key instead: this takes a request in
 * OpenRouter's form (system and user messages, pictures, tools), sends it to Claude's Messages API, and answers in
 * OpenRouter's form, with a cost worked out from the tokens so the gateway's paise mean something.
 *
 *   claudeKey()        the key, from ANTROPIC_API_KEY (as it is spelled in the cloud environment), TAILZU_ANTHROPIC_KEY or ANTHROPIC_API_KEY
 *   claudeTiers()      CODE_MODEL_TIERS with one Claude model a tier: Haiku for the small ones, Sonnet for code and plans
 *   claudeClient()     the client
 *
 * Thinking is turned off: left on, a small call spends all it may write on thinking and says nothing.
 */
export const claudeKey = (): string => process.env.ANTROPIC_API_KEY ?? process.env.TAILZU_ANTHROPIC_KEY ?? process.env.ANTHROPIC_API_KEY ?? "";

const SMALL = process.env.CLAUDE_MODEL ?? "claude-haiku-5-5";
const BIG = process.env.CLAUDE_BIG_MODEL ?? "claude-sonnet-5-5";
/** Dollars a million tokens, in and out: for the paise a call is said to cost. Estimates; the Console has the bill. */
const priceOf = (model: string): { in: number; out: number } => (/haiku-5/.test(model) ? { in: 0.1, out: 0.5 } : /haiku/.test(model) ? { in: 1, out: 5 } : /sonnet-5/.test(model) ? { in: 2, out: 10 } : { in: 5, out: 25 });
const PRICE: Record<string, { in: number; out: number }> = { [SMALL]: priceOf(SMALL), [BIG]: priceOf(BIG) };

export function claudeTiers(): string {
  const small = { models: [`anthropic/${SMALL}`], usdPerMIn: PRICE[SMALL]!.in, usdPerMOut: PRICE[SMALL]!.out };
  const big = { models: [`anthropic/${BIG}`], usdPerMIn: PRICE[BIG]!.in, usdPerMOut: PRICE[BIG]!.out };
  return JSON.stringify({ tiny: small, cheap: small, vision: small, code: big, strong: big, review: big });
}

type Part = { type?: string; text?: string; image_url?: { url?: string } };
const block = (p: Part): Record<string, unknown> | null => {
  if (typeof p?.text === "string") return p.text ? { type: "text", text: p.text } : null;
  const url = p?.image_url?.url;
  if (typeof url !== "string") return null;
  const data = /^data:([^;]+);base64,(.+)$/s.exec(url);
  return { type: "image", source: data ? { type: "base64", media_type: data[1], data: data[2] } : { type: "url", url } };
};
const blocks = (c: unknown): Array<Record<string, unknown>> => (typeof c === "string" ? (c ? [{ type: "text", text: c }] : []) : Array.isArray(c) ? c.map((p) => block(p as Part)).filter((b): b is Record<string, unknown> => !!b) : []);
const plain = (c: unknown): string => blocks(c).map((b) => (typeof b.text === "string" ? b.text : "")).join("");

export function claudeClient(key = claudeKey()) {
  return { chat: { completions: { create: async (body: Record<string, unknown>, opts?: { signal?: AbortSignal }) => {
    const model = String(body.model ?? "").replace(/^anthropic\//, "") || SMALL;
    const msgs = (body.messages as Array<Record<string, any>>) ?? [];
    const out: Array<{ role: "user" | "assistant"; content: Array<Record<string, unknown>> }> = [];
    const push = (role: "user" | "assistant", content: Array<Record<string, unknown>>) => {
      if (!content.length) return;
      const last = out[out.length - 1];
      if (last && last.role === role) last.content.push(...content); else out.push({ role, content });
    };
    for (const m of msgs) {
      if (m.role === "system") continue;
      if (m.role === "tool") push("user", [{ type: "tool_result", tool_use_id: String(m.tool_call_id ?? ""), content: plain(m.content) || "(nothing)" }]);
      else if (m.role === "assistant") push("assistant", [...blocks(m.content), ...((m.tool_calls as any[]) ?? []).map((t) => ({ type: "tool_use", id: String(t.id), name: t.function?.name, input: JSON.parse(t.function?.arguments || "{}") }))]);
      else push("user", blocks(m.content));
    }
    const tools = (body.tools as any[] | undefined)?.map((t) => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters }));
    const choice = body.tool_choice;
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", ...(opts?.signal ? { signal: opts.signal } : {}),
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        // The small model takes "disabled"; the big one has no such setting and asks for "between_tools", which is its way of not thinking before it answers.
        model, max_tokens: Number(body.max_tokens) || 1024, thinking: { type: /haiku/.test(model) ? "disabled" : "between_tools" },
        system: msgs.filter((m) => m.role === "system").map((m) => plain(m.content)).join("\n\n"),
        messages: out,
        ...(tools?.length ? { tools, tool_choice: choice === "required" ? { type: "any" } : choice && typeof choice === "object" ? { type: "tool", name: (choice as any).function?.name } : { type: "auto" } } : {}),
      }),
    });
    const j = (await res.json()) as { content?: Array<Record<string, any>>; usage?: { input_tokens?: number; output_tokens?: number }; stop_reason?: string; stop_details?: { category?: string }; error?: { message?: string } };
    if (process.env.LIVE_DEBUG) console.log("claude said", JSON.stringify(j).slice(0, 600));
    if (!res.ok) throw Object.assign(new Error(`claude: ${res.status} ${j.error?.message ?? ""}`.slice(0, 300)), { status: res.status });
    if (j.stop_reason === "refusal") refusals.push(j.stop_details?.category ?? "refusal");
    const tin = j.usage?.input_tokens ?? 0, tout = j.usage?.output_tokens ?? 0;
    const price = PRICE[model] ?? PRICE[SMALL]!;
    const calls = (j.content ?? []).filter((p) => p.type === "tool_use").map((p) => ({ id: p.id, type: "function", function: { name: p.name, arguments: JSON.stringify(p.input ?? {}) } }));
    return {
      model: `anthropic/${model}`, provider: "Anthropic",
      choices: [{ message: { role: "assistant", content: (j.content ?? []).map((p) => (p.type === "text" ? p.text ?? "" : "")).join(""), ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: j.stop_reason === "max_tokens" ? "length" : calls.length ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: tin, completion_tokens: tout, total_tokens: tin + tout, cost: (tin * price.in + tout * price.out) / 1e6 },
    };
  } } } };
}
/** The calls Claude refused outright (stop_reason "refusal"), by category, since the client was made. */
export const refusals: string[] = [];
