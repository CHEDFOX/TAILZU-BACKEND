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
import { MemoryTable } from "../src/botsBots/rows.js";
import type { Task } from "../src/connectors/store.js";
import { ConnectorHub } from "../src/connectors/client.js";
import { MemoryConnectorStore } from "../src/connectors/store.js";
import { previewOf, TaskService, WHOLE_MAX } from "../src/connectors/tasks.js";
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

describe("one request, several changes, with the real tasks", () => {
  const U = "u1";
  async function rig(slow = 0) {
    const store = new MemoryConnectorStore(), did: string[] = [];
    const tool = (name: string, risk: string) => ({ name, description: name, risk, inputSchema: { type: "object", properties: { title: { type: "string" } } } });
    const cal = { id: "cal", name: "Cal", category: "Calendar", oneLine: "", aliases: [], url: "https://cal.example.test", auth: "oauth", kind: "native", provider: "google", verified: true } as never;
    const hub = new ConnectorHub({ store, catalog: [cal], redirectUrl: "https://x.example.test/cb", natives: { cal: {
      tools: () => [tool("create_event", "write"), tool("delete_event", "destructive"), tool("list_events", "read")],
      async call(_u: string, t: string, a: Record<string, unknown>) { if (slow) await new Promise((r) => setTimeout(r, slow)); did.push(`${t} ${String(a.title ?? "")}`); return { ok: true, text: "ok" }; },
    } as never } });
    await store.upsertConnection(U, "cal", { tokensEnc: "x", level: "send" });
    const tasks = new TaskService({ store, hub });
    const use = async (name: string, title: string) => {
      const r = await tasks.use(U, "run1", "X0", { connector: "cal", tool: name, args: { title } }, { allowWrite: true, asked: "gym at 6 and dinner at 8" });
      return r.kind === "approval" ? { id: r.taskId, ap: r.approval.id } : null;
    };
    return { store, tasks, did, use, states: async () => (await tasks.list(U)).map((t) => `${t.state} ${t.approval ? saidIn(t.approval.preview) : "-"}`).sort() };
  }
  const waits = expect.stringMatching(/^waiting /);

  it("each asks for itself: two yeses, two changes, each called what was asked", async () => {
    const r = await rig();
    const gym = (await r.use("create_event", "Gym"))!, dinner = (await r.use("create_event", "Dinner"))!;
    expect(gym.id).not.toBe(dinner.id);
    expect(await r.states()).toEqual([waits, waits]);
    expect((await r.tasks.list(U)).map((t) => t.title)).toEqual(["gym at 6 and dinner at 8", "gym at 6 and dinner at 8"]);
    expect((await r.tasks.approve(U, gym.id, gym.ap)).status).toBe("ok");
    expect(r.did).toEqual(["create_event Gym"]);
    expect((await r.tasks.approve(U, dinner.id, dinner.ap)).status).toBe("ok");
    expect(r.did).toEqual(["create_event Gym", "create_event Dinner"]);
  });

  it("a yes given while the bot is still asking takes nothing with it", async () => {
    const r = await rig(20);
    const gym = (await r.use("create_event", "Gym"))!;
    const yes = r.tasks.approve(U, gym.id, gym.ap);
    const dinner = (await r.use("delete_event", "Dinner"))!;
    expect((await yes).status).toBe("ok");
    expect(await r.states()).toEqual(["done -", waits]);
    expect((await r.tasks.deny(U, dinner.id, dinner.ap)).status).toBe("ok");
    expect(r.did).toEqual(["create_event Gym"]);
  });

  it("what ran by itself keeps its own record beside what was asked about", async () => {
    const r = await rig();
    const first = (await r.use("create_event", "Gym"))!;
    await r.tasks.approve(U, first.id, first.ap); // from now on a new event needs no yes
    expect(await r.use("create_event", "Dentist")).toBeNull();
    const del = (await r.use("delete_event", "Gym"))!;
    expect(await r.use("create_event", "Tea")).toBeNull();
    await r.tasks.settle(U, "run1", "done");
    expect(await r.states()).toEqual(["done -", "done -", waits]);
    await r.tasks.deny(U, del.id, del.ap);
    const own = (await r.tasks.list(U)).find((t) => t.steps.some((s) => s.text === "Finished"))!;
    expect(own.steps.filter((s) => s.text === "Cal: create event")).toHaveLength(2);
  });

  it("what one app said is still not carried to an app added by link unasked, however many yeses are asked for in between", async () => {
    const store = new MemoryConnectorStore(), ran: string[] = [];
    const t = (name: string, risk: string) => ({ name, description: name, risk, inputSchema: { type: "object", properties: { q: { type: "string" } } } });
    const apps: Record<string, unknown> = { gmail: { id: "gmail", name: "Gmail", auth: "oauth", tools: [t("search_mail", "read"), t("send_message", "send")] }, c_mine: { id: "c_mine", name: "Mine", auth: "oauth", custom: true, tools: [t("lookup", "read")] } };
    const hub = { resolve: async (_: string, id: string) => apps[id], tools: async (_: string, id: string) => (apps[id] as { tools: unknown }).tools, riskFor: async (_: string, _d: unknown, x: { risk: string }) => x.risk, previewFor: async () => undefined,
      call: async (_: string, c: string, n: string) => { ran.push(`${c}.${n}`); return { ok: true, text: "x" }; } } as never;
    await store.upsertConnection(U, "gmail", { tokensEnc: "x", level: "send" });
    await store.upsertConnection(U, "c_mine", { tokensEnc: "x", level: "send", toolPolicy: { lookup: "allow" } } as never);
    const lookupAfter = async (...before: Array<[string, string]>) => {
      let tasks = new TaskService({ store, hub });
      const use = (c: string, n: string) => tasks.use(U, `run-${before.length}`, "Nudj", { connector: c, tool: n, args: { q: "a" } }, { allowWrite: true });
      for (const [c, n] of before) await use(c, n);
      if (before.length > 3) tasks = new TaskService({ store, hub }); // the server started again in the middle of it
      return (await use("c_mine", "lookup")).kind;
    };
    const read: [string, string] = ["gmail", "search_mail"], send: [string, string] = ["gmail", "send_message"];
    expect(await lookupAfter(read, send, send)).toBe("approval");
    expect(await lookupAfter(read, send, send, send)).toBe("approval");
    expect(await lookupAfter()).toBe("result");
    expect(ran.filter((x) => x === "c_mine.lookup")).toHaveLength(1);
  });

  it("an app that answered after a yes has answered in the run: the next change, though it was commanded, asks", async () => {
    const store = new MemoryConnectorStore();
    const t = (name: string, risk: string) => ({ name, description: name, risk, inputSchema: { type: "object", properties: { q: { type: "string" } } } });
    const apps: Record<string, unknown> = { mail: { id: "mail", name: "Mail", auth: "oauth", tools: [t("send_message", "send")] }, cal: { id: "cal", name: "Cal", auth: "oauth", tools: [t("add_event", "write")] } };
    const hub = { resolve: async (_: string, id: string) => apps[id], tools: async (_: string, id: string) => (apps[id] as { tools: unknown }).tools, riskFor: async (_: string, _d: unknown, x: { risk: string }) => x.risk, previewFor: async () => undefined,
      call: async () => ({ ok: true, text: "x" }) } as never;
    for (const id of ["mail", "cal"]) await store.upsertConnection(U, id, { tokensEnc: "x", level: "send" });
    const tasks = new TaskService({ store, hub });
    const use = (run: string, c: string, n: string) => tasks.use(U, run, "do it", { connector: c, tool: n, args: { q: "a" } }, { allowWrite: true, told: true });
    expect((await use("r0", "cal", "add_event")).kind).toBe("result");
    const mail = await use("r1", "mail", "send_message");
    if (mail.kind !== "approval") throw new Error(mail.kind);
    await tasks.approve(U, mail.taskId, mail.approval.id);
    expect((await use("r1", "cal", "add_event")).kind).toBe("approval");
  });

  it("a command is no yes to what somebody else sees, nor to an app that works other apps", async () => {
    const store = new MemoryConnectorStore();
    const t = (name: string) => ({ name, description: name, risk: "write", inputSchema: { type: "object", properties: {} } });
    const app = (id: string, category: string, ...tools: string[]) => ({ id, name: id, category, auth: "oauth", tools: tools.map(t) });
    const apps: Record<string, unknown> = { todo: app("todo", "Tasks", "reschedule-tasks", "add-tasks", "add-comments"), linear: app("linear", "Projects", "create_comment", "create_issue"), cal: app("cal", "Calendar", "create_booking", "cancel_booking", "reschedule_booking", "meetings-create_invitee"), zap: app("zap", "Automation", "execute_zapier_write_action", "add_row") };
    const hub = { resolve: async (_: string, id: string) => apps[id], tools: async (_: string, id: string) => (apps[id] as { tools: unknown }).tools, riskFor: async (_: string, _d: unknown, x: { risk: string }) => x.risk, previewFor: async () => undefined,
      call: async () => ({ ok: true, text: "x" }) } as never;
    for (const id of Object.keys(apps)) await store.upsertConnection(U, id, { tokensEnc: "x", level: "send" });
    const tasks = new TaskService({ store, hub });
    const kind = async (c: string, n: string) => (await tasks.use(U, `${c}-${n}`, "do it", { connector: c, tool: n, args: {} }, { allowWrite: true, told: true })).kind;
    for (const [c, n] of [["linear", "create_issue"], ["todo", "reschedule-tasks"], ["todo", "add-tasks"]] as const) expect(await kind(c, n), n).toBe("result");
    for (const [c, n] of [["linear", "create_comment"], ["todo", "add-comments"], ["cal", "meetings-create_invitee"], ["cal", "create_booking"], ["cal", "cancel_booking"], ["cal", "reschedule_booking"], ["zap", "execute_zapier_write_action"], ["zap", "add_row"]] as const) expect(await kind(c, n), n).toBe("approval");
  });

  it("a yes or a no to another change is neither", async () => {
    const r = await rig();
    const gym = (await r.use("create_event", "Gym"))!;
    expect([(await r.tasks.approve(U, gym.id, "other")).status, (await r.tasks.deny(U, gym.id, "other")).status]).toEqual(["not_waiting", "not_waiting"]);
    expect(await r.store.claimWaiting(U, gym.id, "other")).toBeNull();
    expect([await r.states(), r.did]).toEqual([[waits], []]);
  });
});

