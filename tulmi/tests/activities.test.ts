/**
 * ACTIVITIES, READ (src/botsBots/activityRead.ts) AND SERVED (src/routes/bots/botsActivities.ts). What the rules make of it is activity-work and activity-board.
 *
 *   EVERY PART from its own records, and one that is off is none of it; one that could not be read is said, so a hole never looks like a quiet day
 *   MAIL           may be late: its last answer stands in for a while, never one from before a write, and the late one draws the page again
 *   ONE THING      whole, for the person it belongs to and nobody else
 *   NOTHING ELSE   no words of a chat, no amount of money, no health
 */
import Fastify, { type FastifyInstance } from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { mailWritten } from "../src/botsBots/activityRead.js";
import type { ActivitiesAllAnswer, ActivitiesAnswer } from "../src/routes/bots/botsActivities.js";
import type { WorkOne } from "../src/botsBots/activityOne.js";
import { registerActivitiesRoutes } from "../src/routes/bots/botsActivities.js";
import { botsAreaParts } from "../src/botsBots/index.js";
import { resetAreaTablesForTests } from "../src/botsBots/rows.js";
import { calendar, resetCalendarForTests } from "../src/calendar/service.js";
import { computerTaskStore, MemoryComputerTaskStore, resetComputerTaskStoreForTests, type ComputerTask } from "../src/computer/tasks.js";
import type { Task } from "../src/connectors/store.js";
import { live } from "../src/live/bus.js";
import { mailBusinesses } from "../src/mail/access.js";
import { MemoryYouStore, setYouStoreForTests, youStore } from "../src/you/store.js";
import { clockHook } from "../src/clock/clock.js";

const IST = 330, H = 3_600_000, D = 24 * H;
let U = "u-0", n = 0;
beforeEach(() => {
  // Somebody new each time: nothing is kept of them anywhere.
  U = `u-${++n}`;
  resetAreaTablesForTests();
  resetCalendarForTests();
  resetComputerTaskStoreForTests(new MemoryComputerTaskStore());
  setYouStoreForTests(new MemoryYouStore());
});

const ROUTINE = { id: "r1", bot: { slug: "tailzu", name: "X0" }, task: "Sum up my week", when: "every Friday at 5 pm", status: "on", next: { at: Date.now() + D, words: "" }, last: { at: Date.now() - H, status: "done", text: "Nine of eleven done." } };
interface Rig { routines?: unknown[] | Error; tasks?: Task[]; jobs?: unknown[] | Error; schedules?: unknown[] | number; mail?: (() => Promise<unknown>) | number }

