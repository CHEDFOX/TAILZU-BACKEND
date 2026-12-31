/**
 * A JOB'S OWN PAGE AND THE ROUTES UNDER IT (experience/bots/screens/bots/jobPage.ts, routes/bots/bots.ts, routes/bots/routines.ts): all of a job on
 * one page, a new one on the same page, and a routine that is a job opening here and changed as the job.
 */
import { describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const { ALICE, BOB, rig, def } = await import("./bots-rig.js");
const { Routines } = await import("../src/routines/index.js");
const { MemoryRoutineStore } = await import("../src/routines/store.js");
const { readBlueprint } = await import("../src/bots/blueprint/types.js");
const { registerBotRoutes } = await import("../src/routes/bots/bots.js");
const { registerRoutineRoutes } = await import("../src/routes/bots/routines.js");
const { Guard } = await import("../src/guard/index.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
const { lintTree } = await import("./support/lint.js");

const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const PAGE = "https://mysite.example.com/prices";
const BLUEPRINT = readBlueprint({
  connections: [{ kind: "page", url: PAGE }],
  jobs: [
    { key: "look", name: "Look at my prices", task: "Tell me when a price moves.", trigger: { kind: "watch", sources: [PAGE], schedule: { every: "hours", hours: 2, from: "09:00", to: "18:00" } } },
    { key: "daily", name: "Evening update", task: "Tell me how it went.", trigger: { kind: "schedule", schedule: { every: "day", time: "20:00" } } },
  ],
})!;

async function served() {
  const r = await rig(() => "ok");
  const routines = new Routines({ store: new MemoryRoutineStore(), bots: r.bots as never, max: 20 });
  r.bots.useRoutines(routines);
  const { bot } = await r.bots.create(ALICE, def({ slug: "site-watch", name: "Site watch" }));
  const stored = (await r.store.getBot(ALICE, bot.slug))!;
  await r.store.updateBot(ALICE, stored.id, { blueprint: (await r.bots.made.syncJobs(ALICE, stored, BLUEPRINT, IST)).blueprint }, Date.now());
  const app = Fastify();
  registerBotRoutes(app, { rateLimit: RL, bots: r.bots, guard: new Guard() });
  registerRoutineRoutes(app, { rateLimit: RL, routines, jobs: r.bots });
  await app.ready();
  const call = async (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, body?: object, user = ALICE) => {
    const res = await app.inject({ method, url, headers: { authorization: `Bearer ${user}` }, ...(body ? { payload: body } : {}) });
    return { status: res.statusCode, body: (res.body ? res.json() : null) as Record<string, any> };
  };
  const job = async (key: string) => (await r.store.getBot(ALICE, "site-watch"))!.blueprint!.jobs.find((j) => j.key === key);
  return { r, routines, call, job };
}

const build = (screenId: string, client: "phone" | "desktop", params: Record<string, unknown>, api: Record<string, unknown>) =>
  buildBotsScreen({ screenId, client, params, tzOffsetMinutes: IST, user: { id: ALICE, name: "A" }, can: { has: () => true } as unknown as Set<string>, desk: { pages: client === "desktop", notes: true } } as never, fakeDeps({ api }));

describe("the routes", () => {
  it("change every part of a job, add one, take one away, and give the bot a page", async () => {
    const s = await served();
    const put = await s.call("PUT", "/v1/bots/site-watch/jobs/look", { task: "Only the Pro price", when: "Every 30 minutes, 9 am to 6 pm on weekdays", tell: "new", sources: [{ s: PAGE, on: true }], look: "blog.example.com", tz: IST });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(await s.job("look")).toMatchObject({ task: "Only the Pro price", tell: "new", trigger: { sources: [PAGE, "https://blog.example.com/"], schedule: { mins: 30, days: [1, 2, 3, 4, 5] } } });
    // Nothing picked for when it tells: a job at a set time tells each time.
    const add = await s.call("POST", "/v1/bots/site-watch/jobs", { task: "Sum up the week", when: "Every Sunday at 6 pm", tell: "", tz: IST });
    expect(add.status, JSON.stringify(add.body)).toBe(201);
    expect((await s.r.bots.madeView(ALICE, "site-watch")).jobs.find((j) => j.key === "sum_up_the_week")!.tell).toBe("each");
    expect((await s.routines.list(ALICE)).map((x) => x.task).sort()).toEqual(["Evening update", "Look at my prices", "Sum up the week"]);
    expect((await s.call("DELETE", "/v1/bots/site-watch/jobs/sum_up_the_week")).status).toBe(200);
    expect((await s.call("POST", "/v1/bots/site-watch/where", { to: "news.example.com/today", tz: IST })).status).toBe(200);
    expect((await s.call("POST", "/v1/bots/site-watch/where", { to: "the moon" })).status).toBe(400);
    expect((await s.call("PUT", "/v1/bots/site-watch/jobs/look", {})).status).toBe(400);
    expect((await s.call("PUT", "/v1/bots/site-watch/jobs/look", { on: false }, BOB)).status).toBe(404);
  });

  it("a routine that is a job is paused, changed and deleted as the job", async () => {
    const s = await served();
    const id = (await s.job("look"))!.routine!;
    expect((await s.call("POST", `/v1/routines/${id}/status`, { status: "paused" })).body.routine).toMatchObject({ status: "paused", task: "Look at my prices", job: "look" });
    expect((await s.job("look"))!.on).toBe(false);
    await s.call("PATCH", `/v1/routines/${id}`, { schedule: { every: "hours", minute: 0, hours: 3 }, tz: IST });
    expect((await s.job("look"))!.trigger).toMatchObject({ schedule: { hours: 3 } });
    expect((await s.call("DELETE", `/v1/routines/${id}`)).status).toBe(204);
    expect(await s.job("look")).toBeUndefined();
  });
});

describe("the page", () => {
  it("shows all of a job, on the phone and in the window, and a routine that is a job opens it too", async () => {
    const s = await served();
    const api = {
      "GET /v1/bots/site-watch/made": await s.r.bots.madeView(ALICE, "site-watch"),
      "GET /v1/routines": { routines: await s.routines.list(ALICE), max: 20, choices: [] },
    };
    const id = (await s.job("look"))!.routine!;
    for (const client of ["phone", "desktop"] as const) {
      for (const [screenId, params] of [["bots.job", { slug: "site-watch", job: "look" }], ["bots.routine", { id }]] as const) {
        const p = await build(screenId, client, params, api);
        expect(lintTree(p.root!), `${client} ${screenId}`).toEqual([]);
        const t = JSON.stringify(p);
        for (const want of ["Look at my prices", "What it looks at", "mysite.example.com/prices", "Every 2 hours, 9 am to 6 pm", "When I ask", "In the next update", "Run now", "/v1/bots/site-watch/jobs/look"]) expect(t, `${client} ${screenId}: ${want}`).toContain(want);
      }
      const n = await build("bots.job", client, { slug: "site-watch", job: "new" }, api);
      expect(lintTree(n.root!), client).toEqual([]);
      expect(JSON.stringify(n)).toContain("New job");
      expect(JSON.stringify(n)).not.toContain("Run now");
      expect(JSON.stringify(n)).toContain("A job that looks at nothing tells you every time.");
      const gone = await build("bots.job", client, { slug: "site-watch", job: "gone" }, api);
      expect(JSON.stringify(gone)).toContain("That job is gone");
    }
  });
});
