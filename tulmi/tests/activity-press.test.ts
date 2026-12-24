/**
 * ACTIVITIES, A PRESS AND WHAT COMES OF IT (src/experience/bots/screens/bots/activityParts.ts `press`), played as the phone plays it (screen-player.ts).
 *
 *   THE ANSWER    stands where the buttons were, with Undo where it can be taken back, for ten seconds; nothing jumps and nothing is fetched by a press
 *   THE ROW GONE  its answer is said over the rows it left, or on a card of its own when its whole part has gone
 *   NO NEWS       nothing drew the page again: the answer goes on standing, never the old buttons over something already answered
 *   ONCE          two taps are one press; what somebody else answered first is an answer, not a fault; only what did not arrive brings the buttons back
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

import { boardOf, tabOf } from "../src/botsBots/activityBoard.js";
import { codeOne, runOne, type WorkOne } from "../src/botsBots/activityOne.js";
import { planFrom, type PlanInput, type PlanTodo } from "../src/botsBots/activityPlan.js";
import { workFrom, type WorkInput } from "../src/botsBots/activityWork.js";
import type { FeedTask } from "../src/shell/feed.js";
import { NoAnswer, play, Refused, type Call, type Played } from "./screen-player.js";

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");

const IST = 330;
/** Wed 28 Oct 2026, 2:42 pm in India. */
const N = Date.UTC(2026, 9, 28, 9, 12);
const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const look = (slug: string) => ({ name: slug === "tailzu" ? "X0" : slug, color: "#888888" });
const todo = (id: string, title: string, o: Partial<PlanTodo> = {}): PlanTodo => ({ id, title, due: null, at: null, done: false, fixed: false, ...o });
const task = (o: Partial<FeedTask> = {}): FeedTask => ({
  id: "t1", state: "waiting", title: "tell the shop", steps: [{ at: N - 5 * MIN, text: "Waiting for you: create issue in Linear" }], createdAt: N - 6 * MIN, updatedAt: N - 5 * MIN,
  approval: { id: "ap1", connector: "linear", preview: "Create issue in Linear — title: \"Card machine\"; team: \"Shop\"", risk: "write" }, ...o,
});

interface Day { work?: Partial<WorkInput>; plan?: Partial<PlanInput> }
const board = (d: Day) => boardOf(
  workFrom({ now: N, tz: IST, look, ...d.work }), planFrom({ now: N, tz: IST, routines: [], codeSchedules: [], todos: [], events: [], meetings: [], mail: [], look, ...d.plan }), { now: N, tz: IST },
);
const draw = async (screenId: string, params: Record<string, string>, api: Record<string, unknown>, client: "phone" | "desktop" = "phone"): Promise<Played> => await buildBotsScreen({
  screenId, client, params, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" }, can: { has: () => true } as unknown as Set<string>, desk: { pages: client === "desktop", notes: true },
}, fakeDeps({ now: N, api })) as Played;
const tab = (d: Day): Promise<Played> => draw(SCREENS.activities, {}, { "GET /v1/botsapp/activities?tz=330": { ...tabOf(board(d), { now: N, tz: IST }), missing: [] } });
const coming = (d: Day): Promise<Played> => draw(SCREENS.activityAll, { part: "coming" }, { "GET /v1/botsapp/activities/all?part=coming&tz=330": { part: "coming", coming: board(d).coming, missing: [] } });

/** An answer given when the test says so. */
function held() {
  let give!: (v: unknown) => void, refuse!: (e: Error) => void;
  const answer = new Promise((ok, no) => { give = ok; refuse = no; });
  return { answer: () => answer, give, refuse };
}
const bodies = (calls: readonly Call[]): string[] => calls.map((c) => `${c.method} ${c.path}${c.body ? ` ${JSON.stringify(c.body)}` : ""}`);

const BILL = todo("k1", "Pay the water bill", { kind: "due", due: "2026-10-28", payee: "BWSSB" });
const SHOES = todo("k2", "Collect the shoes", { due: "2026-10-30" }), CAKE = todo("k3", "Book the cake", { due: "2026-10-31" });

