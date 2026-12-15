/**
 * ACTIVITIES, BRIEF (src/botsBots/activityPlan.ts, screens/bots/activities.ts):
 *
 *   COMING UP   every scheduled thing and every task given out, soonest first, what waits on the person and what is overdue on
 *               top, held ones last; a repeating event is one row; someone else's item is seen and not changed
 *   THE DAYS    what happened, a day at a time, each conversation one thread with its moments; work from outside Talk its own
 *   CONTROLS    each the item's own route, so a change made on the tab is the change its own page makes
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.CODE_SCHEDULES = "true";
});

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

import type { ActionRef, Node } from "../shared/types/sdui.js";
import { dayWords, daysFrom, planFrom, STEPS_MAX, type PlanInput, type PlanItem } from "../src/botsBots/activityPlan.js";
import type { ChatTurn } from "../src/botsBots/chat.js";
import type { Session } from "../src/botsBots/sessions.js";
import type { FeedRow } from "../src/shell/feed.js";

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { controlsFor, UPCOMING_SHOWN } = await import("../src/experience/bots/screens/bots/activities.js");

const IST = 330;
/** Wed 28 Oct 2026, 2:42 pm in India. */
const N = Date.UTC(2026, 9, 28, 9, 12);
const H = 3_600_000;
const look = (slug: string) => ({ name: { plan: "Nudj", code: "Xode", mail: "Mail", meet: "Meeting bot", tailzu: "X0" }[slug] ?? slug, color: "#888888" });

const plan = (o: Partial<PlanInput> = {}): PlanItem[] => planFrom({
  now: N, tz: IST, routines: [], codeSchedules: [], todos: [], events: [], meetings: [], mail: [], rows: [], look, ...o,
});

describe("coming up", () => {
  it("leads with what waits on them and what is overdue, then what is running, then the rest by time; held ones last", () => {
    const items = plan({
      routines: [
        { id: "r1", bot: { slug: "tailzu" }, task: "Sum up my week", when: "Every Friday at 5 pm", status: "on", next: { at: N + 50 * H, words: "Fri 30 Oct at 5 pm" } },
        { id: "r2", bot: "mail", task: "File what came in overnight", when: "Every day at 7 am", status: "paused", next: null },
      ],
      todos: [
        { id: "k1", title: "Pay the electricity bill", kind: "due", due: "2026-10-26", at: null, done: false, fixed: false, payee: "BESCOM" },
        { id: "k2", title: "Book the cake", due: "2026-10-29", at: null, done: false, fixed: false },
        { id: "k3", title: "Done already", due: "2026-10-29", at: null, done: true, fixed: false },
        { id: "k4", title: "Someday", due: null, at: null, done: false, fixed: false },
      ],
      meetings: [{ id: "m1", title: "Design review", status: "scheduled", joinAt: N + 2 * H }, { id: "m2", title: "Over", status: "done", joinAt: N - H }],
      mail: [
        { id: 7, companyId: "b1", subject: "Re: catering", summary: null, status: "scheduled", sendAt: N + 3 * H, createdAt: N - H },
        { id: 8, companyId: "b1", subject: "Refund?", summary: null, status: "needs_person", sendAt: null, createdAt: N - 2 * H },
        { id: 9, companyId: "b1", subject: "Sent", summary: null, status: "sent", sendAt: null, createdAt: N - 2 * H },
      ],
      rows: [
        { id: "job:j1", type: "job", bot: "code", title: "Cart rounds 99.5 down", at: N - H, mark: "working", stage: { at: 3, of: 5, name: "Writing the tests" } },
        { id: "job:j2", type: "job", bot: "code", title: "Finished", at: N - H, mark: "done" },
        { id: "task:t1", type: "task", bot: "mail", title: "Send the invoice", at: N - 3 * H, mark: "needs" },
      ] as FeedRow[],
    });
    expect(items.map((i) => i.id)).toEqual([
      // waiting on them and overdue, oldest first
      "todo:k1", "approval:t1", "mail:b1:8",
      // running
      "job:j1",
      // set, soonest first; no day last
      "meeting:m1", "mail:b1:7", "todo:k2", "routine:r1", "todo:k4",
      // held
      "routine:r2",
    ]);
    const by = (id: string) => items.find((i) => i.id === id)!;
    expect(by("todo:k1")).toMatchObject({ when: "Overdue · Mon 26 Oct", sub: "Pay BESCOM", state: "overdue", open: { screenId: "bots.plan.item", params: { kind: "task", id: "k1" } } });
    expect(by("todo:k2").when).toBe("Tomorrow");
    expect(by("todo:k4").when).toBe("No day set");
    expect(by("routine:r1")).toMatchObject({ when: "Fri 30 Oct at 4:42 pm", sub: "Every Friday at 5 pm", state: "on", bot: { slug: "tailzu", name: "X0" } });
    expect(by("routine:r2")).toMatchObject({ when: "Paused", state: "paused", bot: { slug: "mail" } });
    expect(by("meeting:m1")).toMatchObject({ when: "Today at 4:42 pm", open: { screenId: "bots.meet.meeting", params: { m: "m1" } } });
    expect(by("mail:b1:7")).toMatchObject({ when: "Sends today at 5:42 pm", state: "on", business: "b1", ref: "7" });
    expect(by("job:j1")).toMatchObject({ when: "Writing the tests · 3 of 5", state: "working", ref: "j1" });
  });

  it("draws a repeating event once, at its next time; one already over is not coming", () => {
    const ev = (id: string, start: number, repeat = "daily") => ({ id: `e1@${id}`, seriesId: "e1", title: "Stand-up", start, allDay: false, day: "2026-10-28", repeat, fixed: false });
    const items = plan({ events: [ev("a", N - H), ev("b", N + 20 * H), ev("c", N + 44 * H), { ...ev("x", N + 5 * H, ""), id: "e2", seriesId: "e2", title: "Lunch", fixed: true }] });
    expect(items.map((i) => [i.id, i.sub ?? "", !!i.fixed])).toEqual([["event:e2", "", true], ["event:e1@b", "Repeats", false]]);
  });
});

