/**
 * ACTIVITIES, AS IT IS DRAWN (src/experience/bots/screens/bots/activities.ts, activityAll.ts, activityPage.ts, activityParts.ts).
 *
 *   THE TAB       four parts, each only when there is something in it; the first thing that waits is open; never a line of a chat, a bot's name or an amount
 *   PLANNED       every kind of thing opens its own page; only a to-do is ticked on its row
 *   THE LISTS     everything coming under its days, everything done under its days; taking a row off is there and nowhere else
 *   ONE THING     what came of it, whole, and what can be done with it now
 *   ROOM          the fullest day there can be still fits what a phone will take (shared/sdui/kernel.cjs LIMITS)
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  // The sites a person signs in to: their pages are watched, and can stop being.
  process.env.CLOUD_BROWSER = "true";
});

import type { ActionRef, Node } from "../shared/types/sdui.js";
import { boardOf, COMING_MAX, EARLIER_MAX, TAB, tabOf } from "../src/botsBots/activityBoard.js";
import { codeOne, computerOne, didOne, pictureOne, runOne, siteOne, taskOne, type WorkOne } from "../src/botsBots/activityOne.js";
import { planFrom, type PlanEvent, type PlanInput, type PlanItem, type PlanTodo } from "../src/botsBots/activityPlan.js";
import { MONEY, workFrom, type WorkInput, type WorkItem } from "../src/botsBots/activityWork.js";
import type { NeedsCard } from "../src/botsBots/planNeeds.js";
import type { FeedTask } from "../src/shell/feed.js";
import { lineText } from "../src/experience/say.js";
import { questionMark } from "../src/widgets/items.js";
import { play, type Played } from "./screen-player.js";

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { lintScreen } = await import("../src/experience/sdui2/lint.js");
const { READ_PAGE } = await import("../src/sites/phone.js");
const { comingShown } = await import("../src/experience/bots/screens/bots/activities.js");
const { comingGroups } = await import("../src/experience/bots/screens/bots/activityAll.js");
const { notNow, PRESSES } = await import("../src/experience/bots/screens/bots/activityParts.js");

const IST = 330;
/** Wed 28 Oct 2026, 2:42 pm in India. */
const N = Date.UTC(2026, 9, 28, 9, 12);
const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const look = (slug: string) => ({ name: { plan: "Nudj", code: "Xode", mail: "Mail", tailzu: "X0" }[slug] ?? slug, color: "#888888" });
const CLIENTS = ["phone", "desktop"] as const;
type Client = (typeof CLIENTS)[number];

const todo = (id: string, title: string, o: Partial<PlanTodo> = {}): PlanTodo => ({ id, title, due: null, at: null, done: false, fixed: false, ...o });
const event = (id: string, title: string, start: number, o: Partial<PlanEvent> = {}): PlanEvent => ({ id, seriesId: id, title, start, end: start + H, allDay: false, day: new Date(start + IST * MIN).toISOString().slice(0, 10), repeat: "", fixed: false, ...o });
const task = (id: string, title: string, o: Partial<FeedTask> = {}): FeedTask => ({ id, state: "done", title, steps: [], approval: null, createdAt: N - 2 * H, updatedAt: N - H, ...o });

const work = (o: Partial<WorkInput>): WorkItem[] => workFrom({ now: N, tz: IST, look, ...o });
const plan = (o: Partial<PlanInput>): PlanItem[] => planFrom({ now: N, tz: IST, routines: [], codeSchedules: [], todos: [], events: [], meetings: [], mail: [], look, ...o });
interface Day { work?: Partial<WorkInput>; plan?: Partial<PlanInput> }
const boardFrom = (d: Day) => boardOf(work(d.work ?? {}), plan(d.plan ?? {}), { now: N, tz: IST });

const TAB_API = "GET /v1/botsapp/activities?tz=330";
async function draw(screenId: string, api: Record<string, unknown>, client: Client = "phone", params: Record<string, string> = {}, o: { bots?: typeof SAMPLE_BOTS; can?: string[] } = {}): Promise<Played> {
  return await buildBotsScreen({
    screenId, client, params, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
    can: (o.can ? new Set(o.can) : { has: () => true }) as Set<string>, desk: { pages: client === "desktop", notes: true }, spaces: true,
  }, fakeDeps({ now: N, api, ...(o.bots ? { bots: o.bots } : {}) } as never)) as Played;
}
const tab = (d: Day, client: Client = "phone", missing: string[] = []): Promise<Played> => draw(SCREENS.activities, { [TAB_API]: { ...tabOf(boardFrom(d), { now: N, tz: IST }), missing } }, client);
const whole = (part: "coming" | "earlier", rows: unknown[], client: Client = "phone", missing: string[] = []): Promise<Played> =>
  draw(SCREENS.activityAll, { [`GET /v1/botsapp/activities/all?part=${part}&tz=330`]: { part, [part]: rows, missing } }, client, { part });
const item = (one: WorkOne, client: Client = "phone", more: Record<string, unknown> = {}, can?: string[]): Promise<Played> =>
  draw(SCREENS.activityOne, { [`GET /v1/botsapp/activities/item?id=${encodeURIComponent(one.item.id)}&tz=330`]: one, ...more }, client, { id: one.item.id }, can ? { can } : {});

/** Every word on show when the page comes, top to bottom. */
const says = (s: Played): string[] => play(s).says();
/** The page's parts, by their headings. */
const HEADINGS = ["Needs you", "In progress", "Coming up", "Earlier"];
const parts = (s: Played): string[] => says(s).filter((x) => HEADINGS.includes(x));
const clean = (s: Played, client: Client): void => {
  expect(lintTree(s.root!, { client } as never), client).toEqual([]);
  expect(lintScreen(s as never).errors, client).toEqual([]);
  // The shipped window passes over an action it does not know without a word (TAILZU-DESKTOP src/app/sdui/actions.js), so a button made of one is dead.
  if (client === "desktop") expect(JSON.stringify(s).match(/"kind":"(?:parallel|download|share|copyToClipboard|copyImage)"/g) ?? []).toEqual([]);
};
/** What a press does, in one line. */
const does = (a: ActionRef | undefined): string => {
  const s = a as { kind: string; method?: string; path?: string; body?: unknown; screenId?: string; params?: unknown; url?: string };
  return s.kind === "callEndpoint" ? `${s.method} ${s.path}${s.body ? ` ${JSON.stringify(s.body)}` : ""}` : s.kind === "navigate" ? `open ${s.screenId} ${JSON.stringify(s.params ?? {})}` : s.kind === "openUrl" ? s.url! : s.kind;
};

