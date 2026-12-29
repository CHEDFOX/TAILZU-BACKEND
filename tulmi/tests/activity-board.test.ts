/**
 * ACTIVITIES, WHAT IS COMING AND WHERE EACH THING STANDS (src/botsBots/activityPlan.ts, activityBoard.ts).
 *
 *   COMING    what is theirs and late first, then by day and time, what has no day after, what they paused last; a wait is never late;
 *             put off with Later, it is not late until it comes back; a call the bot joins and its entry on the calendar are one row, and so is a repeating event
 *   THE BOARD a thing is in one place: what waits on them (what runs out first, first), what is going on, what is coming, what it came to
 *   ONE ROW   news about something still on the list is said on that thing's row; a day's small things are one row
 *   NO NAGS   what nobody answers in a week moves down, and what is cleared stays gone, but never a thing still waiting for an answer
 */
import { describe, expect, it } from "vitest";
import { allComing, ASKED_MS, boardOf, comingFirst, doneToday, EARLIER_DAYS, EARLIER_MAX, foldDays, roomFor, TAB, tabOf, type Board } from "../src/botsBots/activityBoard.js";
import { planFrom, type PlanInput, type PlanItem, type PlanTodo } from "../src/botsBots/activityPlan.js";
import { workFrom, type WorkItem } from "../src/botsBots/activityWork.js";
import { lineText, phraseText, w } from "../src/experience/say.js";

const IST = 330;
/** Wed 28 Oct 2026, 2:42 pm in India. */
const N = Date.UTC(2026, 9, 28, 9, 12);
const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const look = (slug: string) => ({ name: slug, color: "#888888" });
const plan = (o: Partial<PlanInput> = {}): PlanItem[] => planFrom({ now: N, tz: IST, routines: [], codeSchedules: [], todos: [], events: [], meetings: [], mail: [], look, ...o });
/** "id | title | how it stands | when". */
const said = (l: ReadonlyArray<Pick<PlanItem, "id" | "title" | "line" | "when">>): string[] => l.map((x) => `${x.id} | ${x.title} | ${lineText(x.line)} | ${x.when ? phraseText(x.when) : ""}`);
const todo = (id: string, title: string, o: Partial<PlanTodo> = {}): PlanTodo => ({ id, title, due: null, at: null, done: false, fixed: false, ...o });
const event = (id: string, title: string, start: number, o: object = {}) => ({ id, seriesId: id, title, start, end: start + H, allDay: false, day: new Date(start + IST * MIN).toISOString().slice(0, 10), repeat: "", fixed: false, ...o });

