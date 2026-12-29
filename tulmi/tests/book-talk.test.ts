/**
 * THE BOOK IN TALK (docs/book.md section 4): a plain money statement or question is one small call. The router names the first step
 * (bots/act.ts book_keep, book_find), Talk's own bot does it, and the book's own sentence is the answer, kept on the thread as Talk's. With
 * no model to ask, the word rules (book/quick.ts) read the same plain sentences and nothing more. Anything else goes to the bot.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
});
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id, email: "aanya@example.in" } : null; } };
});

const { talkRig, ALICE } = await import("./talk-rig.js");
const { bookService, memoryBookStore } = await import("../src/book/index.js");

const LENT = { tool: "book_keep", kind: "money", person: "Rahul", way: "lent", amount: 500 };
const ASKED = { tool: "book_find", kind: "money", person: "Rahul" };

/** Talk with a book behind it. `act` is the first step the router names, `null` none; without a model it cannot be asked. */
async function served(o: { book?: boolean; model?: boolean } = {}) {
  let act: Record<string, unknown> | null = null;
  const book = bookService(memoryBookStore());
  const t = await talkRig((s) => {
    if (s.purpose === "bot.pick") return o.model === false ? new Error("no model") : { json: { bot: "talk", confidence: 0.9, ...(act ? { act } : {}) } };
    return s.purpose === "bot.run" ? "In its own words." : new Error("not asked here");
  }, { at: Date.UTC(2026, 10, 2, 9, 0, 0), ...(o.book === false ? {} : { ports: { book } }) });
  return {
    t, book, turns: t.turns, runs: () => t.r.model.of("bot.run").length, offered: () => t.r.model.of("bot.pick").at(-1)!.user,
    say: async (message: string, first: Record<string, unknown> | null = null) => { act = first; const r = await t.say(message); expect(r.status).toBe(200); return r.bot; },
  };
}

describe("the book in Talk", () => {
  describe.each([["the router reads it", true], ["no model can be asked, so the word rules do", false]])("%s", (_name, model) => {
    it("keeps \"Rahul owes me 500\" with no bot asked, on the thread as Talk's", async () => {
      const t = await served({ model });
      const bot = await t.say("Rahul owes me 500", LENT);
      expect(bot).toMatchObject({ text: "Kept: Rahul owes you ₹500. In all, Rahul owes you ₹500.", by: { slug: "talk", name: "Talk" } });
      expect((await t.turns()).map((x) => x.role)).toEqual(["me", "bot"]);
      expect(await t.book.balances(ALICE)).toMatchObject([{ person: "Rahul", currency: "INR", owed: 50000 }]);
      expect(await t.book.entries(ALICE, {})).toMatchObject([{ by: "talk", way: "lent" }]);
      expect(t.runs()).toBe(0);
    });

    it("then answers \"how much does Rahul owe me\" with the total", async () => {
      const t = await served({ model });
      await t.say("Rahul owes me 500", LENT);
      expect((await t.say("how much does Rahul owe me", ASKED)).text).toMatch(/^Rahul owes you ₹500 — ₹500 \(/);
      expect((await t.say("who do I owe", { tool: "book_find", kind: "money", side: "i_owe" })).text).toBe("You do not owe anyone anything in your book.");
      expect((await t.turns()).length).toBe(6);
      expect(t.runs()).toBe(0);
    });

    it("a compound message goes to the bot, and the book keeps nothing by itself", async () => {
      const t = await served({ model });
      expect((await t.say("Rahul owes me 500 and Amit has my Kindle and remind me to call the bank")).text).toBe("In its own words.");
      expect(t.runs()).toBe(1);
      expect(await t.book.entries(ALICE, {})).toEqual([]);
    });

    it("an ordinary message goes to the bot", async () => {
      const t = await served({ model });
      await t.say("what's on tomorrow?");
      expect(t.runs()).toBe(1);
      expect(await t.book.entries(ALICE, {})).toEqual([]);
    });

    it("with no book (BOOK off) the same words go to the bot, and a step named for one is not followed", async () => {
      const t = await served({ book: false, model });
      expect((await t.say("Rahul owes me 500", LENT)).text).toBe("In its own words.");
      expect(t.offered()).not.toContain("book_keep");
      expect(t.runs()).toBe(1);
    });
  });

  it("the router is offered the book only where there is one", async () => {
    const t = await served();
    await t.say("hello there, how is it going");
    for (const tool of ["- book_keep ", "- book_find "]) expect(t.offered()).toContain(tool);
  });

  it("what the book cannot keep is told to the bot, which answers", async () => {
    const t = await served();
    const bot = await t.say("Rahul owes me", { tool: "book_keep", kind: "money", person: "Rahul", way: "lent" });
    expect(bot.text).toBe("In its own words.");
    expect(t.t.r.model.of("bot.run")[0]!.messages.some((m) => m.role === "tool")).toBe(true);
    expect(await t.book.entries(ALICE, {})).toEqual([]);
  });
});
