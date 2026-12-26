/**
 * ACTIVITIES, WHAT THE WORK CAME TO (src/botsBots/activityWork.ts): one row a piece of work, never a conversation.
 *
 *   A ROW         is a record a bot left: named by the person's own words or the thing's own name, saying what it came to
 *   NOT A ROW     an app only looked at, a helper's part of a job; and a question that was answered is one in a day's quiet number
 *   HOW IT STANDS waits on them only while they can still answer; "working" only while anything could be: every kind, left alone, is over
 *   A YES         is only offered on a row that shows every word of what it is for
 *   ONE THING     is one row: a meeting speaks for its notes, somebody's "done" for the to-do it ticked
 *   NO MONEY      anywhere in what comes out
 */
import { describe, expect, it } from "vitest";
import { appCalls, changed, changeWords, lasted, MONEY, named, playing, readHere, trim, workFrom, YES_MS, type WorkInput, type WorkItem, type WorkJob } from "../src/botsBots/activityWork.js";
import { boardOf } from "../src/botsBots/activityBoard.js";
import type { ChatTurn } from "../src/botsBots/chat.js";
import type { NeedsCard } from "../src/botsBots/planNeeds.js";
import { previewOf } from "../src/connectors/tasks.js";
import { lineText, phraseText, v, w } from "../src/experience/say.js";
import type { FeedTask } from "../src/shell/feed.js";

const IST = 330;
/** Wed 28 Oct 2026, 2:42 pm in India. */
const N = Date.UTC(2026, 9, 28, 9, 12);
const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const look = (slug: string) => ({ name: { plan: "Nudj", code: "Xode", tailzu: "X0", cinema: "Reel" }[slug] ?? slug, color: "#888888" });
const work = (o: Partial<WorkInput>): WorkItem[] => workFrom({ now: N, tz: IST, look, ...o });
/** "id | title | what it came to | how it stands", the whole of a row a person reads. */
const said = (list: readonly WorkItem[]): string[] => list.map((x) => `${x.id} | ${x.title} | ${lineText(x.line)} | ${x.state}`);
const one = (o: Partial<WorkInput>): WorkItem => { const l = work(o); expect(l).toHaveLength(1); return l[0]!; };

const job = (o: Partial<WorkJob>): WorkJob => ({ id: "j1", task: "Send invoices by WhatsApp", state: "done", spentPaise: 0, createdAt: N - 3 * H, updatedAt: N - H, projectId: "p1", ...o });
const task = (o: Partial<FeedTask>): FeedTask => ({ id: "t1", state: "done", title: "put the staff meeting in my calendar", steps: [], approval: null, createdAt: N - 2 * H, updatedAt: N - H, ...o });
const step = (text: string, at = N - H) => ({ at, text });
const turn = (o: Partial<ChatTurn>): ChatTurn => ({ id: "c1", role: "bot", text: "", at: N - H, opens: [], approvals: [], paise: 0, ...o });

describe("a Xode job", () => {
  const projects = { p1: "Salon booking app" };
  it("says what it came to, from what its agent wrote down", () => {
    const line = (o: Partial<WorkJob>): string => lineText(one({ projects, jobs: [job(o)] }).line);
    expect(line({ pr: { number: 14, ready: true }, checks: true, commits: 2 })).toBe("Pull request ready · checks pass · #14");
    expect(line({ pr: { number: 14, ready: false }, checks: false, commits: 2 })).toBe("Draft pull request · some checks fail · #14");
    // What became of it since: one that is in, or was let go, is not one that waits for them.
    expect(line({ pr: { number: 14, ready: true }, went: "merged", checks: true, commits: 2 })).toBe("Merged · #14");
    expect(line({ pr: { number: 14, ready: true }, went: "closed", commits: 2 })).toBe("Closed, not merged · #14");
    expect(line({ pr: { number: 14, ready: true }, back: true, commits: 2 })).toBe("Taken back");
    expect(line({ commits: 1 })).toBe("Committed");
    expect(line({ outcome: "answer" })).toBe("Answered · no code changed");
    expect(line({})).toBe("Finished");
    expect(line({ care: { kind: "ci", pr: 9 }, commits: 1 })).toBe("Pushed a fix for the checks");
    expect(line({ care: { kind: "review", pr: 9 }, commits: 0 })).toBe("Nothing to change");
  });
  it("is dated by its report, not by the last time its row was touched, and opens its own page", () => {
    const x = one({ jobs: [job({ reportAt: N - 2 * D, updatedAt: N - MIN })] });
    expect(x.at).toBe(N - 2 * D);
    expect(x.open).toEqual({ screenId: "bots.done", params: { id: "j1" } });
    expect(one({ jobs: [job({ state: "failed" })] }).open?.screenId).toBe("bots.failed");
  });
  it("shows how far it is while it runs, and asks what it asks, with its answers", () => {
    const x = one({ projects, jobs: [job({ state: "running", phase: "work" })] });
    expect([x.state, lineText(x.line), x.progress, x.open?.screenId]).toEqual(["working", "Writing it · Salon booking app", { at: 3, of: 5 }, "bots.code.job"]);
    const q = one({ projects, jobs: [job({ state: "waiting_for_you", waitingOn: "answer", agent: true, question: { text: "Which number should it send from?", options: ["The shop's", "Mine"] } })] });
    expect([q.state, lineText(q.line), q.ask, q.options, q.agent]).toEqual(["needs", "Has a question for you · Salon booking app", "Which number should it send from?", ["The shop's", "Mine"], true]);
    // Any other wait has no words to press an answer to here: its page has them.
    const yes = one({ jobs: [job({ state: "waiting_for_you", waitingOn: "commit", question: { text: "x" } })] });
    expect([lineText(yes.line), yes.ask]).toEqual(["Wants your yes to keep the changes", undefined]);
  });
  it("a question is asked whole: every answer it offers, to the letter, and on its own page when it is too long for a row", () => {
    const asks = (question: WorkJob["question"]) => one({ jobs: [job({ state: "waiting_for_you", waitingOn: "answer", question })] });
    const long = "Keep the old invoices where they are and send only the new ones from now on, the way the shop has always done it here.";
    const x = asks({ text: "Where does this belong?\nA) src/invoices.ts: it makes them\nB) src/send.ts: it sends them\nOr tell me another.", options: ["A: src/invoices.ts", "B: src/send.ts", long, "None"], decide: true });
    expect([x.ask!.split("\n").length, x.options, x.decide]).toEqual([4, ["A: src/invoices.ts", "B: src/send.ts", long, "None"], true]);
    const open = asks({ text: "What is the shop called?" });
    expect([open.ask, open.options, open.decide]).toEqual(["What is the shop called?", undefined, undefined]);
    const huge = asks({ text: "x".repeat(901), options: ["Yes"], decide: true });
    expect([huge.state, lineText(huge.line), huge.ask, huge.options, huge.decide]).toEqual(["needs", "Has a question for you", undefined, undefined, undefined]);
  });
  it("what a helper asks is a row of its own, by what was asked of the whole team and the part that is its own; the rest of a helper is its lead's", () => {
    const helper = (o: Partial<WorkJob>) => work({ projects, jobs: [job({ id: "h1", helper: true, part: "Checkout page", ...o })] });
    const [x] = helper({ state: "waiting_for_you", waitingOn: "answer", question: { text: "Cash on delivery too?" } });
    expect([x!.title, lineText(x!.line), x!.ask, x!.open]).toEqual(["Send invoices by WhatsApp", "Has a question for you · Checkout page", "Cash on delivery too?", { screenId: "bots.code.job", params: { id: "h1" } }]);
    for (const waitingOn of ["approval", "commit", "paid"]) expect(helper({ state: "waiting_for_you", waitingOn }), waitingOn).toHaveLength(1);
    // Its share of the money is its lead's to give.
    expect(helper({ state: "waiting_for_you", waitingOn: "budget" })).toEqual([]);
    for (const state of ["queued", "running", "waiting_for_compute", "paused", "done", "failed", "cancelled"] as const) expect(helper({ state }), state).toEqual([]);
  });
  it("stopped by the person is not a failure, paused is held, a helper's part is its lead's, and its own care of a pull request is named by it", () => {
    expect(said(work({ jobs: [job({ state: "cancelled" })] }))).toEqual(["job:j1 | Send invoices by WhatsApp | You stopped it | stopped"]);
    expect(one({ jobs: [job({ state: "paused" })] }).state).toBe("held");
    expect(work({ jobs: [job({ helper: true })] })).toEqual([]);
    expect(one({ jobs: [job({ care: { kind: "conflict", pr: 31 }, task: "You are looking after pull request 31. Read the logs", commits: 1 })] }).title).toBe("PR #31");
  });
});

