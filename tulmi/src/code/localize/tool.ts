/**
 * THE `localize` TOOL: WHAT THE AGENT CALLS, AND EVERYTHING ABOUT THE FILES THAT IS NOT LEFT TO A MODEL (docs/localize.md).
 *
 *   survey      where the texts are, which languages there are and how far each has got, and what is still written in the code itself. No model call
 *   translate   what is missing, into the languages asked (or every one the project has), written into the catalogs, slice after slice until nothing is
 *               missing, however much that is (what one change cannot hold is committed as a layer: agent/tools.ts put). Only what is missing: a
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
import { countForms, isRtl, languageOf, nameOf, sameLanguage, tagOf } from "./langs.js";
import { GUIDE_PATH, guideFor, learn, readGuide, study, writeGuide, type Guide, type GuideInput, type Looked } from "./guide.js";
import type { Pair } from "./fit.js";
import { pagesIn, tightSpots, usesOf, whereOf, type Use } from "./usage.js";
import { sameness, translate, type Item, type LanguageJob, type Stop } from "./translate.js";
import { CannotLocalize, SEP, isForms, textOf, type Unit, type Value } from "./units.js";

export interface LocalizeHost {
  /** Every file, as the work stands. */
  paths(): Promise<string[]>;
  /** A file as the work stands, or null. */
  read(path: string): Promise<string | null>;
  /** The same before this job changed anything. */
  before(path: string): Promise<string | null>;
  /** Keeps the new texts of files, staged or committed as a layer; says which were not kept, and why. `say`: the layer's message. */
  put(files: readonly NewText[], say: string): Promise<{ refused: Array<{ path: string; why: string }>; committed: boolean }>;
  /** The files this job has changed so far. */
  changed(): ReadonlySet<string>;
  /** How far this call has got, kept with the job: a call picked up after a restart goes on from it. */
  progress: Progress;
  /** Between two slices: what is done is saved. A driver that works in short steps stops here and calls again. */
  pause(): Promise<void>;
  /** The job's money is out: it waits for more and then goes on with this call. Without it the call ends with what it has. */
  broke?: () => never;
  /** The words people see that the project's index knows of, with where they are. */
  texts(): Promise<readonly StoredText[]>;
  /** What the project declares it is built with. */
  deps(): Promise<readonly string[]>;
  /** What the product is, in a line. */
  about(): Promise<string | undefined>;
  /** What the project goes by, to keep out of what is searched for. */
  name: string;
  /** All that is known of the product: what its index, its owner and its parts say. */
  product(): Promise<string>;
  /** The code of the whole project that shows words, by path, as the work stands; empty when it could not be had. */
  sources(): Promise<ReadonlyMap<string, string>>;
  /** Looks a question up on the web. */
  lookUp?: (question: string) => Promise<Looked | null>;
  /** The languages this job has put words in, and the pages of the app they show on: what is looked at in the running app (agent/fit.ts). */
  did(o: { tags: readonly string[]; pages: readonly string[] }): void;
  model: ModelCtx;
  beat?: () => Promise<void>;
  now: () => number;
}
export interface NewText { path: string; text: string }
/** Plain data: it is kept in the job's checkpoint. */
export interface Progress {
  /** The languages finished; for `redo` also "tag\tcatalog", the files finished in one that is not. */
  done: string[];
  /** Strings that failed twice ("tag\tcatalog\tid"): not asked again by this call. */
  skip: string[];
  words: Record<string, number>;
  files: string[];
  fresh: string[];
  /** What was not right, for the result: the first few, and how many. */
  bad: string[];
  failed: number;
  layers: number;
  /** The languages the guide was made or tried for, whether the study was, and the guide itself where the project would not take the file. */
  guided?: string[];
  studied?: boolean;
  guide?: Guide;
}
export const newProgress = (): Progress => ({ done: [], skip: [], words: {}, files: [], fresh: [], bad: [], failed: 0, layers: 0 });

interface LocalizeResult { ok: boolean; content: string; data?: string; }

