/** Every kind of catalog is read, and written back with nothing changed but the words (docs/localize.md). */
import { describe, expect, it } from "vitest";
import { formatOf } from "../src/code/localize/formats/index.js";
import type { Unit, Value } from "../src/code/localize/units.js";

const read = (path: string, text: string, locale = "en", source = locale === "en"): Unit[] => formatOf(path)!.read(text, { path, locale, source });
const texts = (units: Unit[]) => Object.fromEntries(units.map((u) => [u.key, u.text]));
const write = (o: { base: string; basePath: string; path: string; locale: string; target?: string | null; values: Record<string, Value>; baseLocale?: string }) => {
  // Values are given by the key a person writes; a unit's own id is found from the base.
  const ids = new Map(read(o.basePath, o.base, o.baseLocale ?? "en", true).map((u) => [u.key, u.id]));
  return formatOf(o.path)!.write({ base: o.base, basePath: o.basePath, baseLocale: o.baseLocale ?? "en", target: o.target ?? null, path: o.path, locale: o.locale, values: new Map(Object.entries(o.values).map(([k, v]) => [ids.get(k) ?? k, v])) });
};
const same = (path: string, text: string, locale = "hi") => expect(formatOf(path)!.write({ base: text, basePath: path, baseLocale: "en", target: text, path, locale, values: new Map() })).toBe(text);

describe("json", () => {
  const base = `{\n  "title": "Settings",\n  "home": { "hello": "Hello, {{name}}", "site": "https://a.com" },\n  "items_one": "{{count}} item",\n  "items_other": "{{count}} items",\n  "list": ["One day", "Two days"]\n}\n`;
  it("reads strings by key, and the forms of a count as one", () => {
    expect(texts(read("locales/en.json", base))).toEqual({ title: "Settings", "home.hello": "Hello, {{name}}", "home.site": "https://a.com", items: { one: "{{count}} item", other: "{{count}} items" }, "list.0": "One day", "list.1": "Two days" });
  });
  it("makes a new copy with the forms the language needs, and leaves out what has no translation", () => {
    const out = write({ base, basePath: "locales/en.json", path: "locales/ru.json", locale: "ru", values: { title: "Настройки", items: { one: "{{count}} вещь", few: "{{count}} вещи", many: "{{count}} вещей", other: "{{count}} вещи" } } });
    expect(JSON.parse(out)).toEqual({ title: "Настройки", home: { site: "https://a.com" }, items_one: "{{count}} вещь", items_few: "{{count}} вещи", items_many: "{{count}} вещей", items_other: "{{count}} вещи", list: ["One day", "Two days"] });
    expect(out.startsWith('{\n  "title": "Настройки",\n')).toBe(true);
    expect(out.endsWith("}\n")).toBe(true);
  });
  it("adds to a copy that is there and touches nothing else in it", () => {
    const target = `{\n    "title": "Einstellungen",\n    "own": "Nur hier"\n}`;
    const out = write({ base, basePath: "locales/en.json", path: "locales/de.json", locale: "de", target, values: { "home.hello": "Hallo, {{name}}" } });
    expect(out).toBe(`{\n    "title": "Einstellungen",\n    "own": "Nur hier",\n    "home": { "hello": "Hallo, {{name}}", "site": "https://a.com" }\n}`);
  });
  it("fills an empty copy", () => {
    expect(JSON.parse(write({ base, basePath: "locales/en.json", path: "locales/de.json", locale: "de", target: "{}\n", values: { title: "Einstellungen" } }))).toEqual({ title: "Einstellungen" });
  });
  it("prints back what it read", () => { same("locales/en.json", base); same("locales/x.json", `{"a":"b" , "c" : [ ] , "d":{}}`); });
});

describe("a module of texts", () => {
  const base = `import type { Texts } from "./types";\n\n/** Words. */\nexport const en = {\n  // The bar at the top\n  title: 'Your inbox',\n  hello: (n: string) => \`Hi \${n}\`,\n  ...more,\n  "two words": "It's here",\n  deep: { ok: \`Fine\`, n: 3 },\n} as const;\n\nexport type En = typeof en;\n`;
  it("reads plain strings and never the code beside them", () => {
    expect(texts(read("src/i18n/en.ts", base))).toEqual({ title: "Your inbox", "two words": "It's here", "deep.ok": "Fine" });
    expect(read("src/i18n/en.ts", base)[0]!.note).toBe("The bar at the top");
  });
  it("makes a copy that still has every key, under its own name", () => {
    const out = write({ base, basePath: "src/i18n/en.ts", path: "src/i18n/fr.ts", locale: "fr", values: { title: "L'accueil", "deep.ok": "Bien" } });
    expect(out).toBe(base.replace("'Your inbox'", "'L\\'accueil'").replace("`Fine`", "`Bien`").replace("const en =", "const fr =").replace("typeof en;", "typeof fr;"));
  });
  it("prints back what it read", () => same("src/i18n/en.ts", base));
  it("keeps a comment that closes the object where it was", () => {
    const target = `export default {\n  a: "A", // first\n};\n`;
    const out = write({ base: `export default {\n  a: "Aa",\n  b: "Bee word",\n};\n`, basePath: "i18n/en.js", path: "i18n/de.js", locale: "de", target, values: { b: "Biene" } });
    expect(out).toBe(`export default {\n  a: "A", // first\n  b: "Biene",\n};\n`);
  });
});

