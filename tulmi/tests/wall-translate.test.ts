/**
 * TRANSLATING THE WALL (src/wall/translate.ts, screens/bots/wallTranslate.ts):
 *
 *   - with no language chosen it says so (the card asks); choosing one keeps it; after that it translates into it
 *   - the same words in the same language are translated once and given again; a post the reader may not see is not translated
 *   - the post's words go to the model fenced, and its answer is held to one line
 *   - the route takes a post's id or "c:" and a comment's, nothing else, and writes nothing on the Wall
 *   - the mark is under every post and comment: a tap (translate, or the card the first time), a hold (the card again); the card lists
 *     the common languages first and More languages; the translation shows in place with what language and Change
 */
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
vi.mock("../src/auth/supabase.js", async (orig) => ({
  ...(await orig<typeof import("../src/auth/supabase.js")>()),
  supabase: () => null,
  resolveUser: async (a: string | undefined) => (a?.startsWith("Bearer u-") ? { id: a.slice(7) } : null),
}));

const { MemoryTable } = await import("../src/botsBots/rows.js");
const { WallTranslator, TRANSLATE_LANGS, FIRST_LANGS, langOf } = await import("../src/wall/translate.js");
const { registerWallRoutes } = await import("../src/routes/bots/botsWall.js");
const { keyOf, tapAction, translateMark, languageCard, translatedText, translateState } = await import("../src/experience/bots/screens/bots/wallTranslate.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { text } = await import("../src/experience/bots/kit.js");

type Node = import("../../shared/types/sdui.js").Node;
const POST = "11111111-2222-4333-8444-555555555555";
const COMMENT = "c:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const WORDS: Record<string, string> = { [POST]: "My basil finally stopped sulking.", [COMMENT]: "A fine thought, that." };

function rig() {
  const asked: Array<{ user: string; messages: unknown }> = [];
  const call = (async (input: { messages: unknown; userId: string }) => {
    asked.push({ user: input.userId, messages: input.messages });
    return { json: { text: "मेरी तुलसी ने आख़िरकार\nरूठना बंद कर दिया।" }, text: "", paise: 1, model: "m", costUsd: 0 };
  }) as never;
  const prefs = new MemoryTable<import("../src/wall/translate.js").PrefRow>();
  const t = new WallTranslator({ textOf: async (_u, ref) => (ref === "hidden" ? null : WORDS[ref] ?? null), prefs, call, now: () => 5 });
  return { t, asked, prefs };
}

describe("the translator", () => {
  it("asks for a language first, keeps the one chosen, then translates into it", async () => {
    const { t, asked } = rig();
    await expect(t.translate("u1", POST)).rejects.toMatchObject({ code: "choose_language" });
    const r = await t.translate("u1", POST, "hi");
    expect(r).toEqual({ text: "मेरी तुलसी ने आख़िरकार रूठना बंद कर दिया।", lang: "hi", name: "Hindi" });
    expect(await t.preferred("u1")).toBe("hi");
    expect((await t.translate("u1", COMMENT)).lang).toBe("hi");
    expect(asked).toHaveLength(2);
    // the words are fenced data, the language said
    const user = JSON.stringify(asked[0]!.messages);
    expect(user).toContain("Into: Hindi");
    expect(user).toContain("<data>\\nMy basil finally stopped sulking.\\n</data>");
  });

  it("translates the same words into the same language once, for everyone", async () => {
    const { t, asked } = rig();
    await t.translate("u1", POST, "hi");
    await t.translate("u2", POST, "hi");
    expect(asked).toHaveLength(1);
    await t.translate("u2", POST, "ta");
    expect(asked).toHaveLength(2);
  });

  it("refuses a language it does not know, and words that are not there or not the reader's to see", async () => {
    const { t } = rig();
    await expect(t.translate("u1", POST, "xx")).rejects.toMatchObject({ code: "bad_request" });
    await expect(t.translate("u1", "hidden", "hi")).rejects.toMatchObject({ code: "not_found" });
  });

  it("lists English and the languages X0 Bot takes, the common ones first, and no mixes", () => {
    expect(TRANSLATE_LANGS[0]).toEqual({ code: "en", name: "English", native: "English" });
    expect(langOf("hi-Latn")).toBeNull();
    for (const c of FIRST_LANGS) expect(langOf(c), c).not.toBeNull();
    expect(new Set(TRANSLATE_LANGS.map((l) => l.code)).size).toBe(TRANSLATE_LANGS.length);
  });
});

describe("the route", () => {
  it("translates a post or a comment for the reader, keeps their choice, and takes nothing else", async () => {
    const { t } = rig();
    const wall = {
      read: async () => ({ posts: [], next: null, me: null }),
      textOf: async () => null,
    } as never;
    const app = Fastify();
    registerWallRoutes(app, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } } } as never, wall, { translator: t });
    await app.ready();
    const call = (url: string, method: "GET" | "POST", payload?: object, user = "u-1") => app.inject({ method, url, headers: { authorization: `Bearer ${user}` }, ...(payload ? { payload } : {}) });
    expect((await call("/v1/botsapp/wall", "GET")).json().translateTo).toBeNull();
    expect((await call("/v1/botsapp/wall/translate", "POST", { ref: POST })).statusCode).toBe(400);
    const r = await call("/v1/botsapp/wall/translate", "POST", { ref: POST, lang: "hi" });
    expect(r.statusCode).toBe(200);
    expect(r.json().lang).toBe("hi");
    expect((await call("/v1/botsapp/wall", "GET")).json().translateTo).toBe("hi");
    expect((await call("/v1/botsapp/wall/translate", "POST", { ref: COMMENT })).json().lang).toBe("hi");
    expect((await call("/v1/botsapp/wall/translate", "POST", { ref: "../../etc" })).statusCode).toBe(400);
    expect((await call("/v1/botsapp/wall/translate", "POST", { ref: POST }, "nobody")).statusCode).toBe(401);
    await app.close();
  });
});