const HOME: Day = {
  work: {
    computer: [{ id: "c1", goal: "Put the holiday photos in one folder", state: "waiting", createdAt: N - 40 * MIN, endedAt: null, updatedAt: N - 40 * MIN }],
    captures: [{ id: "cap1", label: "School circular", n: 4, sure: 4, until: N + 6 * D, at: N - 2 * H }],
    todos: [{ id: "d1", title: "Buy milk", kind: "todo", doneAt: N - 3 * H }],
    turns: [{ id: "c1", role: "me", text: "what's on tomorrow?", at: N - H, opens: [], approvals: [], paise: 0 }, { id: "c2", role: "bot", text: "Three things.", at: N - H, opens: [], approvals: [], paise: 0 }],
  },
  plan: {
    todos: [todo("k1", "Pay the electricity bill", { kind: "due", due: "2026-10-28", payee: "BESCOM", payLink: "upi://pay?pa=x@y" }), todo("k2", "Collect the shoes", { due: "2026-10-30" })],
    events: [event("e1", "Dentist", N + 20 * H, { where: "Indiranagar" })],
  },
};

describe("the tab", () => {
  it("has a part only when there is something in it, in the order they are needed, and says nothing of a chat", async () => {
    for (const client of CLIENTS) {
      const s = await tab(HOME, client);
      expect(parts(s)).toEqual(HEADINGS);
      clean(s, client);
      const all = JSON.stringify(s);
      for (const x of ["You:", "conversation", "what's on tomorrow?", "Three things.", "Nudj", "bots.session"]) expect(all, x).not.toContain(x);
    }
    expect(parts(await tab({ work: { todos: HOME.work!.todos! } }))).toEqual(["Earlier"]);
    // What came of things is never only a blank page: with nothing in it, it says so.
    const quiet = await tab({ plan: { events: HOME.plan!.events! } });
    expect([parts(quiet), says(quiet).at(-1), says(quiet).includes("See all")]).toEqual([["Coming up", "Earlier"], "Nothing here from the last 30 days", false]);
    // What they stopped is only on the whole list, and the line does not say there is nothing beside the way to it.
    const stopped = await tab({ plan: { events: HOME.plan!.events! }, work: { computer: [{ id: "c1", goal: "Tidy the folder", state: "cancelled", createdAt: N - H, endedAt: N - H, updatedAt: N - H }] } });
    expect([says(stopped).at(-1), says(stopped).includes("See all 1")]).toEqual(["Only things you stopped or said no to", true]);
    // Not where a part could not be read: what was finished may be in that one. Nor on a page with nothing on it, which says so once.
    expect(parts(await tab({ plan: { events: HOME.plan!.events! } }, "phone", ["code"]))).toEqual(["Coming up"]);
    expect(parts(await tab({}))).toEqual([]);
  });

  it("opens the first thing that waits, with all of it and one filled button; the next is closed", async () => {
    const s = await tab(HOME);
    const p = play(s);
    // Written down as theirs once the page is on show, never named by the server (activity-press: a more urgent one arrives).
    expect([s.state!.open, p.state.open]).toEqual(["", "todo:k1"]);
    expect(p.says()).toEqual(expect.arrayContaining(["Pay", "Already paid", "Later", "School circular", "4 things, not added yet"]));
    expect([p.has("Add all"), p.has("See them")]).toEqual([false, false]);
    await p.tap("School circular");
    expect([p.has("Add all"), p.has("Already paid")]).toEqual([true, false]);
    await p.tap("Add all");
    expect(p.calls[0]!.body).toEqual({ item: "pc:cap1", action: "addall" });
    expect([p.says().includes("Added to your plan"), p.has("Undo")]).toEqual([true, true]);
  });

  it("what is answered on its own page has the one button that goes there without a tap, and only when it is first", async () => {
    const need = (n: number): Day => ({ work: { captures: [{ id: "cap1", label: "School circular", n, sure: 0, until: N + 6 * D, at: N - 2 * H }] } });
    const s = await tab(need(2));
    expect(s.state!.open).toBe("");
    const p = play(s);
    await p.tap("See them");
    expect(does(p.went[0])).toBe('open bots.plan.capture {"id":"cap1"}');
    expect(play(await tab({ work: need(2).work!, plan: { todos: [HOME.plan!.todos![0]!] } })).has("See them")).toBe(false);
  });

  it("shows fewer coming things under more that waits, and always one", async () => {
    expect([[0, 0], [1, 0], [0, 2], [1, 1], [2, 1], [3, 0], [3, 2]].map(([a, b]) => comingShown(a!, b!))).toEqual([3, 3, 3, 1, 1, 1, 1]);
    const events = Array.from({ length: 9 }, (_, i) => event(`e${i}`, `Thing ${i}`, N + (i + 1) * H));
    const shown = async (d: Day, client: Client) => says(await tab(d, client)).filter((x) => /^Thing \d$/.test(x)).length;
    expect([await shown({ plan: { events } }, "phone"), await shown({ plan: { events } }, "desktop")]).toEqual([3, 5]);
    const p = play(await tab({ plan: { events } }));
    await p.tap("See all 9");
    expect(does(p.went[0])).toBe('open bots.activities.all {"part":"coming"}');
  });

  it("holds the rest of what waits, and of what is being done, behind one word", async () => {
    const computer = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, goal: `Errand ${i}`, state: "waiting" as const, createdAt: N - i * MIN, endedAt: null, updatedAt: N - i * MIN }));
    const p = play(await tab({ work: { computer } }));
    const n = () => p.says().filter((x) => /^Errand \d$/.test(x)).length;
    expect(n()).toBe(3);
    await p.tap("Show all 5");
    expect(n()).toBe(5);
    await p.tap("Show fewer");
    expect(n()).toBe(3);
  });

  it("a day's small things are one row that opens to them, and one can be put back", async () => {
    const todos = ["Buy milk", "Call Meena", "Send the form"].map((title, i) => ({ id: `d${i}`, title, kind: "todo", doneAt: N - (i + 1) * H }));
    const p = play(await tab({ work: { todos } }));
    expect(p.says()).toEqual(expect.arrayContaining(["3 to-dos done", "Buy milk, Call Meena, Send the form"]));
    await p.tap("3 to-dos done");
    expect([p.says().includes("Buy milk, Call Meena, Send the form"), p.says().includes("Call Meena")]).toEqual([false, true]);
    await p.tap("Not done yet", "Call Meena");
    expect(p.calls[0]!.body).toEqual({ item: "pt:d1", action: "undone" });
    expect([p.says().includes("Back on your list"), p.has("Undo")]).toEqual([true, true]);
  });

  it("two late to-dos are one row; each is ticked, or put off, in its place", async () => {
    const p = play(await tab({ plan: { todos: [todo("k1", "Renew the domain", { due: "2026-10-26" }), todo("k2", "Send the logo", { due: "2026-10-27" })] } }));
    expect(p.says()).toEqual(expect.arrayContaining(["2 to-dos are late", "Tick what is done", "Renew the domain", "Send the logo", "Yesterday", "Monday"]));
    await p.tap("Mark done", "Send the logo");
    await p.tap("Later", "Renew the domain");
    expect(p.calls.map((c) => c.body)).toEqual([{ item: "pt:k2", action: "done" }, { item: "pt:k1", action: "later", key: "pt:k1:later:0" }]);
    // One is one: the to-do itself, with its own ring.
    const one = play(await tab({ plan: { todos: [todo("k1", "Renew the domain", { due: "2026-10-26" })] } }));
    expect([one.has("Mark done"), one.has("Done"), one.has("Later"), one.says().includes("Late")]).toEqual([true, true, true, true]);
  });

  it("a question from Nudj, and from Xode, is answered with its own buttons", async () => {
    const card: NeedsCard = {
      item: "ps:f1", kind: "word", title: "Ask Imran about the shelves?", line: "", words: "Hi Imran, any news on the shelves?", at: N - H, bot: "plan",
      buttons: [{ id: "send", label: "Send", primary: true, done: "Sent", undo: "unsend" }, { id: "drop", label: "Not needed", done: "Dropped" }],
    } as never;
    const asks = work({ cards: [card] });
    if (asks.length) {
      const p = play(await tab({ work: { cards: [card] } }));
      expect(p.says()).toEqual(expect.arrayContaining(["Hi Imran, any news on the shelves?", "Send", "Not needed"]));
      await p.tap("Send");
      expect(p.calls[0]!.body).toEqual({ item: "ps:f1", action: "send" });
    }
    const job = { id: "j1", task: "Cart rounds 99.5 down", state: "waiting_for_you", waitingOn: "answer", question: { text: "Nearest rupee, or two decimals?", options: ["Nearest rupee", "Two decimals"] }, spentPaise: 0, projectId: "p1", createdAt: N - H, updatedAt: N - MIN } as never;
    const p = play(await tab({ work: { jobs: [job] } }));
    expect(p.says()).toEqual(expect.arrayContaining(["Nearest rupee, or two decimals?", "Nearest rupee", "Two decimals", "Answer in your own words"]));
    await p.tap("Two decimals");
    expect([p.calls[0]!.path, p.calls[0]!.body, p.says().includes("Sent to Xode")]).toEqual(["/v1/widgets/act", expect.objectContaining({ item: `job:j1:${questionMark("Nearest rupee, or two decimals?")}`, action: "a1" }), true]);
  });

  it("Xode's question: every answer on its button whole and sent as which answer to which question, left to it, or answered on its page", async () => {
    const job = (o: object) => ({ id: "j1", task: "Cart rounds 99.5 down", state: "waiting_for_you", waitingOn: "answer", spentPaise: 0, projectId: "p1", createdAt: N - H, updatedAt: N - MIN, ...o }) as never;
    const long = "Keep the old invoices where they are and send only the new ones from now on, the way the shop has always done it here.";
    const text = "Where does this belong?\nA) src/a.ts: the page\nOr tell me another.";
    for (const client of CLIENTS) {
      const s = await tab({ work: { jobs: [job({ question: { text, options: ["A: src/a.ts", long, "@later", "None"], decide: true } })] } }, client);
      clean(s, client);
      const p = play(s);
      expect(p.says()).toEqual(expect.arrayContaining([text, "A: src/a.ts", long, "@later", "None", "You decide", "Answer in your own words"]));
      await p.tap(long);
      // Never its words: an old row cannot answer what Xode asks now, and "$state.raw" on a button is no place in the page's state.
      expect(p.calls[0]!.body).toEqual({ item: `job:j1:${questionMark(text)}`, action: "a1", key: expect.stringMatching(/^job:j1:[0-9a-f]{8}:a1:\d+$/) });
    }
    const left = play(await tab({ work: { jobs: [job({ question: { text: "Which?", options: ["One", "Two"], decide: true } })] } }));
    await left.tap("You decide");
    expect(left.calls[0]!.body).toMatchObject({ item: `job:j1:${questionMark("Which?")}`, action: "you" });

    // Nothing to choose from: the question itself, and where to answer it.
    const open = play(await tab({ work: { jobs: [job({ question: { text: "What is the shop called?", decide: true } })] } }));
    expect([open.says().includes("What is the shop called?"), open.has("You decide"), open.has("Answer in your own words")]).toEqual([true, true, false]);
    await open.tap("Answer");
    expect(does(open.went[0])).toBe('open bots.code.job {"id":"j1"}');
    // Try again, or stop: there is nothing in that to choose for itself.
    expect(play(await tab({ work: { jobs: [job({ question: { text: "GitHub said no.", options: ["Try again", "Stop here"] } })] } })).has("You decide")).toBe(false);

    // Too long to be read on a row, and a yes to something: its page, by a button that says what is done there.
    const button = async (o: object, words: string): Promise<string> => { const p = play(await tab({ work: { jobs: [job(o)] } })); await p.tap(words); return does(p.went[0]); };
    expect(await button({ question: { text: "x".repeat(901), options: ["One"], decide: true } }, "Read it")).toBe('open bots.code.job {"id":"j1"}');
    for (const waitingOn of ["approval", "commit"]) expect(await button({ waitingOn }, "Look and decide")).toBe('open bots.code.job {"id":"j1"}');
  });

  it("somebody who asks for a share of the plan is drawn as themself, and answered here", async () => {
    const share = (o: object) => ({ id: "a1", name: "Meera", look: { seed: "u-m", avatar: "sage", color: "#6B8E4E" }, at: N - H, can: true, ...o });
    for (const client of CLIENTS) for (const can of [true, false]) clean(await tab({ work: { shares: [share({ can, about: "the invitations" })] } }, client), client);
    const mine = play(await tab({ work: { shares: [share({ about: "the invitations" })] } }));
    expect(mine.says()).toEqual(expect.arrayContaining(["Meera is asking for your plan", "For the invitations", "Share my plan", "Not now"]));
    expect(mine.says().find((x) => x.startsWith("Meera would"))).toMatch(/^Meera would use the same month as you\. \d+% of it is left\.$/);
    expect(play(await tab({ work: { shares: [share({ can: false })] } })).says()).toContain("You don't have a plan of your own yet. Get one, and Meera is on it from the moment it is paid.");
  });

  it("the window hands on only a web page to pay: a UPI link is for the phone, and it says so", async () => {
    const day = (payLink?: string): Day => ({ plan: { todos: [todo("k1", "Bill", { kind: "due", due: "2026-10-28", ...(payLink ? { payLink } : {}) })] } });
    const seen = async (l: string | undefined, c: Client) => { const p = play(await tab(day(l), c)); return [p.has("Pay"), p.says().filter((x) => x.startsWith("Pay it")).join()]; };
    expect(await seen("upi://pay?pa=x@y", "phone")).toEqual([true, ""]);
    expect(await seen("upi://pay?pa=x@y", "desktop")).toEqual([false, "Pay it in a UPI app on your phone."]);
    expect(await seen("https://pay.example.in/1", "desktop")).toEqual([true, ""]);
    expect(await seen(undefined, "phone")).toEqual([false, "Pay it from your bank or UPI app."]);
  });

  it("says what could not be read, and never that there is nothing when nothing could be", async () => {
    expect(says(await tab(HOME, "phone", ["mail"]))).toContain("Mail couldn't be checked just now.");
    expect(says(await tab(HOME, "phone", ["mail", "code"]))).toContain("Some things couldn't be checked just now.");
    const none = says(await tab({}, "phone", ["plan"])), first = says(await tab({})), down = says(await draw(SCREENS.activities, {}));
    expect([none.includes("Couldn't open your activities"), none.includes("Nothing here yet")]).toEqual([true, false]);
    expect([first.includes("Nothing here yet"), first.includes("Ask for something")]).toEqual([true, true]);
    expect([down.includes("Couldn't open your activities"), down.includes("Check your connection and try again."), down.includes("Try again")]).toEqual([true, true, true]);
    // An answer from before, and a half one, still draw a page.
    for (const old of [{ upcoming: [], days: [] }, {}, { needs: [], earlier: [] }]) expect(says(await draw(SCREENS.activities, { [TAB_API]: old }))).toContain("Nothing here yet");
  });

  it("an answer whose part has gone is said on an empty page too", async () => {
    const p = play(await tab({ plan: { todos: [todo("k1", "Renew the domain", { due: "2026-10-26" })] } }));
    await p.tap("Done");
    await p.redraw(await tab({}));
    expect([p.says().includes("Nothing here yet"), p.says().includes("Done"), p.has("Undo")]).toEqual([true, true, true]);
  });

  it("has a pill at its foot: mail opens the mail bot, the keyboard Keylessbord; and the way to people and settings on top", async () => {
    const bots = [...SAMPLE_BOTS, { slug: "mail", name: "Mail", colour: "ochre", purpose: "Your mail.", builtin: true }];
    const api = { [TAB_API]: { ...tabOf(boardFrom(HOME), { now: N, tz: IST }), missing: [] } };
    const p = play(await draw(SCREENS.activities, api, "phone", {}, { bots: bots as typeof SAMPLE_BOTS }));
    await p.tap("Mail");
    await p.tap("Keylessbord");
    await p.tap("Your people and spaces");
    await p.tap("Profile and settings");
    expect(p.went.map(does)).toEqual(['open bots.bot {"slug":"mail"}', "open bots.keybot {}", `open ${SCREENS.spaces} {}`, `open ${SCREENS.you} {}`]);
    const only = play(await draw(SCREENS.activities, api));
    expect([only.has("Mail"), only.has("Keylessbord")]).toEqual([false, true]);
  });
});

