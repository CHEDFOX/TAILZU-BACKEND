/**
 * EACH BOT'S OWN FLOW, REACHED FROM XOBE (src/bots/cards.ts, ways.ts; docs/talk-door.md section 3):
 *
 *   - a card is read as data: a place not on the list, or a field that is not what it should be, is no card
 *   - every card draws on both clients and opens the screen its flow is on
 *   - Babbl: a lesson and "how do you say" are answered with their card, and a talk about a language is not taken
 *   - Nudj: what its page's box understands is done the same here, with its Undo, and no model is asked
 *   - Nomaz: a trip planned in the chat is kept on its page
 *   - Kutt: the idea it understood is a card that starts it; Keylessbord writes in the person's own voice
 *   - Sribbu goes into a call only when that is plainly the ask
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { cardLink, cardOf, goLink, withCard, WAYS } = await import("../src/bots/cards.js");
const { waysAfter } = await import("../src/bots/ways.js");
const { botCards } = await import("../src/experience/bots/screens/bots/botCards.js");
const { ctxFor, sampleLive } = await import("./support/fixtures.js");
const { lintTree } = await import("./support/lint.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { lessonFor, readLessonAsk } = await import("../src/lingo/road.js");
const { MemoryLingoStore } = await import("../src/lingo/store.js");
const { planTalk } = await import("../src/botsBots/planTalk.js");
const { PlanEase } = await import("../src/botsBots/planEase.js");
const { memoryPlanPrefs } = await import("../src/botsBots/planPrefs.js");
const { Calendar, memoryCalendarRows } = await import("../src/calendar/index.js");
const { MemoryTable } = await import("../src/botsBots/rows.js");
const { Trips } = await import("../src/botsBots/trips.js");
const { runTripSave, tripDigest } = await import("../src/botsBots/tripTool.js");
const { joinAsk } = await import("../src/meet/ask.js");
const { isPictureAsk } = await import("../src/botsBots/pictureAsk.js");
const { readRoutine } = await import("../src/routines/words.js");
const { tapsOf } = await import("../src/front/taps.js");
const { exchanges } = await import("../src/routes/bots/botsTalk.js");
const { ALICE, rig, toolCall } = await import("./bots-rig.js");
const { resetConfigForTests } = await import("../src/config.js");

const IST = 330;
const NOW = Date.UTC(2026, 10, 12, 4, 0);
const kinds = (opens: ReadonlyArray<{ url: string }>) => opens.map((o) => { const c = cardOf(o.url); return c?.k === "go" ? `go:${c.to}` : c?.k; });

describe("a card is data", () => {
  it("comes back as it was given, and nothing else is a card", () => {
    const go = goLink("meeting", "Open this meeting", { ref: "abc-1", line: "Notes so far" });
    expect(cardOf(go.url)).toEqual({ k: "go", to: "meeting", title: "Open this meeting", line: "Notes so far", ref: "abc-1" });
    const raw = (o: unknown) => `x0-card:${Buffer.from(JSON.stringify(o)).toString("base64url")}`;
    for (const bad of [
      raw({ k: "go", to: "anywhere", title: "x" }), raw({ k: "go", to: "bot", title: "x" }), raw({ k: "go", to: "bot", title: "x", ref: "../../you" }),
      raw({ k: "act", item: "pt:1", action: "delete", label: "x" }), raw({ k: "act", item: "not an item", action: "undo", label: "Undo" }),
      raw({ k: "make", kind: "picture", concept: "a cat", seconds: 5, aspect: "1:1" }), "x0-card:%%%", "https://example.com",
    ]) expect(cardOf(bad), bad).toBeNull();
  });
  it("an answer holds one card of a kind, and the newest", () => {
    const a = withCard([goLink("trip", "Trip to Goa"), { label: "Maps", url: "https://maps.example" }], goLink("trip", "Trip to Goa", { line: "12-15 Jan" }));
    expect(a).toHaveLength(2);
    expect(cardOf(a[0]!.url)).toMatchObject({ line: "12-15 Jan" });
  });
});

describe("drawing them", () => {
  const cards = [
    cardLink({ k: "lesson", target: "es", name: "Español", at: 3, of: 40, goal: "order a coffee", due: 4, words: 12 }, "x"),
    cardLink({ k: "learn", target: "ta", name: "தமிழ்", from: "en", fromName: "English" }, "x"),
    cardLink({ k: "learn", target: "ta", name: "தமிழ்", in: [{ tag: "hi", name: "हिन्दी" }, { tag: "en", name: "English" }] }, "x"),
    cardLink({ k: "lesson", target: "es", name: "Español", due: 0, words: 3, from: "en", fromName: "English", to: { tag: "hi", name: "हिन्दी" } }, "x"), cardLink({ k: "pick" }, "x"),
    cardLink({ k: "said", target: "es", name: "Español", say: "gracias", means: "thank you", kept: true }, "x"),
    cardLink({ k: "said", target: "es", name: "Español", say: "gracias", means: "thank you", note: "To anyone.", kept: false }, "x"),
    cardLink({ k: "act", item: "pt:t-1", action: "undo", label: "Undo" }, "x"), cardLink({ k: "act", item: "stask:s:b", action: "ask", label: "Ask" }, "x"),
    cardLink({ k: "make", kind: "film", concept: "A chai stall at dawn", seconds: 20, aspect: "9:16" }, "x"),
    cardLink({ k: "make", kind: "scene", concept: "A clay mug, turning", seconds: 5, aspect: "1:1" }, "x"),
    ...WAYS.map((w) => goLink(w, `Open ${w}`, { ref: "ref-1" })),
  ];
  it("every one draws, on the phone and in the window", () => {
    for (const client of ["phone", "desktop"] as const) {
      const ctx = ctxFor(SCREENS.talk, client, sampleLive());
      for (const c of cards) {
        const nodes = botCards(ctx, [c]);
        expect(nodes, c.url).toHaveLength(1);
        expect(nodes.flatMap((n) => lintTree(n)), `${client} ${JSON.stringify(cardOf(c.url))}`).toEqual([]);
      }
    }
  });
  it("opens the flow itself", () => {
    const ctx = ctxFor(SCREENS.talk, "phone", sampleLive());
    const at = (i: number) => JSON.stringify(botCards(ctx, [i > 1 ? cards[i + 2]! : cards[i]!]));
    expect(at(0)).toContain(SCREENS.lingoSet);
    expect(at(1)).toContain(SCREENS.lingoWhy);
    expect(at(2)).toContain(SCREENS.lingoAdd);
    expect(at(5)).toContain("/v1/widgets/act");
    expect(at(7)).toContain("/v1/cinema/films");
    expect(at(7)).toContain(SCREENS.cinemaFilm);
  });
});

describe("Babbl", () => {
  it("reads a lesson and how something is said only when that is the whole message", () => {
    for (const w of ["teach me Spanish", "teach me spanish from scratch", "I want to learn tamil please", "spanish lesson", "continue my French", "mujhe spanish sikhao"]) expect(readLessonAsk(w), w).toHaveProperty("target");
    expect(readLessonAsk("my next lesson")).toEqual({ next: true });
    for (const w of ["is Spanish hard to learn?", "book a lesson with my piano teacher", "teach me how to cook", "translate this to Spanish", "learn it", "learn Spanish in Spain"]) expect(readLessonAsk(w), w).toBeNull();
  });
  it("answers with the card that opens the flow, and asks no model for it", async () => {
    const store = new MemoryLingoStore();
    const road = { answer: async (u: string, w: string) => { const a = readLessonAsk(w), l = await lessonFor(store, u, a && "target" in a ? a : {}, NOW); return { text: l.line, opens: [l.link] }; } };
    // Nothing named and no course: the languages to pick from.
    expect(cardOf((await road.answer("u1", "my next lesson")).opens[0]!.url)?.k).toBe("pick");
    // What to teach it in is asked every time: said, it is taken; else a few to tap, the language they wrote in first.
    const card = async (w: string) => cardOf((await road.answer("u1", w))!.opens[0]!.url) as { from?: string; in?: Array<{ tag: string }>; to?: { tag: string } };
    expect((await road.answer("u1", "teach me spanish"))!.text).toContain("What should I teach you in?");
    expect((await card("teach me spanish")).in!.map((l) => l.tag)).toEqual(["en", "hi", "fr"]);
    expect((await card("mujhe spanish sikhao")).in![0]!.tag).toBe("hi");
    expect(await card("teach me spanish in Tamil please")).toMatchObject({ from: "ta" });
    expect(await card("mujhe hindi me spanish sikhao")).toMatchObject({ from: "hi" });
    expect(cardOf((await road.answer("u1", "teach me spanish"))!.opens[0]!.url)).toMatchObject({ k: "learn", target: "es" });
    await store.setCourse("u1", { target: "es", from: "en", level: "a1", goalMin: 10, calls: false, voice: null, streakDays: 0, lastDay: null, usedMs: NOW, updatedMs: NOW }, NOW);
    expect(cardOf((await road.answer("u1", "my next lesson"))!.opens[0]!.url)).toMatchObject({ k: "lesson", target: "es", from: "en", fromName: "English" });
    // Already on it: go on in English, or change; asked for in another, that one is offered.
    expect((await road.answer("u1", "spanish lesson"))!.text).toContain("Continue in English, or change it?");
    expect(await card("teach me spanish in hindi")).toMatchObject({ k: "lesson", from: "en", to: { tag: "hi" } });
    const ctx = ctxFor(SCREENS.talk, "phone", sampleLive());
    const drawn = async (w: string) => JSON.stringify(botCards(ctx, (await road.answer("u1", w))!.opens));
    expect(await drawn("spanish lesson")).toContain("Change from English");
    expect(await drawn("teach me spanish in hindi")).toMatch(/Change to हिन्दी.*lingo\/course.*in English/);
    // What another course is taught in is offered first for the next language too.
    await store.setCourse("u1", { target: "ja", from: "ta", level: "a1", goalMin: 10, calls: false, voice: null, streakDays: 0, lastDay: null, usedMs: NOW + 1, updatedMs: NOW }, NOW);
    expect((await card("teach me korean")).in!.map((l) => l.tag)).toEqual(["ta", "en", "hi"]);
  });
});

describe("Nudj's box, here too", () => {
  const ease = () => {
    const calendar = new Calendar({ rows: memoryCalendarRows(), now: () => NOW, publish: () => undefined });
    return { calendar, plan: new PlanEase({ calendar, prefs: memoryPlanPrefs(() => NOW), skips: new MemoryTable(), now: () => NOW, send: async () => undefined }) };
  };
  it("a wait is a wait, with its Undo; the notes and a day are answered; a plain item and a question are the chat's", async () => {
    const { calendar, plan } = ease();
    const t = planTalk(() => plan);
    await calendar.addTask("u1", { title: "Call the bank", day: "2026-11-13", time: "", tz: IST });
    const day = await t.answer("u1", "what's on tomorrow?", IST);
    expect(day?.text).toContain("Call the bank");
    expect(kinds(day!.opens)).toEqual(["go:plan"]);
    expect((await t.answer("u1", "no evening notes", IST))?.text).toMatch(/no evening notes/i);
    const wait = await t.answer("u1", "Rahul will send the numbers by Friday", IST);
    expect(kinds(wait!.opens)).toEqual(["act", "go:plan"]);
    for (const w of ["Dentist Fri 5 pm", "what should I move on Saturday so that I can rest a bit", "plan my week"]) expect(await t.answer("u1", w, IST), w).toBeNull();
  });
  it("is a tool the model names, in Xobe only, given the person's own words", async () => {
    const plan = { answer: vi.fn(async (_u: string, _words: string) => ({ text: "Added: Rent.", opens: [goLink("plan", "Open your Plan")] })) };
    const r = await rig((s) => (s.messages.some((m) => m.role === "tool") ? "Kept." : s.tools.some((t) => t.name === "plan_box") ? { toolCalls: [toolCall("plan_box", {})] } : "No tool."), { ports: { plan } } as never);
    const a = await r.bots.ask(ALICE, "plan", { message: "pay rent by the 5th", everyApp: true, cards: true });
    expect(kinds(a.opens)).toEqual(["go:plan"]);
    expect(plan.answer.mock.calls[0]!.slice(0, 2)).toEqual([ALICE, "pay rent by the 5th"]);
    expect((await r.bots.ask(ALICE, "plan", { message: "pay rent by the 5th", cards: true })).text).toBe("No tool.");
    expect(plan.answer).toHaveBeenCalledTimes(1);
  });
});

describe("Nomaz's trip", () => {
  it("is started, then added to, and told back", async () => {
    const trips = new Trips(() => NOW, new MemoryTable() as never);
    expect((await runTripSave(trips, "u1", { packing: ["Hat"] })).ok).toBe(false);
    const a = await runTripSave(trips, "u1", { place: "Goa", when: "12-15 Jan", places: ["Fontainhas"] });
    expect(a.ok).toBe(true);
    expect(cardOf(a.link!.url)).toMatchObject({ k: "go", to: "trip", title: "Trip to Goa" });
    await runTripSave(trips, "u1", { place: "Goa, India", packing: ["Sunscreen", "sunscreen", "Hat"] });
    expect(await trips.list("u1")).toHaveLength(1);
    expect((await trips.current("u1"))!.packing.map((p) => p.text)).toEqual(["Sunscreen", "Hat"]);
    expect(await tripDigest(trips, "u1")).toContain("still to pack: Sunscreen, Hat");
    await runTripSave(trips, "u1", { place: "Leh" });
    expect(await trips.list("u1")).toHaveLength(2);
  });
  it("is a tool of Nomaz's and nobody else's", async () => {
    const trips = new Trips(() => NOW, new MemoryTable() as never);
    const r = await rig((s) => (s.messages.some((m) => m.role === "tool") ? "Kept." : s.tools.some((t) => t.name === "trip_save") ? { toolCalls: [toolCall("trip_save", { place: "Goa" })] } : "No tool."), { ports: { trips } } as never);
    const a = await r.bots.ask(ALICE, "travel", { message: "plan three days in Goa", everyApp: true });
    expect(kinds(a.opens)).toEqual(["go:trip"]);
    expect((await r.bots.ask(ALICE, "talk", { message: "plan three days in Goa", everyApp: true })).text).toBe("No tool.");
  });
});

describe("Keylessbord and the long answers", () => {
  it("is told how the person writes", async () => {
    const r = await rig(() => "Hey Neha, ok!", { ports: { voice: async () => "How they write:\n- Tone: breezy" } } as never);
    await r.bots.ask(ALICE, "keybot", { message: "reply to Neha: ok" });
    await r.bots.ask(ALICE, "talk", { message: "hello there friend" });
    const [k, t] = r.model.of("bot.run");
    expect(k!.user).toContain("Tone: breezy");
    expect(t!.user).not.toContain("Tone: breezy");
  });
  it("the newest answer goes whole with its lines, so 'make it shorter' is about all of it; the ones before are cut", () => {
    const letter = `Dear Sir,\n\n${"I am writing to ask. ".repeat(60)}\n\nYours, Asha`;
    const turn = (role: "me" | "bot", text: string, i: number) => ({ id: `t${i}`, role, text, at: i, opens: [], approvals: [], paise: 0, ...(role === "bot" ? { by: { slug: "keybot", name: "Keylessbord", color: "#aaaaaa" } } : {}) }) as never;
    const got = exchanges([turn("me", "write one", 1), turn("bot", letter, 2), turn("me", "again", 3), turn("bot", letter, 4)]);
    expect(got[0]!.answer!.length).toBeLessThanOrEqual(500);
    expect(got[1]!.answer).toBe(letter);
  });
});

describe("the card for the page an answer was about", () => {
  beforeEach(() => { process.env.CINEMA_SUBS = "true"; resetConfigForTests(); });
  afterEach(() => { delete process.env.CINEMA_SUBS; resetConfigForTests(); });
  const w = (slug: string, message: string, o: Partial<Parameters<typeof waysAfter>[0]> = {}) => kinds(waysAfter({ slug, message, tools: [], opens: [], ...o }));
  it("one, and only where there is something there about this ask", () => {
    expect(w("plan", "add dentist", { tools: ["calendar__add_event"] })).toEqual(["go:plan"]);
    expect(w("plan", "how do I plan a week", { tools: ["calendar__list_events"] })).toEqual([]);
    expect(w("mail", "what did we decide in the standup meeting", { meetings: true })).toEqual(["go:meetings"]);
    expect(w("mail", "what is waiting", { mailShort: true })).toEqual([]);
    expect(w("cinema", "subtitle my video in Hindi")).toEqual(["go:subs"]);
    expect(w("cinema", "how is my film?")).toEqual(["go:cinema"]);
    expect(w("cinema", "hello")).toEqual([]);
    expect(w("plan", "add dentist", { tools: ["calendar__add_event"], opens: [goLink("trip", "x")] })).toEqual([]);
  });
});

describe("Kutt's idea", () => {
  it("is the card that starts it; a question about what is made is not one", async () => {
    process.env.CINEMA = "true"; resetConfigForTests();
    try {
      const idea = vi.fn(async () => ({ kind: "film" as const, concept: "A chai stall at dawn", seconds: 20, aspect: "9:16" }));
      const r = await rig(() => "A stall at dawn it is.", { ports: { idea } } as never);
      const a = await r.bots.ask(ALICE, "cinema", { message: "a 20 second reel for my chai stall", everyApp: true });
      expect(cardOf(a.opens[0]!.url)).toMatchObject({ k: "make", kind: "film", seconds: 20 });
      await r.bots.ask(ALICE, "cinema", { message: "how is my film coming on?", everyApp: true });
      expect(idea).toHaveBeenCalledTimes(1);
    } finally { delete process.env.CINEMA; resetConfigForTests(); }
  });
});

describe("whose an ask is", () => {
  const LINK = "https://meet.google.com/abc-defg-hij";
  it("goes into a call only when that is plainly the ask, now", () => {
    expect(joinAsk(`join this ${LINK}`)).toEqual({ url: LINK });
    expect(joinAsk("take notes of my meeting")).toEqual({});
    expect(joinAsk("can you join my meeting now?")).toEqual({});
    expect(joinAsk(LINK, { asked: true })).toEqual({ url: LINK });
    for (const w of [LINK, `join ${LINK} at 5 pm`, `should I join ${LINK}?`, `don't join ${LINK}`, `send Rahul an invite to join ${LINK}`, "schedule a call with Rahul", "I can't join the meeting", "notes from my last meeting"]) expect(joinAsk(w), w).toBeNull();
  });
  it("a card drawn from a deck, a film, a chart and a component are not pictures; a picture still is", () => {
    for (const w of ["draw a tarot card for me", "make a birth chart", "make a logo reveal video", "draw a flowchart of how login works", "create an avatar component in my app", "make a banner on my landing page", "sketch a plan for my week"]) expect(isPictureAsk(w), w).toBe(false);
    for (const w of ["make a poster for my short film", "create a logo for my website", "make a poster for Riya's birthday", "draw a cat on a skateboard", "create a logo for my bakery", "ek photo bana do jisme samudra ho", "draw a runner at dawn", "make a banner for my shop"]) expect(isPictureAsk(w), w).toBe(true);
  });
  it("a bill each month and a repeating event are not a bot's routine; a job is", () => {
    for (const w of ["pay rent on the 5th every month", "add standup every weekday at 10", "schedule yoga class every Monday at 7 am"]) expect(readRoutine(w, NOW, IST), w).toBeNull();
    for (const w of ["every Friday at 5 sum up my week", "every day at 8 add the weather to my notes", "every Friday add 500 to my expenses"]) expect(readRoutine(w, NOW, IST), w).not.toBeNull();
  });
  it("Xode's question back is said, with what it offers to tap", () => {
    const r = tapsOf({} as never, { clarify: { question: "Fix what?", options: ["#7", "the cart"] }, artifacts: [], offers: [], notes: [], paise: 0, ms: 0 } as never, true);
    expect(r.result.text).toBe("Fix what?");
    expect(JSON.stringify(r.answer?.show)).toContain("the cart");
  });
});
