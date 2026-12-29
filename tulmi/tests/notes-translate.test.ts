/**
 * A NOTE IN ANOTHER LANGUAGE (src/notes/translate.ts, routes/notes.ts, screens/notes.ts), against a fake OpenRouter behind the real gateway:
 * the notes and the transcript translated with the originals kept beside them; one already made shown without a call; back to "as said" in a
 * press; originals that changed since make the translation void; a line left out keeps its own words; a failure says so and changes nothing;
 * and the page draws, copies and shares the language it is shown in.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";
  process.env.MEDIA_DIR = "/tmp/tailzu-test-media"; process.env.GROQ_API_KEY = "k";
});

const { inShown, resetTranslateForTests, setTranslateGateway, translateWork, translatedInto } = await import("../src/notes/translate.js");
const { slackMessage } = await import("../src/notes/slack.js");
const { getNote, resetNotesForTests, updateNote } = await import("../src/notes/store.js");
const { buildApp } = await import("../src/server.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
const { lintTree, walk } = await import("./support/lint.js");
type Node = import("../../shared/types/sdui.js").Node;

/** A translator that puts the language's mark before each line. `skip` leaves lines out; `down` fails every call. */
const router = { calls: [] as string[], skip: new Set<string>(), down: false };
const client = { chat: { completions: { create: async (body: any) => {
  const user = String(body.messages[1].content);
  router.calls.push(user);
  if (router.down) throw new Error("the model is down");
  const into = /^Into (\w+)/.exec(user)![1]!;
  const lines = JSON.parse(/<lines>\n([\s\S]*)\n<\/lines>/.exec(user)![1]!) as Array<{ n: number; text: string }>;
  const out = lines.filter((l) => !router.skip.has(l.text)).map((l) => ({ n: l.n, text: `[${into}] ${l.text}` }));
  return { choices: [{ message: { content: JSON.stringify({ lines: out }) }, finish_reason: "stop" }], usage: { prompt_tokens: 90, completion_tokens: 90, cost: 0.0001 } };
} } } };

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); });
beforeEach(() => {
  resetNotesForTests(); resetTranslateForTests();
  router.calls = []; router.skip = new Set(); router.down = false;
  setTranslateGateway({ client, breakers: null, ledger: null, log: { info: () => {}, warn: () => {} }, sleep: async () => {} } as Parameters<typeof setTranslateGateway>[0]);
});

const post = (url: string, payload: Record<string, unknown> = {}) => app.inject({ method: "POST", url, payload });
const read = async (id: string) => (await app.inject({ method: "GET", url: `/v1/notes/${id}` })).json() as { note: import("../../shared/types/api.js").Note; translating?: string; couldNotTranslate?: string };

async function made(lines = ["Weekend pe slot full hote hain", "Kal tak deck bhej dunga"]): Promise<{ id: string; user: { id: string } }> {
  const id = (await post("/v1/notes")).json().note.id as string;
  // Whoever the test server says the caller is.
  const mine = { id: "dev-user" };
  expect(await getNote(mine, id)).not.toBeNull();
  await updateNote(mine, id, (n) => ({
    ...n, status: "ready", organised: true, title: "Salon app", summary: "Slots ki baat hui.", highlights: [{ speaker: "Speaker 1", text: "Weekend full rehta hai." }],
    people: [{ label: "Speaker 1", name: "Kavya" }], decisions: ["Deposit ₹200"], todos: [{ id: "t1", text: "Deck bhejna", who: "Speaker 1", when: "kal tak", done: false }],
    transcript: lines.map((text, i) => ({ at: i * 4, speaker: "Speaker 1", text })), found: { hash: "h", at: "2026-12-01T00:00:00Z", ok: true },
  }));
  return { id, user: mine };
}

