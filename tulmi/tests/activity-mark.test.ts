/**
 * THE MARK ON THE TAB, AND WHAT IS UNDER IT. The mark is counted in one place (src/experience/bots/live.ts) and the page is read in another
 * (src/botsBots/activityRead.ts). Both are run here on the same records, through what the server runs, because a mark with nothing on the page to answer for it is a
 * riddle nobody can get rid of.
 *
 *   A JOB OF XODE'S      its question or its yes, a helper's too, however old
 *   A CONNECTED APP      its yes, for the hour it is good for, and not a minute longer in either place
 *   A SHARE OF THE PLAN  whoever asks for one, only while sharing is on
 *   A JOB'S OWN WORDS    on the page are the person's, out of whatever its agent was told
 */
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

import { workJob } from "../src/botsBots/activityRead.js";
import type { WorkItem } from "../src/botsBots/activityWork.js";
import { botsAreaParts } from "../src/botsBots/index.js";
import { resetAreaTablesForTests } from "../src/botsBots/rows.js";
import { resetCalendarForTests } from "../src/calendar/service.js";
import type { AgentState, Waiting } from "../src/code/agent/types.js";
import { taskFor } from "../src/code/chat/handoff.js";
import { MemoryJobStore } from "../src/code/jobs/store.js";
import type { CodeJob, WaitingOn } from "../src/code/jobs/types.js";
import { MemoryComputerTaskStore, resetComputerTaskStoreForTests } from "../src/computer/tasks.js";
import { resetConfigForTests } from "../src/config.js";
import { MemoryConnectorStore, type Task } from "../src/connectors/store.js";
import { TaskService } from "../src/connectors/tasks.js";
import { botsDepsFor } from "../src/experience/bots/deps.js";
import { loadLive, type BotsLive } from "../src/experience/bots/live.js";
import type { ActivitiesAnswer } from "../src/routes/bots/botsActivities.js";
import { registerActivitiesRoutes } from "../src/routes/bots/botsActivities.js";
import { MemoryYouStore, setYouStoreForTests } from "../src/you/store.js";

const MIN = 60_000, H = 60 * MIN, D = 24 * H;
let U = "u-0", n = 0;
beforeEach(() => {
  U = `m-${++n}`;
  resetAreaTablesForTests();
  resetCalendarForTests();
  resetComputerTaskStoreForTests(new MemoryComputerTaskStore());
  setYouStoreForTests(new MemoryYouStore());
});
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });

const QUESTION = { kind: "question", from: "model", question: "Cash on delivery too?", at: 0 } as const satisfies Waiting;
const APPROVAL = { kind: "approval", for: "plan", action: "job.plan", faceId: false, summary: {}, approvalId: "ap", expiresAt: 0, at: 0 } as unknown as Waiting;
const state = (o: Partial<AgentState>): AgentState => ({ v: 1, phase: "work", task: "Open a shop", work: {}, ...o } as AgentState);

/** The parts under test over one person's records: the page's own route, and the reads every screen's mark is made from. */
async function rig(share?: { status?: number; body?: unknown }) {
  const jobs = new MemoryJobStore(), store = new MemoryConnectorStore();
  const connectors = { tasks: new TaskService({ store, hub: {} as never }), store } as never;
  const app: FastifyInstance = Fastify();
  let asked = 0;
  app.get("/v1/botsapp/bots/plan/share", async (_q, reply) => { asked++; return reply.code(share?.status ?? 404).send(share?.body ?? { code: "plan_share_off" }); });
  const bots = { list: async () => [], resolve: async () => null } as never;
  const parts = botsAreaParts({ bots, connectors: null });
  registerActivitiesRoutes(app, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } }, bots, code: null, jobs: jobs as never, connectors, media: null, artifacts: null }, { chat: parts.chat, trips: parts.trips });
  await app.ready();
  const auth = `Bearer ${U}`;
  const live = (): Promise<BotsLive> => loadLive(botsDepsFor({ bots: null, jobs: jobs as never, connectors, inject: (o) => app.inject(o as never) as never }, { id: U } as never, auth, 330), 330, U);
  const page = async (): Promise<ActivitiesAnswer> => (await app.inject({ method: "GET", url: "/v1/botsapp/activities?tz=330", headers: { authorization: auth } })).json() as ActivitiesAnswer;
  /** What each has: the ids the mark counts, in the page's own names, and the ids the page asks about. */
  const both = async (): Promise<{ mark: string[]; asks: string[]; page: ActivitiesAnswer }> => {
    const l = await live(), p = await page();
    expect(l.tab.needs).toBe(l.needs.length);
    return { mark: l.needs.map((x) => x.id.replace(/^planshare:/, "share:")).sort(), asks: p.needs.map((x) => x.id).sort(), page: p };
  };
  const job = async (o: { waitingOn?: WaitingOn | null; agent?: AgentState; ago?: number; state?: CodeJob["state"]; task?: string }): Promise<CodeJob> => {
    const at = Date.now() - (o.ago ?? 0);
    vi.useFakeTimers({ now: at, toFake: ["Date"] });
    try {
      const j = await jobs.createJob({ userId: U, projectId: "p1", branch: "b", task: (o.task ?? o.agent?.task ?? "Open a shop").slice(0, 500), budgetPaise: 0, agent: true } as never);
      return (await jobs.casJob(j.id, {}, { state: o.state ?? "waiting_for_you", waitingOn: o.waitingOn ?? null, ...(o.agent ? { checkpoint: { stepIndex: 0, headSha: "", notes: "", agent: o.agent as never } } : {}) }))!;
    } finally { vi.useRealTimers(); }
  };
  return { app, jobs, store, both, page, job, asked: () => asked };
}