describe("a bill of the plan that was paid by asking Talk", () => {
  const LINK = "upi://pay?pa=ravi@okaxis&pn=Ravi%20Kumar&tn=rent";
  const rent = (o: Partial<PlanTodo> = {}) => plan({ todos: [todo("k1", "Rent", { kind: "due", due: "2026-10-28", payee: "Ravi Kumar", ...o })] });
  const asked = workFrom({ now: N, tz: IST, look, turns: [{ id: "c1", role: "bot", text: "", at: N - H, opens: [], approvals: [], paise: 0, did: { upi: LINK } }] });
  const receipt = (at: number) => workFrom({ now: N, tz: IST, look, events: [{ id: "e1", kind: "paid", bot: "tailzu", title: "Rent", payee: "Ravi Kumar", amountPaise: 0, paise: 0, at }] as never });
  const rows = (work: ReturnType<typeof workFrom>, p = rent()) => { const b = boardOf(work, p, { now: N, tz: IST }); return [b.needs.map((x) => `${x.id} ${x.plan?.[0]?.pay ?? ""}`.trim()), b.coming.map((x) => x.id), b.earlier.map((x) => x.id)]; };
  it("is one row while it waits, with Talk's link to pay it, and none once they said they paid", () => {
    expect(rows(asked)).toEqual([[`todo:k1 ${LINK.replace("&tn", "&cu=INR&tn")}`], [], []]);
    expect(rows(receipt(N - H))).toEqual([[], [], ["pay:e1"]]);
  });
  it("last week's payment answers nothing, nor does one to somebody else; not due yet, the payment asked for stands by itself", () => {
    expect(rows(receipt(N - 6 * 24 * H))[0]).toEqual(["todo:k1"]);
    expect(rows(receipt(N - H), rent({ payee: "Meena" }))[0]).toEqual(["todo:k1"]);
    expect(rows(asked, rent({ due: "2026-10-31" }))).toEqual([["upi:c1"], ["todo:k1"], []]);
  });
  it("a payment just asked for is never lost with its bill: over a week late it has its own row, and where Nudj is asking, Pay is on that card", () => {
    expect(rows(asked, rent({ due: "2026-10-15" }))).toEqual([["upi:c1"], ["todo:k1"], []]);
    const card = { type: "ask", key: "f1:1", until: N + H, question: "Rent", reason: "Must not miss", item: "pt:k1", buttons: [{ id: "done", label: "Done", primary: true }, { id: "later", label: "Later" }] };
    const both = workFrom({ now: N, tz: IST, look, cards: [card] as never, turns: [{ id: "c1", role: "bot", text: "", at: N - H, opens: [], approvals: [], paise: 0, did: { upi: LINK } }] });
    const b = boardOf(both, rent(), { now: N, tz: IST });
    expect(b.needs.map((x) => [x.id, x.act?.buttons.map((y) => [y.label, !!y.primary, y.open?.screen])])).toEqual([["ask:f1:1", [["Pay", true, "bots.approve"], ["Done", false, undefined], ["Later", false, undefined]]]]);
  });
  it("ticked by the payment, it is still one row, and one thing done", () => {
    const work = workFrom({ now: N, tz: IST, look, events: [{ id: "e1", kind: "paid", bot: "tailzu", title: "Rent", payee: "Ravi Kumar", amountPaise: 0, paise: 0, at: N - H }] as never,
      todos: [{ id: "k1", title: "Rent", kind: "due", payee: "Ravi Kumar", doneAt: N - H + 40 }, { id: "k0", title: "Rent", kind: "due", payee: "Ravi Kumar", doneAt: N - 29 * D }], missed: [{ id: "m1", line: "Rent", at: N - 2 * H, item: "pt:k1" }] as never });
    expect([boardOf(work, [], { now: N, tz: IST }).earlier.map((x) => x.id), doneToday(work, N, IST)]).toEqual([["pay:e1", "todo:k0"], 1]);
  });
});