describe("somebody who asks for a share of the plan", () => {
  const share = (o: object = {}) => ({ id: "a1", name: "Mom", look: { ink: "#111111" } as never, at: N - 9 * D, can: true, ...o });
  it("is asked for by name, with who it is, and stands until it is answered", () => {
    const x = one({ shares: [share({ about: "Diwali party" })] });
    expect([x.id, x.kind, x.state, x.title, lineText(x.line), x.until, x.person?.name, x.shares, x.bot.name]).toEqual(["share:a1", "share", "needs", "Mom is asking for your plan", "For Diwali party", undefined, "Mom", true, "X0"]);
    const free = one({ shares: [share({ can: false })] });
    expect([lineText(free.line), free.shares]).toEqual(["You don't have a plan yet", undefined]);
  });
});

describe("a change in a connected app", () => {
  it("is a row when something was changed, named by the exact words that were agreed to, never by the chat", () => {
    const turns = [turn({ role: "me", id: "c0", text: "put the staff meeting in my calendar" }), turn({ approvals: [{ taskId: "t1", connector: "Google Calendar", preview: "Put “Staff meeting” on Wed 23 Dec at 10 am" }] })];
    const x = one({ turns, tasks: [task({ steps: [step("Google Calendar: list events"), step("Waiting for you: create event in Google Calendar"), step("Google Calendar: create event (you approved)")] })] });
    expect([x.title, lineText(x.line), x.state, x.app]).toEqual(["Put “Staff meeting” on Wed 23 Dec at 10 am", "Done, you said yes · Google Calendar", "done", "Google Calendar"]);
  });
  it("is no row when an app was only looked at, only opened for them to finish, or never reached", () => {
    expect(work({ tasks: [task({ steps: [step("Google Calendar: list events"), step("Notion: notion search")] })] })).toEqual([]);
    expect(work({ openers: new Set(["WhatsApp"]), tasks: [task({ steps: [step("WhatsApp: send message")] })] })).toEqual([]);
    expect(work({ tasks: [task({ state: "failed" }), task({ id: "t2", state: "running" })] })).toEqual([]);
  });
  it("asks for an hour, and says until when; then says it ran out of time, whatever the store still calls it", () => {
    const approval = { id: "a1", connector: "gmail", preview: "Send to ravi@acme.in: “The invoice is attached.”", risk: "send" as const };
    const at = (updatedAt: number) => one({ tasks: [task({ state: "waiting", approval, updatedAt, steps: [step("Waiting for you: send email in Gmail")] })] });
    const live = at(N - 10 * MIN);
    expect([live.state, live.title, live.approval, live.once, live.until, lineText(live.line), live.open]).toEqual([
      "needs", approval.preview, "a1", true, N - 10 * MIN + YES_MS, "Wants your yes by 3:32 pm · Gmail", { screenId: "bots.approve", params: { task: "t1" } },
    ]);
    const gone = at(N - 2 * H);
    expect([gone.state, lineText(gone.line), gone.at]).toEqual(["failed", "Ran out of time · Gmail", N - H]);
  });
  it("one a job asks for is good for as long as its card says, and past midnight the day is said", () => {
    const at = (until: number, updatedAt: number) => one({ tasks: [task({ state: "waiting", approval: { id: "a1", connector: "gmail", preview: "Send the note to Ravi", risk: "send" as const, until }, updatedAt, steps: [step("Waiting for you: send email in Gmail")] })] });
    const live = at(N + 22 * H, N - 2 * H);
    expect([live.state, live.until, lineText(live.line)]).toEqual(["needs", N + 22 * H, expect.stringMatching(/^Wants your yes by .+ · Tomorrow · Gmail$/)]);
    expect(lineText(at(N - MIN, N - 24 * H).line)).toBe("Ran out of time · Gmail");
  });
  it("takes a yes on the row only for words that are all there: not cut, not long, no money", () => {
    const ask = (preview: string, o: object = {}) => one({ tasks: [task({ state: "waiting", updatedAt: N - MIN, steps: [step("Waiting for you: send message in Gmail")], approval: { id: "a1", connector: "gmail", preview, risk: "send" as const, ...o } })] });
    // The server's own words for a change: its name says who it is for, its other fields are read under it, one to a line.
    const x = ask('Send message in Gmail — to: "a@b.in"; subject: "Invoice 118"; body: "It is attached."');
    expect([x.title, x.ask, x.approval, x.once]).toEqual(["Send message: a@b.in", "Subject: Invoice 118\nBody: It is attached.", "a1", true]);
    for (const words of [`Send message in Gmail — to: "a@b.in"; body: "${"long ".repeat(60)}"`, 'Send message in Gmail — to: "a@b.in"; body: "It starts and then…"', 'Send message in Gmail — to: "a@b.in"; body: "Pay ₹4,500 today"']) {
      const y = ask(words);
      expect([y.title, y.approval, y.ask, y.once], words.slice(0, 60)).toEqual(["Send message: a@b.in", undefined, undefined, undefined]);
      expect(y.open).toEqual({ screenId: "bots.approve", params: { task: "t1" } });
    }
    // An amount in the name itself: the app and what is to be done there stand for it.
    expect(ask("Ask Ravi for ₹4,500").title).toBe("Gmail: send message");
    // What asks every time does not say it won't: a delete, and an app added by link.
    expect(ask("Delete the draft to Ravi", { risk: "destructive" }).once).toBeUndefined();
    expect(ask("Send the draft to Ravi", { connector: "c_12" }).once).toBeUndefined();
  });
  it("a no is a no, a request that ran out is not one, and a failure says so", () => {
    const waited = step("Waiting for you: send email in Gmail");
    expect(said(work({ tasks: [task({ state: "cancelled", steps: [waited] })] }))).toEqual(["task:t1 | Put the staff meeting in my calendar | You said no · Gmail | stopped"]);
    expect(lineText(one({ tasks: [task({ state: "cancelled", steps: [waited, step("That request expired before you answered")] })] }).line)).toBe("Ran out of time · Gmail");
    expect(lineText(one({ tasks: [task({ state: "failed", steps: [step("Notion: update page failed")] })] }).line)).toBe("Didn't go through · Notion");
  });
  it("reads the steps as the connectors write them, and tells a look from a change", () => {
    expect(appCalls([step("Slack: post message (you approved)"), step("Slack: list channels failed"), step("thinking")]).map((c) => [c.app, c.tool, c.ok, c.yes])).toEqual([["Slack", "post message", true, true], ["Slack", "list channels", false, false]]);
    for (const t of ["list events", "notion search", "get weather", "search files"]) expect(changed({ tool: t, yes: false }), t).toBe(false);
    for (const t of ["create event", "send email", "update page", "delete file"]) expect(changed({ tool: t, yes: false }), t).toBe(true);
  });
  it("puts an app's words together: a sentence is its own name, fields say who it is for and the rest", () => {
    expect(changeWords("Put “Staff meeting” on Wed 23 Dec")).toEqual({ name: "Put “Staff meeting” on Wed 23 Dec", rest: "", plain: true });
    expect(changeWords('Create page in Notion — parent: "Work"; title: "Notes: week 4"')).toEqual({ name: "Create page: Notes: week 4", rest: "Parent: Work", plain: true });
    expect(changeWords('Send message in Gmail — to: "a@b.in", "c@d.in"; urgent: true; count: 2')).toEqual({ name: "Send message: a@b.in, c@d.in", rest: "Urgent: true\nCount: 2", plain: true });
    // What reads like a field inside somebody's message is part of the message.
    expect(changeWords('Post message in Slack — channel: "#ops"; text: "Two things: a; b: c"')).toEqual({ name: "Post message: #ops", rest: "Text: Two things: a; b: c", plain: true });
  });
  it("does not guess where a message with quote marks in it ends: it is left whole, and the yes is on the page that has it all", () => {
    for (const words of ['Post message in Slack — channel: "#ops"; text: "He said "yes"; amount: 5"', 'Update row in Sheets — values: {"a":"b"}', 'Post message in Slack — text: "Hi"; …and 2 more']) {
      expect([changeWords(words).plain, readHere(words)], words).toEqual([false, false]);
      expect(changeWords(words).rest, "nothing is dropped").toBe(words.split(" — ")[1]);
    }
    expect([readHere(""), readHere("Put “Staff meeting” on Wed 23 Dec")]).toEqual([false, true]);
  });
  it("reads what the connectors really write (connectors/tasks.ts previewOf), and knows when some of it was left out", () => {
    const def = { id: "gmail", name: "Gmail" } as Parameters<typeof previewOf>[0];
    const words = previewOf(def, "send_message", { body: "It is attached.", to: ["ravi@acme.in", "asha@acme.in"], subject: "Invoice 118" });
    expect([changeWords(words), readHere(words)]).toEqual([{ name: "Send message: ravi@acme.in, asha@acme.in", rest: "Body: It is attached.\nSubject: Invoice 118", plain: true }, true]);
    const many = previewOf(def, "send_message", { to: "a@b.in", subject: "s", body: "b", c1: 1, c2: 2, c3: 3, bcc: "x@y.in", c4: 4 });
    expect([many.endsWith("; …and 2 more"), readHere(many)]).toEqual([true, false]);
  });
});

