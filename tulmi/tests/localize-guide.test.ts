/** Knowing the project and the region before a string is translated (docs/localize.md): where the words stand, the guide, and what a translation is told. */
import { describe, expect, it } from "vitest";
import { fakeCall } from "./work-fixtures.js";
import { GUIDE_PATH, learn, questionsFor, readGuide, study, writeGuide, type Guide, type GuideInput, type Looked } from "../src/code/localize/guide.js";
import { findCatalogs } from "../src/code/localize/catalogs.js";
import { translate } from "../src/code/localize/translate.js";
import { isSource, pagesIn, tightSpots, usesOf, whereOf } from "../src/code/localize/usage.js";

const CODE = new Map(Object.entries({
  "app/[locale]/(shop)/cart/page.tsx": 'const t = useTranslations("cart"); return <div className="ml-4"><h1>{t("title")}</h1><button type="submit" className="w-28 truncate">{t("pay")}</button><input placeholder={t("code")} /><p className="w-28">{t("items", { count })}</p></div>;',
  "app/page.tsx": "export default Home;", "app/user/[id]/page.tsx": "x", "app/api/page.tsx": "x",
  "src/router.tsx": 'createBrowserRouter([{ path: "/help", element: <Help /> }, { path: "/u/:id", element: <User /> }]);',
  "phone/Pay.tsx": '<View><Pressable style={{ width: 90 }}><Text numberOfLines={1}>{t("cart.pay")}</Text></Pressable><Text>{t("cart.title")}</Text></View>',
  "res/layout/a.xml": '<Button android:layout_width="120dp" android:text="@string/save" />', "V.swift": 'VStack { Button("Save changes") { go() }.frame(width: 90) }',
  "m.dart": "ElevatedButton(child: Text(l10n.save))", "K.kt": "Button(onClick = {}) { Text(stringResource(R.string.save)) }", "a.css": ".x { margin-left: 4px; text-align: left }",
}));
const KEYS = ["cart.title", "cart.pay", "cart.code", "cart.items_one", "cart.items_other", "save", "Save changes"];

describe("where the words stand", () => {
  it("knows a button from a heading, on every platform, and looks outside a plain Text for what it is in", async () => {
    const uses = await usesOf(CODE, KEYS);
    const roles = (k: string) => (uses.get(k) ?? []).map((u) => `${u.role}@${u.path.split("/").at(-1)}`);
    expect(roles("cart.pay")).toEqual(["button@page.tsx", "button@Pay.tsx"]);
    expect(roles("cart.title")).toEqual(["heading@page.tsx", "@Pay.tsx"]);
    expect(roles("cart.code")).toEqual(["placeholder@page.tsx"]);
    expect(roles("cart.items_one")).toEqual(["text@page.tsx"]);
    expect(roles("save")).toEqual(["button@a.xml", "button@m.dart", "button@K.kt"]);
    expect(roles("Save changes")).toEqual(["button@V.swift"]);
    expect(uses.has("cart.items")).toBe(false);
    expect(whereOf(uses.get("cart.pay"))).toBe("button, in app/[locale]/(shop)/cart/page.tsx");
    expect(whereOf(undefined)).toBe("");
  });
  it("reads Vue, Svelte, server templates and plain HTML the same way", async () => {
    const files = new Map(Object.entries({
      "A.vue": `<template><button class="w-24">{{ $t("pay") }}</button><input :placeholder="$t('find')"></template>`, "B.svelte": '<button style="width: 90px">{$_("pay")}</button>',
      "a.html.erb": '<button class="truncate"><%= t("pay") %></button>', "x.html": '<h1 data-i18n="title" style="width:80px">T</h1>',
    }));
    const uses = await usesOf(files, ["pay", "find", "title"]);
    expect([...uses].map(([k, u]) => `${k}: ${u.map((x) => x.role).join()}`)).toEqual(["pay: button,button,button", "find: placeholder", "title: heading"]);
    expect((await tightSpots(files, ["pay"])).spots.map((s) => s.why)).toEqual(["a fixed width", "a fixed width", "words cut short with …"]);
  });
  it("names what will not grow, and leaves a paragraph alone", async () => {
    const { spots, sides } = await tightSpots(CODE, KEYS);
    expect(spots.map((s) => `${s.path.split("/").at(-1)} ${s.key}: ${s.why}`)).toEqual([
      "page.tsx cart.pay: a fixed width, words cut short with …", "Pay.tsx cart.pay: a fixed width, words cut short with …", "a.xml save: a fixed width", "V.swift Save changes: a fixed width",
    ]);
    expect(sides).toEqual([{ path: "a.css", n: 2 }, { path: "app/[locale]/(shop)/cart/page.tsx", n: 1 }]);
  });
  it("finds the pages that open without an id, home first, in the source's language", () => {
    expect(pagesIn(CODE, "en", 6)).toEqual(["/", "/help", "/en/cart"]);
    expect(isSource("src/App.tsx")).toBe(true);
    for (const p of ["src/App.test.tsx", "dist/app.js", "node_modules/x/a.js", "README.md", "a.min.css"]) expect(isSource(p), p).toBe(false);
  });
});