describe("translating a note", () => {
  it("answers at once, then the notes and every line are there, the originals beside them", async () => {
    const { id } = await made();
    const res = await post(`/v1/notes/${id}/translate`, { to: "en" });
    expect(res.statusCode).toBe(202);
    await translateWork(id);
    const { note } = await read(id);
    expect(note).toMatchObject({ shown: "en", title: "Salon app", summary: "Slots ki baat hui." });
    expect(note.transcript[0]).toMatchObject({ text: "Weekend pe slot full hote hain", tr: { en: "[English] Weekend pe slot full hote hain" } });
    expect(inShown(note)).toMatchObject({
      title: "[English] Salon app", summary: "[English] Slots ki baat hui.", decisions: ["[English] Deposit ₹200"],
      highlights: [{ speaker: "Speaker 1", text: "[English] Weekend full rehta hai." }],
      todos: [{ id: "t1", text: "[English] Deck bhejna", who: "Speaker 1", when: "[English] kal tak", done: false }],
    });
    // What goes to Slack is in the language it is shown in too.
    expect(JSON.stringify(slackMessage(note))).toContain("[English] Slots ki baat hui.");
    expect(inShown(note).transcript.map((s) => s.text)).toEqual(["[English] Weekend pe slot full hote hain", "[English] Kal tak deck bhej dunga"]);
  });

  it("back to as it was said, and to the translation again, without a call", async () => {
    const { id } = await made();
    await post(`/v1/notes/${id}/translate`, { to: "en" });
    await translateWork(id);
    const calls = router.calls.length;
    expect((await post(`/v1/notes/${id}/translate`, { to: "" })).json()).toEqual({ state: "shown" });
    expect((await read(id)).note.shown).toBeUndefined();
    expect(inShown((await read(id)).note).title).toBe("Salon app");
    expect((await post(`/v1/notes/${id}/translate`, { to: "en" })).json()).toEqual({ state: "shown" });
    expect((await read(id)).note.shown).toBe("en");
    expect(router.calls).toHaveLength(calls);
  });

  it("is void once the notes were written again, and the note is shown as it was said", async () => {
    const { id, user } = await made();
    await post(`/v1/notes/${id}/translate`, { to: "en" });
    await translateWork(id);
    await updateNote(user, id, (n) => ({ ...n, summary: "Naya summary." }));
    const { note } = await read(id);
    expect(translatedInto(note)).toEqual([]);
    expect(inShown(note).summary).toBe("Naya summary.");
  });

  it("asks once more for a line left out, then keeps its own words; a long meeting goes in parts", async () => {
    const { id } = await made(Array.from({ length: 90 }, (_, i) => `line ${i}`));
    router.skip.add("line 7");
    await post(`/v1/notes/${id}/translate`, { to: "hi" });
    await translateWork(id);
    const shown = inShown((await read(id)).note);
    expect(shown.transcript[7]!.text).toBe("line 7");
    expect(shown.transcript[89]!.text).toBe("[Hindi] line 89");
    // The notes, three parts of transcript, and the one line again.
    expect(router.calls).toHaveLength(5);
  });

  it("says when it could not, and leaves the note as it was", async () => {
    const { id } = await made();
    router.down = true;
    await post(`/v1/notes/${id}/translate`, { to: "en" });
    await translateWork(id);
    const r = await read(id);
    expect(r.couldNotTranslate).toBe("en");
    expect(r.note.shown).toBeUndefined();
    expect(r.note.translations).toBeUndefined();
  });

  it("refuses a language it doesn't have, a note that isn't there and one with nothing in it", async () => {
    const { id } = await made();
    expect((await post(`/v1/notes/${id}/translate`, { to: "klingon" })).statusCode).toBe(400);
    expect((await post(`/v1/notes/${id}/translate`, {})).statusCode).toBe(400);
    expect((await post(`/v1/notes/00000000-0000-4000-8000-000000000000/translate`, { to: "en" })).statusCode).toBe(404);
    const empty = (await post("/v1/notes")).json().note.id as string;
    expect((await post(`/v1/notes/${empty}/translate`, { to: "en" })).statusCode).toBe(409);
  });
});

describe("its page", () => {
  const texts = (n: Node): string[] => walk(n).filter((x) => x.type === "Text").map((x) => String(x.props?.content));
  const draw = async (client: "phone" | "desktop", answer: unknown, id: string) => buildBotsScreen({
    screenId: "bots.note", client, params: { id }, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: new Set(["BotsKit"]),
    desk: { pages: client === "desktop", notes: client === "desktop" },
  }, fakeDeps({ api: { [`GET /v1/notes/${id}`]: answer } }));

  it("offers Translate, then As said beside the languages it is in, and copies what is shown", async () => {
    const { id } = await made();
    for (const client of ["phone", "desktop"] as const) {
      const before = await draw(client, await read(id), id);
      expect(lintTree(before.root!)).toEqual([]);
      expect(texts(before.root!)).toEqual(expect.arrayContaining(["Translate", "English", "हिन्दी", "Hinglish"]));
      expect(texts(before.root!)).not.toContain("As said");
    }
    await post(`/v1/notes/${id}/translate`, { to: "en" });
    await translateWork(id);
    for (const client of ["phone", "desktop"] as const) {
      const s = await draw(client, await read(id), id);
      expect(lintTree(s.root!)).toEqual([]);
      expect(texts(s.root!)).toEqual(expect.arrayContaining(["As said", "Another language", "[English] Slots ki baat hui.", "[English] Kal tak deck bhej dunga"]));
      expect((s as unknown as { state: Record<string, unknown> }).state).toMatchObject({ nt_lang: "en", nt_open: false });
      expect(JSON.stringify(s.root)).toContain("[English] Salon app\\n");
    }
  });

  it("says it is translating, or that it couldn't", async () => {
    const { id } = await made();
    const r = await read(id);
    expect(texts((await draw("phone", { ...r, translating: "en" }, id)).root!)).toContain("Translating into English…");
    expect(texts((await draw("phone", { ...r, couldNotTranslate: "hi" }, id)).root!)).toContain("Couldn't translate it into हिन्दी. Try again.");
  });
});