describe("what was asked for, on the tab", () => {
  const turns = [
    { id: "a1", role: "me", text: "order my usual", at: N - 3 * H, session: "s-1", opens: [], approvals: [], paise: 0 }, { id: "a2", role: "bot", text: "Ready.", at: N - 3 * H, session: "s-1", opens: [], approvals: [], paise: 0, did: { finds: "x" } },
    { id: "b1", role: "me", text: "why is the sky blue?", at: N - 2 * H, session: "s-2", opens: [], approvals: [], paise: 0 }, { id: "b2", role: "bot", text: "Light.", at: N - 2 * H, session: "s-2", opens: [], approvals: [], paise: 0 },
  ] as never;
  const asks = [{ id: "k1", said: "sort my downloads", result: "Sorted 212 files.", acted: true, at: N - H }];
  it("a tap opens the talk it was asked in, Talk itself for a day's answers, and its own page for what Ask did", async () => {
    for (const client of CLIENTS) {
      const s = await tab({ work: { turns, asks } }, client);
      clean(s, client);
      const p = play(s);
      expect(p.says().filter((x) => /^(?:Order my usual|1 question answered|Sort my downloads|Sorted 212 files|Found for you|In Talk)$/.test(x))).toEqual(["Sort my downloads", "Sorted 212 files", "1 question answered", "In Talk", "Order my usual", "Found for you"]);
      const tap = (words: string): string => JSON.stringify(walk(s.root!).filter((n) => n.on?.onPress && JSON.stringify(n.children ?? "").includes(words)).at(-1)?.on?.onPress ?? "");
      expect(tap("Order my usual")).toMatch(/"path":"\/v1\/botsapp\/bots\/session\/s-1\/here"/);
      expect([tap("question answered"), tap("Sort my downloads")].map((x) => [x.includes("/here"), x.includes("ask:did-k1")])).toEqual([[false, false], [false, true]]);
    }
  });
  it("what Ask did opens to its closing words, and can be hidden", async () => {
    const one = didOne(asks[0]!, { now: N, tz: IST, look })!;
    for (const client of CLIENTS) {
      const s = await item(one, client);
      clean(s, client);
      const all = says(s);
      expect([all.includes("Sort my downloads"), all.some((x) => x.includes("Sorted 212 files.")), all.includes("Hide from Activities")]).toEqual([true, true, true]);
    }
  });
});