describe("an answer that went through", () => {
  it("stands in the buttons' place with Undo; the row then leaves the list and it is said over the rest; in ten seconds it is gone", async () => {
    const p = play(await tab({ plan: { todos: [BILL, SHOES] } }));
    expect(p.says()).toEqual(expect.arrayContaining(["Pay the water bill", "Last day today · BWSSB", "Already paid", "Later"]));
    await p.tap("Already paid");
    expect(bodies(p.calls)).toEqual(['POST /v1/widgets/act {"item":"pt:k1","action":"paid"}']);
    expect(p.says()).toEqual(expect.arrayContaining(["Pay the water bill", "Marked paid", "Undo"]));
    expect([p.has("Already paid"), p.has("Later"), p.says().includes("Last day today · BWSSB")]).toEqual([false, false, false]);
    await p.redraw(await tab({ work: { todos: [{ id: "k1", title: "Pay the water bill", kind: "due", doneAt: N, payee: "BWSSB" }] }, plan: { todos: [SHOES] } }));
    // Nothing waits for them any more, so that part has no heading, only the answer.
    expect(p.says().filter((x) => x === "Marked paid")).toHaveLength(1);
    expect([p.has("Undo"), p.says().includes("Needs you")]).toEqual([true, false]);
    await p.wait(10_000);
    expect([p.says().includes("Marked paid"), p.has("Undo"), p.toasts, p.went]).toEqual([false, false, [], []]);
  });

  it("taken back, is what it was", async () => {
    const p = play(await tab({ plan: { todos: [BILL] } }));
    await p.tap("Already paid");
    await p.tap("Undo");
    expect(bodies(p.calls)[1]).toBe('POST /v1/widgets/act {"item":"pt:k1","action":"unpaid"}');
    expect([p.says().includes("Marked paid"), p.says().includes("Last day today · BWSSB")]).toEqual([false, true]);
    // The ten seconds of the first press come to nothing now, and the row opens as ever.
    await p.wait(10_000);
    await p.tap("Pay the water bill");
    expect(p.has("Already paid")).toBe(true);
  });

  it("with nothing to draw the page again, goes on standing without Undo: never the old buttons over a bill that is paid", async () => {
    const p = play(await tab({ plan: { todos: [BILL] } }));
    await p.tap("Already paid");
    await p.wait(10_000);
    expect([p.says().includes("Marked paid"), p.has("Undo"), p.has("Already paid")]).toEqual([true, false, false]);
    await p.wait(60 * 60_000);
    expect([p.says().includes("Marked paid"), p.has("Already paid")]).toEqual([true, false]);
    // Whenever something does, the page is the new one and says nothing old.
    await p.redraw(await tab({ plan: { todos: [SHOES] } }));
    expect(p.says().includes("Marked paid")).toBe(false);
  });

  it("an Undo that did not arrive says so and is still there", async () => {
    const p = play(await tab({ plan: { todos: [BILL] } }), { answer: (c) => { if ((c.body as { action?: string }).action === "unpaid") throw new NoAnswer(); return { ok: true }; } });
    await p.tap("Already paid");
    await p.tap("Undo");
    expect([p.toasts, p.has("Undo"), p.says().includes("Marked paid")]).toEqual([["Couldn't undo that."], true, true]);
  });
});