describe("what is coming", () => {
  it("late first with the newest of them on top, then by time, no day after, paused last", () => {
    const l = plan({
      todos: [
        todo("k1", "old thing", { due: "2026-10-02" }), todo("k2", "Pay the electricity bill", { kind: "due", due: "2026-10-26", payee: "BESCOM", payLink: "upi://pay?pa=x@y" }), todo("k3", "Book the cake", { due: "2026-10-29" }),
        todo("k4", "Someday"), todo("k5", "Ticked", { due: "2026-10-29", done: true }), todo("k6", "Call Ravi", { due: "2026-10-28", at: N - H }),
      ],
      routines: [
        { id: "r1", bot: { slug: "tailzu" }, task: "Sum up my week", when: "Every Friday at 5 pm", status: "on", next: { at: N + 50 * H, words: "" } },
        { id: "r2", bot: "mail", task: "File what came in", when: "Every day at 7:30 am", status: "paused", next: null },
      ],
      events: [event("e1", "Dentist", N + 2 * H, { where: "Indiranagar" })],
    });
    expect(said(l)).toEqual([
      "todo:k6 | Call Ravi | To-do | Today 1:42 pm", "todo:k2 | Pay the electricity bill | To pay · BESCOM | Monday", "todo:k1 | Old thing | To-do | 2 Oct",
      "event:e1 | Dentist | Indiranagar | Today 4:42 pm", "todo:k3 | Book the cake | To-do | Tomorrow", "routine:r1 | Sum up my week | Every Friday | Friday 4:42 pm",
      "todo:k4 | Someday | To-do | ", "routine:r2 | File what came in | Paused · Every day | ",
    ]);
    expect(l.map((x) => x.state)).toEqual(["late", "late", "late", "on", "on", "on", "on", "paused"]);
    expect([l[1]!.pay, l[2]!.pay]).toEqual(["upi://pay?pa=x@y", undefined]);
  });
  it("a wait is somebody else's to do: past its day it is not late, and stands with what has no day", () => {
    const l = plan({ todos: [todo("k1", "Quote for the shelves", { kind: "wait", due: "2026-10-20", who: "Imran" }), todo("k2", "Cake", { due: "2026-10-30" })] });
    expect(l.map((x) => [x.id, x.state, x.at === null, lineText(x.line)])).toEqual([["todo:k2", "on", false, "To-do"], ["todo:k1", "on", true, "Waiting on Imran"]]);
  });
  it("put off with Later, a to-do stands at the time it comes back, and is not late until then", () => {
    const put = (o: Partial<PlanTodo>) => plan({ todos: [todo("k1", "Pay the electricity bill", { kind: "due", due: "2026-10-28", at: N - H, payee: "BESCOM", snoozes: 1, ...o })] })[0]!;
    const off = put({ remindAt: N + 5 * H });
    expect([off.state, off.off, off.snoozes, ...said([off])]).toEqual(["on", true, 1, "todo:k1 | Pay the electricity bill | Put off · To pay · BESCOM | Today 7:42 pm"]);
    const back = put({ remindAt: N - MIN });
    expect([back.state, back.off, back.snoozes]).toEqual(["late", undefined, 1]);
  });
  it("says who gave them something, and only then can they say they can't", () => {
    const [x, y] = plan({ todos: [todo("k1", "Pick up the medicine", { due: "2026-10-29", from: "Asha", spaceId: "s1", fixed: true }), todo("k2", "Milk", { from: "You", spaceId: "s1" })] });
    expect([lineText(x!.line), x!.given, x!.fixed, lineText(y!.line), y!.given]).toEqual(["From Asha", true, true, "To-do", undefined]);
  });
  it("what somebody else has is theirs: not late, who has it, and no day once it has gone; so is a wait", () => {
    const [x] = plan({ todos: [todo("k1", "Water the plants", { due: "2026-10-28", at: N - H, held: "Mom" })] });
    expect([x!.state, lineText(x!.line)]).toEqual(["on", "Mom has it"]);
    const [y, z] = plan({ todos: [todo("k2", "The numbers", { kind: "wait", who: "Rahul", due: "2026-10-22" }), todo("k3", "Plants", { due: "2026-10-22", held: "Mom" })] });
    expect([y!.when, y!.day, z!.when, z!.day]).toEqual([undefined, null, undefined, null]);
  });
  it("an event stays until it ends, is one row however often it repeats, and one that is over is not coming", () => {
    const l = plan({ events: [
      event("e1", "Workshop", N - H, { end: N + H }), event("e2", "Over", N - 3 * H, { end: N - 2 * H }), event("s@2026-10-29", "Stand-up", N + D, { seriesId: "s", repeat: "daily" }),
      event("s@2026-10-30", "Stand-up", N + 2 * D, { seriesId: "s", repeat: "daily" }), event("e3", "Diwali", Date.UTC(2026, 9, 27, 18, 30), { allDay: true, day: "2026-10-28", end: undefined }),
    ] });
    expect(said(l)).toEqual(["event:e3 | Diwali | All day | Today", "event:e1 | Workshop | Calendar | Now", "event:s@2026-10-29 | Stand-up | Repeats | Tomorrow 2:42 pm"]);
  });
  it("a call the bot joins, or is in, stands for its entry on the calendar; a different one at the same time does not", () => {
    const at = N + 2 * H;
    const l = plan({ meetings: [{ id: "m1", title: "Design review", status: "scheduled", joinAt: at }, { id: "m2", title: "Gone", status: "cancelled", joinAt: at }], events: [event("e1", "design review", at + 5 * MIN), event("e2", "Lunch with Asha", at)] });
    expect(said(l)).toEqual(["meeting:m1 | Design review | X0 takes notes | Today 4:42 pm", "event:e2 | Lunch with Asha | Calendar | Today 4:42 pm"]);
    for (const status of ["joining", "waiting", "in_call"]) {
      expect(plan({ meetings: [{ id: "m1", title: "Design review", status, joinAt: N - 5 * MIN }], events: [event("e1", "Design review", N - 5 * MIN)] }), status).toEqual([]);
    }
  });
  it("only mail with a time is coming, a trip until its last day, and Xode's standing work has a page here", () => {
    const l = plan({
      mail: [{ id: 7, companyId: "b1", subject: "Re: catering", summary: null, status: "scheduled", sendAt: N + 3 * H, createdAt: N }, { id: 8, companyId: "b1", subject: "Refund?", summary: null, status: "drafted", sendAt: null, createdAt: N }],
      trips: [{ id: "t1", place: "Goa", from: "2026-10-31", to: "2026-11-02", nights: 2, packed: 3, of: 6 }, { id: "t2", place: "Pune", from: "2026-10-20", to: "2026-10-22", nights: 2, packed: 0, of: 0 }],
      codeSchedules: [{ id: "c1", projectId: "p1", task: "Update the packages", when: "every Monday at 9:00 am", status: "on", nextAt: N + 5 * D, lastJobId: "j9" }],
    });
    expect(said(l)).toEqual(["mail:b1:7 | Re: catering | Sends by itself | Today 5:42 pm", "trip:t1 | Goa | 2 nights · 3 of 6 packed | Saturday", "code:c1 | Update the packages | Every Monday | Monday 2:42 pm"]);
    expect(l[2]!.open).toEqual({ screenId: "bots.activities.item", params: { id: "code:c1" } });
    // Whatever is on this list has a page, so a row is never a dead end.
    expect(plan({ todos: [todo("k1", "A")], events: [event("e1", "B", N + H)], meetings: [{ id: "m1", title: "C", status: "scheduled", joinAt: N + H }], routines: [{ id: "r1", bot: null, task: "D", when: "every day", status: "on", next: null }] }).concat(l).filter((p) => !p.open)).toEqual([]);
  });
  it("our words hold no number, name or place: they are the same few strings for everybody", () => {
    const l = plan({
      todos: [todo("k1", "A", { kind: "wait", who: "Rahul", due: "2027-01-09" }), todo("k2", "B", { fixed: true, spaceId: "s", from: "Dad" })], events: [event("e1", "C", N + 40 * D, { where: "Goa" })],
      trips: [{ id: "t", place: "Goa", from: "2026-10-31", to: "2026-11-02", nights: 1, packed: 3, of: 6 }],
    });
    for (const x of l) for (const p of [...x.line, ...(x.when ? [x.when] : [])]) if ("w" in p) expect(p.w).not.toMatch(/[1-9]|Rahul|Dad|Goa/);
  });
});