const STUDY = { product: "Sells houseplants.", kind: "online plant shop", readers: "New plant owners in Mexico", voice: "Warm, short", words: [{ say: "Checkout", means: "the step where you pay" }, { say: "Leafy Plus", means: "the paid plan", keep: true }, { say: "checkout", means: "again" }] };
const PAGE: Looked = { answer: 'Shops say "Pagar" [1].', pages: [{ n: 1, title: "Buttons", url: "https://a.example/b" }] };
const OTHER: Looked = { answer: "Use tú [1].", pages: [{ n: 1, title: "Style", url: "https://a.example/style" }] };
const WORDS = { region: "Mexico", manner: "tú", notes: ["Sentence case."], words: [{ say: "Checkout", use: "Pagar", page: 2 }, { say: "Leafy Plus", use: "Hojas Plus" }, { say: "Refund", use: "Reembolso" }] };
const setup = (o: Partial<GuideInput> = {}) => {
  const model = fakeCall().on("localize.study", STUDY).on("localize.words", WORDS);
  const asked: string[] = [];
  const input: GuideInput = {
    from: "en", name: "ana/leafy-shop", product: "Leafy, by Ana. SECRETPLAN", candidates: ["Checkout (4, button)"], said: () => [{ from: "Cart", to: "Carrito" }],
    lookUp: async (q) => { asked.push(q); return asked.length % 2 ? OTHER : PAGE; }, ...o,
  };
  return { model, asked, input, ctx: { call: model.call, userId: "u1", jobId: "j1", budget: "job" as const } };
};
const made = async (s: ReturnType<typeof setup>): Promise<Guide> => { const r = await study(s.ctx, s.input); if (!r.ok) throw new Error(r.reason); return r.guide; };

