/**
 * ONE PIECE OF WORK, WHOLE (src/botsBots/activityOne.ts): the work that has a page nowhere else in the app. How the page looks is activity-screens; that it is
 * read for its owner and nobody else is activities.test.ts.
 *
 *   THE SAME ROW   the page is headed by the row that was tapped, made by the same rule
 *   WHOLE          a change's exact words, a routine's answer, what the computer said, what a page says: nothing cut, and nothing of how it went
 *   ASK AGAIN      only for what came to nothing, and only where the words it was asked with were kept whole
 *   NO AMOUNTS     of a bot's, an app's or a page's
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
});

import { codeOne, computerOne, ONE_KINDS, oneId, pictureOne, runOne, siteOne, taskOne } from "../src/botsBots/activityOne.js";
import type { ComputerTask } from "../src/computer/tasks.js";
import { computerTask as readsAsComputer } from "../src/computer/intent.js";
import type { Task } from "../src/connectors/store.js";
import type { RoutineView } from "../src/routines/service.js";
import type { SiteWatch } from "../src/sites/store.js";
import { lineText } from "../src/experience/say.js";

const N = Date.UTC(2026, 9, 28, 9, 12), MIN = 60_000, H = 60 * MIN, D = 24 * H;
const o = { now: N, tz: 330, look: () => ({ name: "X0", color: "#0a0a0a" }) };

describe("an id says what it is", () => {
  it("the six kinds, with the run's own moment; nothing else, and nothing that could leave its place", () => {
    expect(oneId("run:r1:1793091120000")).toEqual({ kind: "run", ref: "r1" });
    for (const k of ONE_KINDS) expect(oneId(`${k}:a-B_9`)).toEqual({ kind: k, ref: "a-B_9" });
    for (const bad of ["", "run", "run:", "job:j1", "todo:1", "run:a/b", "run:..", "run:a b", "run:r1:now", "RUN:r1", ` run:r1`, `run:${"x".repeat(81)}`, null, undefined, 7, {}]) expect(oneId(bad), String(bad)).toBeNull();
  });
});

describe("a change in an app", () => {
  const t = (x: Partial<Task> = {}): Task => ({
    id: "t1", userId: "u", runId: null, state: "done", title: "tell the shop the card machine drops", approval: null, createdAt: N - H, updatedAt: N - H,
    steps: [{ at: N - H, text: "Waiting for you: create issue in Linear" }, { at: N - H, text: "Linear: create issue (you approved)" }], ...x,
  });
  const words = 'Create issue in Linear — title: "Card machine"; description: "It drops the line, then has to be restarted."; team: "Shop"';

  it("is headed by the change itself, with what its name does not say under it, whole", () => {
    const one = taskOne(t(), words, "linear", o)!;
    expect([one.item.title, one.text, one.app, one.again]).toEqual(["Create issue: Card machine", "Description: It drops the line, then has to be restarted.\nTeam: Shop", "linear", undefined]);
    expect(lineText(one.item.line)).toBe("Done, you said yes · Linear");
    // A sentence is all in its name.
    const said = taskOne(t(), "Put “Staff meeting” on Wed 28 Oct at 10 am", "google-calendar", o)!;
    expect([said.item.title, said.text]).toEqual(["Put “Staff meeting” on Wed 28 Oct at 10 am", undefined]);
  });

  it("keeps the words as they came where they could not be told apart, or are not its name", () => {
    // A quote mark inside somebody's message: where one field ends is a guess.
    const odd = 'Send message in Slack — to: "shop"; body: "He said "later"; to: "never""';
    expect(taskOne(t(), odd, "slack", o)!.text).toBe(odd);
    // An amount is not put on a list, so there the name is what was done; the page a person opens for it has what they agreed to, whole.
    const bill = 'Create invoice in Zoho — title: "Advance ₹4,000"';
    const one = taskOne(t({ steps: [{ at: N - H, text: "Waiting for you: create invoice in Zoho" }, { at: N - H, text: "Zoho: create invoice (you approved)" }] }), bill, "zoho", o)!;
    expect([one.item.title, one.text]).toEqual(["Zoho: create invoice", bill]);
    expect(taskOne(t(), `${bill}; to: "Riya"`, "zoho", o)).toMatchObject({ item: { title: "Create invoice: Riya" }, text: "Title: Advance ₹4,000" });
  });

  it("without its words it is still its row, and says no more than it knows", () => {
    const one = taskOne(t(), "", undefined, o)!;
    expect([one.item.title, one.text, one.app]).toEqual(["Tell the shop the card machine drops", undefined, undefined]);
  });

  it("is asked again only when it came to nothing, in words that were kept whole", () => {
    const failed = { state: "failed" as const, steps: [{ at: N - H, text: "Linear: create issue failed" }] };
    expect(taskOne(t(failed), "", "linear", o)!.again).toBe("tell the shop the card machine drops");
    expect(taskOne(t({ state: "cancelled", steps: [{ at: N, text: "Waiting for you: create issue in Linear" }, { at: N, text: "You said no" }] }), "", "linear", o)!.again).toBe("tell the shop the card machine drops");
    expect(taskOne(t({ ...failed, title: "tell the shop the card machine keeps dropping the line after three paym…" }), "", "linear", o)!.again).toBeUndefined();
    expect(taskOne(t({ ...failed, title: "Assistant task" }), "", "linear", o)!.again).toBeUndefined();
  });

  it("one that only looked something up is no piece of work", () => {
    expect(taskOne(t({ steps: [{ at: N - H, text: "Linear: list issues" }] }), "", "linear", o)).toBeNull();
  });
});

describe("a routine's answer", () => {
  const r = (x: Partial<RoutineView> = {}): RoutineView => ({
    id: "r1", bot: { slug: "tailzu", name: "X0" }, task: "Sum up my week", when: "every Friday at 5 pm", status: "on", next: null, last: { at: N - H, status: "done", text: "**Nine** of eleven done." }, ...x,
  } as RoutineView);

  it("is the answer whole, with when it runs and whether it is on", () => {
    const one = runOne(r(), o)!;
    expect([one.item.id, one.item.title, one.text, one.when, one.on]).toEqual([`run:r1:${N - H}`, "Sum up my week", "**Nine** of eleven done.", "Every Friday at 5 pm", true]);
  });

  it("is still an answer when the routine has been paused since, or stopped by itself", () => {
    const one = runOne(r({ status: "paused", pausedWhy: "Three runs in a row didn't finish." } as Partial<RoutineView>), o)!;
    expect([one.item.kind, one.on, one.text]).toEqual(["run", false, "**Nine** of eleven done."]);
  });

  it("one that has not run yet has none", () => { expect(runOne(r({ last: null } as Partial<RoutineView>), o)).toBeNull(); });
});

describe("a task on the computer", () => {
  const c = (x: Partial<ComputerTask>): ComputerTask => ({ id: "c1", userId: "u", goal: "Put the photos in one folder", source: "phone", state: "done", runId: null, result: "", why: "", createdAt: N - H, startedAt: null, endedAt: N - H, updatedAt: N - H, ...x });

  it("says what the computer said, and nothing where it said nothing", () => {
    expect(computerOne(c({ result: "Moved 214 photos." }), o)).toMatchObject({ item: { state: "done" }, text: "Moved 214 photos." });
    expect(computerOne(c({ result: "  " }), o)!.text).toBeUndefined();
    expect(computerOne(c({ state: "waiting", endedAt: null }), o)!.again).toBeUndefined();
  });

  it("is asked again in words that are read as a thing for the computer, not for a bot", () => {
    const again = computerOne(c({ state: "failed", result: "The printer is offline." }), o)!.again!;
    expect(again).toBe("On my computer, Put the photos in one folder");
    expect(readsAsComputer(again)).toBe("Put the photos in one folder");
  });
});

describe("a picture", () => {
  it("is an address that opens by itself, whole", () => {
    const one = pictureOne({ id: "p1", words: "a brass lamp on a wooden table", kind: "product", key: "u/pic/p1.png", createdAt: N - H }, o)!;
    expect(one.item.title).toBe("A brass lamp on a wooden table");
    expect(one.picture).toMatch(/^https?:\/\/[^/]+\/.*p1\.png\?.*[a-z]=/);
  });
});

describe("a page being watched", () => {
  const s = (x: Partial<SiteWatch> = {}): SiteWatch => ({
    id: "w1", ownerId: "u", site: "bluedart.com", label: "Blouse from Jaipur", state: "open", url: "https://bluedart.com/x", readAt: N - 25 * MIN,
    card: { line: "Out for delivery", detail: "Expected today by 7 pm", stages: [{ name: "Picked up", done: true, when: "Mon, 5:40 pm" }, { name: "Paid ₹500", done: true }, { name: "Delivered", done: false }] }, ...x,
  } as SiteWatch);

  it("says what the page says now, and what has happened there; not what has not yet", () => {
    const one = siteOne(s(), o)!;
    expect(lineText(one.item.line)).toBe("Out for delivery · bluedart.com");
    expect([one.text, one.stages, one.link]).toEqual(["Expected today by 7 pm", [{ name: "Picked up", when: "Mon, 5:40 pm" }], "https://bluedart.com/x"]);
  });

  it("has no amount of the page's, and no address that is not a safe one", () => {
    const one = siteOne(s({ url: "http://bluedart.com/x", card: { line: "₹1,200 due on delivery", detail: "Pay ₹1,200 in cash", stages: [] } } as unknown as Partial<SiteWatch>), o)!;
    expect(JSON.stringify(one)).not.toMatch(/₹|1,200/);
    expect(one.link).toBeUndefined();
  });

  it("one that was read and had nothing on it is being watched; one never read has nothing to say yet", () => {
    expect(lineText(siteOne(s({ card: undefined }), o)!.item.line)).toBe("Being watched · bluedart.com");
    expect(siteOne(s({ card: undefined, readAt: undefined }), o)).toBeNull();
  });
});

describe("Xode's standing work", () => {
  const s = { id: "s1", projectId: "p1", task: "update the packages", when: "Every Monday at 9 am", status: "on", nextAt: N + 5 * D, lastJobId: "j9" };

  it("says when it runs, when it is next, and the job it made last", () => {
    const one = codeOne(s, o)!;
    expect([one.item.id, one.item.title, one.item.state, lineText(one.item.line), one.item.when, one.on, one.job, one.text]).toEqual(["code:s1", "Update the packages", "working", "Every Monday at 9 am", { w: "Monday {time}", f: { time: "2:42 pm" } }, true, "j9", undefined]);
  });

  it("paused says so, and why where it stopped by itself", () => {
    const one = codeOne({ ...s, status: "paused", nextAt: null, pausedWhy: " The project this ran on is gone. " }, o)!;
    expect([one.item.state, lineText(one.item.line), one.on, one.text]).toEqual(["held", "Paused · Every Monday at 9 am", false, "The project this ran on is gone."]);
    expect(codeOne({ ...s, status: "paused", nextAt: null }, o)!.text).toBeUndefined();
  });
});
