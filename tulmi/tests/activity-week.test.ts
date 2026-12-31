/**
 * A WEEK OF ORDINARY USE, READ BY THE TAB (docs/activities.md): the real stores, in memory, filled the way the app fills them.
 *
 * The page that made these: two dinners from the 3rd still "In progress" on the 26th, as watched pages nobody had read since, and nothing else on the tab at all, though Ask
 * and Talk had been used every day. So: what is in progress is what there is recent evidence for; what was asked for and came to something has a row; and nothing of a
 * private window, a password, an amount or a chat's own words is on it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => {
  Object.assign(process.env, { OPENROUTER_API_KEY: "k", GROQ_API_KEY: "k", DEV_SKIP_AUTH: "true", NODE_ENV: "test", CLOUD_BROWSER: "true", ERRANDS: "true", CONNECTOR_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64") });
});
import { doneToday, tabOf } from "../src/botsBots/activityBoard.js";
import { oneId, readOne } from "../src/botsBots/activityOne.js";
import { readActivity } from "../src/botsBots/activityRead.js";
import { botsAreaParts } from "../src/botsBots/index.js";
import { resetAreaTablesForTests } from "../src/botsBots/rows.js";
import { computerTaskStore, resetComputerTaskStoreForTests } from "../src/computer/tasks.js";
import { keepAsk, keepResult } from "../src/context/keep.js";
import { errandStore } from "../src/errands/store.js";
import { lineText } from "../src/experience/say.js";
import { eventStore, noteDid } from "../src/shell/events.js";
import { historyStore } from "../src/sites/history/store.js";
import { orderToken } from "../src/sites/history/token.js";
import { researchStore } from "../src/sites/research/store.js";
import { Sites } from "../src/sites/service.js";
import { siteStore } from "../src/sites/store.js";
import { cleanSettings, DEFAULT_SETTINGS } from "../src/you/settings.js";

const MIN = 60_000, H = 60 * MIN, D = 24 * H;
/** Saturday the 26th, 1:30 pm in India. */
const NOW = Date.UTC(2026, 11, 26, 8, 0);
const by = { slug: "tailzu", name: "X0", color: "#0a0a0a" };
const look = (slug: string) => ({ name: slug === "tailzu" ? "X0" : slug, color: "#000000" });
const DINNER = { site: "swiggy.com", place: "Behrouz Biryani", items: [{ name: "Chicken biryani", n: 1 }], why: "Your usual", url: "https://www.swiggy.com/restaurants/behrouz" };
let n = 0, U = "";

/** A person of their own for each test, and a clock that moves a little with every word, as it does. */
function person() {
  U = `u-${++n}`;
  const bots = { list: async () => [{ slug: "code", name: "Xode", builtin: true }], resolve: async () => null } as never;
  const parts = botsAreaParts({ bots, connectors: null });
  const deps = { bots, code: null, jobs: null, connectors: null, media: null, artifacts: null } as never;
  const at = (ms: number) => vi.setSystemTime(ms);
  const talk = async (said: string, text: string, more: object = {}) => { await parts.chat!.keepDoor(U, "talk", { said, text, by, ...more }); vi.setSystemTime(Date.now() + 1000); };
  const read = async (whole?: "all" | "recent") => {
    at(NOW);
    const d = await readActivity(deps, { chat: parts.chat, trips: parts.trips }, { id: U } as never, { now: NOW, tz: 330, ...(whole ? { whole } : {}), over: async () => ({ body: null, failed: false }) });
    return { ...d, tab: tabOf(d.board, { now: NOW, tz: 330 }) };
  };
  const one = (id: string) => readOne(deps, parts.chat, { id: U } as never, id, { now: NOW, tz: 330, look });
  return { parts, deps, at, talk, read, one, sites: new Sites({ visit: async () => { throw new Error("no server may open it"); } }) };
}
const says = (l: ReadonlyArray<{ title: string; state: string; line: never }> | readonly any[]): string[] => l.map((x) => `${x.title} | ${lineText(x.line)}${x.state === "done" ? "" : ` | ${x.state}`}`);

