/**
 * WHERE THE PROJECT'S WORDS STAND: READ FROM ITS CODE, ALL OF IT, WITH NO MODEL (docs/localize.md).
 *
 *   isSource(path)          the files worth reading for this: components, pages, layouts, styles and the code beside them
 *   usesOf(files, keys)     for each text's key, what it is on the screen (a button, a tab, a placeholder) and the file and line that show it. "Open" on a
 *                           button and "Open" as a state are two words in most languages, and only the code tells which this is
 *   tightSpots(files, …)    what will not give when the words get longer: a fixed width on a button, one line only, words cut with "…"; and the styles that
 *                           say left and right where a right-to-left language needs start and end
 *   pagesIn(files, from)    the pages that can be opened without knowing anything (no id in the address), home first
 *
 * There can be megabytes of code, and this is the thread that answers everyone: the first two let go of it between files.
 */
import { isTestPath } from "../project/lang.js";

export interface Use { role: string; path: string; line: number }
export interface Tight { path: string; line: number; key: string; role: string; why: string }

const SOURCE = /\.(?:tsx?|jsx?|vue|svelte|astro|html?|erb|hbs|ejs|twig|php|swift|kt|dart|xml|xib|storyboard|css|scss|sass|less)$/i;
const NOT_SOURCE = /(?:^|\/)(?:node_modules|dist|build|out|vendor|coverage|Pods|\.next|\.git)\/|\.(?:min|bundle|d)\.[a-z]+$|\.stories\./i;
const STYLES = /\.(?:css|scss|sass|less)$/i;
export const isSource = (path: string): boolean => SOURCE.test(path) && !NOT_SOURCE.test(path) && !isTestPath(path);

const USES_KEPT = 3;
const TIGHT_KEPT = 200;
/** Looked at in one file: past this it is a table and not a screen. */
const PLACES_MAX = 5000;
const yieldNow = () => new Promise<void>((r) => setImmediate(r));

/** What a component is called, to what it is on the screen. The first that fits. */
const ROLES: ReadonlyArray<readonly [RegExp, string]> = [
  [/tab(?!le)/i, "tab"], [/button|btn|cta|fab$|pressable|touchable|submit/i, "button"], [/menu ?item|option|dropdown/i, "menu item"], [/badge|chip|pill|tag$/i, "badge"],
  [/toast|alert|snack|banner|notice|error/i, "message"], [/tooltip|popover/i, "tooltip"], [/^h[1-6]$|title|heading|header|legend/i, "heading"],
  [/^t[hd]$|column|cell/i, "table cell"], [/label/i, "label"], [/^a$|link|nav/i, "link"], [/^p$|paragraph|description/i, "text"],
];
const ATTRIBUTES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:placeholder|android:hint|hint\w*)$/i, "placeholder"], [/^(?:aria-label|accessibilityLabel|alt|contentDescription|android:contentDescription)$/i, "read aloud only"],
  [/^title$/i, "title"], [/label/i, "label"], [/^(?:help|helper|description|subtitle)\w*$/i, "help text"],
];
const roleOf = (name: string, from: ReadonlyArray<readonly [RegExp, string]>): string => from.find(([re]) => re.test(name))?.[1] ?? "";