describe("a to-do's ring", () => {
  it("is filled from the tap on; two taps are one tick; tapped again while Undo is there it is that", async () => {
    const h = held();
    let first = true;
    const p = play(await coming({ plan: { todos: [SHOES, CAKE] } }), { answer: () => { if (first) { first = false; return h.answer(); } return { ok: true }; } });
    await p.tap("Mark done", "Collect the shoes");
    await p.tap("Mark done", "Collect the shoes");
    expect(bodies(p.calls)).toEqual(['POST /v1/widgets/act {"item":"pt:k2","action":"done"}']);
    h.give({ ok: true });
    await p.wait(0);
    expect(p.says()).toEqual(expect.arrayContaining(["Collect the shoes", "Done", "Undo", "Book the cake"]));
    await p.tap("Mark done", "Collect the shoes");
    expect(bodies(p.calls)[1]).toBe('POST /v1/widgets/act {"item":"pt:k2","action":"undone"}');
    expect([p.has("Undo"), p.says().includes("Done")]).toEqual([false, false]);
    // And it can be ticked once more.
    await p.tap("Mark done", "Collect the shoes");
    expect(p.calls).toHaveLength(3);
  });

  it("two ticked one after the other both stay ticked, and only the last has Undo", async () => {
    const p = play(await coming({ plan: { todos: [SHOES, CAKE] } }));
    await p.tap("Mark done", "Collect the shoes");
    await p.tap("Mark done", "Book the cake");
    expect(p.calls).toHaveLength(2);
    expect(p.says().filter((x) => x === "Undo")).toHaveLength(1);
    // The first is still filled: a tap on it is nothing, not a second tick.
    await p.tap("Mark done", "Collect the shoes");
    expect(p.calls).toHaveLength(2);
    await p.wait(10_000);
    await p.tap("Mark done", "Collect the shoes");
    expect(p.calls).toHaveLength(2);
  });

  it("the only thing of its day ticked: its heading goes, and the answer is on a card of its own", async () => {
    const p = play(await coming({ plan: { todos: [SHOES, CAKE] } }));
    await p.tap("Mark done", "Collect the shoes");
    await p.redraw(await coming({ plan: { todos: [CAKE] } }));
    expect(p.says()).toEqual(expect.arrayContaining(["Done", "Undo", "Saturday", "Book the cake"]));
    expect(p.says().includes("Friday")).toBe(false);
    await p.wait(10_000);
    expect([p.says().includes("Done"), p.has("Undo")]).toEqual([false, false]);
  });

  it("the tick that did not arrive opens the ring again and says so", async () => {
    const p = play(await coming({ plan: { todos: [SHOES] } }), { answer: () => { throw new NoAnswer(); } });
    await p.tap("Mark done");
    expect([p.toasts, p.says().includes("Done"), p.has("Undo")]).toEqual([["Couldn't do that just now. Try again."], false, false]);
    await p.tap("Mark done");
    expect(p.calls).toHaveLength(2);
  });
});

describe("put off", () => {
  it("sends its own key each time, or the second would be taken for the first one sent twice; after three there is no Later", async () => {
    const at = (snoozes: number) => ({ plan: { todos: [todo("k1", "Call Ravi", { due: "2026-10-28", at: N - H, snoozes })] } });
    const p = play(await tab(at(0)));
    await p.tap("Later");
    expect(p.calls[0]!.body).toEqual({ item: "pt:k1", action: "later", key: "pt:k1:later:0" });
    expect([p.says().includes("Put off"), p.has("Undo")]).toEqual([true, false]);
    await p.redraw(await tab(at(1)));
    await p.wait(10_000);
    await p.tap("Call Ravi");
    await p.tap("Later");
    expect(p.calls[1]!.body).toEqual({ item: "pt:k1", action: "later", key: "pt:k1:later:1" });
    expect(play(await tab(at(3))).has("Later")).toBe(false);
  });
});