async function served(o: Rig = {}): Promise<{ app: FastifyInstance; chat: NonNullable<ReturnType<typeof botsAreaParts>["chat"]>; trips: ReturnType<typeof botsAreaParts>["trips"] }> {
  const app = Fastify();
  app.addHook("preHandler", clockHook);
  app.get("/v1/code/schedules", async (_q, reply) => (Array.isArray(o.schedules) ? { schedules: o.schedules } : reply.code(o.schedules ?? 404).send({ code: "schedules_off" })));
  if (o.mail !== undefined) app.get("/v1/mail/overview", async (_q, reply) => (typeof o.mail === "number" ? reply.code(o.mail).send({}) : (o.mail as () => Promise<unknown>)()));
  const give = <T,>(x: T[] | Error | undefined) => async (): Promise<T[]> => { if (x instanceof Error) throw x; return x ?? []; };
  const bots = { list: async () => [{ slug: "code", name: "Xode", colour: "moss", builtin: true }], resolve: async () => null } as never;
  const routines = { list: give(o.routines) } as never;
  const jobs = o.jobs ? { listJobs: give(o.jobs), getJob: async () => null } as never : null;
  const connectors = o.tasks ? { tasks: { list: give(o.tasks) }, store: { getTask: async (u: string, id: string) => o.tasks!.find((t) => t.userId === u && t.id === id) ?? null, listAudit: async () => [{ connectorId: "linear" }] } } as never : null;
  const parts = botsAreaParts({ bots, connectors: null });
  registerActivitiesRoutes(app, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } }, bots, code: null, jobs, connectors, media: null, artifacts: null, routines }, { chat: parts.chat, trips: parts.trips });
  await app.ready();
  return { app, chat: parts.chat!, trips: parts.trips };
}
const get = async <T,>(app: FastifyInstance, url: string, who = U): Promise<T> => (await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${who}` } })).json() as T;
const TAB = "/v1/botsapp/activities?tz=330", ALL = "/v1/botsapp/activities/all?tz=330&part=";
const item = (id: string): string => `/v1/botsapp/activities/item?tz=330&id=${encodeURIComponent(id)}`;
const computerTask = (o: Partial<ComputerTask> = {}): ComputerTask => ({
  id: "c1", userId: U, goal: "Put the photos in one folder", source: "phone", state: "waiting", runId: null, result: "", why: "", createdAt: Date.now() - H, startedAt: null, endedAt: null, updatedAt: Date.now() - H, ...o,
});

describe("GET /v1/botsapp/activities", () => {
  it("is every bot's work in its four parts, and not one word of a chat: a plain answer is only counted", async () => {
    const { app, chat } = await served({ routines: [ROUTINE] });
    const cal = calendar();
    await cal.addTask(U, { title: "Book the cake", tz: IST });
    const milk = await cal.addTask(U, { title: "Buy milk", tz: IST });
    await cal.tickTask(U, milk.id, true);
    await computerTaskStore().add(computerTask());
    await chat.keepDoor(U, "talk", { said: "why is the sky blue?", text: "Because of how light scatters.", by: { slug: "tailzu", name: "X0", color: "#0a0a0a" } });

    const j = await get<ActivitiesAnswer>(app, TAB);
    expect([j.needs, j.doing.map((x) => x.id), j.coming.map((x) => x.id), j.missing]).toEqual([[], ["computer:c1"], ["routine:r1", expect.stringMatching(/^todo:/)], []]);
    expect(j.earlier.map((x) => x.id)).toEqual([expect.stringMatching(/^ask:day-/), `todo:${milk.id}`, `run:r1:${ROUTINE.last.at}`]);
    expect([j.earlier[0]!.title, j.earlier[0]!.quiet]).toEqual(["1 question answered", true]);
    expect(j.counts).toEqual({ needs: 0, doing: 1, coming: 2, earlier: 3 });
    expect(JSON.stringify(j)).not.toMatch(/sky|scatter|Nine of eleven/);

    // The same, whole.
    const c = await get<ActivitiesAllAnswer>(app, `${ALL}coming`), e = await get<ActivitiesAllAnswer>(app, `${ALL}earlier`);
    expect([Object.keys(c).sort(), c.coming!.length, Object.keys(e).sort(), e.earlier!.length]).toEqual([["coming", "missing", "part"], 2, ["earlier", "missing", "part"], 3]);
    expect((await get<ActivitiesAllAnswer>(app, `${ALL}nonsense`)).part).toBe("earlier");
  });

  it("is the signed-in person's own, and nobody's without a session; off with the bots", async () => {
    const { app } = await served();
    await calendar().addTask(U, { title: "Book the cake", tz: IST });
    await computerTaskStore().add(computerTask());
    const other = await get<ActivitiesAnswer>(app, TAB, "somebody-else");
    expect([other.coming, other.doing, other.earlier]).toEqual([[], [], []]);
    for (const url of [TAB, `${ALL}coming`, item("computer:c1")]) expect((await app.inject({ method: "GET", url })).statusCode, url).toBe(401);

    const off = Fastify();
    registerActivitiesRoutes(off, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } }, bots: null, code: null, jobs: null, connectors: null, media: null, artifacts: null }, { chat: null });
    await off.ready();
    for (const url of [TAB, `${ALL}coming`, item("computer:c1")]) {
      const r = await off.inject({ method: "GET", url, headers: { authorization: `Bearer ${U}` } });
      expect([r.statusCode, r.json().code], url).toEqual([404, "bots_off"]);
    }
  });

  it("says the day in the person's own time zone, and takes a strange one for theirs", async () => {
    const { app } = await served();
    // Half past midnight on the 29th in India, still the 28th in London.
    const at = Date.UTC(2026, 9, 28, 19, 0);
    vi.useFakeTimers({ now: at, toFake: ["Date"] });
    try {
      await calendar().addTask(U, { title: "Pay the rent", day: "2026-10-29", tz: IST });
      const day = async (tz: string) => (await get<ActivitiesAllAnswer>(app, `/v1/botsapp/activities/all?part=coming&tz=${tz}`)).coming![0]!.when;
      expect([await day("330"), await day("0"), await day("banana"), await day("99999")]).toEqual([{ w: "Today" }, { w: "Tomorrow" }, { w: "Today" }, { w: "Today" }]);
    } finally { vi.useRealTimers(); }
  });

  it("a part that is off is none of it; one that could not be read is said, and the rest is there", async () => {
    const off = await get<ActivitiesAnswer>((await served()).app, TAB);
    expect(off.missing).toEqual([]);
    const { app } = await served({ schedules: 500, routines: new Error("the table is down"), tasks: [] });
    await computerTaskStore().add(computerTask());
    const j = await get<ActivitiesAnswer>(app, TAB);
    expect([[...j.missing].sort(), j.doing.map((x) => x.id)]).toEqual([["code", "plan"], ["computer:c1"]]);
    expect((await get<ActivitiesAllAnswer>(app, `${ALL}coming`)).missing.sort()).toEqual(["code", "plan"]);
  });

  it("has every trip ahead on its own days, the next first, and none that is over; new dates count from the day they are written", async () => {
    const day = (n: number) => new Date(Date.now() + 330 * 60_000 + n * D).toISOString().slice(0, 10);
    const said = (n: number) => { const d = new Date(`${day(n)}T00:00:00Z`); return `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
    const { app, trips } = await served();
    await trips.create(U, { place: "Goa", when: said(-20) });
    await trips.create(U, { place: "Jaipur", when: said(5) });
    await trips.create(U, { place: "Kerala", when: said(40) });
    const coming = async () => (await get<{ coming: Array<{ kind: string; title: string }> }>(app, TAB)).coming.filter((x) => x.kind === "trip").map((x) => x.title);
    expect(await coming()).toEqual(["Jaipur", "Kerala"]);
    await app.close();
  });

  it("a row that was taken off stays off, and what is coming or waits for an answer cannot be taken off", async () => {
    const { app } = await served();
    const cal = calendar();
    const milk = await cal.addTask(U, { title: "Buy milk", tz: IST }), cake = await cal.addTask(U, { title: "Book the cake", tz: IST });
    await cal.tickTask(U, milk.id, true);
    const s = await youStore().getSettings(U);
    await youStore().putSettings(U, { ...s, privacy: { ...s.privacy, cleared: [`todo:${milk.id}`, `todo:${cake.id}`] } }, Date.now());
    const j = await get<ActivitiesAnswer>(app, TAB);
    expect([j.earlier, j.coming.map((x) => x.id)]).toEqual([[], [`todo:${cake.id}`]]);
  });

  it("has no amount in it that a bot, an app or a page gave (what they wrote themselves is theirs)", async () => {
    const { app } = await served({
      tasks: [{ id: "t1", userId: U, runId: null, state: "done", title: "tell the shop", steps: [{ at: Date.now() - H, text: "Linear: create issue (you approved)" }], approval: null, createdAt: Date.now() - H, updatedAt: Date.now() - H }],
      routines: [{ ...ROUTINE, last: { ...ROUTINE.last, text: "You spent ₹4,200 this week." } }],
    });
    const j = await get<ActivitiesAnswer>(app, TAB);
    expect(j.earlier.length).toBeGreaterThan(0);
    expect(JSON.stringify(j)).not.toMatch(/₹|4,200|\bRs\b/);
  });
});

