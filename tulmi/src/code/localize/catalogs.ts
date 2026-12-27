/**
 * WHERE A PROJECT KEEPS ITS TEXTS, FROM ITS FILE NAMES ALONE. A catalog is one set of texts and its copies: locales/en.json beside locales/fr.json,
 * values/strings.xml and values-fr/, en.lproj, locale/fr/LC_MESSAGES/django.po under a .pot, messages.properties and messages_fr.properties.
 *
 *   findCatalogs(paths)        every catalog, those in one language only as well, each with its base, its copies and how a new copy is named
 *   copyIn(catalog, tag)       its copy in a language, however its file spells it
 *   newCopy(catalog, tag)      where a copy in a new language goes, spelled as the others are
 */
import { I18N_DIR, isTestPath } from "../project/lang.js";
import { formatOf } from "./formats/index.js";
import { sameLanguage, tagOf } from "./langs.js";
import type { Format } from "./units.js";

export interface Copy { path: string; /** The language as this file spells it (pt_BR, pt-rBR, Base); a tag (langs.ts tagOf) is made from it where one is needed. */ locale: string }
export interface Catalog {
  /** The copy everything else is translated from. */
  base: Copy;
  /** The other languages' copies. */
  copies: Copy[];
  /** The path of a copy, for the language as files here spell it. */
  at: (locale: string) => string;
  /** Null: a kind of file this cannot write (a PHP array, a .stringsdict). */
  format: Format | null;
  /** One file holds every language (an Apple String Catalog). */
  whole: boolean;
}

const EXT = /\.(?:json|jsonc|json5|ya?ml|pot?|properties|arb|strings|stringsdict|xcstrings|xml|php|[cm]?[jt]s)$/i;
/** Kinds of file that hold nothing but texts, wherever they are. */
const ALWAYS = /\.(?:arb|pot?|strings|stringsdict|xcstrings)$/i;
const NOT_OURS = /(?:^|\/)(?:node_modules|vendor|Pods|Carthage|dist|\.next|\.nuxt|DerivedData|third_party|site-packages)\//;
const CODE = /\.(?:[cm]?[jt]s|php)$/i;
/** The copy an app falls back to has no language in its name: Android's values/, messages.properties, a .pot, Base.lproj. */
const PLAIN = "";

interface Found extends Copy { key: string; at: (locale: string) => string }

const token = (s: string): string | null => {
  const m = /^(?:[a-z]{2,3}(?:[-_](?:r?[A-Za-z]{2}|[A-Z][a-z]{3}|[a-z]{4}|\d{3})){0,2})$/i.exec(s);
  return m && tagOf(s) ? s : null;
};
/** A language at the end of a file's stem: app_en, messages.fr, plugin-pt_BR. */
const tail = (stem: string): { head: string; locale: string } | null => {
  const m = /^(.*?[._-])([A-Za-z]{2,3}(?:[-_][A-Za-z\d]{2,4}){0,2})$/.exec(stem);
  if (m && token(m[2]!) && m[1]!.length > 1) return { head: m[1]!, locale: m[2]! };
  return null;
};