/** A slice: the most strings asked for before they are written and kept, all languages together, and how long it goes on asking. */
const SLICE_STRINGS = 6000;
const SLICE_MS = 4 * 60_000;
/** Each is a read from GitHub, which counts them by the hour: a survey is asked for more than once in a job. */
const COPIES_READ_MAX = 600;
const CATALOGS_SURVEYED = 200;
const BAD_SHOWN = 24;
const SKIP_KEPT = 3000;
const TEXTS_MAX = 100;
const SHOWN_FILES = 25;
/** A handful of new strings is not worth looking a language up for: what the project already says is the guide then. */
const LOOKED_UP_FROM = 15;
const PAGES_MAX = 6;
const SPOTS_SHOWN = 20;

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : typeof v === "string" && v.trim() ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);
const no = (content: string): LocalizeResult => ({ ok: false, content });
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

async function pooled<T, R>(items: readonly T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i; i += 1; out[k] = await f(items[k]!); } }));
  return out;
}

// ----------------------------------------------------- a catalog, opened

interface Open { c: Catalog; tag: string; units: Unit[]; counted: Set<string>; /** The base's texts before this job, by id. */ was: Map<string, string>; inside: string[] }
interface Shut { c: Catalog; why: string }
type Reads = Pick<LocalizeHost, "read" | "before">;

async function open(host: Reads, c: Catalog, from: string): Promise<Open | Shut> {
  if (!c.format) return { c, why: "this cannot write that kind of file" };
  try {
    const text = await host.read(c.base.path);
    if (text === null) return { c, why: "it could not be read" };
    const o = { path: c.base.path, locale: c.base.locale || from, source: true };
    const units = c.format.read(text, o).filter((u) => needsWords(u.text));
    const before = await host.before(c.base.path).catch(() => null);
    let was = new Map<string, string>();
    if (before !== null && before !== text) try { was = new Map(c.format.read(before, o).map((u) => [u.id, textOf(u.text)])); } catch { /* what was there could not be read: nothing to compare with */ }
    return { c, tag: tagOf(c.base.locale) ?? from, units, counted: new Set(units.filter((u) => isForms(u.text)).map((u) => u.id)), was, inside: c.format.languages?.(text) ?? [] };
  } catch (err) {
    if (err instanceof CannotLocalize) return { c, why: err.message };
    return { c, why: err instanceof Error && err.name === "Refused" ? err.message : "it could not be read" };
  }
}
const isOpen = (x: Open | Shut): x is Open => "units" in x;

