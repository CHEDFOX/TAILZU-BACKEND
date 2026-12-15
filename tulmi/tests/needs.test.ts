/**
 * WHAT A BOT NEEDS FIRST, AND PICKING UP ONCE IT IS THERE (botsBots/needs.ts, docs/talk-door.md 6g): any bot leaves one button
 * for what it was short of (birth details, someone to add, mail set up, an app connected, GitHub); Talk marks the turn; once
 * the thing is given the ask is asked again of the bot that answered, and its answer lands in Talk.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { needUrl, needOf, needIn, needKey, needFromKey, needMatches, needMet, onNeedMet } = await import("../src/botsBots/needs.js");
const { namedIn } = await import("../src/oracle/people.js");
const { runOracle } = await import("../src/oracle/run.js");
const { MemoryOracleStore } = await import("../src/oracle/store.js");
const { MemoryBotStore } = await import("../src/bots/store.js");
const { builtinBot } = await import("../src/bots/builtin.js");
const { resetConfigForTests } = await import("../src/config.js");
const { BotChat } = await import("../src/botsBots/chat.js");
const { MemoryTable } = await import("../src/botsBots/rows.js");
const { talkResume, resumedLine } = await import("../src/botsBots/talkResume.js");
const { needAction } = await import("../src/experience/bots/screens/bots/parts.js");
const { SCREENS } = await import("../src/experience/bots/kit.js");
const { NO_BUSINESS, SETUP_UNFINISHED, mailDigest } = await import("../src/mail/digest.js");

const ON = { ORACLE_WORKER_URL: "http://oracle-worker:8000", ORACLE_WORKER_SECRET: "oracle-secret-0123456789abcdef0123456789" };
const on = () => { Object.assign(process.env, ON); resetConfigForTests(); };
afterEach(() => { for (const k of Object.keys(ON)) delete process.env[k]; resetConfigForTests(); onNeedMet(null); });

const U = "11111111-1111-4111-8111-111111111111";

describe("a need, as a link", () => {
  it("round-trips, and anything else is no need", () => {
    expect(needUrl({ kind: "birth" })).toBe("x0-need:birth");
    expect(needUrl({ kind: "app", ref: "gmail" })).toBe("x0-need:app:gmail");
    expect(needOf("x0-need:app:gmail")).toEqual({ kind: "app", ref: "gmail" });
    expect(needOf("x0-need:birth_person:p:ab12")).toEqual({ kind: "birth_person", ref: "p:ab12" });
    for (const bad of ["x0-need:", "x0-need:nuke", "https://x0-need:birth", "x0-need:app:<script>", 7, null]) expect(needOf(bad)).toBeNull();
    expect(needIn([{ url: "https://example.com" }, { url: "x0-need:mail_setup" }])).toEqual({ kind: "mail_setup" });
    expect(needFromKey(needKey({ kind: "app", ref: "notion" }))).toEqual({ kind: "app", ref: "notion" });
    // The same kind answers it, and the same one where both name one.
    expect(needMatches({ kind: "app", ref: "gmail" }, { kind: "app", ref: "gmail" })).toBe(true);
    expect(needMatches({ kind: "app", ref: "gmail" }, { kind: "app", ref: "notion" })).toBe(false);
    expect(needMatches({ kind: "birth_person" }, { kind: "birth_person", ref: "p:x" })).toBe(true);
    expect(needMatches({ kind: "birth" }, { kind: "github" })).toBe(false);
  });

  it("the button opens the screen that gives it", () => {
    expect(needAction({ kind: "github" })).toMatchObject({ screenId: SCREENS.codeStart, params: { step: "meet" } });
    expect(needAction({ kind: "birth" })).toMatchObject({ screenId: SCREENS.chat, params: { slug: "oracle", edit: "1" } });
    expect(needAction({ kind: "birth_person" }, "Add Rahul")).toMatchObject({ screenId: SCREENS.chat, params: { slug: "oracle", add: "1", name: "Rahul" } });
    expect(needAction({ kind: "birth_person", ref: "p:ab" }, "Add Riya's details")).toMatchObject({ screenId: SCREENS.chat, params: { slug: "oracle" } });
    expect(needAction({ kind: "mail_setup" })).toMatchObject({ screenId: SCREENS.bot, params: { slug: "mail", add: "1" } });
    expect(needAction({ kind: "app", ref: "gmail" })).toMatchObject({ screenId: SCREENS.appConnect, params: { id: "gmail" } });
  });

  it("a route that saves calls needMet, which never throws", () => {
    const got: unknown[] = [];
    onNeedMet((u, n) => { got.push([u, n]); throw new Error("whatever happens next"); });
    expect(() => needMet(U, { kind: "birth" })).not.toThrow();
    expect(got).toEqual([[U, { kind: "birth" }]]);
  });
});

describe("Chamen: who a question names", () => {
  const MOM = { id: "mom1", name: "Mom", gender: "female" as const, sky: null, at: 1 };
  const RIYA = { id: "riya", name: "Riya Kapoor", gender: null, sky: null, at: 1 };
  it("finds one they added, by name or first name, or Talk's @", () => {
    expect(namedIn("what does Riya's month look like?", [MOM, RIYA])).toEqual({ person: RIYA });
    expect(namedIn("how is mom doing", [MOM, RIYA])).toEqual({ person: MOM });
    expect(namedIn("her career?\n\n(This is for Riya Kapoor.)", [MOM, RIYA])).toEqual({ person: RIYA });
  });
  it("a name that is none of theirs is said back, and nothing else is a name", () => {
    expect(namedIn("what about Rahul's career?", [MOM])).toEqual({ name: "Rahul" });
    expect(namedIn("a reading for Kabir please", [])).toEqual({ name: "Kabir" });
    expect(namedIn("thoughts?\n\n(This is for Kabir.)", [])).toEqual({ name: "Kabir" });
    for (const s of ["will I be happy?", "what about Monday?", "my Saturn's return", "Ramesh is my friend", "for March?"]) expect(namedIn(s, [MOM])).toEqual({});
    // Never their own name.
    expect(namedIn("what about Aanya's year?", [], "Aanya Sharma")).toEqual({});
  });
});

describe("Chamen says what it needs, with the button", () => {
  const deps = (store = new MemoryOracleStore()) => ({
    store: new MemoryBotStore(), call: (async () => { throw new Error("no model"); }) as never, now: () => Date.UTC(2026, 10, 11),
    oracle: { worker: { answer: async () => { throw new Error("not asked"); } } as never, store, places: { place: async () => null } },
  });
  const req = (message: string) => ({ bot: builtinBot("oracle")!, userId: U, message, surface: "chat" as const, capPaise: 600 });
  it("no chart: Add your birth details", async () => {
    on();
    const a = await runOracle(deps(), req("Will I be happy?"));
    expect(a.opens).toEqual([{ label: "Add your birth details", url: "x0-need:birth" }]);
    expect(a.paise).toBe(0);
  });
  it("someone not added: said so, with Add <name>, and not read against whoever is picked", async () => {
    on();
    const store = new MemoryOracleStore();
    await store.setSky(U, { year: 1994, month: 7, day: 13, hour: 9, minute: 30, timeKnown: true, lat: 19.07, lng: 72.87, place: "Mumbai" }, 1);
    const a = await runOracle(deps(store), req("what does Rahul's year look like?"));
    expect(a.text).toContain("Rahul isn't one of your people in Chamen yet");
    expect(a.opens).toEqual([{ label: "Add Rahul", url: "x0-need:birth_person" }]);
  });
  it("someone added without a whole chart: Add <name>'s details", async () => {
    on();
    const store = new MemoryOracleStore();
    await store.setCircle(U, { others: [{ id: "half", name: "Riya", gender: null, sky: null, at: 1 }], active: "p:half" }, 1);
    const a = await runOracle(deps(store), req("how is her week?"));
    expect(a.opens).toEqual([{ label: "Add Riya's details", url: "x0-need:birth_person:p:half" }]);
  });
});

describe("mail says what it needs", () => {
  const worker = (businesses: unknown[]) => ({ call: async () => ({ businesses, waiting: [], today: { received: 0, answered: 0, drafted: 0, needsPerson: 0, filed: 0 } }) });
  it("no business, or one whose set-up is not finished, is told so (the run adds the button)", async () => {
    expect(await mailDigest(U, { worker: worker([]) as never })).toBe(NO_BUSINESS);
    const begun = await mailDigest(U, { worker: worker([{ id: "b1", name: "Shop", domain: "shop.in", email: "", signature: "", ready: false, allowance: { spentUsd: 0, capUsd: 1 }, addresses: [] }]) as never });
    expect(begun).toContain(SETUP_UNFINISHED);
  });
});

describe("Talk picks the ask up once it is given, whichever bot it was", () => {
  function rig() {
    const clock = { t: 1_800_000_000_000 };
    const chat = new BotChat({} as never, () => clock.t, new MemoryTable());
    const asked: Array<{ slug: string; said: string }> = [];
    const resume = talkResume({
      chat, plan: async () => "paid", now: () => clock.t, publish: () => undefined,
      askBot: async (_u, slug, said) => {
        asked.push({ slug, said });
        return { text: "This week favours quiet work.", bot: { slug, name: "Chamen" }, opens: [], paise: 12 };
      },
    });
    const keep = (url: string, said = "how does my week look?") => chat.keepDoor(U, "talk", {
      said, text: "I need your birth details first.", by: { slug: "oracle", name: "Chamen", color: "#7a4a8a" },
      did: { need: needKey(needOf(url)!) }, opens: [{ label: "Add it", url }],
    }).then(() => { clock.t += 60_000; });
    return { clock, chat, resume, asked, keep };
  }

  it("birth details saved: asked again of Chamen, its answer is Chamen's turn in Talk", async () => {
    const r = rig();
    await r.keep("x0-need:birth");
    expect(await r.resume.pending(U, { kind: "birth" })).toBe(true);
    expect(await r.resume.pending(U, { kind: "github" })).toBe(false);
    expect(await r.resume.met(U, { kind: "birth" })).toBe(true);
    expect(r.asked).toEqual([{ slug: "oracle", said: "how does my week look?" }]);
    const turns = await r.chat.recent(U, "talk", 10);
    const last = turns[turns.length - 1]!;
    expect(last.text).toBe(`${resumedLine("birth")}\n\nThis week favours quiet work.`);
    expect(last.by?.slug).toBe("oracle");
    // Once.
    expect(await r.resume.met(U, { kind: "birth" })).toBe(false);
  });

  it("another app connected picks nothing up; the one asked for does", async () => {
    const r = rig();
    await r.keep("x0-need:app:gmail", "what's in my Gmail today?");
    expect(await r.resume.met(U, { kind: "app", ref: "notion" })).toBe(false);
    expect(r.asked).toEqual([]);
    expect(await r.resume.met(U, { kind: "app", ref: "gmail" })).toBe(true);
    expect(r.asked).toEqual([{ slug: "oracle", said: "what's in my Gmail today?" }]);
  });

  it("still short of something: the new turn is marked again, so giving that picks it up too", async () => {
    const clock = { t: 1_800_000_000_000 };
    const chat = new BotChat({} as never, () => clock.t++, new MemoryTable());
    const resume = talkResume({
      chat, plan: async () => "paid", now: () => clock.t, publish: () => undefined,
      askBot: async (_u, slug) => ({ text: "Now I need the town too.", bot: { slug, name: "Chamen" }, opens: [{ label: "Add your birthplace", url: "x0-need:birth" }], paise: 0 }),
    });
    await chat.keepDoor(U, "talk", { said: "my month?", text: "Birth details first.", by: { slug: "oracle", name: "Chamen", color: "#7a4a8a" }, did: { need: "birth" }, opens: [{ label: "Add", url: "x0-need:birth" }] });
    clock.t += 60_000;
    expect(await resume.met(U, { kind: "birth" })).toBe(true);
    const turns = await chat.recent(U, "talk", 10);
    expect(turns[turns.length - 1]!.did).toEqual({ need: "birth" });
  });
});

describe("a Connect button only for an app the words mean", async () => {
  const { appMeant } = await import("../src/bots/run.js");
  it("never for a word that is also an app's name", () => {
    for (const [s, n, want] of [["suggest a yoga asana for back pain", "Asana", false], ["check my gmail", "Gmail", true], ["add it to Notion", "Notion", true],
      ["my asana board", "Asana", true], ["connect Linear", "Linear", true], ["a nonlinear story", "Linear", false], ["linear algebra help", "Linear", false],
      ["what's on my google calendar", "Google Calendar", true], ["anything in Slack today?", "Slack", true], ["slack off a bit", "Slack", false]] as const) {
      expect(appMeant(s, n), s).toBe(want);
    }
  });
});