describe("somebody asks for a share of the plan", () => {
  const day = (can: boolean): Day => ({ work: { shares: [{ id: "a1", name: "Meera", look: { seed: "u-m", avatar: "sage", color: "#6B8E4E" }, at: N - H, can }] } });
  it("is given with one press, or left; neither has an Undo, because they are told", async () => {
    const yes = play(await tab(day(true))), no = play(await tab(day(true)));
    await yes.tap("Share my plan");
    await no.tap("Not now");
    expect([bodies(yes.calls), yes.says().includes("They're on your plan now"), yes.has("Undo")]).toEqual([['POST /v1/widgets/act {"item":"psa:a1","action":"share"}'], true, false]);
    expect([bodies(no.calls), no.says().includes("Left it"), no.has("Undo")]).toEqual([['POST /v1/widgets/act {"item":"psa:a1","action":"decline"}'], true, false]);
    const late = play(await tab(day(true)), { answer: () => { throw new Refused("has_plan"); } });
    await late.tap("Share my plan");
    expect([late.says().includes("They have a plan of their own now"), late.toasts]).toEqual([true, []]);
  });
  it("without a plan is promised first, and only then are the plans shown", async () => {
    const h = held();
    const p = play(await tab(day(false)), h);
    await p.tap("See plans and share");
    expect([bodies(p.calls), p.went, p.says().includes("One moment…"), p.has("See plans and share")]).toEqual([['PUT /v1/botsapp/bots/plan/share/ask/a1 {"decision":"promise"}'], [], true, false]);
    h.give({ view: {} });
    await p.wait(0);
    expect(p.went).toMatchObject([{ kind: "navigate", screenId: SCREENS.plans }]);
    const gone = play(await tab(day(false)), { answer: () => { throw new Refused("not_waiting"); } });
    await gone.tap("See plans and share");
    expect([gone.went, gone.says().includes("That was already answered")]).toEqual([[], true]);
    const lost = play(await tab(day(false)), { answer: () => { throw new NoAnswer(); } });
    await lost.tap("See plans and share");
    expect([lost.went, lost.has("See plans and share"), lost.toasts]).toEqual([[], true, ["Couldn't do that just now. Try again."]]);
  });
});

describe("a yes to a change in an app", () => {
  const day: Day = { work: { tasks: [task()] } };
  it("is asked for with every word of it on show, and says how it went, by the answer and not by the fact that one came", async () => {
    const ok = play(await tab(day), { answer: () => ({ ok: true, task: {} }) });
    expect(ok.says()).toEqual(expect.arrayContaining(["Create issue: Card machine", "Team: Shop", "Yes, do it", "No", "After a yes, X0 won't ask again for this kind of change in Linear."]));
    await ok.tap("Yes, do it");
    expect(bodies(ok.calls)).toEqual(['POST /v1/tasks/t1/approve {"approvalId":"ap1"}']);
    expect([ok.says().includes("Done, you said yes"), ok.has("Undo"), ok.has("Yes, do it")]).toEqual([true, false, false]);
    const no = play(await tab(day), { answer: () => ({ ok: false, error: "x", task: {} }) });
    await no.tap("Yes, do it");
    expect([no.says().includes("Didn't go through. Ask X0 again."), no.says().includes("Done, you said yes"), no.has("Yes, do it")]).toEqual([true, false, false]);
    const deny = play(await tab(day));
    await deny.tap("No");
    expect([bodies(deny.calls), deny.says().includes("You said no")]).toEqual([['POST /v1/tasks/t1/deny {"approvalId":"ap1"}'], true]);
  });

  it("answered first somewhere else, or too late, is an answer; one that did not arrive brings the buttons back", async () => {
    const after = async (err: Error) => {
      const p = play(await tab(day), { answer: () => { throw err; } });
      await p.tap("Yes, do it");
      return { p, said: p.says(), again: p.has("Yes, do it") };
    };
    const late = await after(new Refused("expired")), gone = await after(new Refused("not_waiting")), lost = await after(new NoAnswer()), odd = await after(new Refused("failed"));
    expect([late.said.includes("That ran out of time"), late.again, late.p.toasts]).toEqual([true, false, []]);
    expect([gone.said.includes("That was already answered"), gone.again]).toEqual([true, false]);
    for (const x of [lost, odd]) expect([x.again, x.p.toasts]).toEqual([true, ["Couldn't do that just now. Try again."]]);
  });

  it("says it is on its way, and cannot be pressed twice", async () => {
    const h = held();
    const p = play(await tab(day), h);
    await p.tap("Yes, do it");
    expect([p.says().includes("One moment…"), p.has("Yes, do it"), p.has("No")]).toEqual([true, false, false]);
    h.give({ ok: true });
    await p.wait(0);
    expect([p.says().includes("One moment…"), p.says().includes("Done, you said yes")]).toEqual([false, true]);
  });
});

