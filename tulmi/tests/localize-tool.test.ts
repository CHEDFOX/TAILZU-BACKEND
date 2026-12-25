/** The localize tool: what is asked of a model, what is written, and what never is (docs/localize.md). */
import { describe, expect, it } from "vitest";
import { fakeCall } from "./work-fixtures.js";
import { isLocalizing, localizeBrief } from "../src/code/localize/brief.js";
import { localize, type LocalizeHost } from "../src/code/localize/tool.js";
import { BATCH_ITEMS } from "../src/code/localize/translate.js";
import { Refused } from "../src/code/agent/changeset.js";
import type { StoredText } from "../src/code/project/types.js";

type Row = { n: number; key: string; text?: string; forms?: Record<string, string>; wrong?: string; before?: unknown; about?: string };
const rowsOf = (user: string): Row[] => user.split("\n").filter((l) => l.startsWith('{"n":')).map((l) => JSON.parse(l) as Row);
const into = (user: string): string => /Into: .* \(([\w-]+)\)/.exec(user)![1]!;
/** Every word in the language's own letters, everything else as it was. */
const LETTERS: Record<string, string> = { hi: "क", ru: "ж", ar: "م", es: "ñ", fr: "é", ja: "あ" };
const say = (text: string, tag: string) => text.replace(/(\{\{[^}]*\}\}|<[^>]*>|%\S+)|\p{L}+/gu, (w, keep?: string) => keep ?? LETTERS[tag]!.repeat(Math.min(3, w.length)));
const FORMS: Record<string, string[]> = { ru: ["one", "few", "many", "other"], ja: ["other"], ar: ["zero", "one", "two", "few", "many", "other"] };
const good = (user: string) => ({
  items: rowsOf(user).map((r) => (r.forms ? { n: r.n, forms: Object.fromEntries((FORMS[into(user)] ?? ["one", "other"]).map((f) => [f, say(r.forms!.other!, into(user))])) } : { n: r.n, text: say(r.text!, into(user)) })),
});

function rig(files: Record<string, string>, o: { texts?: StoredText[]; deps?: string[]; staged?: Record<string, string>; now?: () => number; refuse?: string } = {}) {
  const staged = new Map(Object.entries(o.staged ?? {}));
  const model = fakeCall().on("localize", (_i, s) => good(s.user)).on("localize.again", (_i, s) => good(s.user));
  const read = async (p: string) => staged.get(p) ?? files[p] ?? null;
  const host: LocalizeHost = {
    paths: async () => [...new Set([...Object.keys(files), ...staged.keys()])], read, branch: async (p) => files[p] ?? null,
    stage: async (p, t) => { if (p === o.refuse) throw new Refused(`${p} is not yours.`); staged.set(p, t); },
    staged: () => new Map([...staged].map(([p, t]) => [p, Buffer.byteLength(t)])),
    texts: async () => o.texts ?? [], deps: async () => o.deps ?? [], about: async () => "A shop for plants.",
    model: { call: model.call, userId: "u1", jobId: "j1", budget: "job" }, now: o.now ?? (() => 0),
  };
  return { host, staged, model, json: (p: string) => JSON.parse(staged.get(p)!) as Record<string, unknown> };
}
const EN = JSON.stringify({ title: "Settings", home: { hello: "Hello, {{name}}", again: "Welcome back to the shop" }, items_one: "{{count}} item", items_other: "{{count}} items", size: "12px" }, null, 2);