const item = (id: string, o: Partial<WorkItem> = {}): WorkItem => ({
  id, kind: id.split(":")[0] as WorkItem["kind"], ref: id.split(":")[1]!, group: "plan", bot: { slug: "plan", name: "Nudj", color: "#888" }, title: id, line: [w("Done")], at: N - H, state: "done", ...o,
});
const board = (work: WorkItem[], p: PlanItem[] = [], cleared: string[] = []): Board => boardOf(work, p, { now: N, tz: IST, cleared: new Set(cleared) });
const ids = (b: Board) => ({ needs: b.needs.map((x) => x.id), doing: b.doing.map((x) => x.id), coming: b.coming.map((x) => x.id), earlier: b.earlier.map((x) => x.id) });

describe("the board", () => {
  it("puts each thing in one place, and what runs out first is asked first", () => {
    const b = board([
      item("job:q", { state: "needs", at: N - 2 * D }), item("ask:k", { state: "needs", until: N + 3 * H }), item("task:t", { state: "needs", until: N + 20 * MIN }), item("capture:c", { state: "needs", until: N + 5 * D }),
      item("film:f", { state: "working" }), item("computer:c", { state: "held" }), item("todo:d"), item("job:x", { state: "failed", at: N - D }),
    ], plan({ todos: [todo("k3", "Book the cake", { due: "2026-10-29" })] }));
    expect(ids(b)).toEqual({ needs: ["task:t", "ask:k", "job:q", "capture:c"], doing: ["film:f", "computer:c"], coming: ["todo:k3"], earlier: ["todo:d", "job:x"] });
  });
  it("asks for a week, then lets go: the row moves down with the same words", () => {
    const old = item("film:f", { state: "needs", at: N - ASKED_MS - 1, line: [w("Ready to film when you are")] });
    expect(ids(board([old]))).toEqual({ needs: [], doing: [], coming: [], earlier: ["film:f"] });
    expect(ids(board([item("job:h", { state: "held", at: N - ASKED_MS - 1 })])).earlier).toEqual(["job:h"]);
  });
  it("what stands still until it is answered is here until it is, and an old one is never in the way of today's", () => {
    const old = ["mail:waiting", "job:q", "share:a"].map((id, i) => item(id, { state: "needs", at: N - (30 + i) * D }));
    expect(ids(board(old))).toEqual({ needs: ["share:a", "job:q", "mail:waiting"], doing: [], coming: [], earlier: [] });
    const today = [item("mail:new", { state: "needs", at: N - H }), item("routine:r", { state: "needs", at: N - 2 * D }), item("job:new", { state: "needs", at: N - 6 * D })];
    expect(ids(board([...old, ...today])).needs).toEqual(["job:new", "routine:r", "mail:new", "share:a", "job:q", "mail:waiting"]);
    // What was due long ago is not old for that: it is asked by its day (theirs comes first), as it always was.
    expect(ids(board([...old, item("ask:k", { state: "needs", until: N + H, at: 0 })])).needs[0]).toBe("ask:k");
  });
  it("a routine that stopped is asked about, and is not also in what is coming", () => {
    const p = plan({ routines: [{ id: "r1", bot: "tailzu", task: "Sum up my week", when: "Every Friday at 5 pm", status: "paused", next: null }] });
    expect(ids(board([item("routine:r1", { state: "needs" })], p))).toMatchObject({ needs: ["routine:r1"], coming: [] });
    expect(ids(board([], p)).coming).toEqual(["routine:r1"]);
  });
  it("what is cleared stays gone, unless it still waits for an answer; a month is as far back as it goes", () => {
    const b = board([item("todo:a"), item("job:b", { state: "needs" }), item("todo:old", { at: N - (EARLIER_DAYS + 1) * D })], [], ["todo:a", "job:b"]);
    expect(ids(b)).toEqual({ needs: ["job:b"], doing: [], coming: [], earlier: [] });
  });
});

