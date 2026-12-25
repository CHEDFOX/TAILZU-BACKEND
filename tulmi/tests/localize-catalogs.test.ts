/** Where a project keeps its texts, from its file names (docs/localize.md). */
import { describe, expect, it } from "vitest";
import { copyIn, findCatalogs, languagesOf, newCopy } from "../src/code/localize/catalogs.js";

const one = (...paths: string[]) => { const c = findCatalogs(paths); expect(c).toHaveLength(1); return c[0]!; };

describe("finding catalogs", () => {
  it.each([
    [["src/locales/en.json"], "src/locales/en.json", "pt-BR", "src/locales/pt-BR.json"],
    [["locales/en-US.json", "locales/fr-FR.json"], "locales/en-US.json", "hi", "locales/hi-IN.json"],
    [["locales/en_us.json", "locales/pt_br.json"], "locales/en_us.json", "zh-TW", "locales/zh_tw.json"],
    [["public/locales/en/common.json", "public/locales/de/common.json"], "public/locales/en/common.json", "hi", "public/locales/hi/common.json"],
    [["src/i18n/en/forms/login.ts", "src/i18n/fr/forms/login.ts"], "src/i18n/en/forms/login.ts", "es", "src/i18n/es/forms/login.ts"],
    [["app/src/main/res/values/strings.xml", "app/src/main/res/values/colors.xml", "app/src/main/res/values-night/strings.xml"], "app/src/main/res/values/strings.xml", "pt-BR", "app/src/main/res/values-pt-rBR/strings.xml"],
    [["res/values/strings.xml"], "res/values/strings.xml", "sr-Latn", "res/values-b+sr+Latn/strings.xml"],
    [["App/en.lproj/Localizable.strings", "App/Base.lproj/Main.storyboard"], "App/en.lproj/Localizable.strings", "zh-Hans", "App/zh-Hans.lproj/Localizable.strings"],
    [["App/Localizable.xcstrings"], "App/Localizable.xcstrings", "hi", "App/Localizable.xcstrings"],
    [["locale/django.pot", "locale/fr/LC_MESSAGES/django.po"], "locale/django.pot", "pt-BR", "locale/pt_BR/LC_MESSAGES/django.po"],
    [["shop/locale/en/LC_MESSAGES/django.po"], "shop/locale/en/LC_MESSAGES/django.po", "hi", "shop/locale/hi/LC_MESSAGES/django.po"],
    [["po/app.pot", "po/fr.po"], "po/app.pot", "hi", "po/hi.po"],
    [["src/main/resources/messages.properties"], "src/main/resources/messages.properties", "hi", "src/main/resources/messages_hi.properties"],
    [["lib/l10n/app_en.arb"], "lib/l10n/app_en.arb", "hi", "lib/l10n/app_hi.arb"],
    [["config/locales/en.yml"], "config/locales/en.yml", "hi", "config/locales/hi.yml"],
    [["config/locales/devise.en.yml"], "config/locales/devise.en.yml", "hi", "config/locales/devise.hi.yml"],
    [["_locales/en/messages.json"], "_locales/en/messages.json", "pt-BR", "_locales/pt_BR/messages.json"],
    [["lang/en/auth.php", "lang/fr/auth.php"], "lang/en/auth.php", "hi", "lang/hi/auth.php"],
  ])("%j", (paths, base, tag, path) => {
    const c = one(...paths);
    expect(c.base.path).toBe(base);
    expect(newCopy(c, tag).path).toBe(path);
  });
  it("is not fooled by code that only looks like it", () => {
    expect(findCatalogs(["src/lang/is.ts", "src/i18n/index.ts", "src/locales/types.d.ts", "node_modules/x/locales/en.json", "src/data/en.json", "tests/locales/en.test.ts"])).toEqual([]);
  });
  it("finds the copy that is there, however it is spelled", () => {
    const c = one("locales/en.json", "locales/hi-IN.json", "locales/pt_BR.json", "locales/pt-PT.json");
    expect(copyIn(c, "hi")?.path).toBe("locales/hi-IN.json");
    expect(copyIn(c, "pt-BR")?.path).toBe("locales/pt_BR.json");
    expect(copyIn(c, "pt")).toBeUndefined();
    expect(languagesOf([c])).toEqual(["hi-IN", "pt-BR", "pt-PT"]);
  });
  it("takes the language it is told as the one to translate from", () => {
    expect(findCatalogs(["locales/en.json", "locales/hi.json"], { from: "hi" })[0]!.base.path).toBe("locales/hi.json");
  });
});