beforeEach(() => { resetAreaTablesForTests(); resetComputerTaskStoreForTests(); vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });

describe("what is in progress", () => {
  it("is not a page last read twenty-three days ago: it has ended, says when it was read last, and is nobody's place any more", async () => {
    const p = person();
    p.at(Date.UTC(2026, 11, 3, 18, 7));
    await p.sites.connectedOnPhone(U, "swiggy.com");
    for (const label of ["Swiggy order", "Swiggy veg order"]) {
      const w = await p.sites.watch(U, "https://www.swiggy.com/my-account/orders", label);
      await siteStore().saveRead(w.id, { title: label, line: "Out for delivery, ₹240", stages: [{ name: "Placed", done: true }] }, "open", Date.now() + 20 * MIN);
    }
    const r = await p.read();
    expect([r.tab.doing, says(r.tab.earlier).sort(), await siteStore().openCount(U), await p.sites.list(U)]).toEqual([[], ["Swiggy order | Stopped checking · swiggy.com", "Swiggy veg order | Stopped checking · swiggy.com"], 0, []]);
    expect(r.tab.earlier.map((x) => new Date(x.at).toISOString())).toEqual(Array(2).fill("2026-12-03T18:07:00.000Z"));
    // Not a thing X0 finished today, nor one it failed at.
    expect(doneToday(r.work, NOW, 330)).toBe(0);
    // Its page still has what the site said last, and nothing to stop.
    const one = (await p.one(r.tab.earlier[0]!.id))!;
    expect([one.item.state, one.stages, one.link]).toEqual(["done", [{ name: "Placed" }], "https://www.swiggy.com/my-account/orders"]);
  });

  it("is a page read lately, which this phone is given to read again when its turn has come", async () => {
    const p = person();
    p.at(NOW - H);
    await p.sites.connectedOnPhone(U, "swiggy.com");
    const w = await p.sites.watch(U, DINNER.url, "Dinner");
    await siteStore().saveRead(w.id, { title: "Dinner", line: "Out for delivery", stages: [] }, "open", NOW - 40 * MIN);
    const r = await p.read();
    expect([says(r.tab.doing), r.readers]).toEqual([["Dinner | Out for delivery · swiggy.com | working"], [{ id: w.id, site: "swiggy.com", url: DINNER.url }]]);
    await siteStore().saveRead(w.id, { title: "Dinner", line: "Out for delivery", stages: [] }, "open", NOW + 20 * MIN);
    expect((await p.read()).readers).toEqual([]);
    // What is owed at the door is not for a list, however the site writes it.
    await siteStore().saveRead(w.id, { title: "Dinner", line: "Arriving, pay 450 at the door", stages: [] }, "open", NOW + 20 * MIN);
    expect(says((await p.read()).tab.doing)).toEqual(["Dinner | Being watched · swiggy.com | working"]);
  });

  it("is a task for a computer for a week, and then it never started: in the store too", async () => {
    const p = person();
    const task = (id: string, o: object) => computerTaskStore().add({ id, userId: U, goal: `Task ${id}`, source: "phone", state: "waiting", runId: null, result: "", why: "", createdAt: NOW - 6 * D, startedAt: null, endedAt: null, updatedAt: NOW - 6 * D, ...o });
    await task("a", {});
    await task("b", { createdAt: NOW - 9 * D, updatedAt: NOW - 9 * D });
    await task("c", { state: "running", createdAt: NOW - D, updatedAt: NOW - D });
    const r = await p.read();
    expect([says(r.tab.doing), says(r.tab.earlier)]).toEqual([["Task a | Waiting for your computer | held"], ["Task c | Didn't finish on your computer | failed", "Task b | Never started on your computer | failed"]]);
    expect((await computerTaskStore().recent(U)).map((t) => [t.id, t.state])).toEqual([["c", "failed"], ["a", "waiting"], ["b", "failed"]]);
  });

  it("is a task that asks which computer: it needs them until they pick, then says where it is, and one nobody answered is not in the list", async () => {
    const p = person();
    const task = (id: string, o: object) => computerTaskStore().add({ id, userId: U, goal: `Task ${id}`, source: "phone", state: "which", runId: null, result: "", why: "", createdAt: NOW - MIN, startedAt: null, endedAt: null, updatedAt: NOW - MIN, ...o } as never);
    await task("a", {});
    await task("b", { state: "cancelled", why: "no computer chosen", endedAt: NOW - 2 * MIN });
    await task("c", { state: "waiting", computer: "x", computerName: "Office PC" });
    const r = await p.read();
    expect(says(r.tab.needs)).toEqual(["Task a | Which computer should do it? | needs"]);
    expect(says(r.tab.doing)).toEqual(["Task c | Waiting for your computer · Office PC | held"]);
    expect(says(r.tab.earlier)).toEqual([]);
  });
});