describe("a payment, and what an ask was missing", () => {
  const upi = "upi://pay?pa=ravi@okaxis&pn=Ravi%20Stores&am=450.00&cu=INR&tn=Milk%20for%20October";
  it("waits a day to be pressed, is said by who and what for, and never how much", () => {
    const x = one({ turns: [turn({ did: { upi } })] });
    expect([x.id, x.title, lineText(x.line), x.state, x.until]).toEqual(["upi:c1", "Milk for October", "Waiting for you to pay · Ravi Stores", "needs", N - H + D]);
    expect(JSON.stringify({ ...x, open: undefined })).not.toMatch(/450|₹/);
    expect(work({ turns: [turn({ did: { upi }, at: N - 25 * H })] })).toEqual([]);
  });
  it("a receipt answers the one payment it was for, not every payment to that person", () => {
    const pay = (id: string, note: string, at: number): ChatTurn => turn({ id, at, did: { upi: `upi://pay?pa=riya@upi&pn=Riya&tn=${encodeURIComponent(note)}` } as never });
    const events = [{ id: "e1", kind: "paid" as const, bot: "tailzu", title: "Lunch on Friday", paise: 0, amountPaise: 0, payee: "Riya", at: N - 5 * MIN }];
    expect(said(work({ events, turns: [pay("a", "Gas cylinder", N - 30 * MIN), pay("b", "Lunch on Friday", N - 20 * MIN)] })))
      .toEqual(expect.arrayContaining(["upi:a | Gas cylinder | Waiting for you to pay · Riya | needs", "pay:e1 | Lunch on Friday | You paid · Riya | done"]));
  });
  it("gives way to the receipt once they said they paid it", () => {
    const events = [{ id: "e1", kind: "paid" as const, bot: "tailzu", title: "Milk for October", paise: 0, amountPaise: 45_000, payee: "Ravi Stores", at: N - 30 * MIN }];
    const l = work({ turns: [turn({ did: { upi } })], events });
    expect(said(l)).toEqual(["pay:e1 | Milk for October | You paid · Ravi Stores | done"]);
    expect(JSON.stringify(l)).not.toMatch(/45000|450/);
  });
  it("a thing missing is asked for by its name, only while it is the last thing said, by the words that were asked", () => {
    const need = turn({ did: { need: "app:gmail" } });
    const ask = turn({ role: "me", id: "c0", text: "mail Ravi the invoice", at: N - H - 1 });
    const appName = (id: string) => ({ gmail: "Gmail" })[id];
    expect(said(work({ appName, turns: [ask, need] }))).toEqual(["need:c1 | Mail Ravi the invoice | Connect Gmail to carry on | needs"]);
    expect(said(work({ turns: [ask, need] }))).toEqual(["need:c1 | Mail Ravi the invoice | Connect the app to carry on | needs"]);
    const site = turn({ did: { need: "site:blinkit.com" } });
    expect(said(work({ appName: () => "Blinkit", turns: [ask, site] }))).toEqual(["need:c1 | Mail Ravi the invoice | Connect Blinkit to carry on | needs"]);
    expect(said(work({ turns: [ask, site] }))).toEqual(["need:c1 | Mail Ravi the invoice | Connect the site to carry on | needs"]);
    const job = turn({ text: "“The groceries” needs something connected first", did: { errand: "e1" }, opens: [{ label: "Blinkit", url: "x0-need:site:blinkit.com" }] });
    // A job may have it by now, or be stopped: its own turn in Talk says, and no row here.
    expect(work({ appName: () => "Blinkit", turns: [ask, job] })).toEqual([]);
    expect(one({ appName, turns: [ask, need] }).ref).toBe("app:gmail");
    expect(work({ turns: [ask, need, turn({ role: "me", id: "c2", text: "never mind", at: N })] })).toEqual([]);
  });
  it("a question that was answered is not work: a day of them is one quiet number, with no word of any, and a greeting is not one", () => {
    const talk = (...said: string[]) => said.flatMap((text, i) => [turn({ role: "me", id: `m${i}`, text }), turn({ id: `b${i}`, text: "Lima." })]);
    const events = [{ id: "e2", kind: "ask" as const, bot: "tailzu", title: "what's the capital of Peru?", paise: 1, amountPaise: 0, payee: "", at: N }];
    const day = work({ turns: talk("what's the capital of Peru?", "and of Chile?", "thanks!"), events });
    expect(said(day)).toEqual(["ask:day-2026-10-28 | 2 questions answered | In Talk | done"]);
    expect([day[0]!.quiet, JSON.stringify(day).includes("Peru"), work({ turns: talk("hi", "ok"), events })]).toEqual([true, false, []]);
  });
  it("an order placed says what and where, never what it cost", () => {
    const o = { id: "amazon.in:404-1", site: "amazon.in", name: "Amazon", title: "Hair colour, 12 tubes", at: N - H };
    const x = one({ orders: [o] });
    expect([...said([x]), x.open]).toEqual(["order:amazon.in:404-1 | Hair colour, 12 tubes | Order placed · Amazon | done", { screenId: "bots.site.portrait", params: { site: "amazon.in" } }]);
    expect(said(work({ orders: [{ ...o, title: "Gift card ₹500" }, { ...o, id: "b", title: "" }] }))).toEqual(["order:amazon.in:404-1 | Amazon | Order placed | done", "order:b | Amazon | Order placed | done"]);
  });
});

