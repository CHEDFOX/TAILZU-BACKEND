/**
 * A KEY IN THE CODE, TAKEN OUT BY CODE (docs/code-safety.md). No model sees the value, is asked about it, or writes the line that replaces it.
 *
 *   keyOf(finding, text)      finds the value again, in memory. It is in no table and no state, and must not get into a log or an error either
 *   takeOut(path, text, key)  the text with the literal read from the environment, and the name of the setting; or why code cannot do it
 *   keySeen(...)              whether a value is out of the branch, which takes the value and every file of it: not whole, not in pieces, not written another way
 *   fileSeen(...)             the same for all that stood in a file of settings that is gone: under another name it is as open as it was
 *
 * Only a whole string literal of JavaScript, TypeScript or Python is replaced, where a value may stand, and of the first two only in a file that is proven to run under Node. Everything else is the person's: a wrong guess here
 * is a program that does not start, or a key sent to every visitor. The new line stops with a clear message when the setting is missing, so that nobody runs on without knowing.
 *
 * Pure.
 */
import { extOf, isEnvExample, languageOf } from "../project/lang.js";
import type { SecretPlace } from "../secrets/gitleaks.js";
import { fpOf } from "./ledger.js";
import { viewsOf } from "./place.js";
import { safetySecrets } from "./sweep/secrets.js";
import type { SafetyFinding } from "./types.js";

/** A value and where it stands: offsets into the text it was read from. */
export interface Key { value: string; from: number; to: number; kind: string }

const startsOf = (text: string): number[] => { const s = [0]; for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) s.push(i + 1); return s; };
const keyAt = (text: string, starts: readonly number[], p: SecretPlace): Key => {
  const from = starts[p.line - 1]! + p.from, to = starts[p.lineTo - 1]! + p.to;
  return { value: text.slice(from, to), from, to, kind: p.kind };
};