describe("a watched page only the phone can read", () => {
  const readers = [1, 2, 3].map((n) => ({ id: `w${n}`, site: "swiggy.com", url: `https://www.swiggy.com/o/${n}` }));
  const views = (s: Played) => walk(s.root!).filter((n) => n.type === "SiteView").map((n) => ({ url: n.props?.url, path: (n.on?.onResult as { path: string }).path }));
  const with_ = (can?: string[]) => draw(SCREENS.activities, { [TAB_API]: { ...tabOf(boardFrom(HOME), { now: N, tz: IST }), missing: [], readers } }, "phone", {}, can ? { can } : {});
  it("is read when the tab is opened, two at most, each into its own watch; a build that cannot reads nothing", async () => {
    expect(views(await with_())).toEqual([1, 2].map((n) => ({ url: `https://www.swiggy.com/o/${n}`, path: `/v1/botsapp/bots/sites/watch/w${n}/read` })));
    expect(views(await with_(["Something"]))).toEqual([]);
    expect(views(await tab(HOME))).toEqual([]);
  });
  it("is read once its words have been drawn, by a build that can wait; never waited for past four times", async () => {
    const script = async (can: string[]) => (walk((await with_(can)).root!).find((n) => n.type === "SiteView")!.props as { scripts: { read: string } }).scripts.read;
    const read = await script(["SiteView", "SiteViewWait"]);
    expect([read.includes(READ_PAGE), await script(["SiteView"])]).toEqual([true, READ_PAGE]);
    // The same script, over a page that says what `words` holds.
    const window = { words: "" } as { words: string };
    const look = () => (new Function("window", `return ${read.replace(READ_PAGE, () => "({ text: window.words })")};`) as (w: object) => unknown)(window);
    expect(look()).toEqual({ wait: true });
    window.words = "Out for delivery ".repeat(20);
    expect(look()).toEqual({ text: window.words });
    window.words = "";
    expect([look(), look(), look()]).toEqual([{ wait: true }, { wait: true }, { text: "" }]);
  });
});