interface Side { copy: Copy; isNew: boolean; units: Map<string, Unit>; /** The copy's own texts before this job. */ was: Map<string, string> }
/** The copy of a catalog in a language: as it is, or where it would go. */
async function side(host: Reads, o: Open, tag: string): Promise<Side> {
  const { c } = o;
  const inside = o.inside.find((l) => sameLanguage(l, tag));
  const there = c.whole ? (inside ? { path: c.base.path, locale: inside } : undefined) : copyIn(c, tag);
  const copy = there ?? newCopy(c, tag);
  const text = there ? await host.read(copy.path) : c.whole ? null : await host.read(copy.path).catch(() => null);
  if (text === null) return { copy, isNew: true, units: new Map(), was: new Map() };
  const units = (t: string) => c.format!.read(t, { path: copy.path, locale: copy.locale, source: false, counted: o.counted });
  let was = new Map<string, string>();
  if (o.was.size) { const before = await host.before(copy.path).catch(() => null); if (before !== null) try { was = new Map(units(before).map((u) => [u.id, textOf(u.text)])); } catch { /* as above */ } }
  return { copy, isNew: !there, units: new Map((text.trim() ? units(text) : []).map((u) => [u.id, u])), was };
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
  const opened = await pooled(catalogs.slice(0, CATALOGS_SURVEYED), 8, (c) => open(host, c, from));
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

  const changed = host.changed();
  const held = new Set(good.filter((o) => /\.(?:strings|xcstrings|pot?)$/i.test(o.c.base.path)).flatMap((o) => o.units.flatMap((u) => [u.key, ...(isForms(u.text) ? Object.values(u.text) : [u.text])])));
  const code = inCode(await host.texts().catch(() => []), catalogs, held);
  const files = [...code].filter(([p]) => !changed.has(p));
  const n = files.reduce((k, [, t]) => k + t.length, 0);
  if (n) {
    lines.push("", `Written in the code itself, in no catalog: about ${plural(n, "text")} in ${plural(files.length, "file")}${code.size > files.length ? " (files you have changed are not counted)" : ""}:`);
    for (const [p, t] of files.slice(0, SHOWN_FILES)) lines.push(`- ${p} (${t.length}): ${t.slice(0, 3).map((x) => JSON.stringify(x.length > 50 ? `${x.slice(0, 49)}…` : x)).join(", ")}`);
    if (files.length > SHOWN_FILES) lines.push(`- and ${files.length - SHOWN_FILES} more files`);
  }
  const sources = await host.sources().catch(() => new Map<string, string>());
  const { spots, sides } = await tightSpots(sources, good.flatMap((o) => o.units.map((u) => u.key)));
  if (spots.length) {
    lines.push("", `Components that will not grow with longer words: ${plural(spots.length, "place")}. Mend them in this job, in the shared component where there is one:`);
    for (const t of spots.slice(0, SPOTS_SHOWN)) lines.push(`- ${t.path}:${t.line} ${t.role} (${t.key}): ${t.why}`);
    if (spots.length > SPOTS_SHOWN) lines.push(`- and ${spots.length - SPOTS_SHOWN} more`);
  }
  if (sides.length && langs.some(isRtl)) lines.push("", `Styles that say left and right, for ${langs.filter(isRtl).map(nameOf).join(", ")} to turn to start and end: ${sides.slice(0, 12).map((x) => `${x.path} (${x.n})`).join(", ")}${sides.length > 12 ? ` and ${sides.length - 12} more files` : ""}.`);
  const guide = readGuide(await host.read(GUIDE_PATH).catch(() => null));
  if (guide) lines.push("", `How it is worded is written down in ${GUIDE_PATH}, for ${Object.keys(guide.languages).map(nameOf).join(", ") || "no language yet"}.`);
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
  time: "No answer came in the time there was.",
};