interface Around { name: string; attribute: string; opening: string }
/** The name that stands right before a bracket at `end`: the last word, from its first capital on. Walked, for it is asked of every bracket around every text. */
function nameBefore(before: string, end: number): { name: string; at: number } | null {
  const from = Math.max(0, end - 60);
  let to = end;
  while (to > from && /\s/.test(before[to - 1]!)) to -= 1;
  let at = to;
  while (at > from && /\w/.test(before[at - 1]!)) at -= 1;
  while (at < to && !/[A-Z]/.test(before[at]!)) at += 1;
  return to - at < 3 ? null : { name: before.slice(at, to), at };
}
/** The calls a place is inside of, nearest first: `Button(onClick = {}) { Text(` is Text, then Button. */
function callsAround(before: string): Array<{ name: string; at: number }> {
  const out: Array<{ name: string; at: number }> = [];
  let round = 0;
  let curly = 0;
  /** Where the bracket that each ")" closes was opened; -1 when that is further back than this looks. */
  const opened = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < before.length; i += 1) if (before[i] === "(") open.push(i); else if (before[i] === ")") opened.set(i, open.pop() ?? -1);
  for (let i = before.length - 1; i >= 0 && out.length < 4; i -= 1) {
    const c = before[i]!;
    if (c === ")") round += 1;
    else if (c === "}") curly += 1;
    else if (c === "(" && round > 0) round -= 1;
    else if (c === "{" && curly > 0) curly -= 1;
    else if (c === "(" || c === "{") {
      let end = i;
      // A block after a call's own brackets is the call's: Button(…) { here }.
      if (c === "{") {
        const j = before.slice(0, i).trimEnd().length - 1;
        if (before[j] === ")") end = opened.get(j)!;
      }
      const call = nameBefore(before, end);
      if (call && !/^(?:NSLocalizedString|Localized\w*|String)$/.test(call.name)) out.push(call);
    }
  }
  return out;
}
/** The tags a place is inside of, or in the opening of, nearest first. */
function tagsAround(before: string): Array<{ name: string; at: number }> {
  const open: Array<{ name: string; at: number }> = [];
  for (const m of before.matchAll(/<(\/?)([A-Za-z][\w.:-]*)(?=[\s>/])|(?<!=)\/>/g)) {
    if (m[2] === undefined) open.pop();
    else if (m[1]) { const i = open.map((x) => x.name).lastIndexOf(m[2]); if (i >= 0) open.length = i; } else if (!/^(?:input|img|br|hr|meta|link|source)$/.test(open.at(-1)?.name ?? "")) open.push({ name: m[2], at: m.index }); else open[open.length - 1] = { name: m[2], at: m.index };
  }
  return open.reverse();
}
/**
 * What a place in the code is on: `<Button …>{t("pay")`, `Button("Pay")`, `<TextView android:text="@string/pay"`. A plain Text says nothing of itself, so what
 * it sits in is asked, a step or two out.
 */
