/** The localize tool: what is asked of a model, what is written, and what never is (docs/localize.md). */
import { describe, expect, it } from "vitest";
import { fakeCall } from "./work-fixtures.js";
import { isLocalizing, localizeBrief, taskLocalizes } from "../src/code/localize/brief.js";
import { localize as call, newProgress, type LocalizeHost, type Progress } from "../src/code/localize/tool.js";
import { BATCH_ITEMS } from "../src/code/localize/translate.js";
import type { StoredText } from "../src/code/project/types.js";

/** One call of the tool: from its beginning, or going on from how far it had got. */
const localize = (host: LocalizeHost, a: Record<string, unknown>, progress: Progress = newProgress()) => call({ ...host, progress }, a);

type Row = { n: number; key: string; text?: string; forms?: Record<string, string>; wrong?: string; before?: unknown; about?: string };
const rowsOf = (user: string): Row[] => user.split("\n").filter((l) => l.startsWith('{"n":')).map((l) => JSON.parse(l) as Row);
const into = (user: string): string => /Into: .* \(([\w-]+)\)/.exec(user)![1]!;
/** Every word in the language's own letters, everything else as it was. */
const LETTERS: Record<string, string> = { de: "ß", hi: "क", ru: "ж", ar: "م", es: "ñ", fr: "é", ja: "あ" };
const say = (text: string, tag: string) => text.replace(/(\{\{[^}]*\}\}|<[^>]*>|%\S+)|\p{L}+/gu, (w, keep?: string) => keep ?? LETTERS[tag]!.repeat(Math.min(3, w.length)));
const FORMS: Record<string, string[]> = { ru: ["one", "few", "many", "other"], ja: ["other"], ar: ["zero", "one", "two", "few", "many", "other"] };
const good = (user: string) => ({
  items: rowsOf(user).map((r) => (r.forms ? { n: r.n, forms: Object.fromEntries((FORMS[into(user)] ?? ["one", "other"]).map((f) => [f, say(r.forms!.other!, into(user))])) } : { n: r.n, text: say(r.text!, into(user)) })),
});

function rig(files: Record<string, string>, o: { texts?: StoredText[]; deps?: string[]; staged?: Record<string, string>; now?: () => number; refuse?: string; layers?: boolean; code?: Record<string, string>; pause?: () => void; broke?: () => never } = {}) {
  const puts: string[][] = [];
  const pauses = { n: 0 };
  const did: Array<{ tags: readonly string[]; pages: readonly string[] }> = [];
  const staged = new Map(Object.entries(o.staged ?? {}));
  const model = fakeCall().on("localize", (_i, s) => good(s.user)).on("localize.again", (_i, s) => good(s.user));
  const read = async (p: string) => staged.get(p) ?? files[p] ?? null;
  const host: LocalizeHost = {
    paths: async () => [...new Set([...Object.keys(files), ...staged.keys()])], read, before: async (p) => files[p] ?? null,
    put: async (list) => {
      puts.push(list.map((f) => f.path));
      for (const f of list) if (f.path !== o.refuse) staged.set(f.path, f.text);
      return { refused: list.filter((f) => f.path === o.refuse).map((f) => ({ path: f.path, why: `${f.path} is not yours.` })), committed: o.layers === true };
    },
    changed: () => new Set(staged.keys()), progress: newProgress(), pause: async () => { pauses.n += 1; o.pause?.(); }, ...(o.broke ? { broke: o.broke } : {}),
    texts: async () => o.texts ?? [], deps: async () => o.deps ?? [], name: "ana/leafy-shop", about: async () => "A shop for plants.", product: async () => "A shop for plants, for people in India.",
    sources: async () => new Map(Object.entries(o.code ?? {})), did: (x) => { did.push(x); },
    model: { call: model.call, userId: "u1", jobId: "j1", budget: "job" }, now: o.now ?? (() => 0),
  };
  return { host, staged, model, puts, pauses, did, json: (p: string) => JSON.parse(staged.get(p)!) as Record<string, unknown> };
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
    const asked = r.model.of("localize");
    expect(asked).toHaveLength(3);
    expect(asked[0]!.user).not.toContain("already said in it");
    expect(asked[2]!.user).toContain("Cart = ñññ");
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
  it("goes on slice after slice until nothing is missing, and saves between them", async () => {
    const en = Object.fromEntries(Array.from({ length: BATCH_ITEMS * 3 }, (_, i) => [`k${i}`, `Sentence number ${i} of the app`]));
    let t = 0;
    const r = rig({ "locales/en.json": JSON.stringify(en) }, { now: () => (t += 70_000) });
    const out = await localize(r.host, { action: "translate", languages: ["es", "fr"] });
    expect(out.content).toContain(`Translated ${BATCH_ITEMS * 6} strings into 2 languages`);
    expect(Object.keys(r.json("locales/es.json"))).toHaveLength(BATCH_ITEMS * 3);
    expect(Object.keys(r.json("locales/fr.json"))).toHaveLength(BATCH_ITEMS * 3);
    expect(r.puts.length).toBeGreaterThan(1);
    expect(r.pauses.n).toBeGreaterThan(0);
    // Every string once a language, whatever the number of slices.
    expect(r.model.calls.flatMap((c) => rowsOf(c.user))).toHaveLength(BATCH_ITEMS * 6);
  });
  it("is picked up where it was when it is stopped between two slices, a second go at everything too", async () => {
    const en = (d: string) => Object.fromEntries(Array.from({ length: BATCH_ITEMS * 3 }, (_, i) => [`k${i}`, `Sentence number ${i} of the ${d} app`]));
    for (const redo of [false, true]) {
      const files = Object.fromEntries(["a", "b", "c"].map((d) => [`${d}/locales/en.json`, JSON.stringify(en(d))]));
      let t = 0;
      let stop = true;
      const r = rig(files, { now: () => (t += 70_000), pause: () => { if (stop) throw new Error("the lights went out"); } });
      const ask = { action: "translate", languages: ["es", "fr", "de"], ...(redo ? { redo: true, style: "formal" } : {}) };
      const progress = newProgress();
      await expect(localize(r.host, ask, progress)).rejects.toThrow("lights");
      stop = false;
      const kept = structuredClone(progress);
      const before = r.model.calls.length;
      const out = await localize(r.host, ask, kept);
      expect(out.ok).toBe(true);
      expect(before).toBeGreaterThan(0);
      for (const d of ["a", "b", "c"]) for (const l of ["es", "fr", "de"]) expect(Object.keys(r.json(`${d}/locales/${l}.json`))).toHaveLength(BATCH_ITEMS * 3);
      if (redo) for (const k of progress.done.filter((x) => x.includes("\t"))) expect(kept.done).toContain(k);
      else expect(r.model.calls.flatMap((c) => rowsOf(c.user))).toHaveLength(BATCH_ITEMS * 27);
    }
  });
  it("ends when the models stop answering, instead of asking for ever", async () => {
    const r = rig({ "locales/en.json": EN }, { now: (() => { let t = 0; return () => (t += 300_000); })() });
    const out = await localize(r.host, { action: "translate", languages: ["es"] });
    expect(out.ok).toBe(false);
    expect(out.content).toContain("Nothing was translated");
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
  ])("%s: %s", (task, yes) => { expect(isLocalizing(task)).toBe(yes); expect(taskLocalizes({ task, work: {} })).toBe(yes); });
  it("goes by what the model read in the ask, where one did", () => {
    expect(taskLocalizes({ task: "Make the button blue", classification: { localizes: true }, work: {} })).toBe(true);
    expect(taskLocalizes({ task: "Add i18n to the app", classification: { localizes: false }, work: {} })).toBe(false);
    expect(localizeBrief()).toMatch(/localize survey/);
  });
});