describe("a routine", () => {
  const r = { id: "r1", bot: { slug: "tailzu" }, task: "sum up my week", when: "every Friday at 5 pm", status: "on", next: null, last: { at: N - D, status: "done" } };
  it("is a row a run, and a new run is a new row; a run that stopped for a yes is that yes's own row", () => {
    expect(said(work({ routines: [r] }))).toEqual([`run:r1:${N - D} | Sum up my week | Answer ready | done`]);
    expect(one({ routines: [{ ...r, last: { at: N - D, status: "failed" } }] }).state).toBe("failed");
    expect(work({ routines: [{ ...r, last: null }, { ...r, id: "r2", last: { at: N - D, status: "needs" } }] })).toEqual([]);
  });
  it("that stopped by itself asks for a week; one the person paused never does", () => {
    const x = one({ routines: [{ ...r, status: "paused", last: { at: N - D, status: "failed" }, pausedWhy: "Paused after 3 runs in a row didn't work. Turn it back on when it's ready." }] });
    expect([x.id, x.state, lineText(x.line), x.gone]).toEqual(["routine:r1", "needs", "Paused, it didn't work 3 times in a row", undefined]);
    const gone = one({ routines: [{ ...r, status: "paused", last: { at: N - D, status: "failed" }, pausedWhy: "Chef was deleted. Pick another bot to turn it back on." }] });
    expect([lineText(gone.line), gone.gone]).toEqual(["Its bot is gone. Pick another", true]);
    // Run by hand since, and it worked: the answer is there, and nothing says that it did not work.
    expect(said(work({ routines: [{ ...r, status: "paused", pausedWhy: "Paused after 3 runs in a row didn't work." }] })).map((l) => l.split(" | ").slice(2).join(" | "))).toEqual(
      expect.arrayContaining(["Answer ready | done", "Works again, but it's still paused | needs"]));
    expect(one({ routines: [{ ...r, status: "paused", pausedWhy: "" }] }).id).toBe(`run:r1:${N - D}`);
    expect(one({ routines: [{ ...r, status: "paused", pausedWhy: "x", last: { at: N - 8 * D, status: "failed" } }] }).id).toMatch(/^run:/);
  });
});