describe("mail, which may take its time", () => {
  const over = (subject: string) => ({ businesses: [{ id: "b1" }], waiting: [{ id: 7, companyId: "b1", sender: "Imran", subject, summary: null, status: "drafted", sendAt: null, createdAt: Date.now() - H }], today: { answered: 2 } });
  const waits = (j: ActivitiesAnswer) => j.needs.filter((x) => x.kind === "mail").map((x) => x.title);

  it("not back in a moment: the page comes without it, says so to who has mail with us, and is drawn again when it does", async () => {
    let give!: (v: unknown) => void;
    const slow = new Promise((ok) => { give = ok; });
    let first = true;
    const { app } = await served({ mail: () => (first ? ((first = false), slow) : Promise.reject(new Error("down"))) });
    await mailBusinesses().keep("b1", U);
    const heard: string[] = [];
    const stop = live.subscribe(U, (e) => { heard.push(e.topic); });
    try {
      const began = Date.now();
      const j = await get<ActivitiesAnswer>(app, TAB);
      expect([waits(j), j.missing, Date.now() - began < 3_000]).toEqual([[], ["mail"], true]);
      give(over("Fresh tuna on Friday?"));
      await vi.waitFor(() => expect(heard).toContain("activity"));
      // It is kept for the next draw, and stands in when the mail server is down.
      const again = await get<ActivitiesAnswer>(app, TAB);
      expect([waits(again), again.missing]).toEqual([["Fresh tuna on Friday?"], []]);
    } finally { stop(); }
  });

  it("is never said to be missing to somebody who has none with us", async () => {
    expect((await get<ActivitiesAnswer>((await served({ mail: 500 })).app, TAB)).missing).toEqual([]);
    await mailBusinesses().keep("b9", U);
    expect((await get<ActivitiesAnswer>((await served({ mail: 500 })).app, TAB)).missing).toEqual(["mail"]);
  });

  it("what was kept is let go when something was written, and an answer that set out before the write is not kept after it", async () => {
    let answer: () => Promise<unknown> = async () => over("Before");
    const { app } = await served({ mail: () => answer() });
    await mailBusinesses().keep("b1", U);
    expect(waits(await get<ActivitiesAnswer>(app, TAB))).toEqual(["Before"]);
    answer = async () => { throw new Error("down"); };
    expect(waits(await get<ActivitiesAnswer>(app, TAB))).toEqual(["Before"]);
    mailWritten(U);
    const gone = await get<ActivitiesAnswer>(app, TAB);
    expect([waits(gone), gone.missing]).toEqual([[], ["mail"]]);
    // Asked before the write, answered after it.
    answer = async () => { mailWritten(U); return over("Stale"); };
    await get<ActivitiesAnswer>(app, TAB);
    answer = async () => { throw new Error("down"); };
    expect(waits(await get<ActivitiesAnswer>(app, TAB))).toEqual([]);
  });
});