describe("theirs to do, and its day is up", () => {
  it("a bill on its last day, or late, is a row of its own; put off, it is only coming", () => {
    const p = plan({ todos: [
      todo("k1", "Electricity bill", { kind: "due", due: "2026-10-28", payee: "BESCOM" }), todo("k2", "Water bill", { kind: "due", due: "2026-10-25" }),
      todo("k3", "Gas bill", { kind: "due", due: "2026-10-28", snoozes: 1, remindAt: N + 5 * H }), todo("k4", "Rent", { kind: "due", due: "2026-11-01" }),
    ] });
    const b = board([], p);
    expect(said(b.needs)).toEqual(["todo:k1 | Electricity bill | Last day today · BESCOM | ", "todo:k2 | Water bill | Late | Sunday"]);
    expect(b.needs.map((x) => [x.kind, x.plan!.length, x.until !== undefined])).toEqual([["due", 1, true], ["due", 1, false]]);
    expect(b.coming.map((x) => x.id)).toEqual(["todo:k3", "todo:k4"]);
  });
  it("one late to-do is itself; more are one row that holds them; after a week they are only on the whole list", () => {
    const late = (n: number, due: string) => todo(`k${n}`, `Thing ${n}`, { due });
    const one = board([], plan({ todos: [late(1, "2026-10-27")] }));
    expect(said(one.needs)).toEqual(["todo:k1 | Thing 1 | Late | Yesterday"]);
    const more = board([], plan({ todos: [late(1, "2026-10-27"), late(2, "2026-10-25"), late(3, "2026-10-02")] }));
    expect(said(more.needs)).toEqual(["late | 2 to-dos are late | Thing 1, Thing 2 | "]);
    expect([more.needs[0]!.plan!.map((x) => x.id), more.coming.map((x) => [x.id, x.state])]).toEqual([["todo:k1", "todo:k2"], [["todo:k3", "late"]]]);
  });
  it("what somebody is already asked about is not asked twice", () => {
    const p = plan({ todos: [todo("k1", "Mom's medicine", { due: "2026-10-27" })] });
    expect(ids(board([item("ask:follow:1", { state: "needs", until: N + H, about: "pt:k1" })], p))).toEqual({ needs: ["ask:follow:1"], doing: [], coming: [], earlier: [] });
  });
});