describe("something planned", () => {
  const one = (o: Partial<PlanInput>): PlanItem => { const [x] = plan(o); return x!; };
  const EVERY: Array<[string, PlanItem, string]> = [
    ["a to-do", one({ todos: [todo("k1", "T", { due: "2026-10-30" })] }), 'open bots.plan.item {"kind":"task","id":"k1"}'],
    ["a bill", one({ todos: [todo("k1", "T", { kind: "due", due: "2026-10-30" })] }), 'open bots.plan.item {"kind":"task","id":"k1"}'],
    ["a wait", one({ todos: [todo("k1", "T", { kind: "wait", who: "Imran" })] }), 'open bots.plan.item {"kind":"task","id":"k1"}'],
    ["one day of a series", one({ events: [event("e1@2026-10-29", "T", N + D, { seriesId: "e1", repeat: "daily" })] }), 'open bots.plan.item {"kind":"event","id":"e1@2026-10-29"}'],
    ["a call", one({ meetings: [{ id: "m1", title: "T", status: "scheduled", joinAt: N + H }] }), 'open bots.meet.meeting {"m":"m1"}'],
    ["a reply that is set to go", one({ mail: [{ id: 7, companyId: "b1", subject: "T", summary: null, status: "scheduled", sendAt: N + H, createdAt: N }] }), 'open bots.mail.reply {"b":"b1","run":"7"}'],
    ["a trip", one({ trips: [{ id: "g1", place: "T", from: "2026-11-02", to: "2026-11-05", nights: 3, packed: 0, of: 0 }] }), "open bots.travel {}"],
    ["a routine", one({ routines: [{ id: "r1", bot: { slug: "tailzu" }, task: "T", when: "every Friday", status: "paused", next: null }] }), 'open bots.routine {"id":"r1"}'],
    ["Xode's standing work", one({ codeSchedules: [{ id: "c1", projectId: "p1", task: "T", when: "every Monday", status: "on", nextAt: N + D, lastJobId: null }] }), 'open bots.activities.item {"id":"code:c1"}'],
  ];
  it("opens its own page, whatever it is: that is where all there is to do about it is", async () => {
    for (const client of CLIENTS) {
      for (const [name, it_, where] of EVERY) {
        const s = await whole("coming", [it_], client);
        const p = play(s);
        await p.tap("T");
        expect([name, p.went.map(does), p.says().filter((x) => /^(Later|Change|Delete|Pause|Run now|Pay)$/.test(x))]).toEqual([name, [where], []]);
      }
    }
  });
  it("only a to-do of the list is ticked on its row, and what somebody gave them too", async () => {
    const rings = async (x: PlanItem) => play(await whole("coming", [x])).has("Mark done");
    expect(await Promise.all(EVERY.map(([, x]) => rings(x)))).toEqual([true, false, false, false, false, false, false, false, false]);
    expect(await rings(one({ todos: [todo("k1", "T", { due: "2026-10-30", from: "Asha", spaceId: "s1", fixed: true })] }))).toBe(true);
  });
  it("not now is Later for their own, three times at most, and never for what somebody gave them: that they can say no to", () => {
    const names = (o: Partial<PlanTodo>) => notNow(one({ todos: [todo("k1", "T", o)] })).map((x) => x.words);
    expect([names({ due: "2026-10-30" }), names({ due: "2026-10-30", snoozes: 2 }), names({ due: "2026-10-30", snoozes: 3 }), names({})]).toEqual([["Later"], ["Later"], [], []]);
    expect([names({ due: "2026-10-30", from: "Asha", spaceId: "s1", fixed: true }), names({ due: "2026-10-30", fixed: true })]).toEqual([["Can't do it"], []]);
  });
  it("a bill is paid through the one door that sets up the next month's", () => {
    expect(PRESSES.paid("k1").body).toEqual({ item: "pt:k1", action: "paid" });
    expect(PRESSES.paid("k1").undo).toEqual({ item: "pt:k1", action: "unpaid" });
  });
});