describe("the days", () => {
  const session = (id: string, title: string, at: number): Session => ({ id, bot: "talk", title, frame: null, startedAt: at, touchedAt: at });
  const turn = (o: Partial<ChatTurn>): ChatTurn => ({ id: String(Math.random()), role: "bot", text: "", at: N, opens: [], approvals: [], paise: 0, ...o });

  it("is a day at a time, newest first, each conversation one thread with what was asked and what each bot did", () => {
    const turns = new Map<string, ChatTurn[]>([
      ["s1", [
        turn({ role: "me", text: "the cart rounds 99.5 down", at: N - 2 * H }),
        turn({ at: N - 2 * H + 1, by: { slug: "code", name: "Xode", color: "#5f7d4f" }, did: { job: "j1" } }),
      ]],
      ["s2", [turn({ role: "me", text: "what's on saturday?", at: N - 26 * H }), turn({ at: N - 26 * H + 1, by: { slug: "plan", name: "Nudj", color: "#b08a3e" } })]],
      ["s3", []],
    ]);
    const days = daysFrom({
      now: N, tz: IST, look, turns,
      sessions: [session("s1", "Cart rounds 99.5 down", N - 2 * H), session("s2", "What's on Saturday?", N - 26 * H), session("s3", "Nothing said", N)],
      rows: [
        { id: "job:j1", type: "job", bot: "code", title: "Cart rounds", sub: "3 of 7 done", at: N - H, mark: "working" },
        { id: "call:c1", type: "call", bot: "plan", title: "Missed call from X0", sub: "Leave by 10:20", at: N - 3 * H, mark: "waiting", open: { screenId: "bots.plan.call", params: { call: "c1" } } },
        { id: "ask:a1", type: "ask", bot: "plan", title: "an answer", at: N - 3 * H, mark: "done" },
      ] as FeedRow[],
    });
    expect(days.map((d) => d.label)).toEqual(["Today", "Yesterday"]);
    // The job is the conversation's, not a second thread; an answer given is not one at all; a conversation with nothing said is none.
    expect(days[0]!.threads.map((t) => t.id)).toEqual(["s:s1", "r:call:c1"]);
    const s1 = days[0]!.threads[0]!;
    expect(s1).toMatchObject({ title: "Cart rounds 99.5 down", line: "Xode · 3 of 7 done", state: "working", open: { screenId: "bots.session", params: { s: "s1" } } });
    expect(s1.steps.map((s) => [s.by, s.text])).toEqual([["you", "You: the cart rounds 99.5 down"], ["code", "Xode · 3 of 7 done"]]);
    expect(s1.steps[1]!.open).toEqual({ screenId: "bots.code.job", params: { id: "j1" } });
    expect(days[1]!.threads[0]).toMatchObject({ title: "What's on Saturday?", line: "1 question", state: "done" });
  });

  it("keeps the last few moments of a long conversation", () => {
    const turns = new Map([["s1", Array.from({ length: 20 }, (_, i) => turn({ role: "me", text: `ask ${i}`, at: N - 20 + i }))]]);
    const t = daysFrom({ now: N, tz: IST, look, turns, sessions: [session("s1", "Long", N)], rows: [] })[0]!.threads[0]!;
    expect(t.steps).toHaveLength(STEPS_MAX);
    expect(t.steps.at(-1)!.text).toBe("You: ask 19");
  });

  it("names a day as a person does", () => {
    expect(dayWords("2026-10-28", N, IST)).toBe("Today");
    expect(dayWords("2026-10-27", N, IST)).toBe("Yesterday");
    expect(dayWords("2026-10-29", N, IST)).toBe("Tomorrow");
    expect(dayWords("2026-10-21", N, IST)).toBe("Wed 21 Oct");
  });
});