describe("a computer task, and a page being watched", () => {
  it("says where it stands, and one that ended waiting for a yes is over", () => {
    const c = (state: "waiting" | "running" | "done" | "needs" | "failed" | "cancelled", o: object = {}) => one({ computer: [{ id: "k1", goal: "Rename the photos by date", state, createdAt: N - H, endedAt: null, updatedAt: N - MIN, ...o }] });
    expect([c("waiting").state, c("running").state, c("done").state, c("needs").state, c("failed").state, c("cancelled").state]).toEqual(["held", "working", "done", "failed", "failed", "stopped"]);
    expect(c("running", { updatedAt: N - 4 * H }).state).toBe("failed");
    expect([c("needs", { why: "confirm: delete 12 files" }), c("needs", { why: "deadline" })].map((x) => lineText(x.line))).toEqual(["Your computer needed a yes", "Ran out of time on your computer"]);
  });
  it("a watched page says what the site says, never an amount, and one stopped or never read is no row", () => {
    const s = { id: "s1", site: "swiggy.com", label: "Biryani from Meghana", state: "open" as const, line: "Out for delivery", readAt: N - MIN };
    expect(said(work({ sites: [s] }))).toEqual(["site:s1 | Biryani from Meghana | Out for delivery · swiggy.com | working"]);
    expect(lineText(one({ sites: [{ ...s, line: "₹450 due" }] }).line)).toBe("Being watched · swiggy.com");
    expect(lineText(one({ sites: [{ ...s, state: "done", line: "" }] }).line)).toBe("Finished · swiggy.com");
    expect(one({ sites: [{ ...s, state: "lost" }] }).state).toBe("failed");
    expect(work({ sites: [{ ...s, state: "stopped" }, { ...s, id: "s2", readAt: undefined }] })).toEqual([]);
  });
});

describe("made for them", () => {
  const film = { id: "f1", title: "The night train", status: "done", hold: null, shots: 6, done: 6, seconds: 30, createdAt: N - 5 * H, updatedAt: N - H };
  it("a film says ready, waits for a go, films, goes on tomorrow, or was lost", () => {
    const f = (o: object) => { const x = one({ films: [{ ...film, ...o }] }); return `${lineText(x.line)} | ${x.state}`; };
    expect(f({})).toBe("Film ready · 0:30 | done");
    expect(f({ status: "script" })).toBe("Script ready · read it and say go | needs");
    expect(f({ status: "board" })).toBe("Storyboard ready · look it over and say go | needs");
    expect(f({ status: "rendering", hold: "budget" })).toBe("Goes on tomorrow | held");
    expect(f({ status: "rendering", hold: "shot" })).toBe("A shot needs a look | needs");
    expect(f({ status: "stopped" })).toBe("You stopped it | stopped");
    expect(one({ films: [{ ...film, status: "rendering", done: 2 }] }).progress).toEqual({ at: 2, of: 6 });
    // A script still "being written" after ten minutes was lost with the server that wrote it.
    expect(f({ status: "writing", updatedAt: N - 5 * MIN })).toBe("Writing the script | working");
    expect(f({ status: "writing", updatedAt: N - 11 * MIN })).toBe("Didn't finish | failed");
  });
  it("a picture has its picture, a 3D thing is one row however many versions, a video says its language", () => {
    const p = one({ pictures: [{ id: "p1", words: "a poster for the Diwali sale", kind: "poster", url: "https://x/p1.png", createdAt: N - H }] });
    expect([p.title, lineText(p.line), p.thumb]).toEqual(["A poster for the Diwali sale", "Made a poster", "https://x/p1.png"]);
    const s = (id: string, createdAt: number) => ({ id, creation: "c9", ask: "a brass lamp", status: "done" as const, createdAt, updatedAt: createdAt });
    expect(work({ scenes: [s("s1", N - 3 * H), s("s2", N - H)] }).map((x) => x.id)).toEqual(["scene:s2"]);
    expect(lineText(one({ subs: [{ id: "b1", name: "Recipe.mp4", state: "done", language: "Hindi", createdAt: N - H, doneAt: N - MIN }] }).line)).toBe("Subtitles ready · Hindi");
    expect(one({ dubs: [{ id: "d1", name: "", state: "working", createdAt: N - 25 * H, doneAt: 0 }] })).toMatchObject({ title: "Your video", head: { w: "Your video" }, state: "failed" });
    // Taken up again after the server was away for hours, it is still being made.
    expect(one({ dubs: [{ id: "d1", name: "", state: "working", createdAt: N - 4 * H, doneAt: 0 }] }).state).toBe("working");
  });
  it("a 3D thing is called what was asked for first, and stays reachable when a change to it fails", () => {
    const s = (id: string, ask: string, status: "done" | "failed", createdAt: number) => ({ id, creation: "c9", ask, status, createdAt, updatedAt: createdAt });
    const x = one({ scenes: [s("s1", "a brass lamp", "done", N - 3 * H), s("s2", "a brass lamp\n\nChange: green shade", "done", N - 2 * H), s("s3", "a brass lamp\n\nChange: green shade\n\nChange: marble top", "failed", N - H)] });
    expect([x.id, x.title, lineText(x.line), x.at]).toEqual(["scene:s2", "A brass lamp", "The last change didn't finish", N - H]);
  });
  it("a chart is called by what was asked, never by our words to the model", () => {
    const x = one({ pages: [{ id: "g2", type: "react", title: "A chart (use recharts) of the numbers in this: my sales chart", createdAt: N - H }] });
    expect([x.title, lineText(x.line)]).toEqual(["My sales chart", "Made a chart"]);
  });
  it("a page and a bot they made", () => {
    expect(said(work({ pages: [{ id: "g1", type: "markdown", title: "Rent agreement", createdAt: N - H }], made: [{ slug: "chef", name: "Chef", createdAt: N - 2 * H }] })))
      .toEqual(["page:g1 | Rent agreement | Made a document | done", "bot:chef | Chef | New bot | done"]);
  });
});

