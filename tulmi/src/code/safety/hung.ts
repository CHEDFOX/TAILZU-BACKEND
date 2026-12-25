/**
 * A CHECK HUNG ON THE FINDING'S OWN ROUTE, OR ON ITS FUNCTION (docs/code-safety.md, "Closed takes proof"): a known one of a library, or one of the project's whose own body refuses
 * before it lets anybody on. That it is hung on the right route, and before it, is guard.ts's word; what it is worth is said here, and a name proves nothing.
 *
 * Pure.
 */
import { lookup, pathAt } from "./names.js";
import { callsIn, isFrom, keysOf, literal, objectAt } from "./right.js";
import { back, endOf, listOf, on, parts, said, statementAt, tokenOn, unwrapped, type Code, type Span } from "./shape.js";
import { refuses } from "./asked.js";
import { helperOf, isRefusal, type Side } from "./stops.js";
import type { ClassId } from "./types.js";

const word = (c: Code, i: number): string => (c.toks[i]?.k === "word" ? c.toks[i]!.t : "");

const LIB: ReadonlyArray<{ from: RegExp; name: RegExp; sig: string }> = [
  { from: /^express-rate-limit$/, name: /^(?:rateLimit|default|)$/, sig: "limited" }, { from: /^(?:csurf|csrf-csrf)$/, name: /^(?:|default)$/, sig: "csrf" }, { from: /^connect-ensure-login$/, name: /^ensureLoggedIn$/, sig: "signed" },
];
const HUNG: Partial<Record<ClassId, RegExp>> = { "auth.missing": /^(?:signed|role)$/, "auth.role": /^role$/, "limit.abuse": /^limited$/, "auth.csrf": /^csrf$/ };

/** What something hung on a route makes sure of. */
function hungSigs(codes: Side["codes"], c: Code, s: Span, deep = 0): string[] {
  const r = unwrapped(c, s);
  const p = pathAt(c, r.from);
  if (!p || p.to !== r.to || deep > 2) return [];
  if (p.root === "passport" && p.segs.length === 1 && p.segs[0]!.name === "authenticate") return ["signed"];
  const l = lookup(c, p.root, p.at);
  if (l.is === "one" && l.g.how === "set" && !p.segs.length) {
    const inner = hungSigs(codes, c, l.g.rhs!, deep + 1);
    if (inner.length) return inner;
  }
  const lib = l.is === "one" && l.g.how === "import" && p.segs.length === 1 && p.segs[0]!.call !== undefined ? LIB.find((x) => x.from.test(l.g.from ?? "") && x.name.test(l.g.orig ?? "")) : undefined;
  if (lib) {
    if (lib.sig !== "limited") return [lib.sig];
    const o = objectAt(c, listOf(c, p.segs[0]!.call!)[0]);
    const max = o === null ? undefined : keysOf(c, o).find((k) => k.name === "max" || k.name === "limit");
    const n = max ? Number(c.toks[max.value.from]!.t) : NaN;
    // What it leaves out by a function of its own, nobody here can judge.
    return o !== null && max!.value.to - max!.value.from === 1 && n > 0 && n <= 1000 && !keysOf(c, o).some((k) => !k.plain || /^(?:skip|keyGenerator|store|handler)/.test(k.name)) ? [lib.sig] : [];
  }
  if (p.segs.length) return [];
  const h = helperOf(codes, { c }, { ...p, segs: [{ name: "", maybe: false, call: emptyCall(c) }] });
  if (!h) return [];
  const o = h.f.c;
  const out: string[] = [];
  const end = o.pair[h.fn]!;
  const e = { f: { c: o }, codes, danger: { c: o, words: new Set<string>(), keys: new Set<string>() } };
  for (let j = h.fn + 1; j < end; j = on(o, j)) {
    if (!parts(o, j)) continue;
    if (word(o, j) === "if" && o.toks[j + 1]?.t === "(") {
      const b = o.pair[j + 1]! + 1;
      const body = o.toks[b]?.t === "{" ? { from: b + 1, to: o.pair[b]! } : { from: b, to: endOf(o, b, true) };
      if (isRefusal(o, body, new Set())) { out.push(...refuses(e, { from: j + 2, to: b - 1 })); continue; }
      break;
    }
    // Whoever is let on before the check never meets it.
    if (o.toks.slice(j, endOf(o, j, true)).some((t) => t.t === "next" || t.t === "return")) break;
  }
  return out;
}
/** Any pair of brackets with nothing in it, to ask for a function that is named and not called; -1 when the file has none. */
const emptyCall = (c: Code): number => { const i = c.toks.findIndex((t, k) => t.t === "(" && t.k === "open" && c.pair[k] === k + 1); return i >= 0 ? i : c.toks.findIndex((t) => t.t === "(" && t.k === "open"); };

