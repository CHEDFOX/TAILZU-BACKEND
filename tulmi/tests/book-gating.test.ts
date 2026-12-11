/**
 * WHO MAY HAVE THE BOOK'S TOOLS (bots/run.ts, bots/tools.ts, docs/book.md): it is private.
 *
 *   a built-in Talk on the person's chat or command gets book_keep, book_find and book_change; on "api" or "test" it does not
 *   Nudj gets them on chat; a bot the person made never does; Kutt only when it answers as Talk (everyApp)
 *   nothing without the port (BOOK off)
 *   a bot keeping and finding through the tools: money comes back added up by code
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { ALICE, brain, toolCall } = await import("./bots-rig.js");
const { runBot } = await import("../src/bots/run.js");
const { builtinBot } = await import("../src/bots/builtin.js");
const { MemoryBotStore } = await import("../src/bots/store.js");
const { bookService, memoryBookStore } = await import("../src/book/index.js");

type Surface = "chat" | "test" | "api" | "command";
const TOOLS = ["book_keep", "book_find", "book_change"];

const talk = builtinBot("talk")!;
const plan = builtinBot("plan")!;
// Kutt, as the bot the cinema switch lists; built from Talk's own definition so this holds with CINEMA off.
const kutt = builtinBot("cinema") ?? { ...talk, id: "cinema", slug: "cinema", name: "Kutt" };
const made = { ...talk, id: "9d3b8f0e-0000-4000-8000-000000000001", slug: "my-bot", name: "Mine", ownerId: ALICE };

async function toolsOf(bot: typeof talk, surface: Surface, o: { everyApp?: boolean; book?: boolean } = {}) {
  const book = o.book === false ? null : bookService(memoryBookStore());
  const model = brain(() => "ok");
  await runBot({ store: new MemoryBotStore(), ports: { book }, call: model.call }, {
    bot, userId: ALICE, message: "hello", surface, capPaise: bot.budgets.perRequestPaise, ...(o.everyApp ? { everyApp: true } : {}),
  });
  return (model.of("bot.run")[0]?.tools ?? []).map((t) => t.name);
}

describe("who gets the book's tools", () => {
  it("Talk on the person's own chat and command", async () => {
    for (const s of ["chat", "command"] as const) expect(await toolsOf(talk, s)).toEqual(expect.arrayContaining(TOOLS));
  });

  it("not Talk for an API caller or a test", async () => {
    for (const s of ["api", "test"] as const) {
      const names = await toolsOf(talk, s);
      for (const t of TOOLS) expect(names).not.toContain(t);
    }
  });

  it("Nudj on chat", async () => {
    expect(await toolsOf(plan, "chat")).toEqual(expect.arrayContaining(TOOLS));
  });

  it("never a bot the person made, even answering as Talk", async () => {
    for (const every of [false, true]) {
      const names = await toolsOf(made, "chat", { everyApp: every });
      for (const t of TOOLS) expect(names).not.toContain(t);
    }
  });

  it("Kutt only when it answers as Talk", async () => {
    for (const t of TOOLS) expect(await toolsOf(kutt, "chat")).not.toContain(t);
    expect(await toolsOf(kutt, "chat", { everyApp: true })).toEqual(expect.arrayContaining(TOOLS));
    for (const t of TOOLS) expect(await toolsOf(kutt, "api", { everyApp: true })).not.toContain(t);
  });

  it("nobody while the book is off (no port)", async () => {
    const names = await toolsOf(talk, "chat", { book: false });
    for (const t of TOOLS) expect(names).not.toContain(t);
  });
});

describe("a bot keeping and finding", () => {
  it("keeps what the person said and reads money back added up by code", async () => {
    const book = bookService(memoryBookStore());
    const model = brain((_s, n) => (n === 0
      ? { toolCalls: [toolCall("book_keep", { kind: "money", person: "Rahul", way: "lent", amount: 500 }, "c1")] }
      : n === 1 ? { toolCalls: [toolCall("book_find", { kind: "money", person: "Rahul" }, "c2")] }
      : "Rahul owes you ₹500."));
    const a = await runBot({ store: new MemoryBotStore(), ports: { book }, call: model.call }, {
      bot: talk, userId: ALICE, message: "Rahul owes me 500, what is his total?", surface: "chat", capPaise: talk.budgets.perRequestPaise,
    });
    expect(a.text).toContain("₹500");
    const kept = await book.entries(ALICE, { kind: "money" });
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ person: "Rahul", amount: 50000, by: "talk" });
    expect(await book.entries("someone-else", {})).toEqual([]);
  });
});