describe("meetings", () => {
  const m = { id: "m1", title: "Design review", status: "done", startedAt: N - 2 * H, endedAt: N - 2 * H + 42 * MIN, at: N - 2 * H, noteId: "n1" };
  const n = { id: "n1", status: "ready", title: "Design review", startedAt: N - 2 * H, endedAt: N - 2 * H + 42 * MIN, seconds: 2520, todos: 4, decisions: 2 };
  it("a call speaks for its notes: what was found and how long, once", () => {
    expect(said(work({ meetings: [m], notes: [n] }))).toEqual(["meeting:m1 | Design review | 4 to-dos · 2 decisions · 42 min | done"]);
    expect(lineText(one({ notes: [{ ...n, todos: 1, decisions: 0 }] }).line)).toBe("1 to-do · 42 min");
    expect(lineText(one({ notes: [{ ...n, todos: undefined, decisions: undefined }] }).line)).toBe("Notes ready · 42 min");
  });
  it("nobody spoke, nobody let it in, waiting at the door for half an hour, notes that never came", () => {
    const x = (o: object, none = false) => { const i = { meetings: [{ ...m, noteId: null, ...o }] }; if (none && !work(i).length) return "none"; const r = one(i); return `${lineText(r.line)} | ${r.state}`; };
    expect(x({})).toBe("Nobody spoke | done");
    expect(x({ status: "in_call", startedAt: N - 12 * MIN, endedAt: null })).toBe("In the call since 2:30 pm | working");
    expect(x({ status: "waiting", at: N - 5 * MIN })).toBe("X0 is at the door. Let it in from the call | needs");
    expect(x({ status: "waiting", at: N - 40 * MIN })).toBe("Nobody let it in | failed");
    expect(x({ status: "ended", endedAt: N - 5 * MIN })).toBe("Writing the notes | working");
    expect(x({ status: "ended", endedAt: N - 2 * H })).toBe("The notes didn't finish | failed");
    expect(work({ meetings: [{ ...m, status: "scheduled" }, { ...m, id: "m2", status: "cancelled" }] })).toEqual([]);
    // Nobody told how it went on: it does not stand for ever.
    expect(x({ status: "scheduled", joinAt: N - 29 * 60_000 }, true)).toBe("none");
    expect(x({ status: "scheduled", joinAt: N - 31 * 60_000 })).toBe("X0 didn't get into the call | failed");
    expect(x({ status: "in_call", startedAt: N - 13 * H, endedAt: null })).toBe("The notes didn't finish | failed");
  });
  it("notes that could not be written are not ready; a call it was put out of still has the notes it heard", () => {
    expect(said(work({ meetings: [m], notes: [{ ...n, status: "failed" }] }))).toEqual(["meeting:m1 | Design review | The notes didn't finish | failed"]);
    expect(said(work({ meetings: [{ ...m, status: "failed", error: "It was removed from the call." }], notes: [n] }))).toEqual(["meeting:m1 | Design review | 4 to-dos · 2 decisions · 42 min | done"]);
    expect(said(work({ meetings: [{ ...m, status: "failed", noteId: null, error: "The meeting link didn't work." }] }))).toEqual(["meeting:m1 | Design review | The meeting link didn't work | failed"]);
  });
  it("a call the bot sat in is one row with its notes; a recording with no words has none; one left behind is from when it was heard", () => {
    const r = { id: "q1", title: "Supplier call", status: "open", minutes: 10, lastAt: N - H, business: "b1", noteId: "n1" };
    expect(said(work({ calls: [r], notes: [n] }))).toEqual(["rcall:q1 | Supplier call | 4 to-dos · 2 decisions · 10 min | done"]);
    expect(lineText(one({ notes: [{ ...n, words: 0, todos: undefined, decisions: undefined }] }).line)).toBe("Nothing was heard · 42 min");
    expect(one({ notes: [{ ...n, startedAt: N - 3 * D, endedAt: N - MIN }] }).at).toBe(N - 3 * D + 42 * MIN);
    expect(one({ notes: [{ ...n, status: "organising", updatedAt: N - MIN }] }).state).toBe("working");
    expect(one({ rooms: [{ id: "o1", about: "Coffee", state: "reading", seconds: 0, at: N - 70 * MIN, updatedAt: N - MIN }] }).state).toBe("working");
  });
  it("a meeting in the room says what was agreed, and a call of their own how long it ran", () => {
    expect(said(work({ rooms: [{ id: "o1", about: "Rent with the landlord", state: "read", seconds: 1440, at: N - H, agreed: 3, open: 2 }] }))).toEqual(["room:o1 | Rent with the landlord | 3 agreed · 2 still open · 24 min | done"]);
    expect(said(work({ calls: [{ id: "q1", title: "Acme", status: "open", minutes: 12, lastAt: N - H, business: "b1" }, { id: "q2", title: "Unused", status: "open", minutes: 0, lastAt: N, business: "b1" }] }))).toEqual(["rcall:q1 | Acme | Call · 12 min | done"]);
  });
});

describe("Xode's standing work", () => {
  const s = { id: "s1", task: "Update the dependencies", status: "paused", pausedWhy: "Paused after 3 runs in a row could not start. GitHub needs connecting again.", lastAt: N - D };
  it("that stopped by itself is asked about for a week; one the person paused, or that runs, is not", () => {
    expect(said(work({ standing: [s] }))).toEqual(["code:s1 | Update the dependencies | Stopped, it couldn't start | needs"]);
    expect(work({ standing: [{ ...s, pausedWhy: "" }, { ...s, id: "s2", status: "on" }, { ...s, id: "s3", lastAt: N - 8 * D }] })).toEqual([]);
  });
});