describe("what they asked for", () => {
  async function week() {
    const p = person();
    p.at(NOW - 2 * D);
    await p.sites.connectedOnPhone(U, "swiggy.com");
    await p.talk("hi", "Hello! What shall we do?");
    await p.talk("why is the sky blue", "Because of how light scatters.");
    await p.talk("what's the capital of Peru", "Lima.");
    await p.talk("order my usual biryani", "Your usual, ready to go.", { did: { order: orderToken([DINNER as never]) } });
    await researchStore().save({
      id: "res1", ownerId: U, site: "flipkart.com", words: "a good phone under 20k", tz: 330, state: "done", at: Date.now(), doneAt: Date.now() + MIN,
      brief: { site: "flipkart.com", kind: "shopping", want: "good phone", budget: { max: 20_000, by: "said" }, likes: [], musts: [] },
      options: [{ ...DINNER, site: "flipkart.com", url: "https://www.flipkart.com/p/1", place: "Nothing Phone 3a", price: 19_999, best: true }],
    } as never);
    await p.talk("find me a good phone under 20k on flipkart", "Looking now.", { did: { research: "res1" } });
    p.at(NOW - D);
    await p.talk("flights to goa on friday under ₹6,000", "Here are three from ₹4,500.", { opens: [{ label: "Kiwi, ₹4,500", url: "https://example.com/f" }, { label: "Another", url: "https://example.com/g" }] });
    await p.talk("compare these two laptops", "Side by side.", { show: { blocks: [{ type: "table", columns: ["", "A", "B"], rows: [["Price", "₹50,000", "₹60,000"]] }] } });
    return p;
  }

  it("in Talk: what was found, picked or made, each by its own words and what it came to; the plain answers of a day as one number", async () => {
    const p = await week();
    const r = await p.read();
    expect(says(r.board.earlier)).toEqual([
      "Compare these two laptops | Made a table", "Flights to goa on friday | Ready to open · 2 links",
      "Good phone | Compared on Flipkart · Nothing Phone 3a", "Order my usual biryani | Picked for you · Behrouz Biryani", "2 questions answered | In Talk",
    ]);
    expect(r.tab.doing).toEqual([]);
    // Not an amount, not a word X0 said, not the words of a plain question.
    expect(JSON.stringify(r.board.earlier.map((x) => [x.title, x.head, x.line, x.open]))).not.toMatch(/₹|\d{2},?\d{3}|20k|scatter|sky|Peru|Lima|Hello|Side by side|Kiwi/);
    // A tap opens the talk it was asked in.
    const talks = new Set(r.board.earlier.filter((x) => !x.quiet).map((x) => x.chat));
    expect([talks.size, [...talks][0], r.board.earlier.at(-1)!.chat]).toEqual([1, (await p.parts.sessions.list(U, "talk"))[0]!.id, ""]);
  });

  it("three things from Talk on one day are one row on the tab that opens to them, and each its own on the whole list", async () => {
    const p = await week();
    await p.talk("hotels in goa", "Two good ones.", { did: { finds: "6f0e0b1c-0000-4000-8000-000000000001" } });
    const r = await p.read();
    expect(says(r.tab.earlier)[0]).toBe("3 things from Talk | Hotels in goa, Compare these two laptops, Flights to goa on friday");
    expect([r.tab.earlier[0]!.parts!.length, r.board.earlier.length]).toEqual([3, 6]);
  });

  it("a cart that was filled speaks for the picks it came from, and an order that was placed for them both", async () => {
    const p = await week();
    const cart = { ref: "cart:d1", kind: "cart" as const, title: "Chicken biryani" };
    await historyStore().addDid(U, "swiggy.com", { ...cart, at: NOW - 2 * D + 10 * MIN });
    const lines = async () => says((await p.read()).board.earlier).filter((x) => /biryani/i.test(x));
    expect(await lines()).toEqual(["Chicken biryani | Cart filled · Swiggy"]);
    await historyStore().addDid(U, "swiggy.com", { ...cart, ref: "placed:d1", kind: "placed", at: NOW - 2 * D + 12 * MIN });
    expect(await lines()).toEqual(["Chicken biryani | Order placed · Swiggy"]);
  });

  it("being looked into now is in progress for as long as a look takes; one the phone never finished did not finish", async () => {
    for (const [ago, doing, earlier] of [[2 * MIN, ["Phone | Looking on Flipkart | working"], []], [H, [], ["Phone | Didn't finish | failed"]]] as const) {
      const p = person();
      p.at(NOW - ago);
      const id = `res-${n}`;
      await researchStore().save({ id, ownerId: U, site: "flipkart.com", words: "phone", tz: 330, state: "reading", brief: { site: "flipkart.com", kind: "shopping", want: "phone", likes: [], musts: [] }, at: Date.now() } as never);
      await p.talk("find a phone on flipkart", "Looking now.", { did: { research: id } });
      const { tab } = await p.read();
      expect([says(tab.doing), says(tab.earlier)]).toEqual([doing, earlier]);
    }
  });

  it("what already has a row of its own is not here a second time", async () => {
    const p = person();
    p.at(NOW - H);
    await p.talk("fix the login page", "On it.", { did: { job: "j1" } });
    await p.talk("make a picture of a fox", "Here.", { images: [{ id: "0f0e0b1c-0000-4000-8000-000000000001", type: "image/png" }] });
    await p.talk("add dinner to my calendar", "Say yes and I will.", { approvals: [{ taskId: "t1", connector: "gcal", preview: "Add \"Dinner\"" }] });
    await computerTaskStore().add({ id: "sent", userId: U, goal: "Open Spotify", source: "phone", state: "done", runId: "r", result: "Spotify is open.", why: "", createdAt: Date.now(), startedAt: Date.now(), endedAt: Date.now() + MIN, updatedAt: Date.now() + MIN });
    await p.talk("open spotify on my laptop", "I'm starting it there now.");
    p.at(Date.now() + MIN);
    await noteDid(U, { said: "open Spotify", result: "Spotify is open.", acted: true });
    expect(says((await p.read()).board.earlier)).toEqual(["Open Spotify | Done on your computer"]);
  });

  it("a password, a code: such an ask is not put on a list", async () => {
    const p = person();
    await p.talk("log in to my bank, the password is hunter2hunter2", "Open this.", { opens: [{ label: "Bank", url: "https://example.com" }] });
    await noteDid(U, { said: "type my otp 482913", result: "Done.", acted: true });
    expect((await p.read()).board.earlier).toEqual([]);
  });

  it("a sum was all they said, or a photo: what came of it is there all the same, by a name of ours", async () => {
    const p = person();
    await p.talk("₹500", "Open this.", { opens: [{ label: "Recharge", url: "https://example.com" }] });
    await p.talk("restaurants within 5 km", "Two.", { opens: [{ label: "One", url: "https://example.com/1" }] });
    expect(says((await p.read()).board.earlier)).toEqual(["Restaurants within 5 km | Ready to open · 1 link", "Something you asked for | Ready to open · 1 link"]);
  });

  it("a reply that only asks back answered nothing, and a page that was made is the page's own row", async () => {
    const p = person();
    await p.talk("hotels near me", "Which city?");
    await p.talk("goa", "Two good ones near the beach.");
    await p.talk("make a page about goa", "Here it is.", { opens: [{ label: "Open the page", url: "x0-page:6f0e0b1c-0000-4000-8000-000000000002" }] });
    expect(says((await p.read()).board.earlier)).toEqual(["1 question answered | In Talk"]);
  });

  it("a job of several parts is as far as it has got, and over once nobody is on it", async () => {
    const step = (state: string, o: object = {}) => ({ id: state, title: state, bot: "talk", ask: "x", after: [], does: "find", state, tries: 0, ...o });
    const job = (id: string, o: object) => errandStore().add({ id, userId: U, said: "plan the party and book a cake", title: "Plan the party", tz: 330, state: "working", steps: [], budgetPaise: 0, spentPaise: 0, asked: [], epoch: 0, holder: null, heldUntil: null, nextAt: NOW - MIN, createdAt: NOW - 10 * MIN, updatedAt: NOW - MIN, ...o } as never);
    const states: Array<[object, string]> = [
      [{ steps: [step("done"), step("doing")] }, "doing: Plan the party | Doing it now | working"],
      [{ steps: [step("done"), step("needs", { needsAt: NOW - H })] }, "needs: Plan the party | Needs something from you first | needs"],
      [{ steps: [step("done"), step("asking")] }, "doing: Plan the party | Waiting for your yes | held"],
      [{ steps: [step("todo")], nextAt: NOW + 5 * H, updatedAt: NOW - 5 * H }, "doing: Plan the party | Waits for its time | held"],
      [{ steps: [step("done"), step("doing")], updatedAt: NOW - 3 * D, nextAt: NOW - 3 * D }, "earlier: Plan the party | Didn't finish | failed"],
      [{ steps: [step("done"), step("failed")], state: "done" }, "earlier: Plan the party | 1 of 2 parts done"],
      [{ steps: [step("done"), step("done")], state: "done" }, "earlier: Plan the party | Done"],
      [{ steps: [step("failed")], state: "done" }, "earlier: Plan the party | Couldn't do it | failed"],
    ];
    for (const [o, want] of states) {
      const p = person();
      await job(`e-${n}`, o);
      await p.talk("plan the party and book a cake", "On it.", { did: { errand: `e-${n}` } });
      const { board } = await p.read();
      const all = (["needs", "doing", "earlier"] as const).flatMap((k) => board[k].map((x) => `${k}: ${says([x])[0]}`));
      expect(all, want).toEqual([want]);
    }
  });
});

