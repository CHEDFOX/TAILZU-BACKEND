/**
 * THE `localize` TOOL: WHAT THE AGENT CALLS, AND EVERYTHING ABOUT THE FILES THAT IS NOT LEFT TO A MODEL (docs/localize.md).
 *
 *   survey      where the texts are, which languages there are and how far each has got, and what is still written in the code itself. No model call
 *   translate   what is missing, into the languages asked (or every one the project has), written into the catalogs and staged. Only what is missing: a
 *               string with no translation or an empty one, a count without a form its language needs, the source's words left standing, and a string whose
 *               source this job changed. `redo` does again what is there
 *   texts       strings handed over in the call, translated and checked and handed back, for a file this cannot write
 *
 * The agent's own part is the code: moving texts out of it, wiring a language in. It never writes a translation by hand.
 */
import type { StoredText } from "../project/types.js";
import { isTestPath } from "../project/lang.js";
import type { ModelCtx } from "../work/model.js";
import { copyIn, findCatalogs, languagesOf, newCopy, sourceOf, type Catalog, type Copy } from "./catalogs.js";
import { needsWords, problemsWith, stillSource } from "./check.js";
import { countForms, isIndic, isRtl, languageOf, nameOf, sameLanguage, tagOf } from "./langs.js";
import { sameness, translate, type Item, type LanguageJob, type Stop } from "./translate.js";
import { CannotLocalize, SEP, isForms, textOf, type Unit, type Value } from "./units.js";

export interface LocalizeHost {
  /** Every file, as the work stands. */
  paths(): Promise<string[]>;
  /** A file as the work stands, or null. */
  read(path: string): Promise<string | null>;
  /** The same before this job changed anything. */
  branch(path: string): Promise<string | null>;
  /** Stages a file's new text. Throws, in words for the model, when it may not. */
  stage(path: string, text: string): Promise<void>;
  /** What is staged: each file and its size in bytes. */
  staged(): ReadonlyMap<string, number>;
  /** The words people see that the project's index knows of, with where they are. */
  texts(): Promise<readonly StoredText[]>;
  /** What the project declares it is built with. */
  deps(): Promise<readonly string[]>;
  /** What the product is, in a line. */
  about(): Promise<string | undefined>;
  model: ModelCtx;
  beat?: () => Promise<void>;
  now: () => number;
}
interface LocalizeResult { ok: boolean; content: string; data?: string; /** What was staged, for the log. */ files?: string[] }

/** The most strings one call asks for, all languages together, and how long it goes on asking. What is left is done by calling again. */
const STRINGS_MAX = 6000;
const ASK_MS = 4 * 60_000;
/** A job's edits go to the machine that checks them in one piece (jobs/types.ts OVERLAY_MAX_BYTES, 400 KB): translations stop short of it. */
const STAGED_BYTES_MAX = 370 * 1024;
const COPIES_READ_MAX = 240;
const TEXTS_MAX = 100;
const SHOWN_FILES = 25;

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : typeof v === "string" && v.trim() ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);
const no = (content: string): LocalizeResult => ({ ok: false, content });
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const bytes = (s: string): number => Buffer.byteLength(s, "utf8");

async function pooled<T, R>(items: readonly T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i; i += 1; out[k] = await f(items[k]!); } }));
  return out;
}

// ----------------------------------------------------- a catalog, opened

interface Open { c: Catalog; tag: string; units: Unit[]; counted: Set<string>; /** The base's texts before this job, by id. */ was: Map<string, string>; bytes: number; inside: string[] }
interface Shut { c: Catalog; why: string }