describe("GET /v1/botsapp/activities/item", () => {
  const TASK: Task = {
    id: "t1", userId: "", runId: null, state: "done", title: "tell the shop", approval: null, createdAt: Date.now() - H, updatedAt: Date.now() - H,
    steps: [{ at: Date.now() - H, text: "Waiting for you: create issue in Linear" }, { at: Date.now() - H, text: "Linear: create issue (you approved)" }],
  };
  const words = 'Create issue in Linear — title: "Card machine"; description: "It drops the line."';

  it("is one piece of work whole: a routine's answer, the exact change agreed to, what the computer said, Xode's standing work", async () => {
    const { app, chat } = await served({
      routines: [ROUTINE], tasks: [{ ...TASK, userId: U }],
      schedules: [{ id: "s1", projectId: "p1", task: "Update the packages", when: "every Monday at 9:00 am", status: "on", nextAt: Date.now() + D, lastJobId: "j9" }],
    });
    await computerTaskStore().add(computerTask({ state: "done", result: "Moved 214 photos.", endedAt: Date.now() - H }));
    await chat.keepDoor(U, "talk", { said: "tell the shop the card machine drops", text: "", by: { slug: "tailzu", name: "X0", color: "#0a0a0a" }, approvals: [{ taskId: "t1", connector: "linear", preview: words }] } as never);

    expect(await get<WorkOne>(app, item(`run:r1:${ROUTINE.last.at}`))).toMatchObject({ item: { title: "Sum up my week", state: "done" }, text: "Nine of eleven done.", when: "Every Friday at 5 pm", on: true });
    expect(await get<WorkOne>(app, item("task:t1"))).toMatchObject({ item: { title: "Create issue: Card machine" }, text: "Description: It drops the line.", app: "linear" });
    expect(await get<WorkOne>(app, item("computer:c1"))).toMatchObject({ item: { title: "Put the photos in one folder", state: "done" }, text: "Moved 214 photos." });
    expect(await get<WorkOne>(app, item("code:s1"))).toMatchObject({ item: { title: "Update the packages" }, on: true, job: "j9" });
  });

  it("somebody else's, one that is gone and one that never was are all not here", async () => {
    const { app } = await served({ routines: [], tasks: [{ ...TASK, userId: "somebody-else" }], schedules: [] });
    await computerTaskStore().add(computerTask({ userId: "somebody-else" }));
    for (const id of ["task:t1", "computer:c1", "run:r1:1", "code:s1", "picture:p1", "site:w1", "job:j1", "", "../../etc", "task:"]) {
      const r = await app.inject({ method: "GET", url: item(id), headers: { authorization: `Bearer ${U}` } });
      expect([r.statusCode, r.json()], id).toEqual([404, { code: "not_found", message: "That isn't here any more." }]);
    }
  });

  it("one that could not be read is a fault, never \"not here\"", async () => {
    const { app } = await served({ schedules: 500, routines: new Error("down") });
    for (const id of ["code:s1", "run:r1:1"]) expect((await app.inject({ method: "GET", url: item(id), headers: { authorization: `Bearer ${U}` } })).statusCode, id).toBe(500);
  });
});