describe("translate", () => {
  it("puts every language in with one call, and never asks for what has no words", async () => {
    const r = rig({ "locales/en.json": EN });
    const out = await localize(r.host, { action: "translate", languages: ["Hindi", "ru"], style: "informal" });
    expect(out.ok).toBe(true);
    expect(out.content).toContain("Translated 8 strings into 2 languages");
    expect(r.json("locales/ru.json")).toMatchObject({ title: "жжж", home: { hello: "жжж, {{name}}" }, items_few: "{{count}} жжж", items_many: "{{count}} жжж", size: "12px" });
    expect(r.json("locales/hi.json")).toMatchObject({ items_one: "{{count}} ककक", items_other: "{{count}} ककक" });
    expect(r.model.calls.map((c) => c.tier).sort()).toEqual(["cheap", "indic"]);
    const asked = r.model.calls.find((c) => c.tier === "cheap")!;
    expect(asked.user).toContain("few (2, 3, 4, 22, 23)");
    expect(asked.user).toContain("informal");
    expect(asked.user).toContain("A shop for plants.");
    expect(asked.user).not.toContain("12px");
    expect(asked).toMatchObject({ jobId: "j1", budget: "job" });
    expect(out.content).toContain("new here");
  });
  it("asks only for what is missing, and nothing the second time", async () => {
    const r = rig({ "locales/en.json": EN, "locales/es.json": JSON.stringify({ title: "Ajustes", home: { hello: "", again: "Welcome back to the shop" }, items_one: "{{count}} cosa" }) });
    await localize(r.host, { action: "translate" });
    expect(rowsOf(r.model.calls[0]!.user).map((x) => x.key)).toEqual(["home.hello", "home.again", "items"]);
    expect(r.json("locales/es.json")).toMatchObject({ title: "Ajustes", items_other: "{{count}} ñññ" });
    const n = r.model.calls.length;
    const again = await localize(r.host, { action: "translate" });
    expect(r.model.calls).toHaveLength(n);
    expect(again.content).toContain("Nothing was missing");
    expect(again.ok).toBe(true);
  });
  it("is finished with a language that has one form", async () => {
    const r = rig({ "locales/en.json": EN });
    await localize(r.host, { action: "translate", languages: ["ja"] });
    expect(Object.keys(r.json("locales/ja.json"))).toEqual(["title", "home", "items_other", "size"]);
    expect((await localize(r.host, { action: "translate", languages: ["ja"] })).content).toContain("Nothing was missing");
  });
  it("asks for the same words once, and takes what the project already says", async () => {
    const en = { a: { save: "Save" }, b: { save: "Save" }, c: "Your order is on its way", d: "Your order is on its way", e: "Thanks for shopping with us" };
    const r = rig({ "l10n/en.json": JSON.stringify(en), "l10n/es.json": JSON.stringify({ e: "Gracias por tu compra" }), "i18n/en.json": JSON.stringify({ x: "Thanks for shopping with us" }), "i18n/es.json": "{}" });
    await localize(r.host, { action: "translate" });
    expect(r.model.calls.flatMap((c) => rowsOf(c.user)).map((x) => x.text)).toEqual(["Save", "Your order is on its way"]);
    expect(r.json("i18n/es.json")).toEqual({ x: "Gracias por tu compra" });
    expect(r.json("l10n/es.json")).toMatchObject({ a: { save: "ñññ" }, b: { save: "ñññ" }, d: expect.any(String) as string });
  });
  it("does again a string whose source this job changed, and no other", async () => {
    const files = { "locales/en.json": EN, "locales/es.json": JSON.stringify({ title: "Ajustes", home: { hello: "Hola, {{name}}", again: "Hola de nuevo" }, items_one: "{{count}} cosa", items_other: "{{count}} cosas" }) };
    const r = rig(files, { staged: { "locales/en.json": EN.replace("Settings", "Preferences") } });
    await localize(r.host, { action: "translate" });
    expect(r.model.calls.flatMap((c) => rowsOf(c.user)).map((x) => x.key)).toEqual(["title"]);
    await localize(r.host, { action: "translate" });
    expect(r.model.calls).toHaveLength(1);
  });
  it("asks again, on a stronger model and told why, for what lost a placeholder; and leaves out what is still wrong", async () => {
    const r = rig({ "locales/en.json": EN });
    r.model.on("localize", (_i, s) => ({ items: good(s.user).items.map((x) => (x.text?.includes("{{name}}") ? { ...x, text: "ñ" } : x)).slice(0, -1) }));
    r.model.on("localize.again", (_i, s) => ({ items: good(s.user).items.map((x) => (x.text ? { ...x, text: "ñ {{nombre}}" } : x)) }));
    const out = await localize(r.host, { action: "translate", languages: ["es"] });
    const again = r.model.of("localize.again");
    expect(again).toHaveLength(1);
    expect(again[0]!.tier).toBe("strong");
    expect(rowsOf(again[0]!.user).map((x) => [x.key, x.wrong])).toEqual([["home.hello", "it lost {{name}}"], ["items", "it was left out"]]);
    expect(r.json("locales/es.json")).toMatchObject({ items_other: "{{count}} ñññ" });
    expect((r.json("locales/es.json").home as object)).not.toHaveProperty("hello");
    expect(out.content).toContain("1 string did not pass");
    expect(out.data).toContain("home.hello");
  });
  it("sends the words of the first batch with the rest, side by side", async () => {
    const en = Object.fromEntries([["cart", "Cart"], ...Array.from({ length: BATCH_ITEMS * 2 }, (_x, i) => [`k${i}`, `Open the cart number ${i} now`])]);
    const r = rig({ "locales/en.json": JSON.stringify(en) });
    await localize(r.host, { action: "translate", languages: ["es"] });
    expect(r.model.calls).toHaveLength(3);
    expect(r.model.calls[0]!.user).not.toContain("Already said");
    expect(r.model.calls[2]!.user).toContain("Cart = ñññ");
  });
  it("keeps what is done when the money runs out, and says so", async () => {
    const r = rig({ "locales/en.json": EN });
    r.model.broke = true;
    const out = await localize(r.host, { action: "translate", languages: ["es"] });
    expect(out.ok).toBe(false);
    expect(out.content).toContain("money ran out");
    expect(r.staged.size).toBe(0);
  });
  it("says when no model answers", async () => {
    const r = rig({ "locales/en.json": EN });
    r.model.down = true;
    expect((await localize(r.host, { action: "translate", languages: ["es"] })).content).toContain("No model answered");
  });
  it("stops in time and goes on when called again", async () => {
    let t = 0;
    const en = Object.fromEntries(Array.from({ length: BATCH_ITEMS + 5 }, (_x, i) => [`k${i}`, `Open the cart number ${i} now`]));
    const r = rig({ "locales/en.json": JSON.stringify(en) }, { now: () => { t += 150_000; return t; } });
    const first = await localize(r.host, { action: "translate", languages: ["es"] });
    expect(first.content).toContain("call translate again");
    expect(Object.keys(r.json("locales/es.json"))).toHaveLength(BATCH_ITEMS);
    t = 0;
    await localize(r.host, { action: "translate", languages: ["es"] });
    expect(Object.keys(r.json("locales/es.json"))).toHaveLength(BATCH_ITEMS + 5);
  });
  it("does not start a language there is no room for", async () => {
    const en = Object.fromEntries(Array.from({ length: 900 }, (_x, i) => [`k${i}`, `A long line of help number ${i} ${"about the plants we sell ".repeat(3)}`]));
    const r = rig({ "locales/en.json": JSON.stringify(en) });
    const out = await localize(r.host, { action: "translate", languages: ["es", "fr", "hi"] });
    expect(out.content).toContain("No room in this change for Hindi (hi)");
    expect(r.model.calls.some((c) => c.tier === "indic")).toBe(false);
  });
  it("only the keys and files asked for, and again only when told", async () => {
    const r = rig({ "locales/en.json": EN, "locales/es.json": "{}", "admin/i18n/en.json": '{"x":"Admin words"}' });
    await localize(r.host, { action: "translate", languages: ["es"], keys: ["home"], files: ["locales"] });
    expect(r.model.calls.flatMap((c) => rowsOf(c.user)).map((x) => x.key)).toEqual(["home.hello", "home.again"]);
    await localize(r.host, { action: "translate", languages: ["es"], keys: ["home.hello"], redo: true });
    expect(r.model.calls).toHaveLength(2);
    expect((await localize(r.host, { action: "translate", languages: ["es"], redo: true })).ok).toBe(false);
  });
  it("adds languages to one Apple String Catalog one after another", async () => {
    const base = JSON.stringify({ sourceLanguage: "en", strings: { "Say hello": {}, "%lld plants": {} }, version: "1.0" });
    const r = rig({ "App/Localizable.xcstrings": base });
    const out = await localize(r.host, { action: "translate", languages: ["hi", "ar"] });
    const c = r.json("App/Localizable.xcstrings") as { strings: Record<string, { localizations: object }> };
    expect(Object.keys(c.strings["%lld plants"]!.localizations)).toEqual(["ar", "hi"]);
    expect(out.content).toContain("right to left");
    expect((await localize(r.host, { action: "translate" })).content).toContain("Nothing was missing");
  });
  it("never sends a string that looks like a secret", async () => {
    const r = rig({ "locales/en.json": JSON.stringify({ a: "Hello there friend", b: `Use key ${"sk_" + "live_"}${"a1B2c3D4".repeat(4)} to pay` }) });
    const out = await localize(r.host, { action: "translate", languages: ["es"] });
    expect(r.model.calls.some((c) => c.sent.includes("live_"))).toBe(false);
    expect(out.data).toContain("looks like it holds a secret");
  });
  it("says what it cannot do, in words", async () => {
    const r = rig({ "locales/en.json": EN, "lang/en/auth.php": "<?php return [];", "lang/fr/auth.php": "<?php return [];" }, { refuse: "locales/es.json" });
    expect((await localize(r.host, { action: "translate", languages: ["klingon"] })).content).toContain("not a language");
    expect((await localize(r.host, { action: "translate", languages: ["en"] })).content).toContain("nothing to translate into it");
    const out = await localize(r.host, { action: "translate", languages: ["es"] });
    expect(out.ok).toBe(false);
    expect(out.data).toContain("locales/es.json is not yours");
    expect(out.data).toContain("auth.php: this cannot write that kind of file");
    expect((await localize(rig({ "a.ts": "" }).host, { action: "translate", languages: ["es"] })).content).toContain("no catalog");
  });
});

