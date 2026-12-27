/**
 * WHAT KEEPS ACTIVITIES TRUE BETWEEN TWO LOOKS AT IT, outside its own files:
 *
 *   TAKING A ROW OFF    every row of the list can be taken off, whatever kind of work it is, and nothing else is taken for a row (src/you/settings.ts)
 *   THE COMPUTER        a task asked for or moved on tells the person's open screens (src/computer/index.ts)
 *   THE EVENING LINE    "3 things done, 1 needs you." counts what the tab shows, once an evening (src/you/push.ts, src/routes/bots/botsYou.ts)
 *
 * What a write redraws is live-writes; the worker's mail is mail-routes; a to-do ticked elsewhere is plan-ease.
 */
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
});
vi.mock("../src/auth/supabase.js", async (orig) => ({
  ...(await orig<typeof import("../src/auth/supabase.js")>()),
  supabase: () => null,
  resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; },
}));

import { resetAreaTablesForTests } from "../src/botsBots/index.js";
import { calendar, resetCalendarForTests } from "../src/calendar/service.js";
import { liveComputerTasks } from "../src/computer/index.js";
import { MemoryComputerTaskStore, resetComputerTaskStoreForTests, computerTaskStore, type ComputerTask } from "../src/computer/tasks.js";
import type { ActivitiesAllAnswer } from "../src/routes/bots/botsActivities.js";
import { registerBotsYouRoutes } from "../src/routes/bots/botsYou.js";
import { initPush } from "../src/push/index.js";
import { MemoryPushStore } from "../src/push/store.js";
import { Spending } from "../src/you/limits.js";
import { setTalkChat } from "../src/botsBots/chat.js";
import { startSummaries } from "../src/you/push.js";
import { DEFAULT_SETTINGS, withCleared } from "../src/you/settings.js";
import { MemoryYouStore, setYouStoreForTests } from "../src/you/store.js";
import { ACTIVITIES_API, ACTIVITIES_BUSY_API, ACTIVITIES_CODE_API, ACTIVITY_ONE } from "../scripts/bots-render/samples/activities.js";

const IST = 330, MIN = 60_000, H = 60 * MIN;
const U = "00000000-0000-4000-8000-00000000aaaa";

describe("taking a row off", () => {
  const earlier = (api: Record<string, unknown>) => (api["GET /v1/botsapp/activities/all?part=earlier&tz=330"] as ActivitiesAllAnswer).earlier!;
  const cleared = (id: string) => withCleared(structuredClone(DEFAULT_SETTINGS), id)?.privacy.cleared;

  it("works for every row there is, on somebody's day at home, a salon's and a programmer's, and on the page of one", () => {
    const rows = [ACTIVITIES_API, ACTIVITIES_BUSY_API, ACTIVITIES_CODE_API].flatMap(earlier);
    expect(rows.length).toBeGreaterThan(20);
    for (const id of [...rows.map((x) => x.id), ...Object.values(ACTIVITY_ONE).filter((x) => Object.keys(x.api).length && !x.params.id.startsWith("code:")).map((x) => x.params.id)]) expect(cleared(id), id).toEqual([id]);
    // Every kind that can have been finished, by the name its row goes by.
    for (const k of ["job", "task", "pay", "run", "computer", "site", "order", "film", "picture", "scene", "subs", "dub", "watch", "page", "bot", "meeting", "note", "room", "rcall", "vcall", "maild", "todo", "capture", "follow", "call"]) expect(cleared(`${k}:x1`), k).toEqual([`${k}:x1`]);
  });

  it("takes nothing else for a row: what waits for an answer, a fold of several, a strange word", () => {
    for (const id of ["need:t1", "upi:t1", "late", "fold:2026-10-28:todo", "routine:r1", "mail:b1:7", "code:s1", "", "job:", "job:a b", "../x", `job:${"x".repeat(81)}`]) expect(withCleared(structuredClone(DEFAULT_SETTINGS), id), id).toBeNull();
  });
});

describe("a task for the computer", () => {
  it("tells the person's screens when it is asked for and each time it moves on, and not when it had moved already", async () => {
    const heard: Array<[string, string[]]> = [];
    const store = liveComputerTasks(new MemoryComputerTaskStore(), (u, t) => heard.push([u, t]));
    const t: ComputerTask = { id: "c1", userId: U, goal: "Print the price list", source: "phone", state: "waiting", runId: null, result: "", why: "", createdAt: 1, startedAt: null, endedAt: null, updatedAt: 1 };
    await store.add(t);
    expect(await store.move(U, "c1", ["waiting"], { state: "running", startedAt: 2 }, 2)).toMatchObject({ state: "running" });
    expect(await store.move(U, "c1", ["waiting"], { state: "cancelled" }, 3)).toBeNull();
    expect(heard).toEqual([[U, ["activity"]], [U, ["activity"]]]);
    // Reading it says nothing.
    expect([(await store.get(U, "c1"))?.state, (await store.list(U, ["running"])).length, (await store.recent(U)).length]).toEqual(["running", 1, 1]);
    expect(heard).toHaveLength(2);
  });
});