async function open(host: LocalizeHost, c: Catalog, from: string): Promise<Open | Shut> {
  if (!c.format) return { c, why: "this cannot write that kind of file" };
  try {
    const text = await host.read(c.base.path);
    if (text === null) return { c, why: "it could not be read" };
    const o = { path: c.base.path, locale: c.base.locale || from, source: true };
    const units = c.format.read(text, o).filter((u) => needsWords(u.text));
    const before = await host.branch(c.base.path).catch(() => null);
    let was = new Map<string, string>();
    if (before !== null && before !== text) try { was = new Map(c.format.read(before, o).map((u) => [u.id, textOf(u.text)])); } catch { /* what was there could not be read: nothing to compare with */ }
    return { c, tag: tagOf(c.base.locale) ?? from, units, counted: new Set(units.filter((u) => isForms(u.text)).map((u) => u.id)), was, bytes: bytes(text), inside: c.format.languages?.(text) ?? [] };
  } catch (err) {
    if (err instanceof CannotLocalize) return { c, why: err.message };
    return { c, why: err instanceof Error && err.name === "Refused" ? err.message : "it could not be read" };
  }
}
const isOpen = (x: Open | Shut): x is Open => "units" in x;

interface Side { copy: Copy; isNew: boolean; units: Map<string, Unit>; /** The copy's own texts before this job. */ was: Map<string, string>; bytes: number }
/** The copy of a catalog in a language: as it is, or where it would go. */
async function side(host: LocalizeHost, o: Open, tag: string): Promise<Side> {
  const { c } = o;
  const inside = o.inside.find((l) => sameLanguage(l, tag));
  const there = c.whole ? (inside ? { path: c.base.path, locale: inside } : undefined) : copyIn(c, tag);
  const copy = there ?? newCopy(c, tag);
  const text = there ? await host.read(copy.path) : c.whole ? null : await host.read(copy.path).catch(() => null);
  if (text === null) return { copy, isNew: true, units: new Map(), was: new Map(), bytes: 0 };
  const units = (t: string) => c.format!.read(t, { path: copy.path, locale: copy.locale, source: false, counted: o.counted });
  let was = new Map<string, string>();
  if (o.was.size) { const before = await host.branch(copy.path).catch(() => null); if (before !== null) try { was = new Map(units(before).map((u) => [u.id, textOf(u.text)])); } catch { /* as above */ } }
  return { copy, isNew: !there, units: new Map((text.trim() ? units(text) : []).map((u) => [u.id, u])), was, bytes: bytes(text) };
}

interface Want { keys: string[]; redo: boolean }
const named = (u: Unit, keys: readonly string[]): boolean => !keys.length || keys.some((k) => u.key === k || u.key.startsWith(`${k}.`) || u.key.startsWith(`${k}[`));
/** The strings of a catalog a language still needs. */
function due(o: Open, s: Side, tag: string, w: Want): Unit[] {
  return o.units.filter((u) => {
    if (!named(u, w.keys)) return false;
    if (w.redo) return true;
    // A copy may count what the source does not (a "billion" that has two forms in Russian): that is translated.
    const have = (s.units.get(u.id) ?? s.units.get(`${u.id}${SEP}*`))?.text;
    if (have === undefined || !textOf(have).trim()) return true;
    if (isForms(u.text) && (!isForms(have) || countForms(tag).some((f) => !have[f]?.trim()))) return true;
    if (!sameLanguage(o.tag.split("-")[0]!, tag.split("-")[0]!) && stillSource(u.text, have, tag)) return true;
    // This job changed the source's words, and this copy still says the old ones.
    const before = o.was.get(u.id);
    return before !== undefined && before !== textOf(u.text) && s.was.get(u.id) === textOf(have);
  });
}

// ----------------------------------------------------------------- the survey

const LIBS = /i18n|(?:^|[-_/@])intl(?:$|[-_/])|formatjs|lingui|polyglot|gettext|(?:^|[-_/])babel$|globalize|fluent|paraglide|transloco|ngx-translate|localization|localize|typesafe-i18n|laravel-lang|react-aria/i;
/** Texts of the code that people see: not a test's, a story's or a document's, and not one a catalog holds. */
export function inCode(texts: readonly StoredText[], catalogs: readonly Catalog[], held: ReadonlySet<string>): Map<string, string[]> {
  const files = new Set(catalogs.flatMap((c) => [c.base.path, ...c.copies.map((x) => x.path)]));
  const out = new Map<string, string[]>();
  for (const t of texts) {
    if (t.kind === "i18n" || t.kind === "setting" || t.kind === "message" || t.kind === "template") continue;
    if (files.has(t.path) || held.has(t.text) || isTestPath(t.path) || /\.stories\.|(?:^|\/)(?:docs?|examples?|storybook|fixtures|e2e)\/|\.(?:strings|po|pot|md|mdx)$/i.test(t.path) || !needsWords(t.text)) continue;
    (out.get(t.path) ?? out.set(t.path, []).get(t.path)!).push(t.text);
  }
  return new Map([...out].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)));
}

