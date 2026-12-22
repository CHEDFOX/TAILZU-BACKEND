/**
 * SRIBBU (screens/bots/sribbu.ts): the mail bot, the meeting bot and Notes as ONE bot, slug "mail". One entry wherever bots
 * are listed, one page with Inbox, Meetings and Notes under its name, and an ask about a meeting goes to it. Talk is the
 * screen every bot answers in, not one of the bots, so no list of bots shows it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { resetConfigForTests } = await import("../src/config.js");
const { builtinBots, builtinBot } = await import("../src/bots/builtin.js");
const { scoreBots } = await import("../src/bots/door.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { walk } = await import("../src/experience/bots/lint.js");
const { sribbuParts } = await import("../src/experience/bots/screens/bots/sribbu.js");

const CTX = { attachments: [], recent: [], mode: "text" as const };
const ENV = { MAIL_WORKER_URL: "https://mail.test", MAIL_WORKER_SECRET: "s", RECALL_API_KEY: "r" } as const;
const on = (keys: ReadonlyArray<keyof typeof ENV>) => { for (const k of Object.keys(ENV)) delete process.env[k]; for (const k of keys) process.env[k] = ENV[k]; resetConfigForTests(); };
afterEach(() => on([]));

const BOT = { slug: "mail", name: "Sribbu", colour: "sand", builtin: true, publicCard: false, tone: "", principles: [], purpose: "x", skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] } };
const API = {
  "GET /v1/bots/mail": { bot: BOT }, "GET /v1/bots/mail/memory": { facts: [], summary: "", turns: 0 }, "GET /v1/bots/mail/connectors": { connectors: [] },
  "GET /v1/notes?limit=100": { notes: [{ id: "n1", title: "Weekly sync", summary: "Launch moved.", startedAt: "2026-11-20T10:00:00Z", durationSeconds: 1800, status: "ready", todos: 1, openTodos: 1, decisions: 0, people: [] }] },
};
const screen = (client: "phone" | "desktop", params: Record<string, string>, bots = [{ slug: "mail", name: "Sribbu", colour: "sand", purpose: "x", builtin: true }]) => buildBotsScreen({
  screenId: SCREENS.bot, client, params, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
  can: { has: () => true } as unknown as Set<string>, desk: { pages: client === "desktop", notes: true },
}, fakeDeps({ api: API, bots }));
const words = (n: unknown) => JSON.stringify(n);

describe("one bot", () => {
  it("is listed once, as Sribbu, where its mail or its meetings are set up; the meeting bot is never listed on its own", () => {
    on(["MAIL_WORKER_URL", "MAIL_WORKER_SECRET", "RECALL_API_KEY"]);
    const listed = builtinBots();
    expect(listed.filter((b) => b.slug === "mail").map((b) => b.name)).toEqual(["Sribbu"]);
    expect(listed.map((b) => b.slug)).not.toContain("meet");
    on(["RECALL_API_KEY"]);
    expect(builtinBots().map((b) => b.slug)).toContain("mail");
    on([]);
    expect(builtinBots().map((b) => b.slug)).not.toContain("mail");
  });

  it("the meeting bot still opens by its slug, with Sribbu's name, so an old link or notice still works", () => {
    on(["RECALL_API_KEY"]);
    expect(builtinBot("meet")?.name).toBe("Sribbu");
  });

  it("an ask about a meeting goes to Sribbu, and so does an ask by its name", () => {
    on(["MAIL_WORKER_URL", "MAIL_WORKER_SECRET", "RECALL_API_KEY"]);
    const defs = builtinBots();
    expect(scoreBots("summarise the notes from yesterday's meeting with Riya", defs, CTX)[0]?.bot.slug).toBe("mail");
    expect(scoreBots("Sribbu, what needs me today?", defs, CTX)[0]?.bot.slug).toBe("mail");
  });
});

describe("one page", () => {
  it("has Inbox, Meetings and Notes as parts where each is set up", () => {
    on(["MAIL_WORKER_URL", "MAIL_WORKER_SECRET", "RECALL_API_KEY"]);
    const ctx = { client: "phone", desk: { pages: false, notes: false } } as never;
    expect(sribbuParts(ctx)).toEqual(["inbox", "meetings", "notes"]);
    on(["RECALL_API_KEY"]);
    expect(sribbuParts(ctx)).toEqual(["meetings", "notes"]);
    expect(sribbuParts({ client: "desktop", desk: { pages: true, notes: false } } as never)).toEqual(["meetings"]);
  });

  it("is the mail page: Meetings and Notes are the halves of a pill at its foot that open from it, not tabs to switch between", async () => {
    on(["MAIL_WORKER_URL", "MAIL_WORKER_SECRET", "RECALL_API_KEY"]);
    const inbox = await screen("phone", { slug: "mail" });
    expect(words(inbox)).toContain("Sribbu");
    // No Inbox pill: this is the page. Notes opens the notes as a screen of their own (no `replace`), so Back comes back here.
    expect(words(inbox)).not.toContain("\"Inbox\"");
    expect(words(inbox)).toContain(words({ kind: "navigate", screenId: SCREENS.bot, params: { slug: "mail", part: "notes" } }));
    expect(words(inbox)).not.toContain(words({ kind: "navigate", screenId: SCREENS.bot, params: { slug: "mail", part: "notes" }, replace: true }));
    // Meetings opens two choices above the pill: a meeting of our own, or sending Sribbu to one (which works once mail is set up).
    expect(words(inbox)).toContain(words({ kind: "setState", path: "mtMenu", value: true }));
    expect((inbox as unknown as { state: Record<string, unknown> }).state.mtMenu).toBe(false);
    expect(words(inbox)).toContain("Send Sribbu to a meeting");
    // The notes, opened from it: Sribbu's name, a Back on the phone and in the window, and no tabs.
    for (const client of ["phone", "desktop"] as const) {
      const notes = await screen(client, { slug: "mail", part: "notes" });
      expect(words(notes)).toContain("Weekly sync");
      expect(words(notes)).toContain("Sribbu");
      expect(words(notes)).not.toContain("\"part\":\"inbox\"");
      expect(words(notes)).toContain("navigateBack");
    }
  });

  it("in a window with the note-taker, Meetings has a third choice: take notes on this computer, which needs no mail", async () => {
    on(["MAIL_WORKER_URL", "MAIL_WORKER_SECRET", "RECALL_API_KEY"]);
    const desk = await screen("desktop", { slug: "mail" });
    expect(words(desk)).toContain("Take notes on this computer");
    // It starts the window's own note-taker, and goes to Notes, where the note shows and Stop is.
    expect(words(desk)).toContain(words({ kind: "sequence", actions: [{ kind: "setState", path: "mtMenu", value: false }, { kind: "notes.toggle" }, { kind: "navigate", screenId: SCREENS.bot, params: { slug: "mail", part: "notes" } }] }));
    // The phone records nothing: two choices there.
    const phone = await screen("phone", { slug: "mail" });
    expect(words(phone)).not.toContain("Take notes on this computer");
    expect(words(phone)).not.toContain("notes.toggle");
  });

  it("while a meeting is being noted the third choice leads to Notes, and never toggles the note off from here", async () => {
    on(["MAIL_WORKER_URL", "MAIL_WORKER_SECRET", "RECALL_API_KEY"]);
    const s = await buildBotsScreen({
      screenId: SCREENS.bot, client: "desktop", params: { slug: "mail" }, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: true, notes: true },
    }, fakeDeps({ api: { ...API, "GET /v1/notes/stats": { week: { meetings: 1, seconds: 600, people: 1 }, openTodos: 0, recording: true, organising: 0 } }, bots: [{ slug: "mail", name: "Sribbu", colour: "sand", purpose: "x", builtin: true }] }));
    expect(words(s)).toContain("Taking notes now");
    expect(words(s)).not.toContain("Take notes on this computer");
    expect(words(s)).not.toContain("notes.toggle");
  });

  it("where mail is not set up and meetings are, there is no mail page to be the one page: the parts are chips, as they were", async () => {
    on(["RECALL_API_KEY"]);
    const meetings = await screen("phone", { slug: "mail" });
    expect(words(meetings)).toContain("\"part\":\"notes\"");
    expect(words(meetings)).not.toContain("mtMenu");
  });
});

describe("mail is set up only when asked", () => {
  it("with no business yet, the page opens with Meetings and Notes on its pill and no set-up card over them; meetings wait for the mail", async () => {
    on(["MAIL_WORKER_URL", "MAIL_WORKER_SECRET", "RECALL_API_KEY"]);
    const s = await buildBotsScreen({
      screenId: SCREENS.bot, client: "phone", params: { slug: "mail" }, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, fakeDeps({ api: { ...API, "GET /v1/mail/overview": { businesses: [], waiting: [], today: { sorted: 0, drafted: 0, sent: 0, waiting: 0 } } }, bots: [{ slug: "mail", name: "Sribbu", colour: "sand", purpose: "x", builtin: true }] }));
    const nodes = walk(s.root as never);
    // no card over the page: the set-up is a box on it, shut until Set it up is tapped
    expect(nodes.some((n) => n.type === "BotCard" && (n.props as { overlay?: boolean })?.overlay)).toBe(false);
    expect((s as unknown as { state: Record<string, unknown> }).state.mc_open).toBe(false);
    // Meetings' two choices are shown, and say what they wait for; Notes a tap away; and Set it up on the page
    expect(words(s)).toContain("Start a meeting");
    expect(words(s)).toContain("Send Sribbu to a meeting");
    expect(words(s)).toContain("Set up your business's email first");
    expect(words(s)).not.toContain("\"part\":\"meetings\"");
    expect(words(s)).toContain("\"part\":\"notes\"");
    expect(words(s)).toContain("Set it up");
  });
});

describe("the lists", () => {
  const bots = [
    { slug: "talk", name: "Xobe", colour: "slate", purpose: "x", builtin: true },
    { slug: "plan", name: "Nudj", colour: "ochre", purpose: "x", builtin: true },
    { slug: "mail", name: "Sribbu", colour: "sand", purpose: "x", builtin: true },
  ];
  it("the window's sidebar shows no Talk among the bots, and no Notes of its own once Sribbu is there", async () => {
    const s = await buildBotsScreen({
      screenId: SCREENS.start, client: "desktop", params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
      can: { has: () => true } as unknown as Set<string>, desk: { pages: true, notes: true },
    }, fakeDeps({ bots }));
    const labels = walk(s.root!).filter((n) => n.type === "Text").map((n) => String(n.props?.content ?? ""));
    expect(labels).toContain("Nudj");
    expect(labels).toContain("Sribbu");
    // Xobe (Talk) is the first tab, once; never again among the bots.
    expect(labels.filter((l) => l === "Xobe")).toHaveLength(1);
    expect(labels).not.toContain("Notes");
  });
});
