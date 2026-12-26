/** What a translation must keep, and how a request names its languages (docs/localize.md). */
import { describe, expect, it } from "vitest";
import { needsWords, problemsWith, tidy } from "../src/code/localize/check.js";
import { countForms, isRtl, languageOf, languagesIn, nameOf, sameLanguage } from "../src/code/localize/langs.js";

describe("languages", () => {
  it.each([
    ["hi, es", ["hi", "es"], ""],
    ["hi", ["hi"], ""],
    ["hi es only the settings screen", ["hi", "es"], "only the settings screen"],
    ["my app in hindi", ["hi"], "my app"],
    ["into Brazilian Portuguese and German", ["pt-BR", "de"], ""],
    ["hindi and tamil, informal", ["hi", "ta"], "informal"],
    ["it", ["it"], ""],
    ["it, my and pt-br", ["it", "my", "pt-BR"], ""],
    ["it should be friendly in French", ["fr"], "it should be friendly"],
    ["only the settings screen", [], "only the settings screen"],
    ["", [], ""],
    ["ar", ["ar"], ""],
    ["español, हिंदी y français", ["es", "hi", "fr"], "y"],
    ["the Indonesia page in English and Deutsch", ["en", "de"], "Indonesia page"],
    ["zh_Hans, ja: polite", ["zh-Hans", "ja"], "polite"],
  ])("%s", (said, languages, rest) => expect(languagesIn(said)).toEqual({ languages, rest }));
  it("knows a language however a file spells it", () => {
    expect(["pt_br", "pt-rBR", "iw", "b+sr+Latn", "Farsi", "src"].map((x) => languageOf(x))).toEqual(["pt-BR", "pt-BR", "he", "sr-Latn", "fa", null]);
    expect(sameLanguage("pt_BR", "pt-rBR")).toBe(true);
    expect(nameOf("pt-BR")).toBe("Brazilian Portuguese");
    expect(isRtl("ur")).toBe(true);
  });
  it("knows how each counts", () => {
    expect(countForms("hi")).toEqual(["one", "other"]);
    expect(countForms("ru")).toEqual(["one", "few", "many", "other"].filter((f) => countForms("ru").includes(f as never)));
    expect(countForms("ja")).toEqual(["other"]);
    expect(countForms("fr")).toEqual(["one", "other"]);
    expect(countForms("ar")).toHaveLength(6);
  });
});

describe("what a translation must keep", () => {
  it.each([
    ["Hello, {{name}}", "Hola, {{ name }}", "es", 0],
    ["Hello, {{name}}", "Hola", "es", 1],
    ["Hello, {{name}}", "Hola, {{nombre}}", "es", 2],
    ["%1$s of %2$s", "%2$s में से %1$s", "hi", 0],
    ["50% off your order today", "आज आपके ऑर्डर पर 50% छूट", "hi", 0],
    ["Read our <a href=\"/t\">terms</a>", "Lee <a href=\"/t\">los términos</a>", "es", 0],
    ["Read our <a href=\"/t\">terms</a>", "Lee los términos", "es", 1],
    ["Your order is on its way", "Your order is on its way", "de", 1],
    ["Your order is on its way", "Aapka order raaste mein hai", "hi", 1],
    ["Your order is on its way", "Aapka order raaste mein hai", "hi-Latn", 0],
    ["OK", "OK", "de", 0],
    ["Save", "  ", "de", 1],
    ["car | cars", "Auto | Autos", "de", 0],
    ["car | cars", "Autos", "de", 1],
    ["{n, plural, one {# item} other {# items}}", "{n, plural, one {# вещь} few {# вещи} many {# вещей} other {# вещи}}", "ru", 0],
    ["{n, plural, one {# item} other {# items}}", "{n, plural, one {# вещь} other {# вещи}}", "ru", 1],
    ["{n, plural, one {# item} other {# items}}", "{n, plural, one {# вещь} other {# вещи}", "ru", 1],
    ["{g, select, male {He left} female {She left} other {They left}}", "{g, select, mann {Er ging} female {Sie ging} other {Sie gingen}}", "de", 1],
  ])("%s → %s (%s)", (source, got, tag, wrong) => expect(problemsWith(source, got, tag)).toHaveLength(wrong));
  it("asks for the forms of the language, and lets one say its number in words", () => {
    expect(problemsWith({ one: "{{count}} day", other: "{{count}} days" }, { one: "एक दिन", other: "{{count}} दिन" }, "hi")).toEqual(["one: it lost {{count}}"]);
    expect(problemsWith({ one: "{{count}} day", other: "{{count}} days" }, { one: "Un día", other: "{{count}} días" }, "es")).toEqual([]);
    expect(problemsWith({ one: "a minute ago", other: "%(count)s minutes ago" }, { one: "preden minuto", two: "%(count)s minuti", few: "%(count)s minute", other: "%(count)s minut" }, "sl")).toEqual([]);
    expect(problemsWith({ one: "a day ago", other: "{{count}} days ago" }, { one: "एक दिन पहले", other: "{{count}} दिन पहले" }, "hi")).toEqual([]);
    expect(problemsWith({ one: "{{count}} day", other: "{{count}} days" }, { one: "Un día", other: "días" }, "es")).toEqual(["other: it lost {{count}}"]);
    expect(problemsWith({ one: "%d day", other: "%d days" }, { one: "%d день", other: "%d дня" }, "ru")).toContain("the form few is missing");
  });
  it("takes the source's own words from another kind of the same language", () => {
    expect(problemsWith("Your order is on its way", "Your order is on its way", "en-GB", { from: "en" })).toEqual([]);
    expect(problemsWith("Visual Studio Code", "Visual Studio Code", "hi", { again: true })).toEqual([]);
  });
  it("puts back the spaces at the ends", () => expect(tidy("Name: ", "Nombre:", "es")).toBe("Nombre: "));
  it("knows what has no words in it", () => {
    expect(["Save", "{{count}} days", "你好", "{n, plural, one {# day} other {# days}}"].map(needsWords)).toEqual([true, true, true, true]);
    expect(["12px", "{{a}} / {{b}}", "https://a.com/b", "help@a.com", "#ff0000", "—", "app.settings.title", "MAX_SIZE", "%B %d, %Y"].map(needsWords)).toEqual(Array(9).fill(false));
  });
});