describe("Flutter and browser extensions", () => {
  it(".arb: descriptions become notes and stay with the base", () => {
    const base = `{\n  "@@locale": "en",\n  "hi": "Hello {name}",\n  "@hi": { "description": "On the first screen" }\n}\n`;
    expect(read("lib/l10n/app_en.arb", base)).toEqual([{ id: "hi", key: "hi", text: "Hello {name}", note: "On the first screen" }]);
    expect(JSON.parse(write({ base, basePath: "lib/l10n/app_en.arb", path: "lib/l10n/app_hi.arb", locale: "hi", values: { hi: "नमस्ते {name}" } }))).toEqual({ "@@locale": "hi", hi: "नमस्ते {name}" });
  });
  it("_locales: only the message is translated, what goes with it is copied", () => {
    const base = `{ "name": { "message": "My tool", "description": "Its name" }, "x": { "message": "Close it" } }`;
    const units = read("_locales/en/messages.json", base);
    expect(units.map((u) => [u.text, u.note])).toEqual([["My tool", "Its name"], ["Close it", undefined]]);
    expect(JSON.parse(write({ base, basePath: "_locales/en/messages.json", path: "_locales/es/messages.json", locale: "es", values: { "name.message": "Mi herramienta" } }))).toEqual({ name: { message: "Mi herramienta", description: "Its name" } });
  });
});

describe("yaml", () => {
  const base = `# App\nen:\n  title: Settings # top\n  save: "Save \\"it\\""\n  posts:\n    one: "%{count} post"\n    other: "%{count} posts"\n  long: |\n    First line.\n    Second line.\n  days:\n    - Monday morning\n    - Tuesday\n  yes_word: "yes"\n  n: 4\n  last: Done\n`;
  it("reads under the language's own name", () => {
    expect(texts(read("config/locales/en.yml", base))).toEqual({ title: "Settings", save: 'Save "it"', posts: { one: "%{count} post", other: "%{count} posts" }, long: "First line.\nSecond line.\n", "days.0": "Monday morning", "days.1": "Tuesday", yes_word: "yes", last: "Done" });
  });
  it("makes a copy under the new name, quoting what must be", () => {
    const out = write({ base, basePath: "config/locales/en.yml", path: "config/locales/pl.yml", locale: "pl", values: { title: "Ustawienia: konto", last: "Gotowe", posts: { one: "%{count} wpis", few: "%{count} wpisy", many: "%{count} wpisów", other: "%{count} wpisu" }, long: "Raz.\nDwa.\n" } });
    expect(out).toBe(`# App\npl:\n  title: "Ustawienia: konto" # top\n  posts:\n    one: "%{count} wpis"\n    few: "%{count} wpisy"\n    many: "%{count} wpisów"\n    other: "%{count} wpisu"\n  long: "Raz.\\nDwa.\\n"\n  days:\n    - Monday morning\n    - Tuesday\n  n: 4\n  last: Gotowe\n`);
  });
  it("adds to a copy that is there", () => {
    const target = `de:\n  title: Einstellungen\n  posts:\n    one: "%{count} Beitrag"`;
    const out = write({ base, basePath: "config/locales/en.yml", path: "config/locales/de.yml", locale: "de", target, values: { posts: { one: "%{count} Beitrag", other: "%{count} Beiträge" }, last: "Fertig" } });
    expect(out).toBe(`de:\n  title: Einstellungen\n  posts:\n    one: "%{count} Beitrag"\n    other: "%{count} Beiträge"\n  last: Fertig\n`);
  });
  it("takes the source's shape where a copy counts what it did not, or the other way round", () => {
    const write2 = (b: string, target: string, values: Record<string, Value>) => write({ base: b, basePath: "config/locales/en.yml", path: "config/locales/de.yml", locale: "de", target, values });
    expect(write2(`en:\n  a:\n    one: "%{count} post"\n    other: "%{count} posts"\n  z: End\n`, `de:\n  a: Alt\n  z: Ende\n`, { a: { one: "%{count} Beitrag", other: "%{count} Beiträge" } }))
      .toBe(`de:\n  a:\n    one: "%{count} Beitrag"\n    other: "%{count} Beiträge"\n  z: Ende\n`);
    expect(write2(`en:\n  a: Posts\n  z: End\n`, `de:\n  a:\n    one: Alt\n    other: Alte\n  z: Ende\n`, { a: "Neu" })).toBe(`de:\n  a: Neu\n  z: Ende\n`);
  });
  it("prints back what it read", () => { same("config/locales/en.yml", base); same("translations/messages.en.yaml", "a: b\nc:\n- d\n- e: f\n  g: h\nk: &x one\nl: *x\nm: {a: b}\nw: long words\n  that go on\n"); });
});