/** What the file, read again, does not say as it was put in. */
function misread(o: Open, copy: Copy, text: string, values: ReadonlyMap<string, Value>): string[] {
  const flat = (s: string) => (o.c.format!.means?.(s) ?? s).replace(/\s+/g, " ").trim();
  const got = new Map(o.c.format!.read(text, { path: copy.path, locale: copy.locale, source: false, counted: o.counted }).map((u) => [u.id, u.text]));
  const same = (g: Value | undefined, v: Value): boolean => {
    if (g === undefined) return false;
    if (!isForms(v)) return !isForms(g) && flat(g) === flat(v);
    // gettext has no place for the "other" of a language whose whole numbers never take it.
    return isForms(g) && Object.entries(v).every(([f, t]) => (f === "other" && Object.keys(v).length > 2) || flat(g[f as keyof typeof g] ?? "") === flat(t));
  };
  return [...values].flatMap(([id, v]) => (same(got.get(id), v) ? [] : [id]));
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

const SAME = "\u0004";
interface Part { o: Open; s: Side; need: Unit[] }
/** A language under way: what its files still need, and what the project already says in it. */
interface Work { tag: string; parts: Part[]; said: Map<string, Value>; known: Array<{ from: string; to: string }> }

async function begin(host: LocalizeHost, good: readonly Open[], tag: string, from: string, w: Want, problems: Set<string>): Promise<Work> {
  const p = host.progress;
  const skip = new Set(p.skip.filter((x) => x.startsWith(`${tag}\t`)));
  const parts = (await pooled(good, 8, async (o): Promise<Part | null> => {
    try {
      const s = await side(host, o, tag);
      const whole = w.redo && p.done.includes(`${tag}\t${o.c.base.path}`);
      return { o, s, need: whole ? [] : due(o, s, tag, w).filter((u) => !skip.has(`${tag}\t${o.c.base.path}\t${u.id}`)) };
    } catch (err) {
      // GitHub not answering is not the file's fault: the call ends and is made again, and nothing is passed over.
      if (!(err instanceof CannotLocalize) && (err as { name?: string })?.name !== "Refused") throw err;
      problems.add(`${nameOf(tag)}, the copy of ${o.c.base.path}: ${err instanceof Error ? err.message : "it could not be read"}`);
      return null;
    }
  })).filter((x): x is Part => x !== null);
  // What the project already says in this language: the same words again are not asked for.
  const said = new Map<string, Value>();
  const known: Work["known"] = [];
  for (const { o, s, need } of parts) {
    const missing = new Set(need.map((u) => u.id));
    for (const u of o.units) {
      const have = s.units.get(u.id)?.text;
      if (have === undefined || missing.has(u.id) || !textOf(have).trim()) continue;
      const k = sameness(u);
      if (!said.has(k) && !problemsWith(u.text, have, tag, { again: true, from }).length) said.set(k, have);
      if (typeof u.text === "string" && typeof have === "string") known.push({ from: u.text, to: have });
    }
  }
  return { tag, parts, said, known };
}

async function put(host: LocalizeHost, catalogs: readonly Catalog[], tags: readonly string[], from: string, w: Want, style: string | undefined, paths: readonly string[]): Promise<LocalizeResult> {
  const opened = await pooled(catalogs, 8, (c) => open(host, c, from));
  const good = opened.filter(isOpen);
  const shut = opened.filter((x): x is Shut => !isOpen(x));
  if (!good.length) return no(`Nothing here can be translated in place: ${shut.map((s) => `${s.c.base.path}: ${s.why}`).slice(0, 5).join("; ")}. Hand its strings over in texts and write the files yourself.`);

  const p = host.progress;
  const problems = new Set(shut.map((s) => `${s.c.base.path}: ${s.why}`));
  const waiting = tags.filter((t) => !p.done.includes(t));
  const work: Work[] = [];
  const todoOf = (x: Work): number => x.parts.reduce((n, y) => n + y.need.length, 0);
  let about: string | undefined;
  let asked = false;
  let uses = new Map<string, Use[]>();
  let guide: Guide | null = p.guide ?? readGuide(await host.read(GUIDE_PATH).catch(() => null));
  const keep = async (g: Guide): Promise<void> => {
    guide = g;
    const kept = await host.put([{ path: GUIDE_PATH, text: writeGuide(g) }], "Write down how the product is worded in each language");
    // A project that will not have the file still gets its words from it, in this call.
    if (kept.refused.length) p.guide = g; else if (!p.files.includes(GUIDE_PATH)) p.files.push(GUIDE_PATH);
  };
  /** What is not known yet about how the product is worded in these languages, found out and kept, a few languages at a time (guide.ts). */
  const prepare = async (langs: ReadonlyArray<{ tag: string; known: ReadonlyArray<{ from: string; to: string }> }>): Promise<void> => {
    const input = async (): Promise<GuideInput> => ({
      from, name: host.name, product: await host.product().catch(() => about ?? ""), candidates: saidMost(good.flatMap((o) => o.units), uses), ...(style ? { style } : {}),
      said: (tag) => langs.find((l) => l.tag === tag)?.known ?? [], ...(host.lookUp ? { lookUp: host.lookUp } : {}),
    });
    if (!langs.length) return;
    p.guided ??= [];
    if (!guide && !p.studied) {
      const r = await study(host.model, await input());
      if (r.ok) await keep(r.guide); else if (r.reason === "budget" && host.broke) { await host.pause(); host.broke(); }
      p.studied = true;
      await host.pause();
    }
    for (;;) {
      const need = langs.map((l) => l.tag).filter((t) => !p.guided!.includes(t) && !guideFor(guide, t));
      if (!guide || !need.length) return;
      const r = await learn(host.model, await input(), guide, need, tags.length);
      if (Object.keys(r.guide.languages).length > Object.keys(guide.languages).length) await keep(r.guide);
      if (r.stopped === "budget" && host.broke) { await host.pause(); host.broke(); }
      p.guided!.push(...r.done);
      if (host.beat) await host.beat();
      await host.pause();
    }
  };
  let stopped: Stop | undefined;

  while (!stopped) {
    // Languages in the order asked, as many as fill a slice: one that is finished is worth more than three half done.
    while (waiting.length && work.reduce((n, x) => n + todoOf(x), 0) < SLICE_STRINGS) {
      const x = await begin(host, good, waiting.shift()!, from, w, problems);
      if (todoOf(x)) work.push(x); else p.done.push(x.tag);
    }
    // Looked at in the running app even when nothing was missing: the words may be there and the components still not hold them.
    if (!asked) {
      asked = true;
      about = await host.about().catch(() => undefined);
      const sources = await host.sources().catch(() => new Map<string, string>());
      uses = await usesOf(sources, good.flatMap((o) => o.units.map((u) => u.key)));
      host.did({ tags, pages: pagesIn(sources, from, PAGES_MAX) });
    }
    if (!work.length) break;

    await prepare(work.filter((x) => todoOf(x) >= LOOKED_UP_FROM));

    let room = SLICE_STRINGS;
    const slice = work.map((x) => {
      const ready = new Map<string, Value>();
      const items: Item[] = [];
      x.parts.forEach((y, i) => y.need.forEach((u) => {
        const again = w.redo ? undefined : x.said.get(sameness(u));
        if (again !== undefined) ready.set(`${i}${SAME}${u.id}`, again);
        else if (room > 0) {
          room -= 1;
          const note = [whereOf(uses.get(u.key)), u.note ?? ""].filter(Boolean).join(". ");
          items.push({ id: `${i}${SAME}${u.id}`, key: u.key, text: u.text, ...(note ? { note } : {}) });
        }
      }));
      return { x, ready, items };
    });
    const jobs: LanguageJob[] = slice.filter((y) => y.items.length).map((y) => { const g = guideFor(guide, y.x.tag); return { tag: y.x.tag, items: y.items, known: y.x.known, ...(g ? { guide: g } : {}) }; });
    const res = jobs.length ? await translate(host.model, {
      from, jobs, ...(about ? { about } : {}), ...(style ? { style } : {}), ...(host.beat ? { beat: host.beat } : {}), until: host.now() + SLICE_MS, now: host.now,
    }) : { languages: [], stopped: undefined };
    const got = new Map(res.languages.map((l) => [l.tag, l]));

    // Every file of the slice written out, a file that several languages share one after the other.
    const texts = new Map<string, string>();
    const wrote: Array<{ x: Work; y: Part; ids: Set<string>; path: string }> = [];
    let moved = 0;
    for (const { x, ready } of slice) {
      const l = got.get(x.tag);
      const leave = (y: Part, id: string, key: string, why: string) => {
        y.need = y.need.filter((u) => u.id !== id);
        if (p.skip.length < SKIP_KEPT) p.skip.push(`${x.tag}\t${y.o.c.base.path}\t${id}`);
        if (p.bad.length < BAD_SHOWN) p.bad.push(`${nameOf(x.tag)} ${key}: ${why}`);
        p.failed += 1;
        moved += 1;
      };
      for (const f of l?.failed ?? []) leave(x.parts[Number(f.item.id.slice(0, f.item.id.indexOf(SAME)))]!, f.item.id.slice(f.item.id.indexOf(SAME) + 1), f.item.key, f.why);
      const values = new Map([...ready, ...(l?.done ?? [])]);
      for (const [i, y] of x.parts.entries()) {
        const mine = new Map([...values].flatMap(([id, v]) => (id.slice(0, id.indexOf(SAME)) === String(i) ? [[id.slice(id.indexOf(SAME) + 1), v] as const] : [])));
        if (!mine.size) continue;
        const { c } = y.o;
        const { copy } = y.s;
        // It is not tried again, whatever comes of it: a file that cannot be written now cannot be written next time.
        const drop = (why: string) => { problems.add(`${copy.path}: ${why}`); y.need = []; moved += 1; };
        try {
          const base = texts.get(c.base.path) ?? (await host.read(c.base.path)) ?? "";
          const target = c.whole ? base : texts.get(copy.path) ?? (y.s.isNew ? null : await host.read(copy.path));
          const write = () => c.format!.write({ base, basePath: c.base.path, baseLocale: c.base.locale || from, target, path: copy.path, locale: copy.locale, values: mine });
          let next = write();
          // One string this file cannot hold as it was put does not cost it the others.
          const odd = misread(y.o, copy, next, mine);
          if (odd.length && odd.length < mine.size) {
            for (const id of odd) { mine.delete(id); leave(y, id, y.need.find((u) => u.id === id)?.key ?? id, "it did not read back from the file as it was put in. Write it yourself"); }
            next = write();
          }
          if (odd.length && misread(y.o, copy, next, mine).length) { drop("what was written did not read back the same, so it was not kept. Hand its strings over in texts and write it yourself"); continue; }
          texts.set(copy.path, next);
          wrote.push({ x, y, ids: new Set(mine.keys()), path: copy.path });
        } catch (err) {
          if (!(err instanceof CannotLocalize) && (err as { name?: string })?.name !== "Refused") throw err;
          drop((err as Error).message);
        }
      }
    }
    if (texts.size) {
      const kept = await host.put([...texts].map(([path, text]) => ({ path, text })), `Translate into ${[...new Set(wrote.map((y) => nameOf(y.x.tag)))].slice(0, 6).join(", ")}`);
      if (kept.committed) p.layers += 1;
      const refused = new Map(kept.refused.map((f) => [f.path, f.why]));
      for (const { x, y, ids, path } of wrote) {
        moved += ids.size;
        const why = refused.get(path);
        if (why !== undefined) { problems.add(`${path}: ${why}`); y.need = []; continue; }
        for (const u of y.need) if (ids.has(u.id) && typeof u.text === "string") { const v = got.get(x.tag)?.done.get(`${x.parts.indexOf(y)}${SAME}${u.id}`); if (typeof v === "string") x.known.push({ from: u.text, to: v }); }
        y.need = y.need.filter((u) => !ids.has(u.id));
        p.words[x.tag] = (p.words[x.tag] ?? 0) + ids.size;
        if (y.s.isNew && !p.fresh.includes(x.tag)) p.fresh.push(x.tag);
        y.s.isNew = false;
        if (!p.files.includes(path)) p.files.push(path);
      }
    }
    for (const x of [...work]) {
      if (w.redo) for (const y of x.parts) { const k = `${x.tag}\t${y.o.c.base.path}`; if (!y.need.length && !p.done.includes(k)) p.done.push(k); }
      if (!todoOf(x)) { p.done.push(x.tag); work.splice(work.indexOf(x), 1); }
    }
    if (res.stopped === "budget" && host.broke) { await host.pause(); host.broke(); }
    // The time was up and something came of it: another slice. Nothing came of it: another would be the same.
    if (res.stopped && (res.stopped !== "time" || !moved)) stopped = res.stopped;
    // A redone file is asked for whole or not at all, so it is not left in the middle.
    const middle = w.redo && work.some((x) => x.parts.some((y) => y.need.length && y.need.length < y.o.units.filter((u) => named(u, w.keys)).length));
    if (!stopped && (work.length || waiting.length) && !middle) await host.pause();
  }

  const left = work.reduce((n, x) => n + todoOf(x), 0);
  const written = Object.values(p.words).reduce((a, b) => a + b, 0);
  const lines = tags.slice(0, 80).map((tag) => {
    const x = work.find((y) => y.tag === tag);
    const n = p.words[tag] ?? 0;
    return `${nameOf(tag)} (${tag}): ${n ? plural(n, "string") : x || waiting.includes(tag) ? "none yet" : "nothing was missing"}${x ? `, ${todoOf(x)} not reached` : waiting.includes(tag) ? ", not reached" : ""}.`;
  });
  if (p.files.length) lines.push(`Files: ${p.files.slice(0, 20).join(", ")}${p.files.length > 20 ? ` and ${p.files.length - 20} more` : ""}.`);
  for (const b of p.bad) lines.push(`Not right, so left as it was: ${b}`);
  if (p.failed > p.bad.length) lines.push(`and ${p.failed - p.bad.length} more like that`);
  for (const x of [...problems].slice(0, 12)) lines.push(`Not done: ${x}.`);
  // Known to every language now, those that were done before this call too.
  const todo = after(good.map((o) => o.c), p.fresh, tags, paths);
  const say = [
    written ? `Translated ${plural(written, "string")} into ${plural(Object.keys(p.words).length, "language")}: ${p.layers ? "on the job's branch, to be checked with the rest when you are done" : "staged, not committed"}. Each keeps its placeholders, tags and counted forms.`
      : left || waiting.length || p.failed || problems.size ? "Nothing was translated." : "Nothing was missing: every string has its translation.",
    ...(stopped ? [STOPS[stopped]] : []),
    ...(p.failed ? [`${plural(p.failed, "string")} did not pass and ${p.failed === 1 ? "is" : "are"} left out, so the app falls back for ${p.failed === 1 ? "it" : "them"}: say so in your summary, or call translate again with those keys.`] : []),
    ...(todo.length ? [`Still yours:\n${todo.map((t) => `- ${t}`).join("\n")}`] : []),
  ].join(" ");
  return { ok: written > 0 || (!left && !waiting.length && !p.failed && !problems.size), content: say, data: lines.join("\n") };
}

/** The words the screens say most, short ones, each with how many texts have it and what it stands on: what the study chooses from. */
function saidMost(units: readonly Unit[], uses: ReadonlyMap<string, Use[]>): string[] {
  const all = units.flatMap((u) => { const t = textOf(u.text).trim(); return t ? [{ key: u.key, t, flat: ` ${t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} ` }] : []; });
  const by = new Map<string, { say: string; n: number; roles: Set<string> }>();
  for (const x of all) {
    if (x.t.length > 32 || x.t.split(/\s+/).length > 3 || /[{}<>%$]/.test(x.t)) continue;
    const had = by.get(x.flat) ?? by.set(x.flat, { say: x.t, n: 0, roles: new Set() }).get(x.flat)!;
    for (const u of uses.get(x.key) ?? []) if (u.role) had.roles.add(u.role);
  }
  const list = [...by].slice(0, 600);
  // Each found by its first word, so a text is gone over once and not once for every one of them.
  const first = new Map<string, string[]>();
  for (const [w] of list) { const f = w.split(" ")[1]!; (first.get(f) ?? first.set(f, []).get(f)!).push(w); }
  for (const { flat } of all.slice(0, 5000)) {
    const here = new Set<string>();
    let at = 0;
    for (const word of flat.slice(1, -1).split(" ")) { for (const w of first.get(word) ?? []) if (flat.startsWith(w, at)) here.add(w); at += word.length + 1; }
    for (const w of here) by.get(w)!.n += 1;
  }
  const weight = (x: { n: number; roles: Set<string> }) => x.n + (["button", "tab", "menu item"].some((r) => x.roles.has(r)) ? 3 : 0);
  return list.map(([, x]) => x).sort((a, b) => weight(b) - weight(a)).slice(0, 120).map((x) => `${x.say} (${x.n}${x.roles.size ? `, ${[...x.roles].slice(0, 2).join(", ")}` : ""})`);
}

/** Every string of the catalogs with what these languages say for it, as the work stands: what the running app is looked at with. */
export async function pairsOf(host: Pick<LocalizeHost, "paths" | "read">, tags: readonly string[]): Promise<Pair[]> {
  const catalogs = findCatalogs(await host.paths());
  const from = sourceOf(catalogs);
  const reads: Reads = { read: host.read, before: async () => null };
  const out: Pair[] = [];
  for (const o of (await pooled(catalogs, 8, (c) => open(reads, c, from))).filter(isOpen)) {
    const to = new Map<string, Record<string, Value>>(o.units.map((u) => [u.id, {}]));
    await pooled(tags, 4, async (tag) => { const s = await side(reads, o, tag).catch(() => null); for (const u of o.units) { const v = s?.units.get(u.id)?.text; if (v !== undefined && textOf(v).trim()) to.get(u.id)![tag] = v; } });
    out.push(...o.units.map((u) => ({ key: u.key, source: u.text, to: to.get(u.id)! })));
  }
  return out;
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
  const guide = readGuide(await host.read(GUIDE_PATH).catch(() => null));
  const r = await translate(host.model, { from, jobs: tags.map((tag) => { const g = guideFor(guide, tag); return { tag, items, known: [], ...(g ? { guide: g } : {}) }; }), ...(about ? { about } : {}), ...(style ? { style } : {}), ...(host.beat ? { beat: host.beat } : {}), until: host.now() + SLICE_MS, now: host.now });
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