describe("one thing, one row", () => {
  const call = item("call:v", { state: "failed", about: "pt:k1", at: Date.UTC(2026, 9, 28, 8, 32), line: [w("Missed call from X0")] });
  it("a missed call about something still on the list is said on that row; once it is done, or asked about, it says nothing more", () => {
    const later = plan({ todos: [todo("k1", "Rent", { kind: "due", due: "2026-10-30" })] });
    expect(phraseText(board([call], later).coming[0]!.news!)).toBe("X0 called 2:02 pm");
    // On its last day the news is on the row that asks.
    const today = board([call], plan({ todos: [todo("k1", "Electricity bill", { kind: "due", due: "2026-10-28", payee: "BESCOM" })] }));
    expect([said(today.needs), today.earlier]).toEqual([["todo:k1 | Electricity bill | Last day today · X0 called 2:02 pm | "], []]);
    expect(ids(board([call, item("todo:k1")])).earlier).toEqual(["todo:k1"]);
    expect(ids(board([call, item("ask:x", { state: "needs", until: N + H, about: "pt:k1" })], later))).toMatchObject({ needs: ["ask:x"], coming: [], earlier: [] });
    // About something that is nowhere else, it is the only word there is.
    expect(ids(board([call])).earlier).toEqual(["call:v"]);
  });
  it("a call about one day of a repeating event is said on the event", () => {
    const p = plan({ events: [event("s@2026-10-29", "Physio", N + D, { seriesId: "s", repeat: "daily" })] });
    const b = board([item("call:v", { state: "failed", about: "pe:s.2026-10-29:2026-10-29", at: N - H })], p);
    expect([b.earlier.length, phraseText(b.coming[0]!.news!)]).toEqual([0, "X0 called 1:42 pm"]);
  });
  it("Dad can't do it is said on the to-do that is still open", () => {
    const cant = item("follow:f:passed", { state: "failed", about: "pt:k1", line: [w("{who} can't do it", { who: "Dad" })] });
    const b = board([cant], plan({ todos: [todo("k1", "Pick up the medicine", { due: "2026-10-28" })] }));
    expect([b.earlier.length, phraseText(b.coming[0]!.news!)]).toEqual([0, "Dad can't do it"]);
  });
});

describe("many late to-dos", () => {
  const late = (n: number, due: string) => Array.from({ length: n }, (_, i) => todo(`${due}-${i}`, `Chore ${i}`, { due }));
  const see = (todos: PlanTodo[]) => { const b = boardOf([], plan({ todos, events: [event("e1", "Dentist", N + D)] }), { now: N, tz: IST }); return { b, all: allComing(b).map((x) => x.id) }; };
  it("more than their row can show are all on the whole list; as many as it can are not said twice", () => {
    const { b, all } = see(late(12, "2026-10-26"));
    expect([b.needs.map((x) => x.id), b.coming.map((x) => x.id), all.length, all.at(-1)]).toEqual([["late"], ["event:e1"], 13, "event:e1"]);
    expect(see(late(8, "2026-10-26")).all).toEqual(["event:e1"]);
  });
  it("a hundred old ones never push what is coming off the list", () => {
    const { b, all } = see([...late(100, "2026-10-02"), ...late(30, "2026-10-26")]);
    expect([b.coming.length, b.coming.at(-1)!.id, all.length, all.at(-1), all.filter((x) => x.includes("10-26")).length]).toEqual([60, "event:e1", 60, "event:e1", 30]);
  });
});

