/**
 * THE DANGER TAKEN OUT, AND A SETTING PUT RIGHT (docs/code-safety.md, "Closed takes proof").
 *
 *   goneNow     the finding's own statement is in the file no more, and nothing the branch wrote anywhere could do the same thing under another name: every new line is one that does
 *               nothing much (an answer, a word in the log, a comment). A call nobody here knows, a file taken in, a name handed on: not gone, only somewhere else
 *   settingNow  a setting that was wrong is the opposite word now, or a value of a kind that is known to be right; or it is taken out and what stands without it is safe.
 *               `!1`, `strict` and `Boolean(0)` silence a rule and change nothing
 *
 * Pure.
 */
import { classOf, isLockfile, isTestPath } from "../project/lang.js";
import { valuesIn } from "./asked.js";
import { isDot, isOutside, lookup, pathAt } from "./names.js";
import { callsIn, FAMILY, sentenceAt } from "./right.js";
import { codeOf, langOf, said, type Code } from "./shape.js";
import type { Side } from "./stops.js";
import { commentsOf, withoutComments } from "./sweep/lines.js";
import type { ClassId } from "./types.js";

/** Where the finding's line itself does the harm. In the other classes a weak check stands there, and taking a check out makes nothing safer. */
const HARMS = /^(?:in\.|auth\.object$|auth\.missing$|data\.(?:exposed|client)$|limit\.abuse$|ai\.tools$|chain\.cross$)/;
/** Calls that may stand on a new line when something is said to be gone. */
const QUIET = /^(?:(?:res|reply|response)(?:\.(?:status|json|send|end|sendStatus|code|type)(?:\(\))?)+|console\.(?:log|warn|error|info)|(?:logger|log|logging)\.\w+|jsonify|Response|(?:Next)?Response\.json|http\.Error|\w*Error|abort|String|Number|JSON\.stringify)$/;
const NO_PLACE = new Set(["export", "module", "exports", "require", "extends", "class", "import", "from", "include", "include_once", "require_once", "use", "function", "def", "func", "eval"]);
/** Parameters and names every handler has. */
const EVERYONES = /^(?:req|request|res|response|reply|ctx|context|next|err|error|e|w|r|c|db|app|router|this|self)$/;