async function survey(host: LocalizeHost, catalogs: readonly Catalog[], asked: readonly string[], from: string): Promise<LocalizeResult> {
  const opened = await pooled(catalogs.slice(0, 60), 8, (c) => open(host, c, from));
  const good = opened.filter(isOpen);
  const lines: string[] = [];
  const total = good.reduce((n, o) => n + o.units.length, 0);
  if (good.length) {
    lines.push(`Texts in catalogs, in ${nameOf(from)}: ${plural(total, "string")} in ${plural(good.length, "file")}.`);
    for (const o of good.slice(0, SHOWN_FILES)) lines.push(`- ${o.c.base.path} (${o.c.format!.name}): ${o.units.length}`);
    if (good.length > SHOWN_FILES) lines.push(`- and ${good.length - SHOWN_FILES} more`);
  }
  const langs = [...new Set([...asked, ...languagesOf(catalogs), ...good.flatMap((o) => o.inside).map((l) => tagOf(l) ?? l)])].filter((t) => !sameLanguage(t, from));
  let reads = COPIES_READ_MAX;
  for (const tag of langs) {
    reads -= good.length;
    if (reads < 0) { lines.push(`- ${nameOf(tag)} (${tag}): there, not counted`); continue; }
    let left = 0;
    let made = 0;
    const bad: string[] = [];
    await pooled(good, 8, async (o) => {
      try { const s = await side(host, o, tag); if (!s.isNew) made += 1; left += due(o, s, tag, { keys: [], redo: false }).length; } catch { bad.push(o.c.base.path); }
    });
    lines.push(`- ${nameOf(tag)} (${tag}): ${made ? `${total - left} of ${total} translated, ${left} to do` : "not there yet"}${bad.length ? `; its copy of ${bad.slice(0, 3).join(", ")} could not be read` : ""}`);
  }
  for (const s of opened.filter((x): x is Shut => !isOpen(x))) lines.push(`Not readable here: ${s.c.base.path}: ${s.why}.`);

  const staged = host.staged();
  const held = new Set(good.filter((o) => /\.(?:strings|xcstrings|pot?)$/i.test(o.c.base.path)).flatMap((o) => o.units.flatMap((u) => [u.key, ...(isForms(u.text) ? Object.values(u.text) : [u.text])])));
  const code = inCode(await host.texts().catch(() => []), catalogs, held);
  const files = [...code].filter(([p]) => !staged.has(p));
  const n = files.reduce((k, [, t]) => k + t.length, 0);
  if (n) {
    lines.push("", `Written in the code itself, in no catalog: about ${plural(n, "text")} in ${plural(files.length, "file")}${code.size > files.length ? " (files you have changed are not counted)" : ""}:`);
    for (const [p, t] of files.slice(0, SHOWN_FILES)) lines.push(`- ${p} (${t.length}): ${t.slice(0, 3).map((x) => JSON.stringify(x.length > 50 ? `${x.slice(0, 49)}…` : x)).join(", ")}`);
    if (files.length > SHOWN_FILES) lines.push(`- and ${files.length - SHOWN_FILES} more files`);
  }
  const libs = (await host.deps().catch(() => [])).filter((d) => LIBS.test(d));
  if (libs.length) lines.push("", `Libraries for it: ${libs.slice(0, 10).join(", ")}.`);
  const say = !good.length && !n ? "Found no catalog of texts and no text people see in the index. Look for them yourself (grep for the words on a screen)."
    : !good.length ? "There is no catalog of texts yet: put one in the way this kind of project does it, move the texts below into it, then translate."
      : n ? "What is in catalogs can be translated now. What is written in the code has to be moved into a catalog first." : "Everything found is in catalogs: translate can do what is left.";
  return { ok: true, content: say, data: lines.join("\n") };
}