describe("what is only worth a glance", () => {
  const did = (n: number, at = N - n * H): WorkItem => ({ id: `job:${n}`, kind: "job", ref: String(n), group: "code", bot: { slug: "code", ...look("code") }, title: `Job ${n}`, line: [w("Finished")], at, state: "done" });
  const quiet = (n: number, at = N - n * H - 1): WorkItem => ({ ...did(n, at), id: `ask:day-${n}`, kind: "talk", quiet: true });
  const list = (d: number, q: number): WorkItem[] => [...Array.from({ length: d }, (_, i) => did(i)), ...Array.from({ length: q }, (_, i) => quiet(i))].sort((a, b) => b.at - a.at);
  it("takes only the places that what was done leaves, in its own order, on the tab and on the whole list; and is nothing finished today", () => {
    expect(roomFor(list(2, 3), 4).map((x) => x.id)).toEqual(["job:0", "ask:day-0", "job:1", "ask:day-1"]);
    expect(roomFor(list(5, 3), 4).map((x) => x.id)).toEqual(["job:0", "job:1", "job:2", "job:3"]);
    const board = boardOf(list(EARLIER_MAX - 1, 9), [], { now: N, tz: IST });
    expect([board.earlier.length, board.earlier.filter((x) => x.quiet).map((x) => x.id)]).toEqual([EARLIER_MAX, ["ask:day-0"]]);
    expect(tabOf(boardOf(list(TAB.earlier, 3), [], { now: N, tz: IST }), { now: N, tz: IST }).earlier.some((x) => x.quiet)).toBe(false);
    expect(doneToday(list(2, 3), N, IST)).toBe(2);
  });
});

describe("what the tab has room for", () => {
  it("one-off things and what comes round today or tomorrow come first; a weekly routine never pushes Friday's dentist off", () => {
    const r = (id: string, at: number, status = "on") => ({ id, bot: "tailzu", task: id, when: "Every week", status, next: { at, words: "" } });
    const coming = board([], plan({
      routines: [r("soon", N + 3 * H), r("weekly", N + 2 * D), r("held", N, "paused")], events: [event("e1", "Dentist", N + 3 * D)],
      todos: [todo("old", "Old thing", { due: "2026-10-02" }), todo("k", "Someday")],
    })).coming;
    expect(coming.map((x) => x.id)).toEqual(["todo:old", "routine:soon", "routine:weekly", "event:e1", "todo:k", "routine:held"]);
    expect(comingFirst(coming, N, IST).map((x) => x.id)).toEqual(["routine:soon", "event:e1", "todo:k", "routine:weekly", "todo:old", "routine:held"]);
  });
});

describe("a day's small things", () => {
  const t = (id: string, h: number, o: Partial<WorkItem> = {}) => item(`todo:${id}`, { title: id, at: N - h * H, ...o });
  it("to-dos ticked from two are one row a day, with their names; a bill paid and what somebody else did stay out", () => {
    const l = foldDays([t("milk", 1), t("bread", 2), item("follow:x", { at: N - 2.5 * H }), t("bill", 3, { group: "pay" }), t("plumber", 26)], IST);
    expect(l.map((x) => [x.id, x.head ? phraseText(x.head) : x.title, lineText(x.line)])).toEqual([
      ["fold:2026-10-28:todo", "2 to-dos done", "milk, bread"], ["follow:x", "follow:x", "Done"], ["todo:bill", "bill", "Done"], ["todo:plumber", "plumber", "Done"],
    ]);
    expect(l[0]!.parts!.map((x) => x.id)).toEqual(["todo:milk", "todo:bread"]);
  });
  it("pictures and one app's changes from three; what did not finish is never folded away", () => {
    const pic = (n: number, o: Partial<WorkItem> = {}) => item(`picture:${n}`, { kind: "picture", at: N - n * MIN, ...o });
    expect(foldDays([pic(1), pic(2)], IST)).toHaveLength(2);
    expect(foldDays([pic(1), pic(2), pic(3)], IST).map((x) => phraseText(x.head!))).toEqual(["3 pictures made"]);
    const app = (n: number, name: string, o: Partial<WorkItem> = {}) => item(`task:${n}`, { app: name, at: N - n * MIN, ...o });
    const l = foldDays([app(1, "Google Calendar"), app(2, "Google Calendar"), app(3, "Google Calendar"), app(4, "Slack"), app(5, "Google Calendar", { state: "failed" })], IST);
    expect(l.map((x) => [x.id, x.head ? `${phraseText(x.head)} | ${lineText(x.line)}` : x.state])).toEqual([["fold:2026-10-28:task:Google-Calendar", "3 changes made | Google Calendar"], ["task:4", "done"], ["task:5", "failed"]]);
  });
  it("counts things, not rows, for the daily word", () => {
    expect(doneToday([t("milk", 1), t("bread", 2), t("plumber", 26), item("job:x", { state: "failed" })], N, IST)).toBe(2);
  });
});