describe("everything that is coming", () => {
  const rows = () => plan({
    todos: [todo("k1", "Late one", { due: "2026-10-20" }), todo("k2", "Shoes", { due: "2026-10-30" }), todo("k3", "Suitcase"), todo("k4", "Quote", { kind: "wait", due: "2026-11-02", who: "Imran" })],
    events: [event("e1", "Dentist", N + 20.3 * H), event("e2", "Haircut", N + 2 * H)],
    trips: [{ id: "g1", place: "Goa", from: "2026-10-27", to: "2026-10-30", nights: 3, packed: 0, of: 0 }],
    routines: [{ id: "r1", bot: null, task: "Sum up my week", when: "every Sunday at 8 pm", status: "on", next: { at: N + 4 * D, words: "" } }, { id: "r2", bot: null, task: "File it", when: "every day", status: "paused", next: null }],
  });
  it("is under its days, late first; what repeats, what others owe and what has no day come after", async () => {
    const groups = comingGroups(rows(), N, IST);
    expect(groups.map((g) => `${lineText(g.name)}: ${g.plan.map((p) => p.title).join(", ")}`)).toEqual([
      "Late: Late one", "Today: Goa, Haircut", "Tomorrow: Dentist", "Friday: Shoes", "Repeats: Sum up my week, File it", "Waiting on someone: Quote", "No day: Suitcase",
    ]);
    for (const client of CLIENTS) {
      const s = await whole("coming", rows(), client);
      clean(s, client);
      // Under its day a row has only its hour.
      expect(says(s)).toEqual(expect.arrayContaining(["Tomorrow", "Dentist", "11 am", "Friday", "Shoes"]));
      expect(says(s)).not.toContain("Tomorrow 11 am");
    }
  });
  it("each thing is on it once, whatever it is", () => {
    const list = rows();
    expect(comingGroups(list, N, IST).flatMap((g) => g.plan.map((p) => p.id)).sort()).toEqual(list.map((p) => p.id).sort());
  });
  it("says when nothing is planned, and when it could not be read", async () => {
    expect(says(await whole("coming", []))).toContain("Nothing planned");
    expect(says(await whole("coming", [], "phone", ["plan"]))).toContain("Couldn't open this list");
    expect(says(await draw(SCREENS.activityAll, {}, "phone", { part: "coming" }))).toContain("Couldn't open this list");
  });
});

describe("everything that was done", () => {
  const many = (n: number) => work({
    todos: Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: `To-do ${i}`, kind: "todo", doneAt: N - (i + 1) * 5 * H })),
    pictures: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, words: `Picture ${i}`, kind: "photo", url: `https://x.test/${i}.png`, createdAt: N - (i + 1) * 9 * H })),
  });
  it("is a day at a time, each on its own row with its hour, nothing folded together", async () => {
    const p = play(await whole("earlier", work({ todos: ["a", "b", "c"].map((t, i) => ({ id: t, title: t.toUpperCase(), kind: "todo", doneAt: N - i * 20 * H })) })));
    expect(p.says()).toEqual(expect.arrayContaining(["Earlier", "Edit", "Today", "A", "2:42 pm", "Yesterday", "B", "6:42 pm", "Monday", "C", "10:42 pm"]));
    expect(p.says().join()).not.toContain("to-dos done");
  });
  it("can be narrowed to one kind once it is long; a day with none of it goes with its heading", async () => {
    const p = play(await whole("earlier", many(10)));
    expect(p.says().filter((x) => /^(To-do|Picture) \d$/.test(x))).toHaveLength(14);
    await p.tap("Made");
    expect(p.says().filter((x) => /^To-do \d$/.test(x))).toHaveLength(0);
    expect(p.says().filter((x) => /^Picture \d$/.test(x))).toHaveLength(4);
    // 28 Oct 2:42 pm less 9, 18, 27, 36 hours: only today, yesterday and the day before.
    expect(p.says().filter((x) => ["Today", "Yesterday", "Monday", "Sunday"].includes(x))).toEqual(["Today", "Yesterday"]);
    await p.tap("All");
    expect(p.says().filter((x) => /^(To-do|Picture) \d$/.test(x))).toHaveLength(14);
    expect(play(await whole("earlier", many(5))).has("Made")).toBe(false);
  });
  it("on the window has Edit over the list and how far back it goes, on the phone in its bar", async () => {
    for (const client of CLIENTS) {
      const s = await whole("earlier", many(5), client);
      clean(s, client);
      expect([play(s).has("Edit"), says(s).includes("The last 30 days")]).toEqual([true, client === "desktop"]);
    }
  });
  it("what still waits for an answer is not on it, so it cannot be hidden by it; and an empty one has no Edit", async () => {
    expect(boardFrom(HOME).earlier.map((x) => x.id)).toEqual(["ask:day-2026-10-28", "todo:d1"]);
    const p = play(await whole("earlier", []));
    expect([p.has("Edit"), p.says().includes("Nothing here yet")]).toEqual([false, true]);
  });
});

