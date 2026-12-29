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
const { keyOf, tapAction, translateMark, translatePicker, translatedText, translateState, DOUBLE_MS } = await import("../src/experience/bots/screens/bots/wallTranslate.js");
const { lintTree, walk } = await import("./support/lint.js");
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
  it("when the tiny model gives nothing usable it asks once more on the cheap tier, so a tap is not wasted; a failure says why", async () => {
    const tiers: string[] = [];
    const call = (async (input: { tier: string }) => {
      tiers.push(input.tier);
      return input.tier === "tiny" ? { json: { text: " " }, text: "", paise: 1, model: "m", costUsd: 0 } : { json: { text: "Hola" }, text: "", paise: 1, model: "m", costUsd: 0 };
    }) as never;
    const prefs = new MemoryTable<import("../src/wall/translate.js").PrefRow>();
    const t = new WallTranslator({ textOf: async () => "Hello", prefs, call, now: () => 5 });
    expect((await t.translate("u1", POST, "es")).text).toBe("Hola");
    expect(tiers).toEqual(["tiny", "cheap"]);
    // The failure toast reads what the server said (the app keeps it at lastError), not "$event", which a call's failure never has.
    const tap = JSON.stringify(tapAction(POST));
    expect(tap).toContain("$state.lastError.message");
    expect(tap).not.toContain("$event");
  });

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
      feed: async () => ({ posts: [], next: null, more: false, me: null }),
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
    // the card's answer: under the post's key, for the page to take whole
    const map = (await call("/v1/botsapp/wall/translate", "POST", { ref: POST, lang: "ta", as: "map" })).json();
    expect(Object.keys(map)).toEqual([POST.replace(/-/g, "_")]);
    expect(map[POST.replace(/-/g, "_")].lang).toBe("ta");
    expect((await call("/v1/botsapp/wall/translate", "POST", { ref: "../../etc" })).statusCode).toBe(400);
    expect((await call("/v1/botsapp/wall/translate", "POST", { ref: POST }, "nobody")).statusCode).toBe(401);
    await app.close();
  });
});

describe("the Wall's place, over the route", () => {
  it("the phone's unless the window says so; a fresh order is asked for on its own, and answers at once", async () => {
    const { t } = rig();
    const asked: unknown[] = [];
    const wall = {
      feed: async (_u: string, o: unknown) => { asked.push(["feed", o]); return { posts: [], next: null, more: false, me: null }; },
      more: (_u: string, on: string) => { asked.push(["more", on]); return true; },
      afresh: (_u: string, on: string) => { asked.push(["fresh", on]); },
    } as never;
    const app = Fastify();
    registerWallRoutes(app, { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } } } as never, wall, { translator: t });
    await app.ready();
    const call = (url: string, method: "GET" | "POST", user = "u-1") => app.inject({ method, url, headers: { authorization: `Bearer ${user}` } });
    await call("/v1/botsapp/wall", "GET");
    await call("/v1/botsapp/wall?first=90&on=window", "GET");
    expect((await call("/v1/botsapp/wall/more", "POST")).json()).toEqual({ more: true });
    expect((await call("/v1/botsapp/wall/fresh", "POST")).json()).toEqual({ ok: true });
    await call("/v1/botsapp/wall/fresh?on=window", "POST");
    expect(asked).toEqual([["feed", { on: "phone" }], ["feed", { on: "window", first: 90 }], ["more", "phone"], ["fresh", "phone"], ["fresh", "window"]]);
    expect((await call("/v1/botsapp/wall/fresh", "POST", "nobody")).statusCode).toBe(401);
    await app.close();
  });
});