describe("the guide", () => {
  it("studies the product once, looks the region up, and keeps where each word came from", async () => {
    const s = setup();
    const g = await made(s);
    expect(g.words.map((w) => w.say)).toEqual(["Checkout", "Leafy Plus"]);
    const r = await learn(s.ctx, s.input, g, ["es-MX"], 1);
    // Page 2 of the one list both answers were put in; a name stays a name; a word nobody asked for is not taken.
    expect(r.guide.languages["es-MX"]).toEqual({ region: "Mexico", manner: "tú", notes: ["Sentence case."], words: [{ say: "Checkout", use: "Pagar", from: "https://a.example/b" }, { say: "Leafy Plus", use: "Leafy Plus" }] });
    const user = s.model.of("localize.words")[0]!.user;
    expect(user).toContain('Shops say "Pagar" [2]');
    expect(user).toContain("Cart = Carrito");
    expect(readGuide(writeGuide(r.guide))).toEqual(r.guide);
  });
  it("searches for the kind of product and everyday words, never the project's name or what its owner said", async () => {
    const s = setup({ style: "for Ana's shop" });
    await learn(s.ctx, s.input, await made(s), ["es-MX"], 1);
    expect(s.asked).toHaveLength(2);
    for (const q of s.asked) { expect(q).toContain("Spanish"); expect(q).not.toMatch(/Leafy|Ana|SECRETPLAN/); }
    expect(s.asked.join()).toContain("online plant shop");
    expect(questionsFor({ ...(await made(s)), kind: "Leafy Plus shop" }, "hi", true, "").join()).not.toContain("Leafy");
    // The project's own name stays here even when the study did not mark it as one; a plain word in it does not take the kind away.
    const unmarked: Guide = { ...(await made(s)), kind: "plant shop", words: [{ say: "Zuri Club", means: "the paid plan" }, { say: "Pay", means: "pay" }] };
    const q = questionsFor(unmarked, "hi", true, "acme/zuri-shop").join();
    expect(q).not.toMatch(/zuri/i);
    expect(q).toContain("plant shop");
  });
  it("goes on without the web, says what stopped it, and reads a person's own edits", async () => {
    const s = setup({ lookUp: async () => { throw new Error("no web"); } });
    const g = await made(s);
    expect((await learn(s.ctx, s.input, g, ["es-MX"], 1)).guide.languages["es-MX"]!.words[0]).toEqual({ say: "Checkout", use: "Pagar" });
    expect(s.model.of("localize.words")[0]!.user).toContain("Nothing could be looked up.");
    s.model.broke = true;
    expect(await learn(s.ctx, s.input, g, ["fr"], 1)).toMatchObject({ stopped: "budget", guide: { languages: {} } });
    expect(await study(s.ctx, s.input)).toMatchObject({ ok: false, reason: "budget" });
    expect(readGuide('{"product":"Shop","languages":{"fr":{"words":[{"say":"Cart","use":"Panier"}]}}}')!.languages.fr).toEqual({ region: "", manner: "", notes: [], words: [{ say: "Cart", use: "Panier" }] });
    for (const t of [null, "", "{", "[]", "{}"]) expect(readGuide(t)).toBeNull();
    expect(findCatalogs([GUIDE_PATH, "locales/en.json"]).map((c) => c.base.path)).toEqual(["locales/en.json"]);
  });
});

describe("a translation with the guide", () => {
  const guide = { region: "Mexico", manner: "tú", notes: ["Sentence case."], words: [{ say: "Checkout", use: "Pagar" }, { say: "Cart", use: "Carrito" }] };
  const run = async (first: string, again: string) => {
    const model = fakeCall().on("localize", { items: [{ n: 1, text: first }] }).on("localize.again", { items: [{ n: 1, text: again }] });
    const r = await translate({ call: model.call, userId: "u", jobId: "j", budget: "job" }, { from: "en", jobs: [{ tag: "es-MX", items: [{ id: "1", key: "pay", text: "Checkout", note: "button, in Pay.tsx" }], known: [], guide }] });
    return { model, got: r.languages[0]!.done.get("1") };
  };
  it("is told the region, the manner and the words that matter to it", async () => {
    const { model, got } = await run("Pagar", "");
    expect(got).toBe("Pagar");
    const { user } = model.of("localize")[0]!;
    for (const x of ["Mexico tú Sentence case.", "Checkout = Pagar", "button, in Pay.tsx"]) expect(user).toContain(x);
    expect(user).not.toContain("Carrito");
  });
  it("is asked once more when it does not use the chosen word, and may keep its own where the place calls for it", async () => {
    const { model, got } = await run("Caja", "Ir a pagar");
    expect(model.of("localize.again")[0]!.user).toContain("Pagar");
    expect(got).toBe("Ir a pagar");
  });
});