describe("the controls", () => {
  const item = (o: Partial<PlanItem>): PlanItem => ({ id: "x", kind: "todo", ref: "k1", title: "T", when: "Today", at: N, bot: { slug: "plan", name: "Nudj", color: "#888" }, state: "on", ...o });
  /** Each control as "label → what it does": a route (and its body), or the screen it opens. */
  const said = (a: ActionRef | undefined): string => {
    const s = a as { kind: string; method?: string; path?: string; body?: unknown; screenId?: string; params?: unknown };
    return s.kind === "callEndpoint" ? `${s.method} ${s.path}${s.body ? ` ${JSON.stringify(s.body)}` : ""}` : s.kind === "navigate" ? `open ${s.screenId} ${JSON.stringify(s.params ?? {})}` : s.kind;
  };
  const of = (it: PlanItem) => controlsFor(it).map((c) => `${c.label} → ${said(c.ask ? c.ask.action : c.onPress)}`);

  it("are each item's own route", () => {
    expect(of(item({ kind: "routine", ref: "r1" }))).toEqual([
      'Pause → POST /v1/routines/r1/status {"status":"paused"}', "Run now → POST /v1/routines/r1/run {}",
      'Change → open bots.routine {"id":"r1"}', "Delete → DELETE /v1/routines/r1",
    ]);
    expect(of(item({ kind: "routine", ref: "r1", state: "paused" }))[0]).toBe('Turn on → POST /v1/routines/r1/status {"status":"on"}');
    expect(of(item({ kind: "todo" }))).toEqual([
      'Done → PUT /v1/botsapp/calendar/tasks/k1 {"done":true}', 'Later → POST /v1/widgets/act {"item":"pt:k1","action":"later"}',
      'Change → open bots.plan.item {"kind":"task","id":"k1"}', "Delete → DELETE /v1/botsapp/calendar/tasks/k1",
    ]);
    expect(of(item({ kind: "event", ref: "e1@2026-10-29", sub: "Repeats" }))).toEqual([
      'Change → open bots.plan.item {"kind":"event","id":"e1@2026-10-29"}', "Delete → DELETE /v1/botsapp/calendar/events/e1%402026-10-29?one=1",
    ]);
    expect(of(item({ kind: "code", ref: "c1" }))).toContain('Pause → POST /v1/code/schedules/c1/status {"status":"paused"}');
    expect(of(item({ kind: "meeting", ref: "m1", open: { screenId: "bots.meet.meeting", params: { m: "m1" } } }))).toEqual([
      'Open → open bots.meet.meeting {"m":"m1"}', "Call it off → DELETE /v1/meet/meetings/m1",
    ]);
    expect(of(item({ kind: "mail", ref: "7", business: "b1" }))[0]).toBe("Stop → POST /v1/mail/businesses/b1/replies/7/stop {}");
    expect(of(item({ kind: "job", ref: "j1" }))).toEqual(["Stop → POST /v1/code/jobs/j1/cancel {}"]);
  });

  it("only open someone else's item, or tick their to-do", () => {
    const open = { screenId: "bots.plan.item", params: { kind: "event", id: "e2" } };
    expect(of(item({ kind: "event", ref: "e2", fixed: true, open }))).toEqual(['Open → open bots.plan.item {"kind":"event","id":"e2"}']);
    expect(of(item({ kind: "todo", fixed: true, open: { screenId: "bots.plan.item", params: { kind: "task", id: "k1" } } })).map((c) => c.split(" → ")[0])).toEqual(["Done", "Open"]);
  });

  it("ask twice before anything that cannot be undone", () => {
    for (const kind of ["routine", "code", "todo", "event", "meeting", "job"] as const) {
      const last = controlsFor(item({ kind })).find((c) => /Delete|Call it off|Stop/.test(c.label))!;
      expect(last.ask, kind).toBeDefined();
      expect(last.onPress, kind).toBeUndefined();
    }
  });
});