describe("the evening line", () => {
  let app: ReturnType<typeof Fastify>;
  let tasks: unknown[] = [];
  beforeEach(async () => {
    tasks = [];
    resetAreaTablesForTests(); resetCalendarForTests(); resetComputerTaskStoreForTests(new MemoryComputerTaskStore()); setYouStoreForTests(new MemoryYouStore());
    app = Fastify();
    const connectors = { tasks: { list: async () => tasks }, store: { getTask: async () => null, listAudit: async () => [] } } as never;
    registerBotsYouRoutes(app, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } }, bots: null, code: null, jobs: null, connectors, media: null, artifacts: null });
    await app.ready();
  });
  afterEach(async () => { vi.useRealTimers(); await app.close(); setYouStoreForTests(null); });
  const line = async () => (await app.inject({ method: "GET", url: "/v1/you/notify?tz=330", headers: { authorization: `Bearer ${U}` } })).json() as { today: { done: number; needs: number }; line: string | null };

  it("counts what the tab shows: done today, whatever did it, and what waits; not yesterday's, and not a to-do that is late", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 9, 28, 12, 30), toFake: ["Date"] });
    expect((await line()).line).toBeNull();
    const cal = calendar();
    const add = async (title: string, day?: string) => (await cal.addTask(U, { title, ...(day ? { day } : {}), tz: IST })).id;
    await cal.tickTask(U, await add("Buy milk"), true);
    await cal.tickTask(U, await add("Call the school"), true);
    const c = (id: string, endedAt: number): ComputerTask => ({ id, userId: U, goal: "Print the price list", source: "phone", state: "done", runId: null, result: "", why: "", createdAt: endedAt - H, startedAt: null, endedAt, updatedAt: endedAt });
    await computerTaskStore().add(c("today", Date.now() - H));
    await computerTaskStore().add(c("yesterday", Date.now() - 24 * H));
    // Late: theirs to do whenever they like, and a line about it every evening would nag.
    await add("Fix the shelf", "2026-10-26");
    const j = await line();
    expect([j.today.done, j.today.needs, j.line]).toEqual([3, 0, "3 things done."]);
    // A change in an app waits for their yes.
    tasks = [{ id: "a1", state: "waiting", title: "tell Riya", steps: [{ at: Date.now(), text: "Waiting for you: send message in Gmail" }], approval: { id: "x", connector: "gmail", tool: "send", risk: "send", preview: "Send message to Riya" }, createdAt: Date.now(), updatedAt: Date.now() }];
    expect((await line()).line).toBe("3 things done, 1 needs you.");
    // So does a payment asked for in Talk, which only its turn knows of.
    setTalkChat({ recent: async () => [{ id: "t1", role: "bot", text: "Here you go.", at: Date.now() - H, opens: [], approvals: [], paise: 0, did: { upi: "upi://pay?pa=riya@okbank&pn=Riya&tn=Gas%20cylinder" } }] } as never);
    const paying = await line();
    setTalkChat(null);
    expect(paying.today.needs).toBe(2);
  });

  it("is counted once in an evening however often the clock looks, sent once, and counted again the next; a day that could not be read is tried again", async () => {
    // Half past eight in the evening in India, five minutes early.
    vi.useFakeTimers({ now: Date.UTC(2026, 9, 28, 14, 55), toFake: ["Date", "setInterval", "clearInterval"] });
    const store = new MemoryYouStore();
    const S = structuredClone(DEFAULT_SETTINGS);
    await store.putSettings(U, { ...S, notify: { ...S.notify, summary: true, summaryAt: 20 * 60 + 30 } }, Date.now());
    const spending = new Spending({ store, jobs: null });
    const engine = initPush({ store: new MemoryPushStore(), sender: { send: async (m: unknown[]) => m.map(() => ({ status: "ok" as const, id: "t" })), receipts: async () => ({}) } as never })!;
    const sent = vi.spyOn(engine, "notify").mockResolvedValue(undefined as never);
    let asked = 0;
    const stop = startSummaries({ spending, count: async () => { asked += 1; if (asked === 1) throw new Error("down"); return { done: 5, needs: 1 }; } });
    try {
      await vi.advanceTimersByTimeAsync(5 * MIN);
      expect([asked, sent.mock.calls.length]).toEqual([1, 0]);
      await vi.advanceTimersByTimeAsync(20 * MIN);
      expect([asked, sent.mock.calls.length, sent.mock.calls[0]?.[1]]).toEqual([2, 1, { kind: "bots_summary", key: "2026-10-28", vars: { time: "8:30 pm", line: "5 things done, 1 needs you." } }]);
      await vi.advanceTimersByTimeAsync(24 * H);
      expect([asked, sent.mock.calls.length, (sent.mock.calls[1]?.[1] as { key?: string } | undefined)?.key]).toEqual([3, 2, "2026-10-29"]);
    } finally { stop(); sent.mockRestore(); }
  });

  it("set for just before midnight it comes every night, about that day; and one that could not be counted or sent is tried again", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 28, 18, 12)); // 11:42 pm in India
    const store = new MemoryYouStore();
    const S = await store.getSettings(U);
    await store.putSettings(U, { ...S, notify: { ...S.notify, summary: true, summaryAt: 23 * 60 + 45 } }, Date.now());
    const engine = initPush({ store: new MemoryPushStore(), sender: { send: async (m: unknown[]) => m.map(() => ({ status: "ok" as const, id: "t" })), receipts: async () => ({}) } as never })!;
    const sent = vi.spyOn(engine, "notify").mockResolvedValue(undefined as never);
    sent.mockRejectedValueOnce(new Error("down"));
    const days: string[] = [];
    let n = 0;
    const stop = startSummaries({ spending: new Spending({ store, jobs: null }), count: async (_u, at) => { days.push(new Date(at.now + IST * MIN).toISOString().slice(0, 10)); n += 1; return n === 1 ? { done: 0, needs: 0, part: true } : { done: 5, needs: 0 }; } });
    try {
      await vi.advanceTimersByTimeAsync(3 * 24 * H);
      expect(sent.mock.calls.map((x) => (x[1] as { key: string }).key)).toEqual(["2026-10-28", "2026-10-28", "2026-10-29", "2026-10-30"]);
      expect(days).toEqual(["2026-10-28", "2026-10-28", "2026-10-28", "2026-10-29", "2026-10-30"]);
    } finally { stop(); sent.mockRestore(); }
  });
});
