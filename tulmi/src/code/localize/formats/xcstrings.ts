/**
 * APPLE'S STRING CATALOG (.xcstrings): one JSON file that holds every language. The key is the source text unless the source language says otherwise.
 * Written the way Xcode writes it (a space before the colon, two spaces in), so the change is only what was translated.
 */
import { FORMS, type PluralForm } from "../langs.js";
import { CannotLocalize, isForms, type Forms, type Format, type Unit, type Value } from "../units.js";

interface StringUnit { state?: string; value?: string }
interface Local { stringUnit?: StringUnit; variations?: { plural?: Partial<Record<PluralForm, { stringUnit?: StringUnit }>>; device?: unknown }; substitutions?: unknown }
interface Entry { comment?: string; shouldTranslate?: boolean; extractionState?: string; localizations?: Record<string, Local> }
interface Catalog { sourceLanguage?: string; strings: Record<string, Entry>; version?: string }

function parse(text: string): Catalog {
  let c: Catalog;
  try { c = JSON.parse(text) as Catalog; } catch { throw new CannotLocalize("it is not JSON"); }
  if (!c || typeof c.strings !== "object") throw new CannotLocalize("it holds no strings");
  return c;
}
const valueOf = (l: Local | undefined): Value | undefined => {
  if (!l || l.substitutions) return undefined;
  if (l.variations?.plural) return Object.fromEntries(FORMS.flatMap((f) => { const v = l.variations!.plural![f]?.stringUnit?.value; return v === undefined ? [] : [[f, v]]; })) as Forms;
  return l.stringUnit && l.stringUnit.state !== "new" ? l.stringUnit.value : undefined;
};
const print = (c: Catalog, end: string): string => JSON.stringify(c, null, 2)
  .replace(/^( *"(?:[^"\\]|\\.)*"):/gm, "$1 :").replace(/^( *)(?! )(.*) : \{\}(,?)$/gm, "$1$2 : {\n\n$1}$3") + end;

export const xcstrings: Format = {
  name: "Apple String Catalog",
  languages(text) {
    const c = parse(text);
    return [...new Set(Object.values(c.strings).flatMap((e) => Object.keys(e.localizations ?? {})))].filter((l) => l !== c.sourceLanguage).sort();
  },
  read(text, { locale, source }): Unit[] {
    const c = parse(text);
    return Object.entries(c.strings).flatMap(([key, e]): Unit[] => {
      if (e.shouldTranslate === false || !key || e.extractionState === "stale") return [];
      const l = e.localizations?.[locale];
      const v = valueOf(l) ?? (source && !l?.substitutions && !l?.variations ? key : undefined);
      return v === undefined ? [] : [{ id: key, key, text: v, ...(e.comment ? { note: e.comment } : {}) }];
    });
  },
  write({ target, base, locale, values }) {
    const c = parse(target ?? base);
    const say = (value: string): { stringUnit: StringUnit } => ({ stringUnit: { state: "translated", value } });
    for (const [key, v] of values) {
      const e = c.strings[key];
      if (!e) continue;
      const l: Local = isForms(v) ? { variations: { plural: Object.fromEntries(Object.entries(v).map(([f, t]) => [f, say(t)])) } } : say(v);
      e.localizations = Object.fromEntries(Object.entries({ ...e.localizations, [locale]: l }).sort(([a], [b]) => (a < b ? -1 : 1)));
    }
    return print(c, /\n$/.test(target ?? base) ? "\n" : "");
  },
};