describe("the tab", () => {
  const data = {
    upcoming: Array.from({ length: UPCOMING_SHOWN + 2 }, (_, i): PlanItem => ({
      id: `todo:k${i}`, kind: "todo", ref: `k${i}`, title: `To-do ${i}`, when: "Today", at: N + i, bot: { slug: "plan", name: "Nudj", color: "#888" }, state: i === 0 ? "overdue" : "on",
    })),
    days: [{ key: "2026-10-28", label: "Today", threads: [
      { id: "s:1", title: "Three days in Goa", line: "Found it", bots: [{ slug: "travel", name: "Nomaz", color: "#888" }], state: "done", at: N, open: { screenId: "bots.session", params: { s: "1" } },
        steps: [{ text: "You: plan Goa", at: N, by: "you" }] },
    ] }],
  };
  const build = (client: "phone" | "desktop") => buildBotsScreen({
    screenId: SCREENS.activities, client, params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
    can: { has: () => true } as unknown as Set<string>, desk: { pages: client === "desktop", notes: true },
  }, fakeDeps({ api: { "GET /v1/botsapp/activities?tz=330": data } }));

  it("shows what is coming, the first few, then the days, each thread unfolding under its row; and keeps to the kit", async () => {
    for (const client of ["phone", "desktop"] as const) {
      const s = await build(client);
      const all = JSON.stringify(s);
      expect(all).toContain("Coming up");
      expect(all).toContain("1 waiting on you");
      expect(all).toContain(`Show all ${UPCOMING_SHOWN + 2}`);
      expect(all).toContain("Three days in Goa");
      expect(all).toContain("Open the conversation");
      // The rows past the first few show only with "Show all"; a row's controls only once it is tapped.
      const nodes = walk(s.root!) as Node[];
      expect(nodes.filter((n) => JSON.stringify(n.visibleIf ?? null) === '{"truthy":"more"}' && JSON.stringify(n).includes("To-do"))).toHaveLength(2);
      expect(nodes.some((n) => JSON.stringify(n.visibleIf ?? null).includes('"eq":["act","todo:k0"]'))).toBe(true);
      expect(nodes.some((n) => JSON.stringify(n.visibleIf ?? null) === '{"eq":["th","s:1"]}')).toBe(true);
      expect(lintTree(s.root!, { client }), client).toEqual([]);
    }
  });

  it("has a pill at its foot where the + was: mail opens the mail bot, the keyboard Keylessbord", async () => {
    const { SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
    const bots = [...SAMPLE_BOTS, { slug: "mail", name: "Mail", colour: "ochre", purpose: "Your mail.", builtin: true }];
    const s = await buildBotsScreen({
      screenId: SCREENS.activities, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ bots, api: { "GET /v1/botsapp/activities?tz=330": data } } as never));
    expect(JSON.stringify(s)).not.toContain("Start something: your bots");
    const nodes = walk(s.root!) as Node[];
    const by = (label: string) => JSON.stringify(nodes.find((n) => n.props?.accessibilityLabel === label) ?? null);
    expect(by("Mail")).toContain('"screenId":"bots.bot","params":{"slug":"mail"}');
    expect(by("Keylessbord")).toContain('"screenId":"bots.keybot"');
    expect(lintTree(s.root!, { client: "phone" })).toEqual([]);
    // Without the mail bot, the pill is the keyboard alone.
    const only = walk((await build("phone")).root!) as Node[];
    expect(only.some((n) => n.props?.accessibilityLabel === "Mail")).toBe(false);
    expect(only.some((n) => n.props?.accessibilityLabel === "Keylessbord")).toBe(true);
  });

  it("says when nothing is on, and when it could not be read", async () => {
    const empty = await buildBotsScreen({
      screenId: SCREENS.activities, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ api: { "GET /v1/botsapp/activities?tz=330": { upcoming: [], days: [] } } }));
    expect(JSON.stringify(empty)).toContain("Nothing on yet");
    const down = await buildBotsScreen({
      screenId: SCREENS.activities, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({}));
    expect(JSON.stringify(down)).toContain("Couldn't open your activities");
  });
});