describe("mail", () => {
  const r = { id: 7, business: "b1", title: "Refund for order 118", from: "Meera", drafted: true, at: N - H };
  it("one waiting reply is named; more are one row that says what they are about; the day's answers are said once", () => {
    expect(said(work({ mail: { waiting: [r], answered: 0 } }))).toEqual(["mail:b1:7 | Refund for order 118 | A draft waits for you · Meera | needs"]);
    const both = work({ mail: { waiting: [r, { ...r, id: 8, title: "Uniforms" }, { ...r, id: 9, title: "", from: "Asha" }], answered: 6, business: "b1" } });
    expect(said(both)).toEqual(["mail:waiting | 3 replies wait for you | Refund for order 118, Uniforms, Asha | needs", "maild:2026-10-28 | Mail | 6 emails answered for you since yesterday | done"]);
    expect(both[0]!.head).toEqual(w("{n} replies wait for you", { n: 3 }));
    expect(both[0]!.open).toEqual({ screenId: "bots.bot", params: { slug: "mail", b: "b1" } });
    expect(work({ mail: { waiting: [], answered: 0 } })).toEqual([]);
  });
  it("what only they can answer stands by itself, however many drafts wait beside it; the most the mail service names is not a number", () => {
    const drafts = (n: number) => Array.from({ length: n }, (_, i) => ({ ...r, id: 20 + i, title: `Question ${i}` }));
    const angry = { ...r, id: 8, title: "I want my money back", drafted: false };
    expect(said(work({ mail: { waiting: [angry, ...drafts(2)], answered: 0 } })).sort()).toEqual(["mail:b1:8 | I want my money back | Needs you to answer · Meera | needs", "mail:waiting | 2 replies wait for you | Question 0, Question 1 | needs"]);
    expect(work({ mail: { waiting: [angry, ...drafts(1)], answered: 0 } }).map((x) => x.id).sort()).toEqual(["mail:b1:20", "mail:b1:8"]);
    expect(work({ mail: { waiting: drafts(50), answered: 0 } }).map((x) => x.title)).toEqual(["Many replies wait for you"]);
  });
});

describe("the plan", () => {
  const todo = { id: "k1", title: "Call the plumber", kind: "todo", doneAt: N - H };
  it("a to-do, a bill and a wait each say what they came to", () => {
    expect(said(work({ todos: [todo, { ...todo, id: "k2", title: "Electricity bill", kind: "due", payee: "BESCOM", doneAt: N - 2 * H }, { ...todo, id: "k3", title: "Quote", kind: "wait", who: "Imran", doneAt: N - 3 * H }] })))
      .toEqual(["todo:k1 | Call the plumber | Done | done", "todo:k2 | Electricity bill | You paid · BESCOM | done", "todo:k3 | Quote | Sorted · Imran | done"]);
  });
  it("a circular waits until its week is up, and says what was added after", () => {
    const x = one({ captures: [{ id: "x1", label: "school circular", n: 4, sure: 3, until: N + D, at: N - D }] });
    expect([...said([x]), x.adds]).toEqual(["capture:x1 | School circular | 4 things, not added yet | needs", { sure: 3, of: 4 }]);
    expect(work({ captures: [{ id: "x1", label: "school circular", n: 4, sure: 3, until: N - 1, at: N - 8 * D }] })).toEqual([]);
    expect(lineText(one({ added: [{ id: "x1", label: "school circular", n: 1, at: N }] }).line)).toBe("1 thing added to your plan");
  });
  const follow = "11111111-1111-4111-8111-111111111111";
  const f = { id: "f1", follow, what: "done_by" as const, who: "Dad", title: "Pick up the medicine", at: N - H, item: "pt:k1" };
  const card = {
    type: "follow", key: "follow:1", until: N + 2 * H, question: "Has Mom taken her medicine?", reason: "Due at 2 pm", item: `pf:${follow}:3`,
    row: { title: "Mom's medicine", line: [w("From {who}", { who: "Asha" })], when: w("Today {time}", { time: "2 pm" }), about: "pt:k1" },
    buttons: [{ id: "done", label: "Done", primary: true }, { id: "later", label: "Later" }, { id: "cant", label: "Can't" }],
  } as NeedsCard;
  it("somebody else's done takes the place of the to-do it ticked; an open question hides the news that led to it", () => {
    expect(said(work({ todos: [{ ...todo, title: "Pick up the medicine" }], follows: [f] }))).toEqual([`follow:${follow}:done_by | Pick up the medicine | Dad said done | done`]);
    const l = work({ cards: [card], follows: [{ ...f, what: "missed" }] });
    expect(l).toHaveLength(1);
  });
  it("one of Nudj's questions is said as a row: the thing first, then how it stands, with its own buttons", () => {
    const x = one({ cards: [card] });
    expect(x).toMatchObject({ id: "ask:follow:1", state: "needs", title: "Mom's medicine", until: N + 2 * H, about: "pt:k1", open: { screenId: "bots.plan.follow", params: { follow } } });
    expect([lineText(x.line), phraseText(x.when!), x.act!.buttons.map((b) => b.label), x.act!.item]).toEqual(["From Asha", "Today 2 pm", ["Done", "Later"], `pf:${follow}:3`]);
    // A question of ours is said in the person's language; a card with no row of its own is still asked.
    const came = one({ cards: [{ ...card, item: "pt:k7", row: { head: w("Did {who} come?", { who: "the plumber" }), line: [w("Yesterday")], about: "pt:k7" } } as NeedsCard] });
    expect([came.title, came.head, came.open]).toEqual(["Did the plumber come?", w("Did {who} come?", { who: "the plumber" }), { screenId: "bots.plan.item", params: { kind: "task", id: "k7" } }]);
    expect(said(work({ cards: [{ ...card, row: undefined }] }))).toEqual(["ask:follow:1 | Has Mom taken her medicine? | Due at 2 pm | needs"]);
    expect(work({ cards: [{ ...card, until: N - 1 }] })).toEqual([]);
  });
  it("a missed call says what it was for", () => {
    expect(said(work({ missed: [{ id: "v1", name: "", line: "Pay the electricity bill", at: N - H, item: "pt:k9" }] }))).toEqual(["call:v1 | Pay the electricity bill | Missed call from X0 | failed"]);
  });
});