const waits = async (store: MemoryConnectorStore, ago: number): Promise<Task> => {
  const t = await store.createTask(U, { runId: null, title: "tell the shop" } as never);
  const at = Date.now() - ago;
  return (await store.updateTask(U, t.id, {
    state: "waiting", steps: [{ at, text: "Waiting for you: create issue in Linear" }],
    approval: { id: "ap1", connector: "linear", tool: "create_issue", risk: "write", args: {}, preview: 'Create issue in Linear — title: "Card machine"', at } as never,
  }))!;
};

describe("a job of Xode's", () => {
  it("is under the mark whenever the mark counts it: a question or a yes, today's or last month's, the lead's or a helper's", async () => {
    for (const [name, ago] of [["today", H], ["last month", 40 * D]] as const) {
      U = `m-${++n}`;
      const r = await rig();
      const made: Record<string, string> = {};
      for (const [who, part] of [["own", undefined], ["helper", { parentId: "lead", id: 1, title: "Checkout page" }], ["repo", { parentId: "lead", id: 2, title: "Orders API", repo: true }]] as const) {
        for (const [waitingOn, waiting] of [["answer", QUESTION], ["approval", APPROVAL], ["budget", { kind: "budget", needPaise: 5, at: 0 }], ["paid", undefined], ["commit", undefined]] as const) {
          const j = await r.job({ waitingOn, ago, agent: state({ ...(waiting ? { waiting: waiting as Waiting } : {}), ...(part ? { part: part as never } : {}) }) });
          made[`job:${j.id}`] = `${who} ${waitingOn}`;
        }
      }
      const { mark, asks } = await r.both();
      expect(mark, name).toHaveLength(6);
      expect(mark.filter((id) => !asks.includes(id)).map((id) => made[id]), name).toEqual([]);
      // The page has more than the mark counts (a yes to a cost, to a commit, to more money), and never a helper's money, which is its lead's to ask for.
      expect(Object.keys(made).filter((id) => !asks.includes(id)).map((id) => made[id]), name).toEqual(["helper budget"]);
    }
  });

  it("asks its question in its own words with every answer it offers, and goes by what the person said, whoever wrote its task", async () => {
    const r = await rig();
    const options = ["A: src/cart.ts", "B: src/total.ts", "In both of them, because the shop's page and the till each work it out on their own", "None of these"];
    const text = "Where does this belong?\nA) src/cart.ts: the page\nB) src/total.ts: the till\nOr tell me another.";
    const task = taskFor({ located: { targets: [], related: [], tests: [], confidence: 1, used: {} } as never, question: "Why is the total wrong?", cites: [], summary: "" }, "Round the cart total to two decimals");
    const j = await r.job({ waitingOn: "answer", agent: state({ task, waiting: { kind: "question", from: "locate", question: text, options, at: 0 } }) });
    const row = (await r.page()).needs[0] as WorkItem;
    expect([row.id, row.title, row.ask, row.options, row.decide]).toEqual([`job:${j.id}`, "Round the cart total to two decimals", text, options, true]);
    expect(JSON.stringify(await r.page())).not.toMatch(/The person asked|What they say now|Why is the total wrong/);
  });

  it("is called what the person asked in the project's chat, not what the chat wrote for the agent; a bare yes is not a name", async () => {
    const r = await rig();
    const named = async (asked: string): Promise<string> => { const j = await r.job({ state: "running", agent: state({ task: "Add input[name=coupon] to CartForm and post it to /api/coupons", asked }) }); return workJob(j).task; };
    expect(await named("let people type a coupon in the cart")).toBe("let people type a coupon in the cart");
    expect(await named("ok, do it")).toBe("Add input[name=coupon] to CartForm and post it to /api/coupons");
  });

  it("can be left to choose for itself, but not where the choice is to try again or to stop", async () => {
    const leave = async (from: "locate" | "intake" | "model" | "scaffold" | "push" | "merge"): Promise<boolean | undefined> => {
      const r = await rig();
      await r.job({ waitingOn: "answer", agent: state({ waiting: { ...QUESTION, from } }) });
      return (await r.page()).needs[0]!.decide;
    };
    expect([await leave("model"), await leave("intake"), await leave("locate"), await leave("merge"), await leave("push"), await leave("scaffold")]).toEqual([true, true, true, true, undefined, undefined]);
  });

  it("a helper goes by what the team was asked and its own part; without its lead at hand, by its part", async () => {
    const r = await rig();
    const lead = await r.job({ state: "running", agent: state({ task: "Open a shop that sells shoes" }) });
    const part = { parentId: lead.id, id: 1, title: "Checkout page" } as never;
    const ours = "Part 1, Checkout page: you are a helper in a team. Another agent leads the job and other helpers build the other parts at the same time.";
    const helper = await r.job({ waitingOn: "answer", agent: state({ task: ours, part, waiting: { ...QUESTION } }) });
    const p = await r.page();
    expect(p.needs).toMatchObject([{ id: `job:${helper.id}`, title: "Open a shop that sells shoes", line: [{ w: "Has a question for you" }, { v: "Checkout page" }], ask: "Cash on delivery too?" }]);
    expect(p.doing.map((x) => x.title)).toEqual(["Open a shop that sells shoes"]);
    expect(workJob(helper)).toMatchObject({ task: "Checkout page", helper: true });
    expect(workJob(helper).part).toBeUndefined();
    // Another project's own lead is a job a person follows, by what of the goal is that project's.
    const other = await r.job({ state: "running", agent: state({ task: "acme/shop-api's share of a goal that spans several projects: Orders API.\n\nThe goal: …", part: { parentId: lead.id, id: 2, title: "Orders API", repo: true } as never }) });
    expect(workJob(other)).toMatchObject({ task: "Orders API" });
    expect(workJob(other).helper).toBeUndefined();
  });

  it("a job from before its agent kept a state, and one nobody has the words of, still has a row", async () => {
    const r = await rig();
    await r.job({ state: "done", task: "Fix the header" });
    await r.job({ state: "done", task: "  " });
    expect((await r.page()).earlier.map((x) => x.title).sort()).toEqual(["A change to the code", "Fix the header"]);
  });
});