describe("GET /v1/botsapp/activities, coming up and the days", () => {
  it("reads every kind through its own route or service, and a part that is off is simply none of it", async () => {
    const { default: Fastify } = await import("fastify");
    const { registerActivitiesRoutes } = await import("../src/routes/bots/botsActivities.js");
    const { botsAreaParts, resetAreaTablesForTests } = await import("../src/botsBots/index.js");
    const { calendar, resetCalendarForTests } = await import("../src/calendar/service.js");
    resetAreaTablesForTests();
    resetCalendarForTests();
    const U = "u-plan";
    await calendar().addTask(U, { title: "Book the cake", tz: IST });

    const app = Fastify();
    const now = Date.now();
    app.get("/v1/shell/activity", async () => ({ rows: [{ id: "job:j1", type: "job", bot: "code", title: "Fix the rounding", sub: "3 of 7 done", at: now, mark: "working" }] }));
    app.get("/v1/meet/overview", async () => ({ upcoming: [{ id: "m1", title: "Design review", status: "scheduled", joinAt: now + 3_600_000 }] }));
    app.get("/v1/code/schedules", async (_q, reply) => reply.code(404).send({ code: "schedules_off" }));
    // No mail route at all: the mail bot is not on here.
    const bots = { list: async () => [], resolve: async () => null } as never;
    const routines = { list: async () => [{ id: "r1", bot: { slug: "tailzu", name: "X0" }, task: "Sum up my week", when: "Every Friday at 5 pm", status: "on", next: { at: now + 86_400_000, words: "Tomorrow at 5 pm" } }] } as never;
    const parts = botsAreaParts({ bots, connectors: null });
    registerActivitiesRoutes(app, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } }, bots, code: null, jobs: null, connectors: null, media: null, artifacts: null, routines }, { chat: parts.chat, sessions: parts.sessions });
    await app.ready();
    await parts.chat!.keepDoor(U, "talk", { said: "the cart rounds 99.5 down", text: "", by: { slug: "code", name: "Xode", color: "#5f7d4f" }, did: { job: "j1" } });

    const r = await app.inject({ method: "GET", url: "/v1/botsapp/activities?tz=330", headers: { authorization: `Bearer ${U}` } });
    expect(r.statusCode).toBe(200);
    const j = r.json() as { upcoming: PlanItem[]; days: Array<{ label: string; threads: Array<{ title: string; steps: unknown[] }> }>; schedules: unknown[] };
    expect(j.upcoming.map((i) => i.kind).sort()).toEqual(["job", "meeting", "routine", "todo"]);
    expect(j.upcoming.find((i) => i.kind === "todo")).toMatchObject({ title: "Book the cake", when: "No day set" });
    expect(j.days[0]).toMatchObject({ label: "Today" });
    expect(j.days[0]!.threads[0]).toMatchObject({ title: "the cart rounds 99.5 down" });
    expect(j.days[0]!.threads[0]!.steps.length).toBeGreaterThan(0);
    // Older readers still get what they read.
    expect(j.schedules).toHaveLength(1);
  });
});

describe("POST /v1/code/schedules/:id/status", () => {
  it("pauses and turns on, from a screen (POST), and refuses anything else", async () => {
    const { default: Fastify } = await import("fastify");
    const { registerCodeScheduleRoutes } = await import("../src/routes/code/codeSchedules.js");
    const seen: unknown[] = [];
    const schedules = { update: async (_u: string, id: string, b: unknown) => { seen.push([id, b]); return { id, ...(b as object) }; } } as never;
    const app = Fastify();
    registerCodeScheduleRoutes(app, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } }, code: null, jobs: null, schedules });
    await app.ready();
    const who = { authorization: "Bearer u1" };
    expect((await app.inject({ method: "POST", url: "/v1/code/schedules/c1/status", payload: { status: "paused" } })).statusCode).toBe(401);
    const r = await app.inject({ method: "POST", url: "/v1/code/schedules/c1/status", headers: who, payload: { status: "paused" } });
    expect(r.json()).toMatchObject({ schedule: { id: "c1", status: "paused" } });
    expect((await app.inject({ method: "POST", url: "/v1/code/schedules/c1/status", headers: who, payload: { status: "gone" } })).statusCode).toBe(400);
    expect(seen).toEqual([["c1", { status: "paused" }]]);
  });
});