describe("Android", () => {
  const base = `<?xml version="1.0" encoding="utf-8"?>\n<resources xmlns:xliff="urn:x">\n    <!-- The shop's name -->\n    <string name="shop">It\\'s <b>open</b> &amp; %1$s</string>\n    <string name="id" translatable="false">abc</string>\n    <plurals name="n">\n        <item quantity="one">%d thing</item>\n        <item quantity="other">%d things</item>\n    </plurals>\n    <string-array name="days">\n        <item>Monday</item>\n        <item>Tuesday</item>\n    </string-array>\n</resources>\n`;
  const path = "app/src/main/res/values/strings.xml";
  it("reads strings, counts and lists, and leaves out what is not to be translated", () => {
    expect(texts(read(path, base))).toEqual({ shop: "It's <b>open</b> &amp; %1$s", n: { one: "%d thing", other: "%d things" }, "days[0]": "Monday", "days[1]": "Tuesday" });
    expect(read(path, base)[0]!.note).toBe("The shop's name");
  });
  it("makes and adds to a copy, with Android's own quoting", () => {
    const made = write({ base, basePath: path, path: path.replace("values", "values-fr"), locale: "fr", values: { shop: "C'est <b>ouvert</b> &amp; %1$s" } });
    expect(made).toBe(`<?xml version="1.0" encoding="utf-8"?>\n<resources xmlns:xliff="urn:x">\n    <string name="shop">C\\'est <b>ouvert</b> &amp; %1$s</string>\n</resources>\n`);
    const more = write({ base, basePath: path, path: "x/values-fr/strings.xml", locale: "fr", target: made, values: { shop: "Ouvert", n: { one: "%d chose", other: "%d choses" }, "days[0]": "Lundi", "days[1]": "Mardi" } });
    expect(texts(read(path, more, "fr"))).toEqual({ shop: "Ouvert", n: { one: "%d chose", other: "%d choses" }, "days[0]": "Lundi", "days[1]": "Mardi" });
    expect(more).toContain('    <plurals name="n">\n        <item quantity="one">%d chose</item>\n');
  });
});

describe("one line a string", () => {
  it("Apple .strings", () => {
    const base = `/* Title of the page */\n"home.title" = "Say \\"hi\\"";\n\n/* No comment provided by engineer. */\n"Sign out" = "Sign out";\n`;
    const path = "App/en.lproj/Localizable.strings";
    expect(read(path, base)).toEqual([{ id: "home.title", key: "home.title", text: 'Say "hi"', note: "Title of the page" }, { id: "Sign out", key: "Sign out", text: "Sign out" }]);
    expect(write({ base, basePath: path, path: "App/hi.lproj/Localizable.strings", locale: "hi", values: { "home.title": 'कहो "हाय"' } })).toBe(`/* Title of the page */\n"home.title" = "कहो \\"हाय\\"";\n`);
    expect(write({ base, basePath: path, path: "App/hi.lproj/Localizable.strings", locale: "hi", target: `"home.title" = "x";`, values: { "Sign out": "साइन आउट" } })).toBe(`"home.title" = "x";\n\n/* No comment provided by engineer. */\n"Sign out" = "साइन आउट";\n`);
  });
  it("Java .properties, escaped, with a message's doubled apostrophes", () => {
    const base = `# The page\ntitle=Settings\nhello = It''s {0}\nlong=one \\\n  two\n`;
    const path = "src/main/resources/messages.properties";
    expect(texts(read(path, base))).toEqual({ title: "Settings", hello: "It's {0}", long: "one two" });
    expect(write({ base, basePath: path, path: "src/main/resources/messages_fr.properties", locale: "fr", values: { title: "Réglages", hello: "C'est {0}" } })).toBe(`# The page\ntitle=R\\u00e9glages\nhello = C''est {0}\n`);
  });
});