describe("knowing the product and the region first", () => {
  const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, `Sentence ${i} about plants`]));
  const SHOP = JSON.stringify({ pay: "Checkout", ...many }, null, 2);
  const code = { "app/page.tsx": 'export default () => <button className="w-24">{t("pay")}</button>;' };
  const STUDY = { product: "Sells plants.", kind: "plant shop", readers: "People in India", voice: "Warm", words: [{ say: "Checkout", means: "the step where you pay" }] };
  const words = (use: string) => ({ region: "India", manner: "polite", notes: [], words: [{ say: "Checkout", use }] });

  it("settles the words once, tells the translator, and keeps them in the project for the next time", async () => {
    const r = rig({ "locales/en.json": SHOP }, { code });
    r.model.on("localize.study", STUDY).on("localize.words", (_i, s) => words(s.user.includes("(hi)") ? "ककक" : "жжж"));
    const out = await localize(r.host, { action: "translate", languages: ["hi", "ru"] });
    expect(out.ok).toBe(true);
    expect(r.model.of("localize.study")[0]!.user).toContain("Checkout (1, button)");
    expect(r.model.of("localize.words")).toHaveLength(2);
    expect(r.model.of("localize").find((c) => into(c.user) === "hi")!.user).toContain("Checkout = ककक");
    expect(r.model.of("localize")[0]!.user).toContain("button, in app/page.tsx");
    expect(JSON.parse(r.staged.get(".xode/localization.json")!)).toMatchObject({ product: "Sells plants.", languages: { hi: { region: "India" }, ru: { words: [{ say: "Checkout", use: "жжж" }] } } });
    expect(r.did).toEqual([{ tags: ["hi", "ru"], pages: ["/"] }]);
    // Another language later: the study stands, and only the new one is looked up.
    r.model.on("localize.words", words("ééé"));
    await localize(r.host, { action: "translate", languages: ["hi", "ru", "fr"] });
    expect(r.model.of("localize.study")).toHaveLength(1);
    expect(r.model.of("localize.words")).toHaveLength(3);
  });
  it("is not done for a few strings, does not stop a job when it fails, and is not tried again and again", async () => {
    const few = rig({ "locales/en.json": EN });
    await localize(few.host, { action: "translate", languages: ["hi"] });
    expect(few.model.of("localize.study")).toHaveLength(0);
    const r = rig({ "locales/en.json": SHOP });
    r.model.on("localize.study", () => { throw new Error("down"); });
    expect((await localize(r.host, { action: "translate", languages: ["hi", "ru"] })).content).toContain("into 2 languages");
    expect(r.model.of("localize.study")).toHaveLength(1);
    expect(r.staged.has(".xode/localization.json")).toBe(false);
  });
  it("uses its words even where the project will not take the file", async () => {
    const r = rig({ "locales/en.json": SHOP }, { refuse: ".xode/localization.json" });
    r.model.on("localize.study", STUDY).on("localize.words", words("ककक"));
    await localize(r.host, { action: "translate", languages: ["hi"] });
    expect(r.model.of("localize")[0]!.user).toContain("Checkout = ककक");
  });
  it("survey names the components that will not grow, and the styles to turn for Arabic", async () => {
    const r = rig({ "locales/en.json": SHOP }, { code: { ...code, "a.css": ".x { margin-left: 4px }" } });
    const out = await localize(r.host, { action: "survey", languages: ["ar"] });
    expect(out.data).toContain("app/page.tsx:1 button (pay): a fixed width");
    expect(out.data).toContain("a.css (1)");
    expect(r.model.calls).toHaveLength(0);
  });
});