/** What one path is, if it is a copy of a catalog. `key` is the same for all the copies of one. */
function read(path: string): Found | null {
  if (!EXT.test(path) || NOT_OURS.test(path) || isTestPath(path) || /\.d\.[cm]?ts$/.test(path)) return null;
  const parts = path.split("/");
  const file = parts.pop()!;
  const folder = parts.at(-1) ?? "";
  const up = (n: number) => parts.slice(0, parts.length - n).map((x) => `${x}/`).join("");
  const ext = /\.[^.]+$/.exec(file)![0];
  const stem = file.slice(0, -ext.length);

  if (/\.xcstrings$/i.test(file)) return { path, locale: PLAIN, key: path, at: () => path };
  if (/\.xml$/i.test(file)) {
    const m = /^values(?:-(.+))?$/.exec(folder);
    // Only the files that hold texts: colors.xml and styles.xml sit in the same folders.
    if (!m || !/string|array|plural|text|message/i.test(stem)) return null;
    if (m[1] !== undefined && !(/^(?:b\+)?[a-z]{2,3}(?:-r[A-Z]{2}|\+[\w+]+)?$/.test(m[1]) && tagOf(m[1]))) return null;
    return { path, locale: m[1] ?? PLAIN, key: `${up(1)}|values|${file}`, at: (l) => `${up(1)}values${l ? `-${l}` : ""}/${file}` };
  }
  if (/\.lproj$/.test(folder)) {
    if (!ALWAYS.test(file)) return null;
    const l = folder.slice(0, -6);
    return { path, locale: l === "Base" ? PLAIN : l, key: `${up(1)}|lproj|${file}`, at: (x) => `${up(1)}${x}.lproj/${file}` };
  }
  if (/\.pot?$/i.test(file)) {
    const pot = /\.pot$/i.test(file);
    if (/^LC_MESSAGES$/i.test(folder)) return { path, locale: parts.at(-2) ?? "", key: `${up(2)}|po|${stem}`, at: (l) => `${up(2)}${l}/${folder}/${stem}.po` };
    if (pot) return { path, locale: PLAIN, key: `${up(0)}|po|${stem}`, at: (l) => `${up(0)}${l}/LC_MESSAGES/${stem}.po` };
    if (token(stem)) return { path, locale: stem, key: `${up(0)}|po|`, at: (l) => `${up(0)}${l}.po` };
    const t = tail(stem);
    if (t) return { path, locale: t.locale, key: `${up(0)}|po|${t.head.slice(0, -1)}`, at: (l) => `${up(0)}${t.head}${l}.po` };
    return token(folder) ? { path, locale: folder, key: `${up(1)}|po|${stem}`, at: (l) => `${up(1)}${l}/${file}` } : null;
  }

  const dir = up(0);
  const kept = I18N_DIR.test(dir) || /(?:^|\/)_locales\//.test(dir) || ALWAYS.test(file);
  // Java's bundles sit in resources/, not in a folder of their own.
  const bundle = /\.properties$/i.test(file) && /messages|strings|bundle|labels|i18n|translations?|texts?/i.test(stem);
  if (!kept && !bundle) return null;
  if (bundle) {
    const m = /^(.+?)_([a-z]{2,3}(?:_[A-Za-z]{2,4}){0,2})$/.exec(stem);
    const [name, locale] = m && token(m[2]!) ? [m[1]!, m[2]!] : [stem, PLAIN];
    return { path, locale, key: `${dir}|bundle|${name}`, at: (l) => `${dir}${name}${l ? `_${l}` : ""}${ext}` };
  }
  if (token(stem)) return { path, locale: stem, key: `${dir}|file|${ext}`, at: (l) => `${dir}${l}${ext}` };
  // locales/en/common.json, locales/en/forms/login.json: the nearest folder above that is a language.
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    if (!token(parts[i]!)) continue;
    const before = parts.slice(0, i).map((x) => `${x}/`).join("");
    if (!I18N_DIR.test(before) && !/(?:^|\/)_locales\/$/.test(before) && (CODE.test(file) || !I18N_DIR.test(parts.slice(i + 1).map((x) => `${x}/`).join("")))) continue;
    const rest = [...parts.slice(i + 1), file].join("/");
    return { path, locale: parts[i]!, key: `${before}|dir|${rest}`, at: (l) => `${before}${l}/${rest}` };
  }
  const t = tail(stem);
  return t ? { path, locale: t.locale, key: `${dir}|tail|${t.head}|${ext}`, at: (l) => `${dir}${t.head}${l}${ext}` } : null;
}

const english = (l: string): number => (l === PLAIN ? 3 : /^en(?:[-_]r?US)?$/i.test(l) ? 2 : /^en(?:[-_]|$)/i.test(l) ? 1 : 0);
/** Everyday words that are also languages' codes: `lang/is.ts` alone is a helper, not Icelandic. */
const HELPER = /^(?:is|as|to|in|or|no|my|id|it|he|be|am|pa|ms|et|el|so|ha|ps|mt|br)$/;