describe("standing work, on its own page", () => {
  const one = (status = "on") => runOne({ id: "r1", bot: { slug: "tailzu", name: "X0" }, task: "Sum up my week", when: "every Friday at 5 pm", status, next: null, last: { at: N - H, status: "done", text: "Nine of eleven." } } as never, { now: N, tz: IST, look })!;
  const page = (x: WorkOne = one()) => draw(SCREENS.activityOne, { id: x.item.id }, { [`GET /v1/botsapp/activities/item?id=${encodeURIComponent(x.item.id)}&tz=330`]: x });
  const ran = async (last: unknown): Promise<string[]> => {
    const p = play(await page(), { answer: () => ({ routine: { last } }) });
    await p.tap("Run now");
    expect(p.has("Run now")).toBe(false);
    return p.says();
  };
  it("run now says it is running, then how that went", async () => {
    const h = held();
    const p = play(await page(), h);
    await p.tap("Run now");
    expect([p.says().includes("Running…"), p.says().includes("One moment…"), bodies(p.calls)]).toEqual([true, false, ["POST /v1/routines/r1/run {}"]]);
    h.give({ routine: { last: { status: "done" } } });
    await p.wait(0);
    expect(p.says()).toContain("Answer ready");
    expect(await ran({ status: "needs" })).toContain("Waiting for your yes");
    expect(await ran({ status: "failed" })).toContain("Didn't finish");
  });
  it("asked for again within a minute says it ran just now", async () => {
    const p = play(await page(), { answer: () => { throw new Refused("too_soon"); } });
    await p.tap("Run now");
    expect([p.says().includes("It ran just now"), p.toasts]).toEqual([true, []]);
  });
  it("is paused, and its buttons come back with the page as it is now", async () => {
    const p = play(await page());
    await p.tap("Pause");
    expect([bodies(p.calls), p.says().includes("Paused")]).toEqual([['POST /v1/routines/r1/status {"status":"paused"}'], true]);
    await p.redraw(await page(one("paused")));
    await p.wait(10_000);
    expect([p.has("Turn on"), p.has("Pause")]).toEqual([true, false]);
  });
  it("is not deleted before it was asked about, in the buttons' own place; then the page is left", async () => {
    const p = play(await page());
    await p.tap("Delete");
    expect([p.calls.length, p.says().includes("Delete this routine?"), p.has("Run now")]).toEqual([0, true, false]);
    await p.tap("Keep");
    expect([p.says().includes("Delete this routine?"), p.has("Run now")]).toEqual([false, true]);
    await p.tap("Delete");
    await p.tap("Delete");
    expect([bodies(p.calls), p.toasts, p.went.map((x) => x.kind)]).toEqual([["DELETE /v1/routines/r1"], ["Deleted"], ["navigateBack"]]);
  });
  it("Xode's is the same, and says whose turn it is", async () => {
    const p = play(await page(codeOne({ id: "c1", projectId: "p1", task: "Update the packages", when: "every Monday at 9 am", status: "on", nextAt: N + 5 * D, lastJobId: "j9" }, { now: N, tz: IST, look })!));
    await p.tap("Run now");
    expect([bodies(p.calls), p.says().includes("Xode is on it")]).toEqual([["POST /v1/code/schedules/c1/run {}"], true]);
    await p.wait(10_000);
    await p.tap("Open its latest run");
    expect(p.went[0]).toMatchObject({ screenId: "bots.code.job", params: { id: "j9" } });
  });
});

describe("while a press is out", () => {
  const BILLS = { plan: { todos: [BILL, todo("k9", "Pay the rent", { kind: "due", due: "2026-10-28" })] } };
  it("another row they opened stays open, and its own answer is not taken for the first one's", async () => {
    const h = held();
    let n = 0;
    const p = play(await tab(BILLS), { answer: () => (n++ ? { ok: true } : h.answer()) });
    // The first is open when the page comes.
    const [first, second] = p.says().indexOf("Pay the rent") < p.says().indexOf("Pay the water bill") ? ["k9", "Pay the water bill"] : ["k1", "Pay the rent"];
    await p.tap("Later");
    await p.tap(second);
    expect(p.has("Already paid")).toBe(true);
    h.give({ ok: true });
    await p.wait(0);
    expect([p.says().includes("Put off"), p.has("Already paid")]).toEqual([true, true]);
    await p.tap("Already paid");
    expect((p.calls[1]!.body as { item: string }).item).toBe(first === "k9" ? "pt:k1" : "pt:k9");
    expect([p.says().includes("Put off"), p.says().includes("Marked paid")]).toEqual([false, true]);
    // The first press's ten seconds end; the second one's answer still has its own.
    await p.wait(9_999);
    expect(p.has("Undo")).toBe(true);
  });
});