describe("the button, the card and the words", () => {
  it("is a white circle; a tap translates (or asks the first time), a hold asks again", () => {
    const mark = translateMark(POST, { onInk: true });
    expect(mark.style).toMatchObject({ width: 32, height: 32, borderRadius: 16, backgroundColor: "#ffffff" });
    const on = mark.on as { onPress: unknown; onLongPress: unknown };
    const k = keyOf(POST);
    const press = JSON.stringify(on.onPress);
    // made -> show or hide it; a language -> translate; none -> the card for this post
    expect(press).toContain(`"truthy":"wt.${k}.text"`);
    expect(press).toContain(`"truthy":"wtoff.${k}"`);
    expect(press).toContain(`"truthy":"wtl"`);
    expect(press).toContain(`"assignTo":"wt.${k}"`);
    expect(press).toContain(`"path":"wtref","value":"${POST}"`);
    expect(JSON.stringify(on.onLongPress)).toContain(`"path":"wtp","value":true`);
    expect(tapAction(COMMENT)).toBeDefined();
    expect(keyOf(COMMENT)).toMatch(/^[A-Za-z0-9_]+$/);
  });

  it("on a computer: one click is the tap, a double-click opens the card (no hold there), with nothing new in the window", async () => {
    vi.useFakeTimers();
    try {
      const k = keyOf(POST);
      const mark = translateMark(POST, { onInk: true, desk: true });
      expect((mark.on as Record<string, unknown>).onLongPress).toBeUndefined();
      expect((mark.props as { accessibilityLabel?: string }).accessibilityLabel).toContain("Double-click");
      // A runner for just the kinds it uses, as both apps run them: unlocked, so a second click runs while the first waits.
      const st: Record<string, unknown> = { ...translateState("ta") };
      const get = (path: string) => path.split(".").reduce<unknown>((o, p) => (o as Record<string, unknown> | undefined)?.[p], st);
      const set = (path: string, v: unknown) => { const ps = path.split("."); let o = st as Record<string, unknown>; for (const p of ps.slice(0, -1)) o = (o[p] ??= {}) as Record<string, unknown>; o[ps.at(-1)!] = v; };
      const calls: string[] = [];
      const run = async (a: any): Promise<void> => {
        if (!a) return;
        if (Array.isArray(a)) { for (const x of a) await run(x); return; }
        if (a.kind === "sequence") return run(a.actions);
        if (a.kind === "setState") return set(a.path, a.value);
        if (a.kind === "condition") return run(get(a.if.truthy) ? a.then : a.else);
        if (a.kind === "delay") return new Promise((r) => setTimeout(r, a.ms));
        if (a.kind === "callEndpoint") { calls.push(a.path); return; }
        throw new Error(`unexpected ${a.kind}`);
      };
      const click = () => run((mark.on as { onPress: unknown }).onPress);
      // One click: nothing until the wait is over, then the tap (a language is chosen: it translates).
      const one = click();
      expect(calls).toEqual([]);
      await vi.advanceTimersByTimeAsync(DOUBLE_MS + 10);
      await one;
      expect(calls).toEqual(["/v1/botsapp/wall/translate"]);
      expect(st.wtp).toBe(false);
      // Two clicks inside the wait: the card for this post, and no tap after it.
      calls.length = 0;
      const first = click();
      await vi.advanceTimersByTimeAsync(120);
      await click();
      expect(st.wtp).toBe(true);
      expect(st.wtref).toBe(POST);
      await vi.advanceTimersByTimeAsync(DOUBLE_MS);
      await first;
      expect(calls).toEqual([]);
      expect(get(`wtc.${k}`)).toBe(false);
      // The phone keeps its tap at once and its hold.
      expect((translateMark(POST).on as Record<string, unknown>).onLongPress).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the card is over the whole screen, the page dimmed behind it, every language in a list that scrolls, the one in use ticked", () => {
    const card = translatePicker();
    expect((card as { visibleIf?: unknown }).visibleIf).toEqual({ truthy: "wtp" });
    expect(card.style).toMatchObject({ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 });
    const all = walk(card);
    expect(all.some((n) => n.type === "Scroll")).toBe(true);
    const words = all.map((n) => n.props?.content).filter(Boolean);
    expect(words).toEqual(expect.arrayContaining(["Translate into", "हिन्दी", "Hindi", "English", "தமிழ்"]));
    expect(words.length).toBeGreaterThan(TRANSLATE_LANGS.length);
    // choosing: the card's post, the new language, the answer taken whole as the page's translations
    const json = JSON.stringify(card);
    expect(json).toContain(`"ref":"$state.wtref","lang":"hi","as":"map"`);
    expect(json).toContain(`"assignTo":"wt"`);
    expect(json).toContain(`{"eq":["wtl","hi"]}`);
  });

  it("the words, or their translation in place with its language and Change; and all of it draws", () => {
    const [orig, tr] = translatedText(POST, text("original", { size: 13, lineHeight: 19 }), { onInk: true });
    const k = keyOf(POST);
    expect((orig as { visibleIf?: unknown }).visibleIf).toEqual({ any: [{ falsy: `wt.${k}.text` }, { truthy: `wtoff.${k}` }] });
    expect(JSON.stringify(tr)).toContain(`"bind":{"content":"wt.${k}.text"}`);
    expect(JSON.stringify(tr)).toContain("Change");
    const page: Node = { type: "Stack", children: [translateMark(POST), ...translatedText(POST, text("x", { size: 13, lineHeight: 19 })), translatePicker()] };
    expect(lintTree(page)).toEqual([]);
    expect(translateState("ta")).toMatchObject({ wtl: "ta", wtp: false, wtref: "", wt: {}, wtoff: {}, wtc: {} });
  });
});