describe("one piece of work", () => {
  const o = { now: N, tz: IST, look };
  const RUN = runOne({ id: "r1", bot: { slug: "tailzu", name: "X0" }, task: "Sum up my week", when: "every Friday at 5 pm", status: "on", next: null, last: { at: N - 3 * H, status: "done", text: "**Your week**\n\nNine of eleven done." } } as never, o)!;

  it("a routine's answer whole, the routine's own buttons, and the way off the list", async () => {
    for (const client of CLIENTS) {
      const s = await item(RUN, client);
      clean(s, client);
      expect(says(s)).toEqual(expect.arrayContaining(["Sum up my week", "Your week", "Nine of eleven done.", "Copy", "This routine", "Every Friday at 5 pm", "Run now", "Pause", "Change", "Delete", "Hide from Activities"]));
    }
    const p = play(await item(RUN));
    await p.tap("Hide from Activities");
    expect([p.calls[0]!.path, p.calls[0]!.body, p.toasts, p.went.map((x) => x.kind)]).toEqual(["/v1/shell/activity/clear", { id: RUN.item.id }, ["Hidden"], ["navigateBack"]]);
  });

  it("a change in an app says exactly what was agreed to, that it cannot be undone here, and where to change what X0 may do", async () => {
    const t = { id: "t1", userId: "u", runId: null, state: "done" as const, title: "tell the shop", steps: [{ at: N - H, text: "Waiting for you: create issue in Linear" }, { at: N - H, text: "Linear: create issue (you approved)" }], approval: null, createdAt: N - H, updatedAt: N - H };
    const one = taskOne(t, 'Create issue in Linear — title: "Card machine"; description: "It drops the line."; team: "Shop"', "linear", o)!;
    const p = play(await item(one));
    expect(p.says()).toEqual(expect.arrayContaining(["Create issue: Card machine", "Description: It drops the line.\nTeam: Shop", "X0 can't undo this. Change it in the app itself."]));
    expect(p.says().join(" ")).not.toContain("tell the shop");
    await p.tap("What X0 may do in this app");
    expect(does(p.went[0])).toBe(`open ${SCREENS.appConnect} {"id":"linear"}`);
    // It came to nothing: it can be asked for again in the words it was asked with, and the answer is in Talk.
    const lost = play(await item(taskOne({ ...t, state: "failed", steps: [{ at: N - H, text: "Linear: create issue failed" }] }, "", "linear", o)!));
    await lost.tap("Ask again");
    expect([lost.calls[0]!.path, lost.calls[0]!.body]).toEqual(["/v1/botsapp/talk", { message: "tell the shop", device: "phone", mode: "text", tz: 330 }]);
    expect(lost.says()).toContain("Asked. The answer is in Talk");
    await lost.tap("Open Talk");
    expect(lost.went.map((x) => x.kind)).toEqual(["switchTab"]);
  });

  it("a task on the computer can be called off while it waits, unless it has begun", async () => {
    const c = { id: "c1", goal: "Tidy the folder", state: "waiting" as const, result: "", createdAt: N - H, endedAt: null, updatedAt: N - H };
    const one = computerOne(c as never, o)!;
    const seen = async (answer: unknown) => { const p = play(await item(one), { answer: () => answer }); await p.tap("Cancel"); return [p.calls[0]!.body, p.says().includes("Cancelled"), p.says().includes("It has already started on your computer")]; };
    expect(await seen({ ok: true })).toEqual([{ id: "c1" }, true, false]);
    expect(await seen({ ok: false })).toEqual([{ id: "c1" }, false, true]);
    // Lost: the phone can ask the computer again; the window is the computer, and does not.
    const lost = computerOne({ ...c, state: "failed", result: "The printer is offline.", endedAt: N - H } as never, o)!;
    expect([play(await item(lost)).has("Ask again"), play(await item(lost, "desktop")).has("Ask again"), says(await item(lost)).includes("The printer is offline.")]).toEqual([true, false, true]);
  });

  it("a picture is shown whole, shared by itself, and can be made in 3D where that is on", async () => {
    const one = pictureOne({ id: "p1", words: "A brass lamp", kind: "product", key: "pic/p1.png", createdAt: N - H }, o)!;
    const scenes = (list: unknown[], ok = true) => ({ "GET /v1/cinema/scenes": { scenes: list, render: { ok } } });
    const phone = play(await item(one, "phone", scenes([])));
    expect([phone.has("Share"), phone.has("Make it 3D"), phone.has("Delete")]).toEqual([true, true, true]);
    await phone.tap("Make it 3D");
    expect([phone.calls[0]!.path, phone.calls[0]!.body]).toEqual(["/v1/cinema/scenes", { picture: "p1" }]);
    const made = play(await item(one, "phone", scenes([{ id: "s1", from: "p1" }])));
    expect([made.has("See it in 3D"), made.has("Make it 3D")]).toEqual([true, false]);
    expect(play(await item(one)).has("Make it 3D")).toBe(false);
    const desk = await item(one, "desktop", scenes([]));
    clean(desk, "desktop");
    expect([play(desk).has("Open in browser"), play(desk).has("Copy link"), play(desk).has("Share")]).toEqual([true, true, false]);
    clean(await item(one, "phone", scenes([])), "phone");
  });

  it("a watched page says what it said last, and stops being watched after a question", async () => {
    const one = siteOne({ id: "w1", site: "bluedart.com", label: "Blouse", state: "open", url: "https://bluedart.com/x", readAt: N - 25 * MIN, card: { line: "Out for delivery", detail: "Expected today by 7 pm. ₹500 due", stages: [{ name: "Picked up", done: true, when: "Mon" }, { name: "Delivered", done: false }] } } as never, o)!;
    const s = await item(one);
    clean(s, "phone");
    expect(says(s)).toEqual(expect.arrayContaining(["Blouse", "Out for delivery · bluedart.com", "Picked up", "Mon", "Open the page", "Stop watching"]));
    expect(says(s).join(" ")).not.toMatch(/Delivered\b|₹/);
    const p = play(s);
    await p.tap("Stop watching");
    await p.tap("Stop");
    expect([p.calls[0]!.method, p.calls[0]!.path, p.toasts, p.went.map((x) => x.kind)]).toEqual(["DELETE", "/v1/botsapp/bots/sites/watch/w1", ["Stopped"], ["navigateBack"]]);
  });

  it("Xode's standing work says when it is next, and why it stopped where it stopped by itself", async () => {
    const S = { id: "c1", projectId: "p1", task: "Update the packages", when: "every Monday at 9 am", status: "on", nextAt: N + 5 * D, lastJobId: null };
    for (const client of CLIENTS) {
      const s = await item(codeOne(S, o)!, client);
      clean(s, client);
      expect(says(s)).toEqual(expect.arrayContaining(["Update the packages", "Every Monday at 9 am", "Next run · Monday 2:42 pm", "Run now", "Pause", "Delete"]));
      expect([says(s).includes("Open its latest run"), says(s).includes("Hide from Activities")]).toEqual([false, false]);
    }
    const held = says(await item(codeOne({ ...S, status: "paused", nextAt: null, pausedWhy: "The project this ran on is gone." }, o)!));
    expect(held).toEqual(expect.arrayContaining(["Paused · Every Monday at 9 am", "The project this ran on is gone.", "Turn on"]));
  });

  it("says when it is gone, and when it could not be opened", async () => {
    const open = async (id: string, api: Record<string, unknown> = {}) => says(await draw(SCREENS.activityOne, api, "phone", { id }));
    expect(await open("run:r9:1")).toContain("That isn't here any more");
    expect(await open("nonsense")).toContain("That isn't here any more");
    const s = await buildBotsScreen({ screenId: SCREENS.activityOne, client: "phone", params: { id: "run:r1:1" }, tzOffsetMinutes: IST, user: { id: "u", name: "A" }, can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true } },
      { ...fakeDeps({ now: N }), api: async () => { throw Object.assign(new Error("x"), { status: 500 }); } } as never) as Played;
    expect(says(s)).toContain("Couldn't open this");
  });
});