/** Whether the line that is pointed at hangs a known check on a route, where none was. guard.ts says whether it is the finding's own. */
export function hungNow(cls: ClassId, now: Side, was: ReadonlyMap<string, Code>, pointed: { path: string; line: number }): boolean {
  const wanted = HUNG[cls];
  const c = now.codes.get(pointed.path);
  const at = c ? tokenOn(c, pointed.line) : null;
  if (!wanted || !c || at === null) return false;
  if (c.lang !== "js") return false;
  const stmt = statementAt(c, at);
  const p = pathAt(c, stmt.from);
  const reg = p?.segs.at(-1);
  if (!p || reg?.call === undefined || !/^(?:get|post|put|patch|delete|all|use)$/.test(reg.name)) return false;
  const args = listOf(c, reg.call);
  const own = (reg.name === "use" ? args : args.slice(0, -1)).filter((a) => literal(c, a) === null);
  const hit = own.filter((a) => hungSigs(now.codes, c, a).some((k) => wanted.test(k)));
  if (!hit.length) return false;
  const old = was.get(pointed.path);
  if (!old) return true;
  const first = said(c, args[0]!.from, args[0]!.to);
  return !hit.every((a) => { const text = said(c, a.from, a.to); return callsIn(old, { from: 0, to: old.toks.length }).some((k) => k.name === reg.name && k.args.length > 0 && said(old, k.args[0]!.from, k.args[0]!.to) === first && k.args.some((b) => said(old, b.from, b.to) === text)); });
}
/** Where the statement before this one starts, at the same level. */
const startBefore = (c: Code, i: number): number => { let k = back(c, i); while (k >= 0 && !(parts(c, k) && c.toks[k]!.t !== ";")) k = back(c, k); return k; };
/** Whether the line that is pointed at is a known decorator of the finding's own function, under its route, where none was. */
export function decorated(cls: ClassId, now: Side, was: ReadonlyMap<string, Code>, pointed: { path: string; line: number }): boolean {
  const c = now.codes.get(pointed.path);
  const at = c ? tokenOn(c, pointed.line) : null;
  if (!c || at === null || c.lang !== "py" || pointed.path !== now.path || c.toks[at]!.t !== "@") return false;
  const p = pathAt(c, at + 1);
  if (!p || !(cls === "auth.role" ? isFrom(c, p, /^django\.contrib\.admin\.views\.decorators$/, /^staff_member_required$/) : cls === "auth.missing" && isFrom(c, p, /^(?:flask_login|django\.contrib\.auth\.decorators)$/, /^login_required$/))) return false;
  let j = endOf(c, at, true);
  let name = "";
  for (; j < c.toks.length; j += 1) {
    // Above the route it is hung on nothing: the framework has taken the function as it stood below.
    if (c.toks[j]!.t === "@" && c.toks[j]!.lead && /^(?:route|get|post|put|patch|delete)$/.test(pathAt(c, j + 1)?.segs.at(-1)?.name ?? "")) return false;
    if (word(c, j) === "def") { name = word(c, j + 1); break; }
    if (word(c, j) === "class") return false;
  }
  while (j < c.toks.length && c.kind.get(j) !== "fn") j += 1;
  if (!name || j >= c.toks.length) return false;
  const last = c.toks[c.pair[j]!]!.line;
  let top = at;
  while (top > 0 && c.toks[top]!.lead && (c.toks[top]!.t === "@" || !parts(c, top))) { const k = startBefore(c, top); if (c.toks[k]!.t !== "@") break; top = k; }
  if (now.line < c.toks[top]!.line || now.line > last) return false;
  const old = was.get(pointed.path);
  if (!old) return true;
  // The same one on the same function before is no new one.
  for (let i = 0; i < old.toks.length; i += 1) if (word(old, i) === "def" && word(old, i + 1) === name) { let k = i - 1; const own: string[] = []; while (k > 0) { const b = startBefore(old, k); if (b < 0 || old.toks[b]!.t !== "@") break; own.push(word(old, b + 1)); k = b; } return !own.includes(p.root); }
  return true;
}