// ------------------------------------------------------------- the translating

const STOPS: Record<Stop, string> = {
  budget: "The job's money ran out before the rest.", down: "No model answered.", aborted: "It was stopped.",
  time: "There is more than one call does: call translate again the same way and it goes on with what is left.",
};

/** Does the file, read again, say what was put in it? */
function readsBack(o: Open, copy: Copy, text: string, values: ReadonlyMap<string, Value>): boolean {
  const flat = (s: string) => s.replace(/\s+/g, " ").trim();
  const got = new Map(o.c.format!.read(text, { path: copy.path, locale: copy.locale, source: false, counted: o.counted }).map((u) => [u.id, u.text]));
  for (const [id, v] of values) {
    const g = got.get(id);
    if (g === undefined) return false;
    if (!isForms(v)) { if (isForms(g) || flat(g) !== flat(v)) return false; continue; }
    if (!isForms(g)) return false;
    // gettext has no place for the "other" of a language whose whole numbers never take it.
    for (const [f, t] of Object.entries(v)) if (!(f === "other" && Object.keys(v).length > 2) && flat(g[f as keyof typeof g] ?? "") !== flat(t)) return false;
  }
  return true;
}

/** What the agent still has to see to for a language, beyond its words. */
function after(catalogs: readonly Catalog[], fresh: readonly string[], tags: readonly string[], paths: readonly string[]): string[] {
  const out: string[] = [];
  const has = (re: RegExp) => catalogs.some((c) => re.test(c.base.path));
  if (fresh.length) {
    const where = has(/\/values/) ? "resConfigs or localeFilters in build.gradle, and res/xml/locales_config.xml" : has(/\.lproj\/|\.xcstrings$/) ? "knownRegions in project.pbxproj (and the .strings files as variants there)"
      : has(/\.arb$/) ? "supportedLocales, and flutter gen-l10n" : has(/\.pot?$/) ? "the framework's list (LANGUAGES in Django)" : has(/\.ya?ml$/) ? "config.i18n.available_locales in Rails, or the framework's list"
        : "supportedLngs, locales, the resources that are imported, a loader's map";
    out.push(`${fresh.map((t) => `${nameOf(t)} (${t})`).join(", ")}: new here. Add to wherever the languages are listed (${where}), and to the screen where people choose one, by its own name for itself.`);
  }
  const rtl = tags.filter(isRtl);
  if (rtl.length) out.push(`${rtl.map(nameOf).join(", ")}: written right to left. The page needs dir="rtl" for it (or the platform's own switch), and left/right in the styles should be start/end.`);
  if (has(/\.pot?$/) && paths.some((p) => /\.mo$/.test(p))) out.push("The compiled .mo files are kept in the repo: make them again (msgfmt, or compilemessages).");
  return out;
}