describe("gettext", () => {
  const pot = `# Words\nmsgid ""\nmsgstr ""\n"Project-Id-Version: x\\n"\n"Language: \\n"\n"Content-Type: text/plain; charset=UTF-8\\n"\n\n#. On the button\n#: a.py:3\nmsgid "Save"\nmsgstr ""\n\n#, python-format\nmsgid "%(n)d file"\nmsgid_plural "%(n)d files"\nmsgstr[0] ""\nmsgstr[1] ""\n\nmsgctxt "menu"\nmsgid "Open"\nmsgstr ""\n`;
  it("reads the msgid as the base's text", () => {
    expect(read("locale/django.pot", pot).map((u) => [u.text, u.note])).toEqual([["Save", "On the button"], [{ one: "%(n)d file", other: "%(n)d files" }, undefined], ["Open", "menu"]]);
  });
  it("makes a copy with the language's own counting rule", () => {
    const units = read("locale/django.pot", pot);
    const out = formatOf("a.po")!.write({ base: pot, basePath: "locale/django.pot", baseLocale: "en", target: null, path: "locale/ru/LC_MESSAGES/django.po", locale: "ru", values: new Map<string, Value>([[units[0]!.id, "Сохранить"], [units[1]!.id, { one: "%(n)d файл", few: "%(n)d файла", many: "%(n)d файлов", other: "%(n)d файла" }]]) });
    expect(out).toContain('"Language: ru\\n"');
    expect(out).toContain("nplurals=3");
    expect(out).toContain('msgstr[2] "%(n)d файлов"');
    expect(out).toContain('msgctxt "menu"\nmsgid "Open"\nmsgstr ""');
    expect(read("x.po", out, "ru", false).length).toBe(2);
  });
  it("counts as a copy that is there counts, and counts what the source has begun to", () => {
    const base = `msgid ""\nmsgstr ""\n\nmsgid "%d file"\nmsgid_plural "%d files"\nmsgstr[0] ""\nmsgstr[1] ""\n`;
    const cs = `msgid ""\nmsgstr ""\n"Plural-Forms: nplurals=4; plural=(n == 1 ? 0 : n >= 2 && n <= 4 ? 1 : 3);\\n"\n\nmsgid "%d file"\nmsgstr "%d soubor"\n`;
    const out = formatOf("a.po")!.write({ base, basePath: "en.po", baseLocale: "en", target: cs, path: "cs.po", locale: "cs", values: new Map([["%d file", { one: "%d a", few: "%d b", other: "%d c" }]]) });
    expect(out).toContain('msgid_plural "%d files"\nmsgstr[0] "%d a"\nmsgstr[1] "%d b"\nmsgstr[2] "%d c"\nmsgstr[3] "%d c"');
  });
  it("takes a fuzzy or an empty entry as not translated, and settles it when it is", () => {
    const po = `msgid ""\nmsgstr ""\n"Plural-Forms: nplurals=2; plural=(n != 1);\\n"\n\n#, fuzzy, python-format\n#| msgid "Sav"\nmsgid "Save"\nmsgstr "Speicher"\n\nmsgid "Open"\nmsgstr "Öffnen"\n\n#~ msgid "Old"\n#~ msgstr "Alt"\n`;
    expect(texts(read("de.po", po, "de", false))).toEqual({ Open: "Öffnen" });
    same("de.po", po, "de");
    const out = formatOf("a.po")!.write({ base: po, basePath: "en.po", baseLocale: "en", target: po, path: "de.po", locale: "de", values: new Map([["Save", "Speichern"]]) });
    expect(out).toContain('#, python-format\nmsgid "Save"\nmsgstr "Speichern"');
    expect(out).toContain('#~ msgstr "Alt"');
  });
});

describe("Apple String Catalog", () => {
  const base = `{\n  "sourceLanguage" : "en",\n  "strings" : {\n    "Hello %@" : {\n      "comment" : "Greeting"\n    },\n    "Skip" : {\n      "shouldTranslate" : false\n    },\n    "Empty" : {\n\n    }\n  },\n  "version" : "1.0"\n}`;
  it("adds a language inside the one file, as Xcode writes it", () => {
    const path = "App/Localizable.xcstrings";
    expect(read(path, base)).toEqual([{ id: "Hello %@", key: "Hello %@", text: "Hello %@", note: "Greeting" }, { id: "Empty", key: "Empty", text: "Empty" }]);
    same(path, base);
    const out = write({ base, basePath: path, path, locale: "hi", target: base, values: { "Hello %@": "नमस्ते %@" } });
    expect(texts(read(path, out, "hi", false))).toEqual({ "Hello %@": "नमस्ते %@" });
    expect(out).toContain('"state" : "translated"');
  });
});
