/**
 * THE TOKEN LOG (src/usage/tokens.ts) AND ITS SCREENS (screens/you/tokens.ts):
 *
 *   - a call is put under its task: a Xode job by what was asked, else the part of X0 Bot its purpose names
 *   - under its request: the app request's id, a job's step, or for work with neither, the part and the minute
 *   - a call whose person is not known yet waits for its request to name them, two minutes at most; then it is dropped
 *   - OpenRouter calls outside the gateway reach it through openRouterUsd; no words are ever kept, only counts
 *   - today and this month in the person's time zone; tasks the biggest first; a task's requests the newest first; a request's calls in order
 *   - the routes are the person's own; the screens draw on the phone and the window, lint-clean, with no amount of money
 */
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const UID = "00000000-0000-4000-8000-00000000aaaa";
vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
vi.mock("../src/auth/supabase.js", async (orig) => ({
  ...(await orig<typeof import("../src/auth/supabase.js")>()),
  supabase: () => null,
  resolveUser: async (a: string | undefined) => (a === "Bearer good" ? { id: UID, email: "aanya@example.in" } : null),
}));

const T = await import("../src/usage/tokens.js");
const { inCostTally, noteCostUser, openRouterUsd, setTokenListener } = await import("../src/usage/cost.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { IST, fakeDeps } = await import("../src/experience/bots/fixtures.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { short } = await import("../src/experience/bots/screens/you/tokens.js");

// 1 Dec 2026, 12:00 in India (06:30 UTC)
const NOW = Date.UTC(2026, 11, 1, 6, 30);
let store: InstanceType<typeof T.MemoryTokenStore>;
let clock = NOW;

beforeEach(() => {
  store = new T.MemoryTokenStore();
  T.setTokenStoreForTests(store);
  clock = NOW;
  T.resetTokensForTests(() => clock);
});
afterEach(() => { T.setTokenStoreForTests(null); setTokenListener(null); });

describe("what a call was for", () => {
  it("puts a Xode job under what was asked, anything else under its part of X0 Bot", () => {
    expect(T.taskOf("work.plan", { id: "j1", label: "Fix the cart total on checkout" })).toEqual({ key: "job:j1", label: "Xode: Fix the cart total on checkout" });
    expect(T.taskOf("cinema.watch.describe")).toEqual({ key: "f:watch", label: "Video checks" });
    expect(T.taskOf("cinema.eye")).toEqual({ key: "f:cinema", label: "Cinema" });
    expect(T.taskOf("ask.decide").label).toBe("Ask");
    expect(T.taskOf("keybot").label).toBe("Keylessbord");
    expect(T.taskOf("wall.mind").label).toBe("Wall");
    expect(T.taskOf("something.new").key).toBe("f:other");
  });

  it("says what a call did from its purpose", () => {
    expect(T.stepWords("cinema.watch.describe")).toBe("Watch describe");
    expect(T.stepWords("keybot")).toBe("Keybot");
    expect(T.stepWords("front.code_answer")).toBe("Code answer");
  });

  it("starts today and the month at midnight in the person's time zone", () => {
    const w = T.windowsOf(NOW, IST);
    expect(new Date(w.day + IST * 60_000).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(new Date(w.month + IST * 60_000).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    // 23:00 UTC on 30 Nov is already 1 Dec in India
    expect(new Date(T.windowsOf(Date.UTC(2026, 10, 30, 23), IST).day + IST * 60_000).toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("recording", () => {
  it("groups a request's calls under its id, and writes them once the request has named its person", async () => {
    await inCostTally(async () => {
      T.recordTokens({ purpose: "ask.decide", model: "m1", tokensIn: 1000, tokensOut: 200, cached: 5000, reasoning: 50 });
      T.recordTokens({ purpose: "talk.reply", model: "m2", tokensIn: 300, tokensOut: 100 });
      expect(await T.flushTokens(store)).toBe(0);      // nobody named yet: they wait
      noteCostUser(UID);
    });
    expect(await T.flushTokens(store)).toBe(2);
    const [a, b] = store.rows;
    expect(a!.request_id).toBe(b!.request_id);
    expect(a!.request_id).toMatch(/^r:[0-9a-f]{16}$/);
    expect(a!.tokens_cached).toBe(1000);              // never more than was read
    expect(a!.tokens_reasoning).toBe(50);
    expect(Object.keys(a!).sort()).toEqual(["at_ms", "id", "model", "purpose", "request_id", "task_key", "task_label", "tokens_cached", "tokens_in", "tokens_out", "tokens_reasoning", "user_id"]);
  });

  it("puts a job's call under its step, and drops what never found its person after two minutes", async () => {
    T.recordTokens({ userId: UID, purpose: "work.plan", model: "m", tokensIn: 10, tokensOut: 5, job: { id: "j9", label: "Add dark mode", step: 3 } });
    T.recordTokens({ purpose: "notes", model: "m", tokensIn: 10, tokensOut: 5 });       // no request, no person
    expect(await T.flushTokens(store)).toBe(1);
    expect(store.rows[0]).toMatchObject({ task_key: "job:j9", task_label: "Xode: Add dark mode", request_id: "job:j9:3" });
    clock += 121_000;
    expect(await T.flushTokens(store)).toBe(0);
    clock += 1;
    expect(await T.flushTokens(store)).toBe(0);
  });

  it("hears OpenRouter calls outside the gateway, and ignores a call with no tokens", async () => {
    T.startTokenLog({ store })();          // the listener on, then the timers off again (the stop also flushes)
    setTokenListener((t) => T.recordTokens({ ...t, userId: UID }));
    openRouterUsd({ usage: { prompt_tokens: 40, completion_tokens: 8, cost: 0.0001 } }, { where: "keybot", model: "fast" });
    openRouterUsd({ usage: {} }, { where: "keybot", model: "fast" });
    await T.flushTokens(store);
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ task_label: "Keylessbord", tokens_in: 40, tokens_out: 8 });
  });
});

async function seed() {
  const day = 3_600_000;
  const rows: Array<Partial<import("../src/usage/tokens.js").TokenUse>> = [
    { task_key: "job:j1", task_label: "Xode: Fix checkout", request_id: "job:j1:0", purpose: "work.plan", tokens_in: 9000, tokens_out: 1000, at_ms: NOW - 2 * day },
    { task_key: "job:j1", task_label: "Xode: Fix checkout", request_id: "job:j1:1", purpose: "agent.work", tokens_in: 20000, tokens_out: 4000, at_ms: NOW - day },
    { task_key: "f:talk", task_label: "Talk", request_id: "r:a", purpose: "talk.reply", tokens_in: 500, tokens_out: 300, at_ms: NOW - 60_000 },
    { task_key: "f:talk", task_label: "Talk", request_id: "r:a", purpose: "talk.look", tokens_in: 100, tokens_out: 50, at_ms: NOW - 30_000 },
    // last month: not counted
    { task_key: "f:talk", task_label: "Talk", request_id: "r:old", purpose: "talk.reply", tokens_in: 99999, tokens_out: 1, at_ms: Date.UTC(2026, 10, 15) },
    // someone else's
    { task_key: "f:talk", task_label: "Talk", request_id: "r:b", purpose: "talk.reply", tokens_in: 7, tokens_out: 7, at_ms: NOW, user_id: "someone-else" },
  ];
  await store.insert(rows.map((r, i) => ({ id: `t${i}`, user_id: UID, model: "m", tokens_cached: 0, tokens_reasoning: 0, ...r }) as never));
}

describe("reading", () => {
  it("adds up today and this month, and lists the month's tasks, the biggest first", async () => {
    await seed();
    const s = await T.tokenSummary(UID, IST, store);
    expect(s.month).toEqual({ tokens: 34950, tokensIn: 29600, tokensOut: 5350, calls: 4 });
    // 12:00 in India: the job's calls of 10:30 and 11:30 count as today
    expect(s.today.tokens).toBe(34950);
    expect(s.tasks.map((t) => [t.label, t.tokens, t.requests])).toEqual([["Xode: Fix checkout", 34000, 2], ["Talk", 950, 1]]);
  });

  it("opens a task into its requests, the newest first, and a request into its calls, in order", async () => {
    await seed();
    const t = (await T.tokenTask(UID, "job:j1", IST, store))!;
    expect(t.requests.map((r) => [r.id, r.tokens, r.what])).toEqual([["job:j1:1", 24000, "Work"], ["job:j1:0", 10000, "Plan"]]);
    const r = (await T.tokenRequest(UID, "r:a", store))!;
    expect(r.calls.map((c) => c.what)).toEqual(["Reply", "Look"]);
    expect(r.total.tokens).toBe(950);
    expect(await T.tokenRequest(UID, "r:b", store)).toBeNull();        // not theirs
    expect(await T.tokenTask(UID, "f:nothing", IST, store)).toBeNull();
  });

  it("keeps 90 days", async () => {
    await seed();
    clock = NOW + 91 * 86_400_000;
    expect(await store.sweep(clock - T.KEEP_DAYS * 86_400_000)).toBe(6);
  });
});

describe("the routes", () => {
  it("are the person's own and check what they are asked", async () => {
    await seed();
    const { registerBotsYouRoutes } = await import("../src/routes/bots/botsYou.js");
    const app = Fastify();
    registerBotsYouRoutes(app, { rateLimit: { max: 1000, timeWindow: 60_000 }, bots: null, jobs: null, connectors: null } as never);
    const get = (url: string, auth = "Bearer good") => app.inject({ method: "GET", url, headers: { authorization: auth } });
    expect((await get("/v1/you/tokens?tz=330", "Bearer bad")).statusCode).toBe(401);
    const s = (await get("/v1/you/tokens?tz=330")).json();
    expect(s.month.tokens).toBe(34950);
    expect((await get("/v1/you/tokens/task?key=job:j1&tz=330")).json().requests).toHaveLength(2);
    expect((await get("/v1/you/tokens/task?key=../x")).statusCode).toBe(400);
    expect((await get("/v1/you/tokens/request?id=r:a")).json().calls).toHaveLength(2);
    expect((await get("/v1/you/tokens/request?id=r:b")).statusCode).toBe(404);
    await app.close();
  });
});

// ===================================================================== the screens

const SUMMARY = {
  today: { tokens: 950, tokensIn: 600, tokensOut: 350, calls: 2 }, month: { tokens: 34950, tokensIn: 29600, tokensOut: 5350, calls: 4 },
  tasks: [{ key: "job:j1", label: "Xode: Fix checkout", tokens: 34000, tokensIn: 29000, tokensOut: 5000, calls: 2, requests: 2, lastMs: NOW }, { key: "f:talk", label: "Talk", tokens: 950, tokensIn: 600, tokensOut: 350, calls: 2, requests: 1, lastMs: NOW }],
};
const TASK = { key: "job:j1", label: "Xode: Fix checkout", total: SUMMARY.tasks[0], requests: [{ id: "job:j1:1", tokens: 24000, tokensIn: 20000, tokensOut: 4000, calls: 1, firstMs: NOW, lastMs: NOW, what: "Work", models: ["m"] }] };
const REQUEST = { id: "job:j1:1", taskKey: "job:j1", taskLabel: "Xode: Fix checkout", total: { tokens: 24000, tokensIn: 20000, tokensOut: 4000, calls: 1 }, calls: [{ atMs: NOW, what: "Work", model: "anthropic/claude-sonnet-5.5", tokensIn: 20000, tokensOut: 4000, cached: 12000, reasoning: 800 }] };
const USAGE = { plan: { name: "Free", windows: false }, stretch: { used: 0.3, resetsAt: NOW + 86_400_000 }, month: { used: 0.3, resetsAt: NOW + 86_400_000 }, state: "ok" };
const API = {
  "GET /v1/you/usage?tz=330": { usage: USAGE, near: null, out: null, how: "" },
  "GET /v1/you/tokens?tz=330": SUMMARY,
  "GET /v1/you/tokens/task?key=job%3Aj1&tz=330": TASK,
  "GET /v1/you/tokens/request?id=job%3Aj1%3A1": REQUEST,
};
const build = (screenId: string, client: "phone" | "desktop", params?: Record<string, string>, api: Record<string, unknown> = API) => buildBotsScreen({
  screenId, client, tzOffsetMinutes: IST, user: { id: UID, name: "Aanya Rao" }, can: new Set(["BotsKit"]), desk: { pages: client === "desktop", notes: false }, ...(params ? { params } : {}),
}, fakeDeps({ api, now: NOW } as never));
const texts = (root: unknown) => walk(root as never).map((n) => String((n as { props?: { content?: unknown } }).props?.content ?? ""));

describe.each(["phone", "desktop"] as const)("the token screens on the %s", (client) => {
  it("Usage shows today and this month, the biggest tasks, and a way into them", async () => {
    const s = await build("bots.usage", client);
    expect(lintTree(s.root!)).toEqual([]);
    const t = texts(s.root);
    expect(t).toEqual(expect.arrayContaining(["Tokens", "950", "35k", "tokens today", "tokens this month", "Xode: Fix checkout", "See tokens by task"]));
    expect(t.join(" ")).not.toMatch(/₹|\$|paise|rupee/i);
  });

  it("the tasks, a task's requests, and a request's calls with exact numbers", async () => {
    const tasks = await build("bots.usage.tokens", client);
    expect(lintTree(tasks.root!)).toEqual([]);
    expect(texts(tasks.root)).toEqual(expect.arrayContaining(["This month, by task", "Talk"]));
    const task = await build("bots.usage.task", client, { k: "job:j1" });
    expect(lintTree(task.root!)).toEqual([]);
    expect(texts(task.root)).toEqual(expect.arrayContaining(["Requests", "Work", "24k"]));
    const req = await build("bots.usage.request", client, { r: "job:j1:1" });
    expect(lintTree(req.root!)).toEqual([]);
    const words = texts(req.root).join(" | ");
    expect(words).toContain("24,000 tokens");
    expect(words).toContain("20,000 in (12,000 cached)");
    expect(words).toContain("4,000 out (800 thinking)");
  });

  it("says so when there is nothing, or it could not be read", async () => {
    expect(texts((await build("bots.usage.tokens", client, undefined, { "GET /v1/you/tokens?tz=330": { ...SUMMARY, tasks: [] } })).root).join(" ")).toContain("No tokens yet this month");
    expect(texts((await build("bots.usage.tokens", client, undefined, {})).root).join(" ")).toContain("couldn't be read");
    expect(texts((await build("bots.usage.request", client, { r: "nope" }, {})).root).join(" ")).toContain("not there any more");
  });
});

describe("numbers", () => {
  it("are short in lists", () => {
    expect([short(980), short(1234), short(12_400), short(999_999), short(1_200_000), short(34_000_000)]).toEqual(["980", "1.2k", "12k", "1M", "1.2M", "34M"]);
  });
});