function around(text: string, at: number): Around {
  const before = text.slice(Math.max(0, at - 700), at);
  const calls = callsAround(before);
  const tags = tagsAround(before);
  const byCall = !tags.length || (calls[0] !== undefined && calls[0].at > tags[0]!.at);
  const chain = (byCall ? calls : tags).slice(0, 3);
  if (!chain.length) return { name: "", attribute: "", opening: "" };
  const box = chain.find((c) => roleOf(c.name, ROLES)) ?? chain[0]!;
  // An attribute only while the nearest tag is still open; Vue writes a bound one with a colon.
  const attribute = /(?<![\w:.-])([\w:.-]+)\s*[=:]\s*(?:[{"'`]+\s*)?(?:[\w.$]*\(\s*["'`]?)?(?:@string\/)?$/.exec(before.slice(chain[0]!.at))?.[1]?.replace(/^(?:v-bind)?:/, "") ?? "";
  // The styles of a call may come after its words (SwiftUI's .frame, a Compose Modifier).
  return { name: box.name, attribute, opening: before.slice(box.at) + (byCall ? text.slice(at, at + 160) : /^[^<>]{0,300}/.exec(text.slice(at))?.[0] ?? "") };
}

/** The keys as code may write them, each to the keys it can mean: `settings.title`, `settings:title`, `title` under useTranslations("settings"). */
interface Index { exact: Map<string, string>; sentences: boolean }
function indexOf(keys: Iterable<string>): Index {
  const exact = new Map<string, string>();
  let sentences = false;
  for (const k of keys) { exact.set(k, k); if (/\s/.test(k)) sentences = true; }
  return { exact, sentences };
}
/** A counted key is asked for without its form: items_one is t("items"). */
const plain = (k: string): string => k.replace(/_(?:zero|one|two|few|many|other)$/, "");

interface Found { key: string; at: number }
function keysIn(text: string, index: Index): Found[] {
  const out: Found[] = [];
  const under = /(?:useTranslations?|getTranslations|useScopedI18n|getFixedT)\(\s*["'`]([\w.-]+)["'`]|keyPrefix:\s*["'`]([\w.-]+)["'`]/.exec(text);
  const prefix = under?.[1] ?? under?.[2];
  const add = (raw: string, at: number) => {
    const word = raw.replace(":", ".");
    const key = (prefix && index.exact.get(`${prefix}.${word}`)) || index.exact.get(word) || (raw.includes(":") ? index.exact.get(raw.slice(raw.indexOf(":") + 1)) : undefined);
    if (key) out.push({ key, at });
  };
  for (const m of text.matchAll(/["'`]([\w$][\w.:$/-]{1,119})["'`]/g)) add(m[1]!, m.index + 1);
  for (const m of text.matchAll(/(?:@(?:string|plurals)\/|\bR\.(?:string|plurals)\.|\b(?:l10n|loc|localizations|strings|S\.current|S\.of\(context\))!?\.|\.of\(context\)!?\.)(\w{2,120})/g)) add(m[1]!, m.index + m[0].length - m[1]!.length);
  // Apple's and gettext's keys are the words themselves.
  if (index.sentences) for (const m of text.matchAll(/"((?:[^"\\\n]|\\.){2,300})"/g)) if (/\s/.test(m[1]!)) add(m[1]!, m.index + 1);
  return out;
}

/** The line a place is on, by where the lines end. */
function lineAt(ends: readonly number[], at: number): number {
  let lo = 0, hi = ends.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (ends[mid]! < at) lo = mid + 1; else hi = mid; }
  return lo + 1;
}

/** Places found once and read by both of the below, a file at a time. */
interface Place extends Use { key: string; opening: string }
async function* places(files: ReadonlyMap<string, string>, keys: Iterable<string>): AsyncGenerator<Place> {
  const all = new Map<string, string[]>();
  const wanted = new Set(keys);
  for (const k of wanted) (all.get(plain(k)) ?? all.set(plain(k), []).get(plain(k))!).push(k);
  const index = indexOf([...all.keys(), ...[...all.values()].flat()]);
  for (const [path, text] of files) {
    if (STYLES.test(path)) continue;
    await yieldNow();
    const ends = [...text.matchAll(/\n/g)].map((m) => m.index);
    for (const f of keysIn(text, index).slice(0, PLACES_MAX)) {
      const a = around(text, f.at);
      const role = (a.attribute && roleOf(a.attribute, ATTRIBUTES)) || roleOf(a.name, ROLES);
      const line = lineAt(ends, f.at);
      for (const key of new Set([f.key, ...(all.get(f.key) ?? [])])) if (wanted.has(key)) yield { key, role, path, line, opening: a.opening };
    }
  }
}

export async function usesOf(files: ReadonlyMap<string, string>, keys: Iterable<string>): Promise<Map<string, Use[]>> {
  const out = new Map<string, Use[]>();
  for await (const p of places(files, keys)) {
    const had = out.get(p.key) ?? out.set(p.key, []).get(p.key)!;
    if (had.length < USES_KEPT && !had.some((u) => u.role === p.role && u.path === p.path)) had.push({ role: p.role, path: p.path, line: p.line });
  }
  return out;
}

/** What a text stands on, in a few words for whoever words it: "a button, in src/cart/Pay.tsx". */
export function whereOf(uses: readonly Use[] | undefined): string {
  if (!uses?.length) return "";
  const roles = [...new Set(uses.map((u) => u.role).filter(Boolean))];
  return `${roles.length ? `${roles.slice(0, 2).join(" and ")}, ` : ""}in ${uses[0]!.path}`;
}

/** What keeps a component from growing with its words, by how the platform says it. */
const FIXED: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<![\w-])(?:w|max-w|size)-(?:\d+(?:\.\d+)?|\[\d+(?:px|rem)\])(?![\w/-])/, "a fixed width"], [/(?<![\w-])(?:width|maxWidth)["']?\s*[:=]\s*[{"']*\d+(?:px)?["'},\s;]/, "a fixed width"],
  [/android:(?:layout_)?(?:width|maxWidth)="\d+dp"|\.frame\([^)]*\b(?:width|maxWidth):\s*\d|\.width\(\d+\.dp\)|\b(?:SizedBox|Container)\([^)]*width:\s*\d/, "a fixed width"],
  [/(?<![\w-])truncate(?![\w-])|text-ellipsis|line-clamp-1(?!\d)|textOverflow["']?\s*:|numberOfLines=\{1\}|TextOverflow\.(?:ellipsis|Ellipsis)|android:ellipsize/, "words cut short with …"],
  [/whitespace-nowrap|whiteSpace["']?\s*:\s*["']nowrap|android:(?:maxLines="1"|singleLine="true")|maxLines\s*[:=]\s*1\b|\.lineLimit\(1\)/, "one line only"],
];
/** Where room is short: long sentences wrap anywhere, and a page's text has a page to go on. */
const NARROW = new Set(["button", "tab", "badge", "label", "link", "menu item", "table cell", "heading"]);
const SIDES = /(?<![\w-])-?(?:[mp][lr]|left|right|border-[lr]|rounded-[lr]|text-(?:left|right))-(?:\d|\[|auto|px|sm|md|lg|xl|full)|(?<![\w-])text-(?:left|right)(?![\w-])|(?:margin|padding|border)-(?:left|right)\b|text-align:\s*(?:left|right)\b|(?:margin|padding)(?:Left|Right)\b|android:(?:layout_)?(?:margin|padding)(?:Left|Right)=/g;

export async function tightSpots(files: ReadonlyMap<string, string>, keys: Iterable<string>): Promise<{ spots: Tight[]; /** Files that say left and right, with how often. */ sides: Array<{ path: string; n: number }> }> {
  const spots: Tight[] = [];
  for await (const p of places(files, keys)) {
    if (spots.length >= TIGHT_KEPT) break;
    if (!NARROW.has(p.role)) continue;
    const why = [...new Set(FIXED.filter(([re]) => re.test(p.opening)).map(([, w]) => w))];
    if (why.length && !spots.some((s) => s.path === p.path && s.line === p.line)) spots.push({ path: p.path, line: p.line, key: p.key, role: p.role, why: why.join(", ") });
  }
  const sides = [...files].flatMap(([path, text]) => { const n = text.match(SIDES)?.length ?? 0; return n ? [{ path, n }] : []; }).sort((a, b) => b.n - a.n || (a.path < b.path ? -1 : 1));
  return { spots, sides };
}

const LOCALE_PART = /^\[{1,2}(?:\.{3})?(?:locale|lang|lng|language)\]{1,2}$|^:(?:locale|lang|lng)\??$/i;
/** `from`: the source language, for an address that begins with one (/[locale]/cart). */
export function pagesIn(files: ReadonlyMap<string, string>, from: string, max: number): string[] {
  const found = new Set<string>();
  const add = (raw: string) => {
    const parts = raw.split("/").filter((p) => p && !/^\(.*\)$/.test(p) && !p.startsWith("@")).map((p) => (LOCALE_PART.test(p) ? from : p));
    const route = `/${parts.join("/")}`;
    if (!/[[\]:*{}$]|^\/(?:api|_)/.test(route) && /^\/[\w./~-]*$/.test(route)) found.add(route);
  };
  for (const [path, text] of files) {
    const next = /(?:^|\/)app\/(.*?)(?:^|\/)?page\.[jt]sx?$/.exec(path) ?? /(?:^|\/)src\/routes\/(.*?)(?:^|\/)?\+page\.svelte$/.exec(path);
    if (next) add(next[1]!);
    const old = /^(?:src\/)?pages\/(.*?)\.(?:[jt]sx|vue|astro)$/.exec(path);
    if (old && !/(?:^|\/)_/.test(old[1]!)) add(old[1]!.replace(/(?:^|\/)index$/, ""));
    if (/<Route\b|createBrowserRouter|createRouter|useRoutes|RouterProvider/.test(text)) for (const m of text.matchAll(/\bpath\s*[:=]\s*(?:\{\s*)?["'`](\/[^"'`]*)["'`]/g)) add(m[1]!);
  }
  const deep = (r: string) => r.split("/").filter(Boolean).length;
  return [...found].sort((a, b) => deep(a) - deep(b) || (a < b ? -1 : 1)).slice(0, max);
}