describe("taking a row off the list", () => {
  const list = (rows: WorkInput["todos"]) => draw(SCREENS.activityAll, { part: "earlier" }, { "GET /v1/botsapp/activities/all?part=earlier&tz=330": { part: "earlier", earlier: board({ work: { todos: rows } }).earlier, missing: [] } });
  const MILK = { id: "d1", title: "Buy milk", kind: "todo", doneAt: N - H }, FEES = { id: "d2", title: "Send the fees", kind: "todo", doneAt: N - 2 * H };
  it("is behind Edit, at once, and comes back if it could not be done", async () => {
    const p = play(await list([MILK, FEES]));
    expect(p.has("Take this off the list")).toBe(false);
    await p.tap("Edit");
    await p.tap("Take this off the list", "Buy milk");
    expect([p.says().includes("Buy milk"), p.calls]).toEqual([false, []]);
    await p.wait(500);
    expect([bodies(p.calls), p.says().includes("Buy milk"), p.says().includes("Send the fees")]).toEqual([['POST /v1/shell/activity/clear {"id":"todo:d1"}'], false, true]);
    await p.redraw(await list([FEES]));
    await p.wait(500);
    // Edit is as they left it.
    expect([p.has("Take this off the list"), p.says().includes("Send the fees")]).toEqual([true, true]);
    await p.tap("Take this off the list");
    expect([p.says().includes("Send the fees"), p.says().includes("Today")]).toEqual([false, false]);
    await p.wait(500);
    const lost = play(await list([MILK]), { answer: () => { throw new NoAnswer(); } });
    await lost.tap("Edit");
    await lost.tap("Take this off the list");
    await lost.wait(500);
    expect([lost.says().includes("Buy milk"), lost.toasts]).toEqual([true, ["Couldn't do that just now. Try again."]]);
  });
});

describe("a double tap", () => {
  it("on a cross takes one row off, and the next cross answers a moment later", async () => {
    const todos = ["Wiring", "Paint", "Lamp"].map((title, i) => ({ id: `d${i}`, title, kind: "todo", doneAt: N - (i + 1) * H }));
    const p = play(await draw(SCREENS.activityAll, { part: "earlier" }, { "GET /v1/botsapp/activities/all?part=earlier&tz=330": { part: "earlier", earlier: board({ work: { todos } }).earlier, missing: [] } }));
    await p.tap("Edit");
    await p.tap("Take this off the list", "Wiring");
    await p.tap("Take this off the list", "Paint");
    expect([p.says().includes("Wiring"), p.says().includes("Paint")]).toEqual([false, true]);
    await p.wait(500);
    expect(p.calls.length).toBe(1);
    await p.tap("Take this off the list", "Paint");
    await p.wait(500);
    expect([p.says().includes("Paint"), p.calls.length]).toEqual([false, 2]);
  });
});

describe("one kind of what was done", () => {
  it("a kind that was chosen stays chosen when so few of it are left that it has no chip", async () => {
    const made = (n: number) => Array.from({ length: n }, (_, i) => ({ slug: `b${i}`, name: `Helper ${i}`, createdAt: N - (i + 1) * 30 * H }));
    const ticked = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: `Errand ${i}`, kind: "todo", doneAt: N - (i + 1) * H }));
    const list = (bots: number) => draw(SCREENS.activityAll, { part: "earlier" }, { "GET /v1/botsapp/activities/all?part=earlier&tz=330": { part: "earlier", earlier: board({ work: { todos: ticked(12), made: made(bots) } }).earlier, missing: [] } });
    const p = play(await list(3));
    await p.tap("Made");
    expect([p.says().includes("Helper 0"), p.says().includes("Errand 0")]).toEqual([true, false]);
    await p.redraw(await list(2));
    expect([p.says().includes("Helper 0"), p.says().includes("Helper 1"), p.says().includes("Errand 0")]).toEqual([true, true, false]);
  });
});