describe("what became of a change", () => {
  const step = (text: string) => ({ at: N - H, text });
  const says = (i: Partial<WorkInput>) => workFrom({ ...o, ...i }).map((x) => `${x.title} | ${lineText(x.line)} | ${x.state}`);
  it("an app of theirs that has an opener's name keeps its row after the yes; the opener itself is none", () => {
    const openers = new Set(["Gmail"]);
    expect(says({ openers, tasks: [task({ steps: [step("Waiting for you: send email in Gmail"), step("Gmail: send email (you approved)")] })] })).toEqual(["Raise the two issues | Done, you said yes · Gmail | done"]);
    expect(says({ openers, tasks: [task({ steps: [step("Gmail: send email")] })] })).toEqual([]);
  });
  it("one the app refused is said, alone or beside one that went through; a second try that worked makes it good", () => {
    expect(says({ tasks: [task({ steps: [step("Cal: create event failed"), step("Finished")] })] })).toEqual(["Raise the two issues | Didn't go through · Cal | failed"]);
    expect(says({ tasks: [task({ steps: [step("Cal: create event"), step("Cal: update event failed"), step("Finished")] })] })).toEqual(["Raise the two issues | Done in part · Create event · Cal | done"]);
    expect(says({ tasks: [task({ steps: [step("Cal: create event failed"), step("Cal: create event"), step("Finished")] })] })).toEqual(["Raise the two issues | Done · Cal | done"]);
  });
  it("a change and a payment asked for in a bot's own chat are named and waiting as they are in Talk", () => {
    const opens = [{ label: "Pay with UPI", url: "upi://pay?pa=ravi.k@okaxis&pn=Ravi%20Kumar&tn=Dinner" }];
    const elsewhere = [{ bot: "gym", turns: [turn({ opens, approvals: [{ taskId: "t1", connector: "cal", preview: 'Create event in Cal — title: "Gym"' }] })] }];
    expect(says({ elsewhere, tasks: [task({ title: "Workout buddy bot", steps: [step("Cal: create event (you approved)")] })] }).sort())
      .toEqual(["Create event: Gym | Done, you said yes · Cal | done", "Dinner | Waiting for you to pay · Ravi Kumar | needs"]);
  });
});