describe("the mark, the card and the words", () => {
  const actionsOf = (n: Node): unknown => n.on;
  it("taps translate (or ask the first time) and holds ask again", () => {
    const mark = translateMark(POST, { onInk: true });
    const on = actionsOf(mark) as { onPress: unknown; onLongPress: unknown };
    const k = keyOf(POST);
    const press = JSON.stringify(on.onPress);
    // shown -> hide; made -> show; a language -> translate; none -> the card
    expect(press).toContain(`"truthy":"wto.${k}"`);
    expect(press).toContain(`"truthy":"wt.${k}.text"`);
    expect(press).toContain(`"truthy":"wtl"`);
    expect(press).toContain(`"assignTo":"wt.${k}"`);
    expect(JSON.stringify(on.onLongPress)).toContain(`"value":"${k}"`);
    expect(tapAction(COMMENT)).toBeDefined();
    expect(keyOf(COMMENT)).toMatch(/^[A-Za-z0-9_]+$/);
  });

  it("the card offers the common languages first and the rest under More languages; choosing translates and keeps it", () => {
    const card = languageCard(POST);
    const all = walk(card);
    const words = all.map((n) => n.props?.content).filter(Boolean);
    expect(words).toEqual(expect.arrayContaining(["Translate into", "More languages", "Close", "हिन्दी · Hindi", "English"]));
    expect(JSON.stringify(card)).toContain(`"lang":"hi"`);
    expect((card as { visibleIf?: unknown }).visibleIf).toEqual({ eq: ["wtp", keyOf(POST)] });
  });

  it("the words, or their translation in place with its language and Change; and all of it draws", () => {
    const [orig, tr] = translatedText(POST, text("original", { size: 13, lineHeight: 19 }), { onInk: true });
    expect((orig as { visibleIf?: unknown }).visibleIf).toEqual({ falsy: `wto.${keyOf(POST)}` });
    expect(JSON.stringify(tr)).toContain(`"bind":{"content":"wt.${keyOf(POST)}.text"}`);
    expect(JSON.stringify(tr)).toContain("Change");
    const page: Node = { type: "Stack", children: [translateMark(POST), ...translatedText(POST, text("x", { size: 13, lineHeight: 19 })), languageCard(POST)] };
    expect(lintTree(page)).toEqual([]);
    expect(translateState("ta")).toMatchObject({ wtl: "ta", wtp: "", wt: {}, wto: {} });
  });
});