describe("Ask on their computer", () => {
  const input = (words: string, o: object = {}) => ({ words, app: "Mail", ...o }) as never;
  const did = (p: ReturnType<typeof person>, at: number, said: string, result: string, acted = true) => noteDid(U, { said, result, acted }, { now: at }).then(() => p);

  it("today: the latest things it did, from what Ask itself remembers of them; nothing of a private window", async () => {
    const p = person();
    p.at(NOW - 3 * H);
    for (const [words, goal, result] of [["open youtube and play lofi", "task", "Lofi is playing on YouTube."], ["send mom I am on my way", "send", "Sent to Mom on WhatsApp."]] as const) {
      await keepAsk(U, { input: input(words), decision: { do: goal, goal: words, by: "model", ...(goal === "send" ? { to: "Mom", via: "WhatsApp" } : {}) } as never });
      await keepResult(U, { said: words, result });
      p.at(Date.now() + MIN);
    }
    await keepAsk(U, { input: input("search for a surprise ring", { privateWindow: true }), decision: { do: "task", goal: "search for a surprise ring", by: "model" } as never });
    await keepResult(U, { said: "search for a surprise ring", result: "Found three.", private: true });
    // Only answered, and only the last few are remembered: a number of them would be a wrong one, so there is none.
    await keepResult(U, { said: "what is on my screen", result: "A report about sales.", orNew: "answer" });
    const r = await p.read();
    expect(says(r.tab.earlier)).toEqual(["Send mom I am on my way | Sent to Mom on WhatsApp", "Open youtube and play lofi | Lofi is playing on YouTube"]);
    expect(JSON.stringify(r)).not.toMatch(/ring|sales/);
    expect(doneToday(r.work, NOW, 330)).toBe(2);
  });

  it("once every run is written down: all of them, each once, a day's few as one row, and its answers counted with Talk's", async () => {
    const p = person();
    p.at(NOW - 3 * H);
    await keepAsk(U, { input: input("open youtube and play lofi"), decision: { do: "task", goal: "open youtube and play lofi", by: "model" } as never });
    await keepResult(U, { said: "open youtube and play lofi", result: "Lofi is playing on YouTube." });
    await did(p, NOW - 3 * H, "Open YouTube and play lofi", "Lofi is playing on YouTube.");
    await did(p, NOW - 2 * H, "pay the electricity bill", "Paid ₹1,240 to BESCOM.");
    await did(p, NOW - H, "sort my downloads", "Done.");
    await did(p, NOW - H, "what is on my screen", "A report about sales.", false);
    p.at(NOW - 2 * H);
    await p.talk("why is the sky blue", "Because of how light scatters.");
    const r = await p.read();
    expect(says(r.board.earlier)).toEqual(expect.arrayContaining([
      "2 questions answered | In Talk · On your computer", "Sort my downloads | Done on your computer", "Pay the electricity bill | Done on your computer", "Open YouTube and play lofi | Lofi is playing on YouTube",
    ]));
    expect([r.board.earlier.length, says(r.tab.earlier).find((x) => x.startsWith("3 things"))]).toEqual([4, "3 things done on your computer | Sort my downloads, Pay the electricity bill, Open YouTube and play lofi"]);
    expect(JSON.stringify(r.board)).not.toMatch(/1,240|sales/);
    // A payment it was told of is still found by its own kind, and this is not one.
    expect([(await eventStore().list(U, 0, 10, "paid")).length, (await eventStore().list(U, 0, 10, "ask")).length, (await eventStore().list(U, 0, 10, "did")).length]).toEqual([0, 0, 4]);
  });

  it("done is what was done: one that says it could not is said so, one that only asked is not there, and neither is counted", async () => {
    const p = person();
    await did(p, NOW - 1 * H, "open spotify", "Spotify is open.");
    await did(p, NOW - 2 * H, "message Riya", "I couldn't find Riya's number.");
    await did(p, NOW - 3 * H, "photoshop kholo", "Nahi khul paya.");
    await did(p, NOW - 4 * H, "tell mom and dad I am late", "Sent to Mom, but I couldn't find Dad.");
    await did(p, NOW - 5 * H, "play can't stop", "Playing \"Can't Stop\" on Spotify.");
    // The one key asked back instead (src/talk): its question is kept as what came of the ask.
    p.at(NOW - 6 * H);
    await keepAsk(U, { input: input("Riya"), decision: { do: "send", goal: "Riya", by: "model", to: "Riya" } as never });
    await keepResult(U, { said: "Riya", result: "What should I tell Riya?" });
    const r = await p.read();
    expect(says(r.tab.earlier)).toEqual([
      "Open spotify | Spotify is open", "Message Riya | I couldn't find Riya's number | failed", "Photoshop kholo | Nahi khul paya | failed",
      "Tell mom and dad I am late | Sent to Mom, but I couldn't find Dad", "Play can't stop | Playing \"Can't Stop\" on Spotify",
    ]);
    expect(doneToday(r.work, NOW, 330)).toBe(3);
  });

  it("handed to a bot, which put what it made in Talk: that one row, not a second for the run", async () => {
    const p = person();
    p.at(NOW - H);
    await p.talk("find hotels in goa", "Two good ones.", { did: { finds: "6f0e0b1c-0000-4000-8000-000000000001" } });
    await did(p, NOW - H + 5_000, "Find hotels in Goa", "They're in X0 Bot.");
    // The same words an hour later are another ask.
    await did(p, NOW - 1_000, "find hotels in goa", "Opened Booking.com.");
    expect(says((await p.read()).board.earlier)).toEqual(["Find hotels in goa | Opened Booking.com", "Find hotels in goa | Found for you"]);
  });

  it("a figure in its last words is not shown, whatever it is written with", async () => {
    const p = person();
    await did(p, NOW - H, "Ravi ko 500 rupaye bhejo", "500 rupaye bhej diye.");
    await did(p, NOW - 2 * H, "pay the bill", "Paid 1240 to BESCOM.");
    const { board } = await p.read();
    expect(says(board.earlier)).toEqual(["Ravi ko bhejo | Done on your computer", "Pay the bill | Done on your computer"]);
    expect((await p.one(board.earlier[1]!.id))!.text).toBeUndefined();
  });

  it("opens to its closing words, whole; a sum in them is not shown, and somebody else's is not there", async () => {
    const p = person();
    await did(p, NOW - H, "sort my downloads", "Sorted 212 files into Pictures, Papers and Music.");
    await did(p, NOW - 2 * H, "pay the bill", "Paid ₹1,240.");
    const [sorted, paid] = (await p.read()).board.earlier;
    expect(oneId(sorted!.id)).toEqual({ kind: "did", ref: sorted!.ref });
    expect([(await p.one(sorted!.id))!.text, (await p.one(paid!.id))!.text]).toEqual(["Sorted 212 files into Pictures, Papers and Music.", undefined]);
    // One of Nudj's questions is an "ask:" too, and has no such page.
    expect(oneId("ask:pt:1:day")).toBeNull();
    person(); // somebody else, from here on
    expect(await p.one(sorted!.id)).toBeNull();
  });
});