const bareLines = (path: string, text: string): string[] => withoutComments(text, commentsOf(path, text)).split("\n");
const whole = (t: string): string => t.replace(/(["'`])\s*\+\s*["'`]/g, "");

export interface Change { /** Every file of the branch at hand, as it is and as it was. */ texts: ReadonlyMap<string, string>; was: ReadonlyMap<string, string>; changed: ReadonlyMap<string, ReadonlySet<number>> }

/** Whether the lines the branch wrote in this file are of the kind that does nothing. `ban`: names of what was handed out. */
function harmless(path: string, text: string, lines: ReadonlySet<number>, c: Code | null, ban: ReadonlySet<string>, family?: RegExp): boolean {
  const own = bareLines(path, text);
  const wrote = [...lines].filter((n) => (own[n - 1] ?? "").trim());
  if (!wrote.length || isTestPath(path) || isLockfile(path) || classOf(path) === "doc") return true;
  if (/(?:^|\/)(?:package\.json|requirements[^/]*\.txt)$/.test(path)) return wrote.every((n) => /^\s*(?:"[@\w./-]+"\s*:\s*"[\^~]?\d[\w.+-]*",?|[\w.[\]-]+==\d[\w.]*)\s*$/.test(own[n - 1]!));
  if (/(?:^|\/)\.env\.(?:example|sample|template)$/.test(path)) return true;
  if (!c) return false;
  const on_ = new Set(wrote);
  for (const [j, t] of c.toks.entries()) {
    if (!on_.has(t.line)) continue;
    if (t.k === "word") {
      const after = isDot(c, j - 1);
      if (NO_PLACE.has(t.t) && !after) return false;
      if (family?.test(t.t) && !/^(?:send|end|print|echo)$/.test(t.t)) return false;
      if (!after && ban.has(t.t)) return false;
      // Somebody's function by its name: whoever has it may call it.
      const l = after ? null : lookup(c, t.t, j);
      if (l?.is === "one" && (l.g.how === "fn" || (l.g.how === "import" && !/^(?:logger|log|logging|jsonify|abort|console)$/.test(t.t)) || (l.g.how === "set" && c.toks.slice(l.g.rhs!.from, l.g.rhs!.to).some((x) => x.t === "=>" || x.t === "function")))) return false;
    }
    if (t.k === "op" && (t.t === "@" || (t.t === "<" && /^[A-Z]/.test(c.toks[j + 1]?.t ?? "") && c.toks[j + 1]?.k === "word" && /x$/.test(path)))) return false;
    // `el.x = y`: what a property does when it is set, nobody can say.
    if (t.k === "op" && t.t === "=" && isDot(c, j - 2)) return false;
    if (t.k === "op" && t.t === "=" && c.toks[j - 1]?.t === "]") return false;
  }
  for (const k of callsIn(c, { from: 0, to: c.toks.length })) {
    const at = k.p.at;
    if (!on_.has(c.toks[at]!.line) && !k.args.some((a) => on_.has(c.toks[a.from]!.line))) continue;
    if (/^(?:if|for|while|switch|catch|return|typeof|elif|and|or|not|in)$/.test(k.full)) continue;
    if (!QUIET.test(k.full)) return false;
    // An answer with nothing of theirs in it.
    if (/^res|^reply|Response|jsonify/.test(k.full) && k.args.some((a) => valuesIn({ c }, a).some((v) => v.key === null || isOutside(v.key) || !/^(?:err|error|e)$/.test(c.toks[v.s.from]!.t)))) return false;
  }
  return true;
}

/** Whether the danger is gone. `was`: where it stood. `still`: whether its very line is there yet. */
export function goneNow(cls: ClassId, was: Side, x: Change, codes: ReadonlyMap<string, Code>, still: boolean): boolean {
  const before = x.was.get(was.path);
  if (before === undefined || still) return false;
  const now = x.texts.get(was.path);
  if (now !== undefined && !HARMS.test(cls)) return false;
  const old = sentenceAt(was);
  const family = FAMILY[cls];
  const line = bareLines(was.path, before)[was.line - 1] ?? "";
  if (now !== undefined) {
    const c = codes.get(was.path);
    if (langOf(was.path)) {
      if (!old || !c) return false;
      const text = said(old.c, old.whole.from, old.whole.to);
      // Written another way is not taken out.
      if (!text || said(c, 0, c.toks.length).includes(text)) return false;
    } else if ([...x.changed.values()].some((l) => l.size > 0)) return false;
    // What does the harm is nowhere in the file, also not put together from pieces.
    const names = [...new Set(line.match(/[A-Za-z_$][\w$]*/g) ?? [])].filter((n) => family?.test(n));
    const rest = whole(bareLines(was.path, now).join("\n"));
    if (names.some((n) => new RegExp(`(?<![\\w$])${n.replace(/\$/g, "\\$")}(?![\\w$])`).test(rest))) return false;
    if (family && !names.length && !old) return false;
  }
  const ban = new Set((old ? valuesIn(old.f, old.whole).map((v) => old.c.toks[v.s.from]!.t) : []).filter((n) => !EVERYONES.test(n)));
  return [...x.changed].every(([path, lines]) => x.texts.get(path) === undefined || harmless(path, x.texts.get(path)!, lines, codes.get(path) ?? null, ban, family));
}

/** For what is shown and should not be: the finding's own line was one field of an answer, and the answer is the same without it. */
export function fieldGone(cls: ClassId, was: Side, now: Side, x: Change): boolean {
  if (cls !== "data.exposed" && cls !== "data.client") return false;
  const [old, is] = [sentenceAt(was), sentenceAt(now)];
  if (!old || !is) return false;
  const c = old.c;
  const own: number[] = [];
  for (let j = old.whole.from; j < old.whole.to; j += 1) if (c.toks[j]!.line === was.line) own.push(j);
  const first = own[0];
  // One plain field, `name: value,` or `name,`, alone on its line.
  if (first === undefined || !c.toks[first]!.lead || c.toks[first]!.k !== "word" || c.toks[c.up[first]!]?.t !== "{" || c.toks[first - 1]!.t === "...") return false;
  if (own.some((j) => c.up[j] === c.up[first] && c.toks[j]!.t === "," && j !== own.at(-1))) return false;
  const without = (from: number, to: number): string => c.toks.slice(from, to).filter((_t, i) => !own.includes(from + i)).map((t) => t.t).join(" ").replace(/, ([}\])])/g, "$1");
  const text = is.c.toks.slice(is.whole.from, is.whole.to).map((t) => t.t).join(" ").replace(/, ([}\])])/g, "$1");
  return without(old.whole.from, old.whole.to) === text && !c.toks.slice(old.whole.from, old.whole.to).some((t) => t.t === "...") && [...x.changed].every(([p, lines]) => { const t = x.texts.get(p); return t === undefined || harmless(p, t, lines, codeOf(p, t), new Set([c.toks[first]!.t]), undefined); });
}