export function findCatalogs(paths: Iterable<string>, o: { from?: string } = {}): Catalog[] {
  const groups = new Map<string, Found[]>();
  for (const p of paths) { const f = read(p); if (f) (groups.get(f.key) ?? groups.set(f.key, []).get(f.key)!).push(f); }
  // A .pot is the base of the .po files beside it (po/app.pot, po/fr.po).
  for (const [key, g] of groups) {
    if (!key.endsWith("|po|")) continue;
    const pots = [...groups].filter(([k, x]) => k !== key && k.startsWith(key) && x.length === 1 && x[0]!.locale === PLAIN);
    if (pots.length === 1) { g.push({ ...pots[0]![1][0]!, at: g[0]!.at }); groups.delete(pots[0]![0]); }
  }
  const out: Catalog[] = [];
  for (const g of groups.values()) {
    const sorted = [...g].sort((a, b) => Number(!!o.from && sameLanguage(b.locale, o.from)) - Number(!!o.from && sameLanguage(a.locale, o.from)) || english(b.locale) - english(a.locale) || (a.path < b.path ? -1 : 1));
    const base = sorted[0]!;
    if (g.length === 1 && base.locale !== PLAIN && CODE.test(base.path) && HELPER.test(base.locale)) continue;
    // The copy that names its language is the best place to learn how one is named: a .pot does not say where a .po goes.
    const like = sorted.find((x) => x.locale !== PLAIN) ?? base;
    out.push({
      base: { path: base.path, locale: base.locale }, copies: sorted.slice(1).filter((x) => x.path !== base.path).map((x) => ({ path: x.path, locale: x.locale })).sort((a, b) => (a.locale < b.locale ? -1 : 1)),
      at: like.at, format: formatOf(base.path), whole: /\.xcstrings$/i.test(base.path),
    });
  }
  return out.sort((a, b) => b.copies.length - a.copies.length || (a.base.path < b.base.path ? -1 : 1));
}

export function copyIn(c: Catalog, tag: string): Copy | undefined {
  const exact = c.copies.find((x) => x.locale && sameLanguage(x.locale, tag));
  if (exact) return exact;
  // "Hindi" is the hi-IN there is, when there is one and only one.
  const lang = tag.split("-")[0];
  if (tag !== lang) return undefined;
  const near = c.copies.filter((x) => tagOf(x.locale)?.split("-")[0] === lang);
  return near.length === 1 ? near[0] : undefined;
}

/** The language's tag spelled the way this kind of file, and the copies already here, spell theirs. */
function spelled(c: Catalog, tag: string): string {
  const [lang, ...rest] = tag.split("-");
  if (/\.xml$/i.test(c.base.path)) return !rest.length ? lang! : rest.length === 1 && /^[A-Z]{2}$/.test(rest[0]!) ? `${lang}-r${rest[0]}` : `b+${[lang, ...rest].join("+")}`;
  if (/\.lproj\//.test(c.base.path)) return tag;
  const named = [c.base, ...c.copies].map((x) => x.locale).filter(Boolean);
  const long = named.filter((l) => /[-_]/.test(l));
  let bits = [lang!, ...rest];
  // Every copy says its country (fr-FR, de-DE): so does the new one.
  if (!rest.length && named.length > 1 && long.length === named.length) {
    try { const r = new Intl.Locale(tag).maximize().region; if (r) bits = [lang!, r]; } catch { /* a language the runtime does not know: as it is */ }
  }
  const under = long.length ? long.some((l) => l.includes("_")) : /\.(?:pot?|arb|properties)$/i.test(c.base.path) || /(?:^|\/)_locales\//.test(c.base.path);
  const s = bits.join(under ? "_" : "-");
  return long.length && long.every((l) => l === l.toLowerCase()) ? s.toLowerCase() : s;
}

export function newCopy(c: Catalog, tag: string): Copy {
  if (c.whole) return { path: c.base.path, locale: tag };
  const locale = spelled(c, tag);
  return { path: c.at(locale), locale };
}

/** The language the project's texts are written in: what its base copies say, or English when they do not say. */
export function sourceOf(catalogs: readonly Catalog[], from?: string): string {
  return from ?? tagOf(catalogs.find((c) => c.base.locale)?.base.locale ?? "") ?? "en";
}

/** The languages a project has besides its own, most kept first. */
export function languagesOf(catalogs: readonly Catalog[]): string[] {
  const n = new Map<string, number>();
  const own = sourceOf(catalogs).split("-")[0];
  for (const c of catalogs) for (const x of c.copies) { const t = tagOf(x.locale); if (t && t.split("-")[0] !== own) n.set(t, (n.get(t) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([t]) => t);
}