async function put(host: LocalizeHost, catalogs: readonly Catalog[], tags: readonly string[], from: string, w: Want, style: string | undefined, paths: readonly string[]): Promise<LocalizeResult> {
  const opened = await pooled(catalogs, 8, (c) => open(host, c, from));
  const good = opened.filter(isOpen);
  const shut = opened.filter((x): x is Shut => !isOpen(x));
  if (!good.length) return no(`Nothing here can be translated in place: ${shut.map((s) => `${s.c.base.path}: ${s.why}`).slice(0, 5).join("; ")}. Hand its strings over in texts and write the files yourself.`);

  // What each language needs, and whether its files still fit in the change. Whole languages first: one that is finished is worth more than three half done.
  interface Work { tag: string; parts: Array<{ o: Open; s: Side; need: Unit[] }>; job: LanguageJob; ready: Map<string, Value>; words: number }
  const sizes = new Map(host.staged());
  const work: Work[] = [];
  const later: string[] = [];
  const problems: string[] = shut.map((s) => `${s.c.base.path}: ${s.why}`);
  let asking = 0;
  let cutShort = false;
  for (const tag of tags) {
    const parts = (await pooled(good, 8, async (o) => {
      try { const s = await side(host, o, tag); return { o, s, need: due(o, s, tag, w) }; } catch (err) { problems.push(`${nameOf(tag)}, the copy of ${o.c.base.path}: ${err instanceof Error ? err.message : "it could not be read"}`); return null; }
    })).filter((x): x is NonNullable<typeof x> => x !== null);
    const wide = isIndic(tag) || /^(?:ja|ko|zh|th|lo|km|my|ka|am)\b/.test(tag) ? 3 : /^(?:ru|uk|bg|be|mk|sr|el|ar|fa|he|hy|kk|mn)\b/.test(tag) ? 2 : 1.2;
    const planned = new Map(sizes);
    for (const p of parts) if (p.need.length) {
      const adds = p.need.reduce((n, u) => n + textOf(u.text).length * wide, 0);
      const had = planned.get(p.s.copy.path) ?? (p.o.c.whole ? p.o.bytes : p.s.bytes);
      planned.set(p.s.copy.path, had + adds + (p.s.isNew && !p.o.c.whole ? Math.max(0, p.o.bytes - p.need.reduce((n, u) => n + textOf(u.text).length, 0)) : 0));
    }
    if (!parts.some((p) => p.need.length)) { work.push({ tag, parts, job: { tag, items: [], known: [] }, ready: new Map(), words: 0 }); continue; }
    if ([...planned.values()].reduce((a, b) => a + b, 0) > STAGED_BYTES_MAX) { later.push(tag); continue; }
    for (const [k, v] of planned) sizes.set(k, v);

    // What the project already says in this language: the same words again are not asked for.
    const said = new Map<string, Value>();
    const known: LanguageJob["known"][number][] = [];
    for (const p of parts) {
      const missing = new Set(p.need.map((u) => u.id));
      for (const u of p.o.units) {
        const have = p.s.units.get(u.id)?.text;
        if (have === undefined || missing.has(u.id) || !textOf(have).trim()) continue;
        if (!said.has(sameness(u))) said.set(sameness(u), have);
        if (typeof u.text === "string" && typeof have === "string") known.push({ from: u.text, to: have });
      }
    }
    const ready = new Map<string, Value>();
    const items: Item[] = [];
    parts.forEach((p, i) => p.need.forEach((u) => {
      const id = `${i}\u0004${u.id}`;
      const again = w.redo ? undefined : said.get(sameness(u));
      if (again !== undefined && !problemsWith(u.text, again, tag, { again: true, from }).length) ready.set(id, again);
      else if (asking < STRINGS_MAX) { asking += 1; items.push({ id, key: u.key, text: u.text, ...(u.note ? { note: u.note } : {}) }); } else cutShort = true;
    }));
    work.push({ tag, parts, job: { tag, items, known }, ready, words: 0 });
  }

  const about = asking ? await host.about().catch(() => undefined) : undefined;
  const res = await translate(host.model, {
    from, jobs: work.filter((x) => x.job.items.length).map((x) => x.job), ...(about ? { about } : {}), ...(style ? { style } : {}), ...(host.beat ? { beat: host.beat } : {}), until: host.now() + ASK_MS, now: host.now,
  });
  const got = new Map(res.languages.map((l) => [l.tag, l]));

  const files: string[] = [];
  const fresh: string[] = [];
  const lines: string[] = [];
  let failed = 0;
  let left = 0;
  let written = 0;
  for (const x of work) {
    const l = got.get(x.tag);
    const values = new Map([...x.ready, ...(l?.done ?? [])]);
    const wrote: string[] = [];
    for (const [i, p] of x.parts.entries()) {
      const mine = new Map([...values].flatMap(([id, v]) => { const [k, unit] = [id.slice(0, id.indexOf("\u0004")), id.slice(id.indexOf("\u0004") + 1)]; return k === String(i) ? [[unit, v] as const] : []; }));
      if (!mine.size) continue;
      const { c } = p.o;
      const { copy } = p.s;
      try {
        const base = (await host.read(c.base.path)) ?? "";
        const target = c.whole ? base : p.s.isNew ? null : await host.read(copy.path);
        const next = c.format!.write({ base, basePath: c.base.path, baseLocale: c.base.locale || from, target, path: copy.path, locale: copy.locale, values: mine });
        if (!readsBack(p.o, copy, next, mine)) { problems.push(`${copy.path}: what was written did not read back the same, so it was not kept. Hand its strings over in texts and write it yourself`); continue; }
        await host.stage(copy.path, next);
        x.words += mine.size;
        wrote.push(copy.path);
        if (p.s.isNew && !fresh.includes(x.tag)) fresh.push(x.tag);
      } catch (err) {
        if (!(err instanceof CannotLocalize) && (err as { name?: string })?.name !== "Refused") throw err;
        problems.push(`${copy.path}: ${(err as Error).message}`);
      }
    }
    written += x.words;
    left += l?.left ?? 0;
    files.push(...wrote.filter((p) => !files.includes(p)));
    lines.push(!x.parts.some((p) => p.need.length) ? `${nameOf(x.tag)} (${x.tag}): nothing was missing.`
      : `${nameOf(x.tag)} (${x.tag}): ${plural(x.words, "string")}${wrote.length ? ` in ${wrote.slice(0, 6).join(", ")}${wrote.length > 6 ? ` and ${wrote.length - 6} more` : ""}` : ""}${l?.left ? `, ${l.left} not reached` : ""}.`);
    for (const f of l?.failed.slice(0, 12) ?? []) lines.push(`  not right, so left as it was: ${f.item.key}: ${f.why}`);
    if (l && l.failed.length > 12) lines.push(`  and ${l.failed.length - 12} more like that`);
    failed += l?.failed.length ?? 0;
  }
  for (const p of problems.slice(0, 12)) lines.push(`Not done: ${p}.`);
  // Known to every language now, those that were done before this call too.
  const todo = after(good.map((o) => o.c), fresh, work.map((x) => x.tag), paths);
  const say = [
    written ? `Translated ${plural(written, "string")} into ${plural(work.filter((x) => x.words).length, "language")}: staged, not committed. Each keeps its placeholders, tags and counted forms.` : left || failed || problems.length || later.length ? "Nothing was translated." : "Nothing was missing: every string has its translation.",
    ...(res.stopped ? [STOPS[res.stopped]] : cutShort ? [STOPS.time] : []),
    ...(failed ? [`${plural(failed, "string")} did not pass and ${failed === 1 ? "is" : "are"} left out, so the app falls back for ${failed === 1 ? "it" : "them"}: say so in your summary, or call translate again with those keys.`] : []),
    ...(later.length ? [`No room in this change for ${later.map((t) => `${nameOf(t)} (${t})`).join(", ")}: one change holds ${Math.floor(STAGED_BYTES_MAX / 1024)} KB of edits. Finish with what is here and say those come next, in a change of their own.`] : []),
    ...(todo.length ? [`Still yours:\n${todo.map((t) => `- ${t}`).join("\n")}`] : []),
  ].join(" ");
  return { ok: written > 0 || (!left && !failed && !problems.length && !later.length), content: say, data: lines.join("\n"), files };
}