// ------------------------------------------------------------- the settings

/** Rules about the way something is written, and not about what gets in from outside. */
export const SETTING = /^(?:(?:cfg|docker|infra|ngx|fb|dep|tls|dbg|db)\.|web\.(?:cookie-open|guards-off|electron|cors-star-credentials)$|csrf\.off|tok\.(?:none|own-alg|claims-off|fallback-key)$)/;
const OPPOSITE: Readonly<Record<string, string>> = { true: "false", false: "true", True: "False", False: "True", on: "off", off: "on", yes: "no", no: "yes", '"0"': '"1"', '"1"': '"0"', "'0'": "'1'", disable: "enable", DISABLE: "ENABLE", '"true"': '"false"', '"false"': '"true"' };
/** Settings that are safe when nobody says anything. */
const SAFE_WITHOUT = /^(?:tls\.|dbg\.|cfg\.(?:debug|app-plain|app-debug)|csrf\.off|tok\.claims-off|ngx\.(?:listing|trust-all)|infra\.(?:docker-socket|privileged|host-share)|dep\.script)/;
/** For a finding no rule made: what is right for a name everybody knows. */
const KNOWN: Readonly<Record<string, string>> = { httpOnly: "true", httponly: "True", secure: "true", rejectUnauthorized: "true", verify: "True", contextIsolation: "true", sandbox: "true", nodeIntegration: "false", debug: "False", DEBUG: "False", privileged: "false" };
const KNOWN_FOR = /^(?:web\.headers|data\.transport|infra\.config|auth\.csrf)$/;

const pieces = (l: string): string[] => l.match(/"[^"]*"|'[^']*'|`[^`]*`|[\w$]+(?:[-.][\w$]+)*|[^\s\w]/g) ?? [];
const lineAt = (path: string, text: string | undefined, line: number): string => (text === undefined ? "" : bareLines(path, text)[line - 1] ?? "").trim();