describe("the fullest day there can be", () => {
  const LONG = "A name that goes on for as long as a name can, with who it is for and where, said twice over to be sure";
  const words = "a message that somebody asked to be sent, with all of what it says in it, ".repeat(3).trim();
  /** More of every kind than a list is ever given. */
  const full: Day = {
    work: {
      turns: [],
      tasks: Array.from({ length: 30 }, (_, i) => task(`t${i}`, LONG, {
        state: "waiting", updatedAt: N - i * MIN, createdAt: N - i * MIN, steps: [{ at: N - i * MIN, text: "Waiting for you: create issue in Linear" }],
        approval: { id: `ap${i}`, connector: "linear", preview: `Create issue in Linear — title: "${LONG}"; description: "${words}"`, risk: "write" },
      })),
      computer: Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, goal: LONG, state: "waiting" as const, createdAt: N - i * MIN, endedAt: null, updatedAt: N - i * MIN })),
      todos: Array.from({ length: 90 }, (_, i) => ({ id: `d${i}`, title: `${LONG} ${i}`, kind: "todo", doneAt: N - Math.floor(i / 3) * 7 * H })),
      pictures: Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, words: `${LONG} ${i}`, kind: "photo", url: `https://x.test/a/very/long/address/for/a/picture/that/is/signed/${"0123456789abcdef".repeat(6)}/${i}.png?exp=1793000000&sig=${"0123456789abcdef".repeat(4)}`, createdAt: N - i * 9 * H })),
    },
    plan: {
      todos: [
        ...Array.from({ length: 30 }, (_, i) => todo(`l${i}`, `${LONG} ${i}`, { due: "2026-10-26" })), ...Array.from({ length: 20 }, (_, i) => todo(`b${i}`, `${LONG} ${i}`, { kind: "due", due: "2026-10-28", payee: LONG, payLink: "upi://pay?pa=bescom@upi&pn=BESCOM&tn=bill" })),
        ...Array.from({ length: 80 }, (_, i) => todo(`k${i}`, `${LONG} ${i}`, { due: `2026-11-0${1 + (i % 8)}`, ...(i % 2 ? { kind: "due", payee: LONG, payLink: "upi://pay?pa=bescom@upi&pn=BESCOM&tn=bill" } : {}) })),
      ],
    },
  };
  const board = boardFrom(full);
  it("is held to what a list is given", () => {
    expect([board.needs.length > TAB.needs, board.coming.length, board.earlier.length]).toEqual([true, COMING_MAX, EARLIER_MAX]);
    const t = tabOf(board, { now: N, tz: IST });
    expect([t.needs.length, t.doing.length, t.coming.length, t.earlier.length]).toEqual([TAB.needs, TAB.doing, TAB.coming, TAB.earlier]);
    expect(t.counts).toEqual({ needs: board.needs.length, doing: 30, coming: COMING_MAX, earlier: EARLIER_MAX });
  });
  for (const client of CLIENTS) {
    it(`still fits a ${client}: every page of it is under its limits`, async () => {
      const pages: Array<[string, Played]> = [["the tab", await tab(full, client)], ["coming", await whole("coming", board.coming, client)], ["earlier", await whole("earlier", board.earlier, client)]];
      for (const [name, s] of pages) {
        const r = lintScreen(s as never);
        expect(r.errors, name).toEqual([]);
        expect(lintTree(s.root!, { client } as never), name).toEqual([]);
        if (process.env.SHOW_WEIGHT) console.log(client, name, r.counts.bytes, "bytes", r.counts.nodes, "nodes", r.counts.depth, "deep", r.counts.exprs, "exprs");
        // Half of what is allowed, so a longer translation of every word still fits.
        expect(r.counts.bytes, name).toBeLessThan(384 * 1024);
        expect(r.counts.nodes, name).toBeLessThan(2000);
      }
    });
  }
  it("a list of nothing but to-dos, the heaviest row there is, fits too", async () => {
    const rows = plan({ todos: Array.from({ length: COMING_MAX }, (_, i) => todo(`7c1d2e3f-0000-4000-8000-0000000000${10 + i}`, `${LONG} ${i}`, { due: `2026-11-${10 + (i % 15)}` })) });
    expect(rows).toHaveLength(COMING_MAX);
    for (const client of CLIENTS) {
      const r = lintScreen(await whole("coming", rows, client) as never);
      if (process.env.SHOW_WEIGHT) console.log(client, "only to-dos", r.counts.bytes, "bytes", r.counts.nodes, "nodes");
      expect([r.errors, r.counts.bytes < 384 * 1024, r.counts.nodes < 2000]).toEqual([[], true, true]);
    }
  });
  it("has no amount of money on any of them", async () => {
    const s = [await tab(full), await tab(HOME), await whole("coming", board.coming)];
    for (const x of s) expect(play(x).says().filter((t) => MONEY.test(t))).toEqual([]);
  });
  it("no row's label is left in English: only what has no words of its own has a label", async () => {
    const nodes = walk((await tab(HOME)).root! as Node);
    const labelled = nodes.filter((n) => n.on?.onPress && n.props?.accessibilityLabel).map((n) => String(n.props!.accessibilityLabel));
    expect(labelled.every((l) => ["Mark done", "Mail", "Keylessbord", "Your people and spaces", "Profile and settings"].includes(l) || /talk|activit|xobe|home/i.test(l)), labelled.join()).toBe(true);
  });
});

describe("a routine whose bot is gone (bots.routine)", () => {
  it("asks for another bot, and turns on only once one is picked", async () => {
    const r = { id: "r1", bot: { slug: "gym", name: "Gym coach", color: "#888888" }, task: "Plan my workouts", when: "Every day at 8 am", tz: IST, status: "paused", pausedWhy: "Gym coach was deleted. Pick another bot to turn it back on.", next: null, last: null, runs: 2 };
    const p = play(await draw("bots.routine", { "GET /v1/routines": { routines: [r] } }, "phone", { id: "r1" }));
    expect([p.says().includes("Who does it"), p.has("Turn on"), p.has("Run now")]).toEqual([true, false, false]);
    await p.tap("Turn it on");
    expect([p.calls, p.toasts]).toEqual([[], ["Pick the bot that does it"]]);
    await p.tap("Nudj");
    await p.tap("Turn it on");
    expect(p.calls[0]).toMatchObject({ method: "POST", path: "/v1/routines/r1/status", body: { status: "on", bot: "plan" } });
  });
});
