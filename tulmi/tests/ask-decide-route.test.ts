/**
 * POST /v1/ask/decide, the door to the one key's brain: what it decided is kept a moment for Ask, never from a private window; it
 * answers inside the installed app's wait however slow the person's context is; and when no model answered it leaves the choice to the
 * app's own word lists.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });
vi.mock("../src/auth/supabase.js", async (orig) => ({ ...(await orig<object>()), resolveUser: async () => ({ id: "u1" }) }));
const brain = vi.hoisted(() => ({ input: null as Record<string, any> | null, deps: null as Record<string, any> | null, answer: {} as Record<string, any> }));
vi.mock("../src/askDecide/index.js", async (orig) => ({
  ...(await orig<object>()),
  decideAsk: async (i: Record<string, any>, _u: string, d: Record<string, any>) => {
    brain.input = i; brain.deps = d;
    return { do: "task", goal: i.words, screen: false, web: false, chat: false, depth: "quick", sure: 0.9, risk: "none", needs: [], missing: [], by: "model", reasons: [], paise: 0, ...brain.answer };
  },
}));
const { registerAskDecideRoutes, ANSWER_MS } = await import("../src/routes/ask/askDecide.js");
const { resetKeptDecisionsForTests, takeDecision } = await import("../src/askDecide/kept.js");

const post = async (payload: Record<string, unknown>, deps: Record<string, unknown> = {}) => {
  const app = Fastify();
  registerAskDecideRoutes(app, { rateLimit: { rateLimit: { max: 100, timeWindow: 60_000 } }, bots: null, context: null, ...deps } as never);
  const r = await app.inject({ method: "POST", url: "/v1/ask/decide", headers: { authorization: "Bearer u1" }, payload });
  return { status: r.statusCode, body: r.json() as Record<string, any> };
};

beforeEach(() => { brain.answer = {}; resetKeptDecisionsForTests(); });

describe("POST /v1/ask/decide", () => {
  it("keeps what it decided for Ask, by the words and by the goal", async () => {
    brain.answer = { do: "answer", screen: true, goal: "What does this error on the checkout page mean" };
    expect((await post({ words: "what does it mean", field: null })).body.do).toBe("answer");
    expect(takeDecision("u1", "what does this error on the checkout page mean")).toEqual({ do: "answer", screen: true, depth: "quick" });
  });

  it("keeps nothing from a private window, nothing that is typed, and no guess", async () => {
    await post({ words: "open spotify", field: null, privateWindow: true });
    expect(takeDecision("u1", "open spotify")).toBeNull();
    brain.answer = { do: "write" };
    await post({ words: "see you at eight", field: {} });
    expect(takeDecision("u1", "see you at eight")).toBeNull();
    brain.answer = { do: "answer", by: "fallback" };
    await post({ words: "open notes", field: null });
    expect(takeDecision("u1", "open notes")).toBeNull();
  });

  it("no model answered: do is null, so the app uses its own lists, and says why", async () => {
    brain.answer = { do: "answer", by: "fallback", reasons: ["cheap:late", "no_text_box"] };
    expect(await post({ words: "take notes", field: null })).toMatchObject({ status: 200, body: { do: null, by: "fallback", reasons: ["cheap:late", "no_text_box"] } });
  });

  it("a slow context is left out, and the brain is told how long is left of the app's wait", async () => {
    const slow = { for: () => new Promise(() => {}), keepAsk: async () => false };
    const bots = { defs: async () => [{ slug: "code", name: "Xode", purpose: "Code" }] };
    const r = await post({ words: "ask Xode about this", field: null }, { context: slow, bots });
    expect(r.status).toBe(200);
    expect(brain.input).toMatchObject({ bots: [{ slug: "code", name: "Xode" }], boxUnsure: true });
    expect(brain.input!.context).toBeUndefined();
    expect(brain.deps!.byMs).toBeLessThan(ANSWER_MS - 500);
    expect(brain.deps!.byMs).toBeGreaterThan(1_000);
    await post({ words: "hello", field: {} });
    expect(brain.input!.boxUnsure).toBeUndefined();
  });
});