describe("a yes to a change in a connected app", () => {
  it("is counted and asked for the hour it is good for, and by neither from then on", async () => {
    const r = await rig();
    const fresh = await waits(r.store, 59 * MIN);
    expect(await r.both()).toMatchObject({ mark: [`task:${fresh.id}`], asks: [`task:${fresh.id}`] });
    const gone = await waits(r.store, 61 * MIN);
    const now = await r.both();
    expect([now.mark, now.asks]).toEqual([[`task:${fresh.id}`], [`task:${fresh.id}`]]);
    expect(now.page.earlier).toMatchObject([{ id: `task:${gone.id}`, state: "failed", title: "Create issue: Card machine", line: [{ w: "Ran out of time" }, { v: "Linear" }] }]);
  });
});

describe("somebody who asks for a share of the plan", () => {
  const body = {
    canShare: true, members: [], people: [], asks: [
      { id: "11111111-1111-4111-8111-111111111111", askerId: "u-mom", name: "Mom", about: "Diwali party", at: Date.now() - 20 * D, look: { ink: "#3f7d5a" } },
      { id: "22222222-2222-4222-8222-222222222222", askerId: "u-dev", name: "Dev", at: Date.now() - H },
    ],
  };
  it("is under the mark while sharing a plan is on, however long ago they asked, each with their own look", async () => {
    vi.stubEnv("PLAN_SHARE", "true");
    resetConfigForTests();
    const r = await rig({ status: 200, body });
    const { mark, asks, page } = await r.both();
    expect(mark).toEqual(body.asks.map((a) => `share:${a.id}`));
    expect(asks).toEqual(mark);
    expect(page.needs).toMatchObject([
      { title: "Dev is asking for your plan", line: [{ w: "They'd use the same month as you" }], shares: true, person: { name: "Dev" } },
      { title: "Mom is asking for your plan", line: [{ w: "For {about}", f: { about: "Diwali party" } }], shares: true, person: { name: "Mom", look: { ink: "#3f7d5a" } } },
    ]);
    // One whose look did not come is drawn with the one everybody has from their own id (personLook.ts).
    expect(page.needs[0]!.person!.look).toMatchObject({ seed: "u-dev" });
  });
  it("is not even read while it is off; one who may not have it has none; one that could not be read is said", async () => {
    const off = await rig({ status: 200, body });
    expect([(await off.page()).needs, off.asked()]).toEqual([[], 0]);
    vi.stubEnv("PLAN_SHARE", "true");
    resetConfigForTests();
    for (const [status, missing] of [[404, []], [403, []], [500, ["rest"]]] as const) {
      const p = await (await rig({ status, body: { code: "x" } })).page();
      expect([p.needs, p.missing], String(status)).toEqual([[], missing]);
    }
    // An answer in a shape nobody knows is none of it.
    for (const odd of [null, [], { asks: "x" }, { asks: [null, { id: "" }, 7] }]) expect((await (await rig({ status: 200, body: odd as never })).page()).needs).toEqual([]);
  });
});