describe("the list", () => {
  it("lets every one of these rows be taken off it", async () => {
    const p = person();
    await p.sites.connectedOnPhone(U, "swiggy.com");
    await p.talk("why is the sky blue", "Because.");
    await p.talk("order my usual", "Ready.", { did: { order: orderToken([DINNER as never]) } });
    await historyStore().addDid(U, "swiggy.com", { ref: "cart:swiggy.com:a b/ç", kind: "cart", title: "Something else", at: NOW - 5 * H });
    await noteDid(U, { said: "sort my downloads", result: "Done.", acted: true }, { now: NOW });
    const ids = (await p.read()).board.earlier.map((x) => x.id);
    expect(ids).toHaveLength(4);
    const kept = cleanSettings({ ...DEFAULT_SETTINGS, privacy: { ...DEFAULT_SETTINGS.privacy, cleared: ids } }) as typeof DEFAULT_SETTINGS;
    expect(kept.privacy.cleared).toEqual(ids);
  });

  it("does not count a day of Talk that was only read in part", async () => {
    const p = person();
    p.at(NOW - 2 * D);
    for (let i = 0; i < 60; i++) await p.talk(`what is ${i} plus ${i}`, "A number.");
    p.at(NOW - D);
    for (let i = 0; i < 60; i++) await p.talk(`what is ${i} times ${i}`, "A number.");
    expect(says((await p.read()).board.earlier)).toEqual(["60 questions answered | In Talk"]);
  });
});