/** The key a finding is about, in this text. `path`: where the file was when it was found, which its fingerprint is made with. */
export function keyOf(f: Pick<SafetyFinding, "fp" | "path" | "line" | "rule">, text: string, path = f.path): Key | null {
  const starts = startsOf(text);
  // A reader named it: the setting's name is in the rule, and the literal stands behind that name.
  const named = /^read:(.*)$/.exec(f.rule ?? "")?.[1];
  if (named !== undefined) {
    const line = text.split("\n")[f.line - 1] ?? "";
    const at = named ? line.indexOf(named) + named.length : 0;
    if (named && at < named.length) return null;
    const m = /(["'`])((?:\\.|(?!\1)[^\\]){3,400})\1/.exec(line.slice(at));
    if (!m) return null;
    const from = starts[f.line - 1]! + at + m.index + 1;
    return { value: text.slice(from, from + m[2]!.length), from, to: from + m[2]!.length, kind: "a key" };
  }
  const n = new Map<string, number>();
  const own: SecretPlace[] = [];
  for (const p of safetySecrets(path, text, { every: true })) {
    const ordinal = n.get(p.rule) ?? 0;
    n.set(p.rule, ordinal + 1);
    if (p.rule !== f.rule) continue;
    if (fpOf({ cls: "secret.code", path, rule: p.rule, ordinal }) === f.fp) return keyAt(text, starts, p);
    own.push(p);
  }
  const near = own.find((p) => p.line === f.line) ?? (own.length === 1 ? own[0] : undefined);
  return near ? keyAt(text, starts, near) : null;
}

// ------------------------------------------------------------- is it gone

/** The text with literals that stand side by side made one: what is put together from pieces is still written out. Never more than some spaces between two of them. */
const joined = (text: string): string => text.replace(/(["'`])\s{0,200}(?:[+.]\s{0,200}|\\\n\s{0,200})?[bBrRuUfF]{0,2}["'`]/g, "");
const listed = (text: string): string => text.replace(/(["'`])\s{0,200},\s{0,200}["'`]/g, "");

const CODE = String.raw`(?:0x[0-9a-fA-F]{2}|\d{2,3})`;
const CODES = new RegExp(`(?:\\b(?:String\\s{0,9}\\.\\s{0,9})?fromCharCode\\s{0,9}\\(\\s{0,9})?(?<![\\w.])(${CODE}(?:\\s{0,9},\\s{0,9}${CODE}){2,})(?![\\w.])\\s{0,9},?\\s{0,9}(\\))?`, "g");
const letter = (n: number): string => (n > 31 && n < 127 ? String.fromCharCode(n) : "\u0000");
/** The text with what is written as numbers of letters written as letters: `%73`, `\x73`, `\u0073`, `chr(115)`, `[115, 107, ...]`. */
function spelled(text: string): string {
  if (!/%[0-9a-fA-F]{2}|\\[xu]|chr\(|,\s{0,9}(?:0x|\d{2})/.test(text)) return text;
  return text.replace(/%([0-9a-fA-F]{2})|\\x([0-9a-fA-F]{2})|\\u\{?(?:00)?([0-9a-fA-F]{2})\}?/g, (_m, a?: string, b?: string, d?: string) => letter(Number.parseInt((a ?? b ?? d)!, 16)))
    .replace(/\bchr\(\s{0,9}(\d{2,3})\s{0,9}\)/g, (_m, n: string) => `"${letter(Number(n))}"`)
    .replace(CODES, (_m, list: string) => `"${list.split(",").map((n) => letter(Number(n))).join("")}"`);
}

const escaped = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A value that is a word like others counts only where it is a value: "sunflower" may be a flower somewhere else. */
const WORDLIKE = /^(?:[a-z]+|[A-Z]?[a-z]+\d{0,4}|[A-Z_]+)$/;

/** Whether a text has a value in it: whole, in pieces side by side, or written another way. */
export function holdsKey(text: string, value: string): boolean {
  const whole = value.trim();
  if (whole.length < 3) return false;
  const plain = spelled(text);
  const all = [text, joined(text), listed(text), ...(plain === text ? [] : [plain, joined(plain), listed(plain)])];
  if (WORDLIKE.test(whole)) { const re = new RegExp(`(?:["'\`]|[=:]\\s{0,8})${escaped(whole)}(?![\\w-])`); return all.some((t) => t.includes(whole) && re.test(t)); }
  const b = Buffer.from(whole, "utf8");
  const other = whole.length < 8 ? [] : [b.toString("base64").replace(/=+$/, ""), b.toString("base64url"), b.toString("hex"), b.toString("hex").toUpperCase(), [...whole].reverse().join(""), encodeURIComponent(whole)];
  return all.some((t) => t.includes(whole) || other.some((o) => t.includes(o)));
}

/** So long a piece of a key is no accident. */
const PIECE = 8;
/** Whether the strings on these lines have a good part of the value between them, wherever each of them stands. */
export function piecesIn(text: string, lines: ReadonlySet<number>, value: string): boolean {
  const whole = value.trim();
  if (whole.length < 6) return false;
  const has = new Uint8Array(whole.length);
  const all = text.split("\n");
  for (const n of lines) {
    for (const m of (all[n - 1] ?? "").slice(0, 20_000).matchAll(/(["'`])((?:\\.|(?!\1)[^\\]){3,400})\1/g)) {
      const at = whole.indexOf(m[2]!);
      if (at < 0) continue;
      if (m[2]!.length >= Math.min(PIECE, Math.ceil(whole.length / 2))) return true;
      has.fill(1, at, at + m[2]!.length);
    }
  }
  return has.reduce((a, x) => a + x, 0) >= whole.length * 0.6;
}

/** Goes through every file of the branch for a value. `at`: a file that has it. `all`: every file that can hold code was read. */
export type KeySearch = (value: string) => Promise<{ at: string | null; all: boolean }>;
export type KeySeen = { state: "gone" } | { state: "unknown" } | { state: "here"; path: string };

/**
 * Whether the key of a finding is out of the code. `found`: the text it was found in. `now`: that file as it is (null: deleted). `written`: the files the branch changed, with its lines.
 * Without the value nobody can say that it is gone, whatever the file looks like now; and a key that is still in a file nobody touched is a key in the code.
 */
export async function keySeen(
  f: Pick<SafetyFinding, "fp" | "path" | "line" | "rule">, found: { text: string | null; path: string }, now: { path: string; text: string | null },
  written: { texts: ReadonlyMap<string, string>; changed: ReadonlyMap<string, ReadonlySet<number>> }, search?: KeySearch,
): Promise<KeySeen> {
  const key = found.text === null ? null : keyOf(f, found.text, found.path);
  if (!key) return { state: "unknown" };
  if (now.text !== null) {
    if (holdsKey(now.text, key.value)) return { state: "here", path: now.path };
    // Another key in its place, whole or in pieces, is a key in the code.
    const old = `${found.text}\n${joined(found.text!)}`;
    for (const t of [now.text, joined(now.text)]) {
      const starts = startsOf(t);
      if (safetySecrets(now.path, t, { every: true }).some((p) => !old.includes(keyAt(t, starts, p).value))) return { state: "here", path: now.path };
    }
  }
  for (const [path, text] of written.texts) if (holdsKey(text, key.value) || piecesIn(text, written.changed.get(path) ?? new Set(), key.value)) return { state: "here", path };
  const rest = await search?.(key.value);
  if (rest?.at) return { state: "here", path: rest.at };
  return rest?.all ? { state: "gone" } : { state: "unknown" };
}

/** What a file of settings says that is no secret, whoever says it. A name that speaks of one makes it one. */
const HARMLESS = /^(?:true|false|on|off|yes|no|none|null|\d{1,5}|development|production|test|testing|staging|local|localhost|info|debug|warn|error|utf-?8|https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?\/?)$/i;
const SPEAKS = /pass|pwd|secret|key|token|pin\b|auth|cred|salt/i;
/** Values that are looked for in every file, the longest first; the others only in what the branch wrote. */
const VALUES_SOUGHT = 4;
/** The values a file of settings holds, line by line: after a `=` or a `:`, or the whole line, as in a key of many lines. */
function valuesIn(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.split(/\r?\n|\\n/)) {
    const l = line.trim();
    if (!l || /^(?:#|\/\/|-{5})/.test(l)) continue;
    const m = /^(?:export\s+)?["']?([\w.-]{1,100})["']?\s{0,9}[=:]\s{0,9}(.*)$/.exec(l);
    const value = (m ? m[2]! : l).replace(/,$/, "").trim().replace(/^(["'`])(.*?)\1?$/, "$2");
    if (value.length >= 3 && /[\w]/.test(value) && !(HARMLESS.test(value) && !SPEAKS.test(m?.[1] ?? ""))) out.add(value);
  }
  return [...out].sort((a, b) => b.length - a.length);
}
/** Whether something that stood in a file is still on the branch. `texts`: the files the branch wrote. */
export async function fileSeen(text: string | null, texts: ReadonlyMap<string, string>, search?: KeySearch): Promise<KeySeen> {
  if (text === null) return { state: "unknown" };
  const values = valuesIn(text);
  for (const [path, t] of texts) if (values.some((v) => holdsKey(t, v))) return { state: "here", path };
  for (const v of values.slice(0, VALUES_SOUGHT)) {
    const rest = await search?.(v);
    if (rest?.at) return { state: "here", path: rest.at };
    if (!rest?.all) return { state: "unknown" };
  }
  return { state: "gone" };
}

// ------------------------------------------------------------- taking it out

export type TakenOut = { text: string; name: string } | { cannot: string };

const PLAIN = new Set(["key", "secret", "token", "password", "passwd", "pass", "pwd", "value", "default", "auth", "authorization", "credentials", "api", "data", "config", "id"]);
const BROWSER = /^[ \t]{0,20}["']use client["']|\bimport\.meta\.env\b|(?<![\w.])(?:document|window|localStorage|sessionStorage|navigator)\s?\??\./m;
/** What only pages, and what is built for them, are made with. */
const PAGE_LIB = /(?:\bfrom|\brequire\s?\(|\bimport\s?\(?)\s?["'](?:react|preact|vue|svelte|solid-js|lit|jquery|vite|pinia|vuex|zustand|expo|htm|alpinejs|ember|next\/(?:link|image|router|navigation|head|dynamic|script)|(?:react|preact|vue|svelte|vite|expo)-[\w-]+|@(?:angular|vue|vitejs|sveltejs|react-native|expo|remix-run\/react|tanstack|testing-library)[\w/-]*|(?:react|preact|vue|svelte|vite|solid-js|lit)\/[\w/-]+)["']/;
/** Folders whose files go to the visitor as they are. */
const PAGE_DIR = /(?:^|\/)(?:public|static|assets|www|browser|client|frontend|webapp)\//i;

/** SETTING_NAME from the name a value is given to, or from what kind of key it is. */
function settingName(before: string, kind: string): { name: string; said: boolean } {
  const env = /(?:process\.env\.([A-Za-z_]\w*)|process\.env\[\s*["'](\w+)["']\s*\]|(?:os\.getenv|os\.environ\.get|environ\.get|getenv)\(\s*["'](\w+)["'])\s*(?:\|\||\?\?|,)\s*$/.exec(before);
  const said = env?.[1] ?? env?.[2] ?? env?.[3];
  if (said && /^[A-Za-z_]\w{1,60}$/.test(said)) return { name: said, said: true };
  const given = /([A-Za-z_$][\w$]*)["']?\s*(?:\]\s*)?(?:[?!]\s*)?(?::\s*[A-Za-z_][\w<>[\]| ]{0,40}\s*)?(?:=|:|=>)\s*(?:\(\s*)?$/.exec(before)?.[1] ?? "";
  const snake = (s: string): string => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase();
  const word = snake(given);
  if (word.length > 2 && word.length <= 60 && /^[A-Z]/.test(word) && !word.toLowerCase().split("_").every((w) => PLAIN.has(w))) return { name: word, said: false };
  const words = snake(kind.replace(/^(?:an?|the)\s+/i, "").replace(/\(.*$/, "")).split("_").filter((w) => w !== "API" || !/KEY|TOKEN/.test(w)).slice(0, 4).join("_");
  return { name: /^[A-Z][A-Z0-9_]{2,60}$/.test(words) ? words : "APP_SECRET_KEY", said: false };
}

/** Where a value may stand: after one of these, on its line. A key of an object, a name in an import or a string inside another is none of them. */
const VALUE_AFTER = /(?:[=:(,[?]|\|\||&&|=>|\breturn|\bor|\belse|\bawait)\s*$/;
/** How much of what stands before a value is looked at. */
const BEFORE = 300;

/** Whether a place in a TypeScript file is one where only a word that is written out may stand: in an enum or a type. */
function fixedPlace(text: string, at: number): boolean {
  let depth = 0;
  for (let i = at - 1, n = 0; i >= 0 && n < 20_000; i--, n++) {
    const c = text[i];
    if (c === "}") depth++;
    else if (c === "{" && depth-- === 0) {
      const head = text.slice(Math.max(0, i - 200), i);
      if (/\b(?:enum\s+[\w$]+|interface\s+[^{};]{1,150}|type\s+[\w$]+[^{};=]{0,60}=[^{};]{0,60})\s*$/.test(head)) return true;
      depth = 0;
    }
  }
  const from = Math.max(text.lastIndexOf(";", at - 1), text.lastIndexOf("\n\n", at - 1), at - 400, 0);
  return /(?:^|\n|;)\s{0,20}(?:export\s+)?(?:declare\b|type\s+[\w$]+(?:<[^\n]{0,100}>)?\s*=(?![^\n]*\n\s*(?:const|let|var|function|class|export|return)\b))/.test(text.slice(from, at));
}

function readOf(lang: string, name: string): string | null {
  if (lang === "TypeScript" || lang === "JavaScript") return `(process.env.${name} || (() => { throw new Error("${name} is not set"); })())`;
  return lang === "Python" ? `os.environ["${name}"]` : null;
}

/** The text with `import os` in it: before the first import that is not of the future. null when nothing stands above `first`, the line of the first read of a setting, to go by. */
function withOs(path: string, text: string, first: number): string | null {
  const code = viewsOf(path, text).code;
  // The name may be something else here.
  if (code.some((l) => /^\s*(?:os\s*(?::[^=]{0,60})?=(?!=)|(?:from\s+[\w.]+\s+)?import\b.{0,300}\bas\s+os\b|from\s+[\w.]+\s+import\b.{0,300}\bos\b)/.test(l.slice(0, 400)))) return null;
  const has = code.findIndex((l) => /^import\s+(?:[\w.]+\s*,\s*)*os(?:\s*,|\s*$)/.test(l.slice(0, 400)));
  if (has >= 0 && has + 1 < first) return text;
  const at = code.findIndex((l) => /^(?:import|from)\s+(?!__future__)[\w.]/.test(l));
  if (at < 0 || at + 1 >= first) return null;
  const lines = text.split("\n");
  lines.splice(at, 0, "import os");
  return lines.join("\n");
}

const PAGE = "This code runs in the visitor's browser, where no key is safe. The call has to go through your server.";

/** What is known around the file: the names other keys were given in this fix, the settings the project has already, and whether it is proven to run on a server (serves.ts). */
export interface Around { taken: ReadonlyMap<string, string>; used?: ReadonlySet<string>; onNode: boolean }
/** Whether a file of JavaScript goes to a visitor, by what it is made with or where it lies. */
export const isPage = (path: string, text: string): boolean => /x$/.test(extOf(path)) || PAGE_DIR.test(path) || BROWSER.test(text) || PAGE_LIB.test(text);

/** The names of settings a text reads or lists. */
export function settingsIn(path: string, text: string): string[] {
  const re = isEnvExample(path) ? /^\s{0,20}(?:export\s{1,9})?([A-Za-z_]\w{0,80})\s{0,9}=/gm : /(?:process\.env\.|import\.meta\.env\.|(?:process\.env|environ)\[\s{0,9}["']|(?:getenv|environ\.get|\benv)\(\s{0,9}["'])([A-Za-z_]\w{0,80})/g;
  return [...text.matchAll(re)].map((m) => m[1]!);
}

/** The text with every whole literal of this value read from the environment. */
export function takeOut(path: string, text: string, key: Key, around: Around): TakenOut {
  const lang = languageOf(path);
  const ext = extOf(path);
  if (!["TypeScript", "JavaScript", "Python"].includes(lang) || !["ts", "mts", "cts", "tsx", "js", "mjs", "cjs", "jsx", "py"].includes(ext)) return { cannot: "This kind of file can't read a setting by itself." };
  if (lang !== "Python" && isPage(path, text)) return { cannot: PAGE };
  if (lang !== "Python" && !around.onNode) return { cannot: "I couldn't tell for sure that this code runs on your server. In a visitor's browser no key is safe." };
  if (/\bDeno\.|\baddEventListener\(\s{0,9}["']fetch|\bfetch\s{0,9}\(\s{0,9}\w{1,40}\s{0,9}:?[^)\n]{0,80},\s{0,9}env\b/.test(text)) return { cannot: "This code gets its settings in another way than I can write here." };

  const lineStart = (i: number): number => Math.max(text.lastIndexOf("\n", i - 1) + 1, i - BEFORE);
  const given = settingName(text.slice(lineStart(key.from), key.from - 1), key.kind);
  let { name } = given;
  const here = new Set(settingsIn(path, text));
  const { taken } = around;
  // One that is somebody else's: another key's in this fix, or one the project has, which would then get this key.
  const others = (n: string): boolean => (taken.has(n) ? taken.get(n) !== key.value : !given.said && (here.has(n) || !!around.used?.has(n)));
  for (let i = 2; others(name); i++) name = `${given.name}_${i}`;
  const read = readOf(lang, name)!;

  const out: string[] = [];
  let at = 0;
  let first = 0;
  let times = 0;
  const wrong: TakenOut = { cannot: "The key stands in the middle of something longer, so it has to be taken out by hand." };
  for (let i = text.indexOf(key.value); i >= 0; i = text.indexOf(key.value, at)) {
    // So often in one file is no key a person wrote there.
    if ((times += 1) > 50) return wrong;
    const q = text[i - 1] ?? "";
    const end = i + key.value.length;
    const before = text.slice(lineStart(i), i - 1);
    const after = text.slice(end + 1, end + 60);
    const whole = /["'`]/.test(q) && text[end] === q && !key.value.includes("${") && !key.value.includes("\n") && text[i - 2] !== q && text[end + 1] !== q;
    // Alone at the start of its line a value may stand too, when the line above asks for one.
    const opens = before.trim() ? before : text.slice(Math.max(0, i - 1 - BEFORE), i - 1).trimEnd().split("\n").at(-1) ?? "";
    if (!whole || !VALUE_AFTER.test(opens) || /^\s*(?:\+|:|["'`]|=(?!=)|\|(?!\|)|&(?!&)|as\s+const\b|satisfies\b)/.test(after) || /[bBrRuUfF]$/.test(before)) return wrong;
    if (lang === "TypeScript" && fixedPlace(text, i - 1)) return { cannot: "The key stands where only a written-out word may stand (an enum or a type), so it has to be taken out by hand." };
    if (!first) { first = 1; for (let k = text.indexOf("\n"); k >= 0 && k < i; k = text.indexOf("\n", k + 1)) first++; }
    out.push(text.slice(at, i - 1), read);
    at = end + 1;
  }
  out.push(text.slice(at));
  let done = out.join("");
  if (lang === "Python") {
    const with_ = withOs(path, done, first);
    if (with_ === null) return { cannot: "I couldn't see where this file's imports go." };
    done = with_;
  }
  return holdsKey(done, key.value) ? { cannot: "The key stands in more than one form in this file." } : { text: done, name };
}

/** `.env.example` with a line for each name it does not have yet, without a value. */
export function withNames(text: string | null, names: readonly string[]): string {
  const has = new Set([...(text ?? "").matchAll(/^[ \t]{0,40}(?:export[ \t]{1,9})?([A-Za-z_]\w{0,80})[ \t]{0,9}=/gm)].map((m) => m[1]!));
  const add = names.filter((n) => !has.has(n)).map((n) => `${n}=`);
  if (!add.length) return text ?? "";
  const head = text ? (text.endsWith("\n") ? text : `${text}\n`) : "";
  return `${head}${add.join("\n")}\n`;
}