describe("in progress is what there is recent evidence for", () => {
  /** Every kind that can stand in progress, each as it is a minute after something last happened to it. */
  const at = N - MIN;
  const going: Partial<WorkInput> = {
    jobs: [job({ id: "run", state: "running", createdAt: at, updatedAt: at }), job({ id: "queue", state: "queued", createdAt: at, updatedAt: at }), job({ id: "pc", state: "waiting_for_compute", createdAt: at, updatedAt: at }), job({ id: "rest", state: "paused", createdAt: at, updatedAt: at })],
    tasks: [task({ id: "app", state: "running", createdAt: at, updatedAt: at, steps: [step("Notion: create page (you approved)", at)] })],
    computer: (["waiting", "starting", "running"] as const).map((state) => ({ id: state, goal: "Sort the photos", state, createdAt: at, endedAt: null, updatedAt: at })),
    films: ["writing", "boarding", "rendering", "cutting"].map((status) => ({ id: status, title: "Fox", status, hold: null, shots: 4, done: 1, seconds: 0, createdAt: at, updatedAt: at })).concat({ id: "limit", title: "Fox", status: "rendering", hold: "budget" as never, shots: 4, done: 1, seconds: 0, createdAt: at, updatedAt: at }),
    scenes: [{ id: "3d", creation: "", ask: "A chair", status: "working", createdAt: at, updatedAt: at }],
    subs: [{ id: "s", name: "Clip", state: "working", createdAt: at, doneAt: 0 }], dubs: [{ id: "d", name: "Clip", state: "working", createdAt: at, doneAt: 0 }], watches: [{ id: "w", name: "Clip", state: "working", createdAt: at, doneAt: 0 }],
    meetings: [{ id: "join", title: "Standup", status: "joining", startedAt: null, endedAt: null, at, noteId: null }, { id: "in", title: "Standup", status: "in_call", startedAt: at, endedAt: null, at, noteId: null }, { id: "end", title: "Standup", status: "ended", startedAt: at, endedAt: at, at, noteId: null }],
    notes: [{ id: "rec", status: "recording", title: "", startedAt: at, endedAt: null, seconds: 0 }, { id: "org", status: "organising", title: "", startedAt: at, endedAt: at, seconds: 0, updatedAt: at }],
    rooms: [{ id: "hear", about: "", state: "recording", seconds: 0, at, updatedAt: at }, { id: "read", about: "", state: "reading", seconds: 0, at, updatedAt: at }],
    calls: [{ id: "live", title: "", status: "live", minutes: 1, lastAt: at, business: null }],
    errands: [{ id: "err", title: "Plan the party", state: "working", createdAt: at, updatedAt: at, nextAt: at, steps: [{ state: "doing" }] }, { id: "yes", title: "Plan the party", state: "working", createdAt: at, updatedAt: at, nextAt: at, steps: [{ state: "asking" }] }],
    turns: [turn({ id: "m", role: "me", text: "find a phone", at }), turn({ id: "look", at, did: { research: "r" } })],
    research: new Map([["r", { want: "phone", site: "Flipkart", host: "flipkart.com", state: "reading", at }]]),
  };
  const doing = (later: number): string[] => {
    const now = N + later, l = workFrom({ now, tz: IST, look, ...going, calls: [{ ...going.calls![0]!, minutes: 1 + later / MIN }] });
    return boardOf(l, [], { now, tz: IST }).doing.map((x) => x.id).sort();
  };
  const all = ["ask:e-err", "ask:e-yes", "ask:t-look", "computer:running", "computer:starting", "computer:waiting", "dub:d", "film:boarding", "film:cutting", "film:limit", "film:rendering", "film:writing",
    "job:pc", "job:queue", "job:rest", "job:run", "meeting:end", "meeting:in", "meeting:join", "note:org", "note:rec", "rcall:live", "room:hear", "room:read", "scene:3d", "subs:s", "task:app", "watch:w"];
  it("a minute on every one of them is; two days on with nothing happening, only what waits for a computer or was paused; nine days on, nothing", () => {
    expect(doing(0)).toEqual(all);
    expect(doing(2 * D)).toEqual(["computer:waiting", "job:pc", "job:rest"]);
    expect(doing(9 * D)).toEqual([]);
  });
  it("what never finished says so and is no longer said to be going on tomorrow, or on now", () => {
    const l = workFrom({ now: N + 3 * D, tz: IST, look, ...going, calls: [{ ...going.calls![0]!, minutes: 72 * 60 }] });
    const line = (id: string) => said(l.filter((x) => x.id === id))[0]?.split(" | ").slice(2).join(" | ");
    expect([line("job:run"), line("job:pc"), line("film:limit"), line("rcall:live"), line("ask:e-err"), line("ask:t-look")]).toEqual([
      "Didn't finish | failed", "Waiting for a computer | held", "Didn't finish | failed", "Call | done", "Didn't finish | failed", "Didn't finish | failed",
    ]);
  });
});

describe("every row", () => {
  it("has an id of its own and a name, the latest first, with our words apart from numbers and names", () => {
    const l = work({
      jobs: [job({ pr: { number: 14, ready: true }, commits: 1 }), job({ id: "j1" })], todos: [{ id: "k1", title: "  ", kind: "todo", doneAt: N }, { id: "k2", title: "Buy milk", kind: "todo", doneAt: N - D }],
      mail: { waiting: [{ id: 1, business: "b", title: "A", drafted: false, at: N }, { id: 2, business: "b", title: "B", drafted: false, at: N }], answered: 3 }, missed: [{ id: "v1", name: "", line: "Pay", at: N - H }],
    });
    expect(l.map((x) => x.id)).toEqual(["mail:b:1", "mail:b:2", "call:v1", "job:j1", "maild:2026-10-28", "todo:k2"]);
    for (const x of l) for (const p of [...x.line, ...(x.head ? [x.head] : [])]) if ("w" in p) expect(p.w, "a word that is translated holds no number but X0's own").not.toMatch(/[1-9]/);
  });
  it("small helpers", () => {
    expect([lasted(0), lasted(42 * MIN), lasted(65 * MIN), lasted(120 * MIN)]).toEqual([[], [v("42 min")], [v("1 h 5 min")], [v("2 h")]]);
    expect([playing(30), playing(65), playing(4.6), playing(59.7)]).toEqual(["0:30", "1:05", "0:05", "1:00"]);
    expect([trim("  a   b  ", 10), trim("abcdefghij", 5), named("  school circular ")]).toEqual(["a b", "abcd…", "School circular"]);
    for (const x of ["₹450", "Rs 450", "rs.450", "INR 20", "450/-", "$5", "€ 5", "450 rupees"]) expect(MONEY.test(x), x).toBe(true);
    for (const x of ["Table for 4", "Draft 2", "Order 118", "hours 5", "Mrs 5th standard"]) expect(MONEY.test(x), x).toBe(false);
  });
});
