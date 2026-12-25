/**
 * A SETTING PUT RIGHT (docs/code-safety.md, "Closed takes proof"). The one thing beside a key and a package that code says closed to by itself, so it is the narrowest of all: a rule found
 * a wrong word on a line, that word is its opposite now or one of a few values known to be safe, the rule is silent, and nothing else in the file is different.
 *
 * `!1`, `strict` and `Boolean(0)` silence a rule and prove nothing. Nor does a line that was taken out, for something else may say it; nor the rules of a database, whose last word is
 * in the order of its migrations; nor a container's own power, which it can be given by five other words. And a package that came from an address is no setting: its name on the
 * registry may be somebody else's, or nobody's yet. Pure.
 */
import { bareLines, groundMoved, isAside, wrote, type Change } from "./edit.js";
import { langOf, statementAt, tokenOn, type Code } from "./shape.js";

const SETTING = /^(?:(?:cfg|docker|infra|ngx|tls|dbg)\.(?!privileged$)|dep\.any-version$|web\.(?:cookie-open|cookie-session|guards-off|electron|cors-star-credentials)$)/;
/** Whether a rule is about a word that is right or wrong by itself, whatever stands in front of it. */
export const isSetting = (rule: string): boolean => /^(?:cfg|docker|infra|ngx|dep|tls|dbg)\./.test(rule) || SETTING.test(rule);
const PAIRS: ReadonlyArray<readonly [string, string]> = [["true", "false"], ["True", "False"], ["on", "off"], ["yes", "no"], ['"0"', '"1"'], ["'0'", "'1'"], ['"true"', '"false"'], ["disable", "enable"]];
const OPPOSITE = new Map(PAIRS.flatMap(([a, b]) => [[a, b], [b, a]] as const));
/** Settings with a wrong value beside the one that was put right: half a cookie is no cookie. */
const STILL_WRONG = /\b(?:httpOnly|httponly|secure|rejectUnauthorized|verify|contextIsolation|webSecurity|sandbox)["']?\s*[:=]\s*(?:false|False|0|!1)\b|\b(?:nodeIntegration|privileged|allowPrivilegeEscalation|allowRunningInsecureContent)["']?\s*[:=]\s*(?:true|True|1|!0)\b/;
/** Words that say how a connection is trusted, whoever says them. */
const TRUST = /reject_?unauthorized|checkServerIdentity|CERT_NONE|CA_BUNDLE|check_hostname|InsecureSkipVerify|_unverified|insecure|setDefaultEncoding|globalAgent|setGlobalDispatcher|NODE_OPTIONS/i;

const pieces = (l: string): string[] => l.match(/"[^"]*"|'[^']*'|`[^`]*`|[\w$^~]+(?:[-./][\w$]+)*|[^\s\w]/g) ?? [];

/** A value known to be safe for this rule, where a wrong one stood. */
function goodValue(rule: string, line: string, value: string): boolean {
  const v = value.replace(/^["']|["']$/g, "");
  if (rule === "docker.root") return /^\s*USER\s+\S+\s*$/.test(line) && /^(?:[1-9]\d{2,}|node|nobody|nonroot|www-data)$/.test(v);
  if (rule === "dep.any-version") return /^[\^~]?\d+\.\d+\.\d+$/.test(v);
  if (/^infra\.(?:open-world|open-admin)$/.test(rule)) return /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}\/(?:[89]|[12]\d|3[0-2])|192\.168\.\d{1,3}\.\d{1,3}\/(?:1[6-9]|2\d|3[0-2])|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\/(?:1[2-9]|2\d|3[0-2]))$/.test(v);
  return false;
}
/** The one word of a line that is another now, when it is a right one. null: the line is different in some other way. */
function turned(rule: string, was: string, is: string): number | null {
  const [a, b] = [pieces(was), pieces(is)];
  const at = a.flatMap((v, i) => (v === b[i] ? [] : [i]));
  const i = at[0];
  if (a.length !== b.length || at.length !== 1 || i === undefined || was.replace(/\S.*$/, "") !== is.replace(/\S.*$/, "")) return null;
  return OPPOSITE.get(a[i]!) === b[i] || goodValue(rule, is, b[i]!) ? i : null;
}

/** Whether a package is held at what its lockfile had from the registry, or at something newer: before that, a name is only a name and a version may be one of years ago. */
function heldAt(lock: string | null, name: string, version: string): boolean {
  let had: { version?: unknown; resolved?: unknown } | undefined;
  try { had = (JSON.parse(lock ?? "null") as { packages?: Record<string, typeof had> } | null)?.packages?.[`node_modules/${name}`]; } catch { return false; }
  const [a, b] = [String(had?.version ?? "").split("."), version.replace(/^["'^~]+|["']$/g, "").split(".")].map((v) => v.map(Number)) as [number[], number[]];
  if (a.length !== 3 || b.length !== 3 || [...a, ...b].some(Number.isNaN) || !String(had?.resolved ?? "").startsWith(`https://registry.npmjs.org/${name}/-/`)) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i < 0 || a[i]! < b[i]!;
}

/** Whether the setting of a rule's finding is right now, by code alone. `wasLine`: where it stood. `fires`: whether its rule still finds something in a text. `lock`: the lockfile beside a list of packages, as it was. */
export function settingNow(f: { rule?: string; by: string }, path: string, wasLine: number, x: Change & { now: ReadonlyMap<string, Code> }, fires: (rule: string, path: string, text: string) => boolean, lock: string | null = null): boolean {
  const rule = f.by === "rule" ? f.rule ?? "" : "";
  const [before, after] = [x.was.get(path), x.texts.get(path)];
  if (!SETTING.test(rule) || before === undefined || after === undefined || groundMoved({ ...x, changed: new Map([...x.changed].filter(([p]) => p !== path)) })) return false;
  // Line by line, without the comments and the empty ones.
  const lines = (t: string): Array<{ n: number; t: string }> => bareLines(path, t).map((l, i) => ({ n: i + 1, t: l.trimEnd() })).filter((l) => l.t);
  const [a, b] = [lines(before), lines(after)];
  if (a.length !== b.length) return false;
  const other = a.flatMap((l, i) => (l.t === b[i]!.t ? [] : [i]));
  const own = other.find((i) => a[i]!.n === wasLine);
  // Another line may be different too when the very same was done to it.
  const same = (i: number): boolean => a[i]!.t.trim() === a[own!]!.t.trim() && b[i]!.t.trim() === b[own!]!.t.trim();
  if (own === undefined || turned(rule, a[own]!.t, b[own]!.t) === null || !other.every(same)) return false;
  // Something spread over it has the last word, and so has a value that stands beside it.
  const { n, t: line } = b[own]!;
  const c = x.now.get(path);
  const at = c ? tokenOn(c, n) : null;
  if (langOf(path) && at === null) return false;
  const s = c && at !== null ? statementAt(c, at) : null;
  const whole = c && s ? after.split("\n").slice(c.toks[s.from]!.line - 1, c.toks[s.to - 1]!.line).join("\n") : line;
  if (/\.\.\.|\*\*|<<:/.test(whole) || STILL_WRONG.test(whole)) return false;
  // Nobody else says it, and nobody says it in another way: not a line below for the other half of the internet either.
  if (fires(rule, path, after)) return false;
  const i = turned(rule, a[own]!.t, line)!;
  const word = pieces(line).slice(0, i).reverse().find((w) => /^["']?[A-Za-z]/.test(w))?.replace(/["']/g, "") ?? "";
  // The value is all that is said: nothing is done with it on its line, and no other line of the file says the same name with another word, or may bring one along.
  if (!word || /^(?:[!?|&+*%-]|not|and|or|if|else)$/.test(pieces(line)[i - 1] ?? "") || !/^(?:[,;)}\]"'\\]|)$/.test(pieces(line)[i + 1] ?? "")) return false;
  const again = new RegExp(`(?<![\\w-])${word.replace(/[^\w]/g, "\\$&")}(?![\\w-])`, "i");
  if (b.some((l) => (again.test(l.t) && l.t.trim() !== line.trim()) || /\bimport\s*\*|\bexec\s*\(/.test(l.t))) return false;
  if (rule === "dep.any-version" && !heldAt(lock, word, pieces(line)[i]!)) return false;
  for (const p of x.changed.keys()) {
    const t = x.texts.get(p);
    if (p === path || t === undefined || isAside(p)) continue;
    if (wrote(x, p).some((l) => TRUST.test(l.text) || (!rule.startsWith("dep.") && l.text.toLowerCase().includes(word.toLowerCase())))) return false;
    if (fires(rule, p, t) && !(x.was.has(p) && fires(rule, p, x.was.get(p)!))) return false;
  }
  return true;
}