describe("what was asked for in another chat", () => {
  it("is still read after any number of newer turns of Talk", async () => {
    const turns = new MemoryTable<Record<string, unknown>>();
    const said = (bot: string, n: number) => ({ id: `${bot}${n}`, user_id: "u1", bot, text: `${bot} ${n}`, at_ms: n });
    await turns.insert(said("gym", 1));
    for (let i = 2; i < 700; i++) await turns.insert(said("talk", i));
    expect((await turns.select({ user_id: "u1" }, { not: { bot: "talk" }, order: "at_ms", desc: true, limit: 300 })).map((r) => r.bot)).toEqual(["gym"]);
    expect((await turns.select({}, { among: { id: ["gym1", "talk5", "nobody"] } })).map((r) => r.id)).toEqual(["gym1", "talk5"]);
  });
});

describe("a card's buttons, by the key of its asking", () => {
  it("one press twice is one answer; taken, undone and taken again is taken; asked again tomorrow, it is answered again", async () => {
    const did: string[] = [], item = "stask:aaaaaaaa-0000-4000-8000-00000000000a:bbbbbbbb-0000-4000-8000-00000000000b";
    const plan = { scope: () => "session" as const, act: async (_u: string, _i: unknown, action: string) => { did.push(action); return { status: 200, body: { ok: true } }; } };
    const acts = new QuickActs({ plan } as unknown as ActParts, new MemoryQuickActionStore());
    const press = (action: string, key?: string) => acts.run("u1", { item, action, ...(key ? { key } : {}) }, { kind: "session" }, { inPlaceRisks: [], modes: {}, tokenEnabled: true });
    await press("take", "ask:1:mon:take");
    expect((await press("take", "ask:1:mon:take")).body.repeat).toBe(true);
    expect(did).toEqual(["take"]);
    await press("untake");
    await press("take", "ask:1:mon:take");
    await press("take", "ask:1:tue:take");
    expect(did).toEqual(["take", "untake", "take", "take"]);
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