/** The name whose value is wrong on a line: the word before the value that was changed. */
const nameBefore = (p: readonly string[], i: number): string => { for (let j = i - 1; j >= 0 && j > i - 5; j -= 1) if (/^["'\w$]/.test(p[j]!)) return p[j]!.replace(/["']/g, ""); return ""; };

/** A value of a kind that is known to be right for this rule, where another one stood. */
function goodValue(rule: string, name: string, was: string, is: string): boolean {
  const [a, b] = [was, is].map((v) => v.replace(/^["'`]|["'`]$/g, "")) as [string, string];
  if (rule === "docker.root") return name === "USER" && /^[a-z_][\w-]*$/.test(b) && b !== "root" || /^[1-9]\d{2,}$/.test(b);
  if (/^dep\.(?:any-version|moving|git|http)$/.test(rule)) return /^[\^~]?\d+\.\d+\.\d+[\w.-]*$/.test(b);
  if (/^infra\.(?:open-world|open-admin)$/.test(rule)) return /^(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2,3}\/(?:[89]|[12]\d|3[0-2])$/.test(b);
  if (rule === "tok.none") return a.toLowerCase() === "none" && /^(?:HS|RS|ES|PS)(?:256|384|512)$/.test(b);
  return false;
}

/** Whether the setting that was wrong at this place is right now. `line`: where it is, or would be. */
export function settingNow(f: { cls: ClassId; rule?: string; by: string }, was: Side, now: { path: string; line: number }, x: Change, fires: (rule: string, path: string, text: string) => boolean): boolean {
  const rule = f.by === "rule" ? f.rule ?? "" : "";
  if (rule ? !SETTING.test(rule) : !KNOWN_FOR.test(f.cls)) return false;
  const text = x.texts.get(now.path);
  const [l0, l1] = [lineAt(was.path, x.was.get(was.path), was.line), lineAt(now.path, text, now.line)];
  if (text === undefined || !l0) return false;
  const [a, b] = [pieces(l0), pieces(l1)];
  // Something spread over it, or that may be said later, has the last word.
  if (a.includes("...") || l0.includes("...") || l0.includes("**")) return false;
  let name = "";
  let right = false;
  let gone = false;
  if (a.length === b.length) {
    const at = a.map((v, i) => (v === b[i] ? -1 : i)).filter((i) => i >= 0);
    right = at.length > 0 && at.every((i) => (rule ? OPPOSITE[a[i]!] === b[i] || goodValue(rule, nameBefore(a, i), a[i]!, b[i]!) : KNOWN[nameBefore(a, i)]?.toLowerCase() === b[i]!.toLowerCase() && OPPOSITE[a[i]!] === b[i]));
    name = right ? nameBefore(a, at[0]!) : "";
  }
  if (!right && rule && SAFE_WITHOUT.test(rule)) {
    // Less on the line than there was, in the same order, or no line: and what is missing starts with the name.
    const less = left(a, b);
    if (less && less.length) { name = less.find((w) => /^["']?[A-Za-z]/.test(w))?.replace(/["']/g, "") ?? ""; gone = !!name && (text.split("\n").length < x.was.get(was.path)!.split("\n").length || b.length > 0); }
  }
  if (!name || (!right && !gone)) return false;
  // Nowhere else in what the branch wrote, and nothing taken in that could bring it along.
  const re = new RegExp(`(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w$])`);
  for (const [path, lines] of x.changed) {
    const t = x.texts.get(path);
    if (t === undefined || isTestPath(path) || isLockfile(path) || classOf(path) === "doc") continue;
    const own = bareLines(path, t);
    for (const n of lines) if (!(path === now.path && n === now.line && right) && (re.test(whole(own[n - 1] ?? "")) || /\b(?:import|require|include|from|extends)\b.*["'][.@~/]/.test(own[n - 1] ?? ""))) return false;
    if (rule && fires(rule, path, t) && !(x.was.has(path) && fires(rule, path, x.was.get(path)!))) return false;
  }
  if (gone) { const c = codeOf(now.path, text); const n = c ? [...c.toks.entries()].filter(([, t]) => t.line === now.line) : []; for (const [j] of n) { const p = pathAt(c!, j); if (p && p.segs.length === 0 && lookup(c!, p.root, j).is === "many") return false; } return !re.test(whole(bareLines(now.path, text).join("\n"))); }
  return true;
}
/** What was taken out of a list of words, when nothing was put in; null when something was. */
function left(a: readonly string[], b: readonly string[]): string[] | null {
  const out: string[] = [];
  let j = 0;
  for (const w of a) if (b[j] === w) j += 1; else out.push(w);
  return j === b.length ? out : null;
}