describe("for the portrait's count (src/portrait)", () => {
  it("each list as long as it is, over the tab's days or since the beginning; the tab itself is as it was", async () => {
    const p = person();
    const add = (id: string, at: number) => computerTaskStore().add({ id, userId: U, goal: `Task ${id}`, source: "phone", state: "done", runId: null, result: "Done.", why: "", createdAt: at, startedAt: at, endedAt: at, updatedAt: at } as never);
    for (let i = 0; i < 60; i += 1) await add(`new${i}`, NOW - H - i * 6 * H);
    for (let i = 0; i < 40; i += 1) await add(`old${i}`, NOW - (200 + i) * D);
    const n = async (whole?: "all" | "recent") => (await p.read(whole)).work.filter((w) => w.kind === "computer" && w.state === "done").length;
    expect([await n(), await n("recent"), await n("all")]).toEqual([20, 100, 100]);
  });
  it("and what they asked for in Talk longer ago than the tab reads", async () => {
    const p = person();
    p.at(NOW - 300 * D);
    await p.talk("order my usual", "Ready.", { did: { order: orderToken([DINNER as never]) } });
    const kinds = async (whole?: "all" | "recent") => (await p.read(whole)).work.length;
    expect([await kinds(), await kinds("recent"), await kinds("all")]).toEqual([0, 0, 1]);
  });
});