describe("survey and texts", () => {
  it("says where the words are, how far each language is and what is still in the code", async () => {
    const t = (path: string, text: string, kind: StoredText["kind"] = "jsx"): StoredText => ({ path, line: 1, text, kind });
    const r = rig({ "locales/en.json": EN, "locales/es.json": '{"title":"Ajustes"}', "src/A.tsx": "" }, {
      deps: ["react", "i18next"], texts: [t("src/A.tsx", "Delete account"), t("src/A.tsx", "Are you sure?"), t("src/A.test.tsx", "Not me"), t("src/B.tsx", "API_KEY: a setting", "setting"), t("src/C.stories.tsx", "Nor me"), t("locales/en.json", "title: Settings", "i18n")],
    });
    const out = await localize(r.host, { action: "survey", languages: ["hi"] });
    expect(out.data).toContain("4 strings in 1 file");
    expect(out.data).toContain("Spanish (es): 1 of 4 translated, 3 to do");
    expect(out.data).toContain("Hindi (hi): not there yet");
    expect(out.data).toContain('about 2 texts in 1 file:\n- src/A.tsx (2): "Delete account", "Are you sure?"');
    expect(out.data).toContain("i18next");
    expect(r.model.calls).toHaveLength(0);
  });
  it("hands back strings for a file it cannot write", async () => {
    const r = rig({});
    const out = await localize(r.host, { action: "texts", languages: ["ru"], texts: { "auth.failed": "Wrong password, %s", n: { one: "%d try", other: "%d tries" } } });
    expect(JSON.parse(out.data!)).toEqual({ ru: { "auth.failed": "жжж жжж, %s", n: { one: "%d жжж", few: "%d жжж", many: "%d жжж", other: "%d жжж" } } });
  });
});

describe("which jobs are given it", () => {
  it.each([
    ["Localize into Hindi and Spanish", true], ["Add i18n to the app", true], ["Translate the settings screen into Tamil", true], ["translate the app to other languages", true], ["traduce la app al español", true],
    ["Fix the transform: translate(-50%, 0) on the badge", false], ["translate the error codes into exceptions", false], ["Make the button blue", false], ["Add translateX to the animation", false],
  ])("%s: %s", (task, yes) => { expect(isLocalizing(task)).toBe(yes); expect(!!localizeBrief(task)).toBe(yes); });
});