/** Strings from the call itself, translated and handed back. */
async function loose(host: LocalizeHost, given: Record<string, unknown>, tags: readonly string[], from: string, style: string | undefined): Promise<LocalizeResult> {
  const items: Item[] = Object.entries(given).flatMap(([id, v]): Item[] => {
    if (typeof v === "string" && v.trim()) return [{ id, key: id, text: v }];
    if (v && typeof v === "object" && typeof (v as { other?: unknown }).other === "string") return [{ id, key: id, text: Object.fromEntries(Object.entries(v).filter(([, t]) => typeof t === "string")) as Value }];
    return [];
  });
  if (!items.length) return no('texts is needed as {"key": "the text"}, with a counted text as {"one": "…", "other": "…"}.');
  if (items.length * tags.length > TEXTS_MAX) return no(`At most ${TEXTS_MAX} translations come back in one call (strings times languages), and this asks for ${items.length * tags.length}. Send fewer at a time.`);
  const about = await host.about().catch(() => undefined);
  const r = await translate(host.model, { from, jobs: tags.map((tag) => ({ tag, items, known: [] })), ...(about ? { about } : {}), ...(style ? { style } : {}), ...(host.beat ? { beat: host.beat } : {}), until: host.now() + ASK_MS, now: host.now });
  const failed = r.languages.flatMap((l) => l.failed.map((f) => `${l.tag} ${f.item.key}: ${f.why}`));
  const any = r.languages.some((l) => l.done.size);
  return {
    ok: any, content: [any ? "Translated and checked. Write them into the files exactly as they are, escaped as the file needs." : "Nothing was translated.", ...(r.stopped ? [STOPS[r.stopped]] : []), ...(failed.length ? [`Not right, so left out: ${failed.slice(0, 10).join("; ")}.`] : [])].join(" "),
    ...(any ? { data: JSON.stringify(Object.fromEntries(r.languages.map((l) => [l.tag, Object.fromEntries(l.done)])), null, 1) } : {}),
  };
}

