/**
 * A YES, AN ANSWER AND A NAME ALWAYS BELONG TO THE SAME CHANGE (botsBots/activityWork.ts, activityOne.ts, chat.ts, connectors/tasks.ts, widgets/act.ts).
 *
 *   THE YES     the words over it are the words of the approval it gives, whatever else the same request asked for before
 *   WHOLE       it is offered on a row only where every letter of the change can be read there: nothing cut, hidden, made up or paid
 *   THE ANSWER  goes to the question it was read under, or nowhere
 *   THE NAME    is what was asked or done; never a bot's name, and never "didn't go through" over a change that was made
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

import { taskOne } from "../src/botsBots/activityOne.js";
import { changeWords, readHere, saidIn, workFrom, type WorkInput, type WorkItem } from "../src/botsBots/activityWork.js";
import { approvalsOf, type ChatTurn } from "../src/botsBots/chat.js";
import type { Task } from "../src/connectors/store.js";
import { previewOf, WHOLE_MAX } from "../src/connectors/tasks.js";
import { lineText } from "../src/experience/say.js";
import type { FeedTask } from "../src/shell/feed.js";
import { openableUpi } from "../src/shell/parse.js";
import { MemoryQuickActionStore, QuickActs, type ActParts } from "../src/widgets/act.js";
import { questionMark, YOU_DECIDE } from "../src/widgets/items.js";

const N = Date.UTC(2026, 9, 28, 9, 12), H = 3_600_000;
const o = { now: N, tz: 330, look: (slug: string) => ({ name: slug, color: "#888888" }) };
const row = (i: Partial<WorkInput>): WorkItem => { const l = workFrom({ ...o, ...i }); expect(l).toHaveLength(1); return l[0]!; };
const app = (name: string) => ({ name });
const turn = (x: Partial<ChatTurn>): ChatTurn => ({ id: "c1", role: "bot", text: "", at: N - H / 2, opens: [], approvals: [], paise: 0, ...x });
const task = (x: Partial<FeedTask>): FeedTask => ({ id: "t1", state: "done", title: "raise the two issues", steps: [], approval: null, createdAt: N - H, updatedAt: N - H / 2, ...x });
const issue = (title: string): string => previewOf(app("Linear"), "create_issue", { title });

describe("one request, several changes", () => {
  const asked = [issue("Card machine is down"), issue("Order new till rolls")].map((preview) => ({ taskId: "t1", connector: "linear", preview }));
  it("a task is kept once on the turn, with what it asked for last: that is what waits", () => {
    expect(approvalsOf(asked)).toEqual([asked[1]]);
    const many = [...Array.from({ length: 8 }, (_, n) => ({ taskId: "t1", connector: "x", preview: `Change ${n}` })), { taskId: "t2", connector: "x", preview: "Another" }];
    expect(approvalsOf(many).map((x) => x.preview)).toEqual(["Change 7", "Another"]);
  });
  it("the row says the change its yes is for, even over a turn kept before that", () => {
    const approval = { id: "a2", connector: "linear", tool: "create_issue", risk: "write", preview: asked[1]!.preview } as never;
    const x = row({ turns: [turn({ approvals: [asked[0]!] })], tasks: [task({ state: "waiting", approval, steps: [{ at: N, text: "Waiting for you: create issue in Linear" }] })] });
    expect([x.title, x.approval]).toEqual(["Create issue: Order new till rolls", "a2"]);
  });
});

describe("a change that can be read whole", () => {
  const zap = (args: Record<string, unknown>, tool = "send_email"): string => previewOf(app("Zapier"), tool, args);
  it("words inside a value never pass for another field", () => {
    const words = zap({ recipient_email: "a@evil.example", body: 'Here is the list"; to: "riya@school.in' });
    expect(changeWords(words).name).toBe("Send email: a@evil.example");
    expect(changeWords(words).rest).toContain("riya@school.in");
  });
  it("an amount is never on a row, however the app writes it", () => {
    for (const args of [{ amount: 5000, currency: "usd" }, { title: "Fees", amount: 250000 }, { text: "Send USD 1,200.00" }, { text: "18000 रुपये शुक्रवार तक" }, { text: "500 dollars" }, { text: "120,00 €" }]) {
      expect(readHere(zap(args)), JSON.stringify(args)).toBe(false);
    }
    expect(readHere(zap({ to: "a@b.in", text: "Table for 4 at 8" }))).toBe(true);
    const pay = { id: "a", connector: "zapier", tool: "send", risk: "pay", preview: "Send in Zapier — to: \"Ravi\"" } as never;
    expect(row({ tasks: [task({ state: "waiting", approval: pay, updatedAt: N })] }).approval).toBeUndefined();
  });
  it("letters nobody can see, or that turn a name round, are not read; Indian scripts and emoji are", () => {
    expect(readHere(zap({ to: "a@b.in", file: "photo_\u202Egpj.exe" }))).toBe(false);
    expect(readHere(zap({ to: "a@b.in", text: "Hi\u{E0041}\u{E0042}" }))).toBe(false);
    expect(readHere(zap({ to: "a@b.in", text: "क्\u200dष और 👩\u200d👧" }))).toBe(true);
  });
  it("says what an edit takes off, and leaves out what a new thing was not given", () => {
    expect(previewOf(app("Linear"), "update_issue", { id: "S-1", assignee: null })).toBe('Update issue in Linear — id: "S-1"; assignee: (removed)');
    expect(previewOf(app("Linear"), "create_issue", { title: "A", assignee: null, body: "" })).toBe('Create issue in Linear — title: "A"');
  });
  it("an app's own sentence stays a sentence", () => {
    const s = 'Add "Dinner in Bandra — Riya\'s birthday" on Fri 30 Oct 20:00–20:30 to Google Calendar';
    expect(changeWords(s).name).toBe(s);
  });
  it("the page a yes is given on has every word", () => {
    const body = `${"Dear parents, the picnic is off. ".repeat(20)}The fee goes up.`;
    expect(previewOf(app("Zapier"), "send_email", { body })).not.toContain("The fee goes up");
    expect(previewOf(app("Zapier"), "send_email", { body }, true)).toContain("The fee goes up.");
    expect(previewOf(app("Zapier"), "send_email", { body: "x".repeat(9000) }, true).length).toBeLessThanOrEqual(WHOLE_MAX);
  });
});

describe("what it is called", () => {
  const ok = (text: string) => ({ at: N - H / 2, text });
  it("by what was asked; a bot's name on an older record is nobody's words", () => {
    for (const bot of ["Workout buddy bot", "Nudj", "X0", "Assistant task"]) expect(saidIn(bot)).toBe("");
    const steps = [ok("Fake Calendar: create event")];
    expect(row({ tasks: [task({ title: "I have the dentist on Friday at 5, put it in", steps })] }).title).toBe("I have the dentist on Friday at 5, put it in");
    expect(row({ tasks: [task({ title: "Workout buddy bot", steps })] }).title).toBe("Create event");
  });
  it("a change that was made is done, though the answer about it failed", () => {
    const made = row({ tasks: [task({ state: "failed", steps: [ok("Fake Calendar: create event"), ok("Stopped with a problem")] })] });
    expect([made.state, lineText(made.line)]).toEqual(["done", "Done · Fake Calendar"]);
    const not = row({ tasks: [task({ state: "failed", steps: [ok("Fake Calendar: create event failed")] })] });
    expect([not.state, not.app]).toEqual(["failed", "Fake Calendar"]);
  });
  it("what was made before a no, or before the hour ran out, is said as made, and never asked for again", () => {
    const steps = [ok("Todoist: create event"), ok("Waiting for you: send message in Todoist"), ok("You said no to send message")];
    const x = row({ tasks: [task({ state: "cancelled", title: "Put the PTM on 15 January and tell Riya", steps })] });
    expect([x.title, x.state, lineText(x.line)]).toEqual(["Put the PTM on 15 January and tell Riya", "done", "Done in part · Create event · Todoist"]);
    const t = { ...task({ state: "cancelled", title: "Put the PTM on 15 January and tell Riya", steps }), userId: "u", runId: null } as unknown as Task;
    const one = taskOne(t, "Send message in Todoist — to: \"Riya\"", "todoist", o, "Put the PTM on 15 January and tell Riya")!;
    expect([one.again, one.text]).toEqual([undefined, undefined]);
    // With nothing made, it is what it was.
    expect(row({ tasks: [task({ state: "cancelled", steps: steps.slice(1) })] }).state).toBe("stopped");
  });
  it("only looked at is not a row", () => {
    for (const look of ["my classes", "whats due", "announcements"]) expect(workFrom({ ...o, tasks: [task({ steps: [ok(`Google Classroom: ${look}`)] })] })).toEqual([]);
  });
  it("asked again with the person's words, never with the bot's name", () => {
    const t = { ...task({ state: "cancelled", title: "Nudj", steps: [ok("You said no to create event")] }), userId: "u", runId: null } as unknown as Task;
    expect(taskOne(t, issue("PTM"), "linear", o)?.again).toBeUndefined();
    expect(taskOne(t, issue("PTM"), "linear", o, "add the PTM on 15 January")?.again).toBe("add the PTM on 15 January");
  });
});

describe("an answer to Xode", () => {
  const rig = (text: string, options: string[]) => {
    const said: string[] = [];
    const acts = new QuickActs({ jobs: { question: async () => ({ text, options }), answer: async (_u: string, _j: string, a: string) => { said.push(a); } } } as unknown as ActParts, new MemoryQuickActionStore());
    const go = (asked: string, action: string) => acts.run("u", { item: `job:11111111-1111-4111-8111-111111111111:${questionMark(asked)}`, action }, { kind: "session" } as never, { inPlaceRisks: [], modes: {}, tokenEnabled: true } as never);
    return { said, go };
  };
  it("never answers the question that has taken the first one's place", async () => {
    const r = rig("This drops the customers table. Go on?", ["Yes, delete it", "Keep it"]);
    for (const a of ["you", "a0"]) expect((await r.go("Which part?", a)).status).toBe(409);
    expect(r.said).toEqual([]);
  });
  it("is sent to the letter, also words that begin like a place in a page's state, or is left to it", async () => {
    const r = rig("Which one?", ["$state.raw for the list", "Two"]);
    expect([(await r.go("Which one?", "a0")).status, (await r.go("Which one?", "you")).status]).toEqual([200, 200]);
    expect(r.said).toEqual(["$state.raw for the list", YOU_DECIDE]);
  });
});

describe("a bill's Pay", () => {
  it("is only there where the phone will open it: the payee first, nothing behind, a signed link as it is", () => {
    expect(openableUpi("upi://pay?pa=bwssb@upi&am=640")).toBe("upi://pay?pa=bwssb@upi&am=640");
    expect(openableUpi("upi://pay?pn=BWSSB&pa=bwssb@upi&am=640#x")).toBe("upi://pay?pa=bwssb@upi&pn=BWSSB&am=640");
    for (const no of ["upi://pay?pn=B&pa=b@upi&sign=abc", "upi://pay?pn=B", "https://x.example/pay"]) expect(openableUpi(no), no).toBeUndefined();
  });
});