describe("several things at once", () => {
  it("a more urgent need that arrives comes closed, under nobody's thumb: what is open stays open", async () => {
    const p = play(await tab({ plan: { todos: [BILL] } }));
    expect(p.has("Already paid")).toBe(true);
    await p.redraw(await tab({ work: { tasks: [task()] }, plan: { todos: [BILL] } }));
    expect(p.says().indexOf("Create issue: Card machine")).toBeLessThan(p.says().indexOf("Pay the water bill"));
    expect([p.has("Already paid"), p.has("Yes, do it")]).toEqual([true, false]);
    // Answered, or gone from somewhere else: nothing opens by itself either.
    await p.redraw(await tab({ work: { tasks: [task()] } }));
    expect(p.has("Yes, do it")).toBe(false);
    await p.tap("Create issue: Card machine");
    expect(p.has("Yes, do it")).toBe(true);
  });
  it("closed by a tap, the first one stays closed", async () => {
    const p = play(await tab({ plan: { todos: [BILL] } }));
    await p.tap("Pay the water bill");
    await p.redraw(await tab({ plan: { todos: [BILL, SHOES] } }));
    expect(p.has("Already paid")).toBe(false);
  });
  it("two answered one after the other both wait: the first cannot be answered again meanwhile", async () => {
    const other = task({ id: "t2", createdAt: N - 4 * MIN, updatedAt: N - 3 * MIN, approval: { id: "ap2", connector: "linear", preview: "Create page in Linear — title: \"Prices\"", risk: "write" } });
    const p = play(await tab({ work: { tasks: [task(), other] } }), { answer: () => new Promise(() => {}) });
    await p.tap("Yes, do it");
    await p.tap("Create page: Prices");
    await p.tap("No");
    await p.tap("Create issue: Card machine");
    expect([p.says().includes("One moment…"), p.has("Yes, do it"), p.has("No"), p.calls.length]).toEqual([true, false, false, 2]);
  });
  it("a tick stays from the tap on, though the news of the one before draws the page again under it", async () => {
    const day = (...todos: PlanTodo[]): Day => ({ plan: { todos } });
    const second = held();
    const p = play(await coming(day(SHOES, CAKE)), { answer: (c) => ((c.body as { item: string }).item === "pt:k3" ? second.answer() : { ok: true }) });
    await p.tap("Mark done", "Collect the shoes");
    await p.tap("Mark done", "Book the cake");
    await p.redraw(await coming(day(CAKE)));
    await p.tap("Mark done", "Book the cake");
    expect(p.calls).toHaveLength(2);
    second.give({ ok: true });
    await p.wait(0);
    expect([p.says().includes("Done"), p.calls.length]).toEqual([true, 2]);
    // Its ring is its Undo now, so it is still filled.
    await p.tap("Mark done", "Book the cake");
    expect(bodies(p.calls)[2]).toContain('"action":"undone"');
  });
  it("an Undo that comes back late takes only its own answer away", async () => {
    const undo = held();
    const RENT = todo("k9", "Pay the rent", { kind: "due", due: "2026-10-28", payee: "Imran" });
    const p = play(await tab({ plan: { todos: [BILL, RENT] } }), { answer: (c) => ((c.body as { action: string }).action === "unpaid" ? undo.answer() : { ok: true }) });
    await p.tap("Already paid");
    await p.tap("Undo");
    await p.tap("Pay the rent");
    await p.tap("Already paid");
    undo.give({ ok: true });
    await p.wait(0);
    expect([p.says().includes("Marked paid"), p.has("Undo")]).toEqual([true, true]);
  });
});