export async function localize(host: LocalizeHost, a: Record<string, unknown>): Promise<LocalizeResult> {
  const action = a.action === undefined ? (a.texts ? "texts" : "survey") : String(a.action);
  if (!["survey", "translate", "texts"].includes(action)) return no("action is survey, translate or texts.");
  const read = list(a.languages).map((l) => ({ l, tag: languageOf(l) }));
  const odd = read.filter((x) => !x.tag);
  if (odd.length) return no(`${odd.map((x) => JSON.stringify(x.l.slice(0, 40))).join(", ")}: not a language this knows. Give its tag, like hi, es or pt-BR.`);
  const given = typeof a.from === "string" ? languageOf(a.from) : null;
  const paths = await host.paths();
  const all = findCatalogs(paths, given ? { from: given } : {});
  const from = sourceOf(all, given ?? undefined);
  const asked = [...new Set(read.map((x) => x.tag!))];
  if (action === "survey") return survey(host, all, asked, from);

  const style = typeof a.style === "string" && a.style.trim() ? a.style.trim().slice(0, 600) : undefined;
  let tags = asked.filter((t) => !sameLanguage(t, from));
  if (action === "texts") {
    if (!tags.length) return no("languages is needed: the ones to translate into.");
    return loose(host, a.texts && typeof a.texts === "object" && !Array.isArray(a.texts) ? a.texts as Record<string, unknown> : {}, tags, from, style);
  }
  if (!all.length) return no("There is no catalog of texts here to translate. Put one in first (the texts moved out of the code, into a file of the source language), then call this again.");
  const only = list(a.files);
  const catalogs = only.length ? all.filter((c) => [c.base.path, ...c.copies.map((x) => x.path)].some((p) => only.some((f) => p === f || p.startsWith(`${f.replace(/\/+$/, "")}/`)))) : all;
  if (!catalogs.length) return no(`None of those files is a catalog. The catalogs are: ${all.slice(0, 20).map((c) => c.base.path).join(", ")}.`);
  if (!tags.length && asked.length) return no(`${nameOf(from)} is the language the texts are written in, so there is nothing to translate into it. Give from if they are written in another.`);
  if (!tags.length) {
    const inside = (await pooled(catalogs.filter((c) => c.whole), 4, async (c) => { try { return c.format?.languages?.((await host.read(c.base.path)) ?? "") ?? []; } catch { return []; } })).flat();
    tags = [...new Set([...languagesOf(all), ...inside.flatMap((l) => tagOf(l) ?? [])])];
  }
  if (!tags.length) return no("The project is in one language only: say which languages to translate into.");
  const keys = list(a.keys);
  if (a.redo === true && !keys.length && !only.length && !style) return no("redo does again what is already translated: say which (keys or files), or how it should sound (style).");
  return put(host, catalogs, tags, from, { keys, redo: a.redo === true }, style, paths);
}
