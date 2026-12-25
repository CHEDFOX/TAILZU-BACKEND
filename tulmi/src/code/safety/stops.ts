/**
 * A CHECK THAT REALLY STOPS WHAT WAS FOUND (docs/code-safety.md, "Closed takes proof"). guard.ts says whether a line somebody points at stands on the way; before a fix is
 * believed that is not enough, for `console.warn`, a check that a setting turns off and one that lets the wrong ones through stand there too.
 *
 * So this is a list of what is known to be right, and nothing else counts:
 *
 *   WHERE   an `if` that refuses (returns an error, throws), itself in a block that also holds the danger, before it; or an `if` that holds the danger; or a helper
 *           called there, whose own body does it by throwing; or something of the kind hung on the route
 *   WHAT    for somebody else's data, the owner compared with who is signed in. For something put into a command, a query or a path: every value of it held to a list, to
 *           plain characters from end to end, to a number, to a folder. For an open door, that somebody is signed in
 *   NEW     the same check was not in front of the same danger before: with a space more, turned round or in other brackets it is still the one that did not stop it
 *
 * What is not on the list stays open, and a person looks. Pure.
 */
import { doing, madeIn, passes, refuses, valuesIn, type Env } from "./asked.js";
import { bare, changedBetween, isDot, isOurs, isOutside, lookup, paramsOf, pathAt, who, type Frame, type Given, type Path } from "./names.js";
import { back, blockOf, cut, endOf, fnOf, lineOf, listOf, on, parts, said, statementAt, tokenOn, unwrapped, type Code, type Span } from "./shape.js";
import type { ClassId } from "./types.js";

/** The files one side of the change is judged by, and the place in it. */
export interface Side { codes: ReadonlyMap<string, Code>; path: string; line: number }
export interface Stop { sigs: string[]; /** Where it is written: whoever points at it points at one of these lines. */ at: Array<{ path: string; from: number; to: number }> }

const READS = /^(?:find|get|load|fetch|read|select|query|first|one|lookup|single|maybeSingle|scalar|retrieve)/i;
const word = (c: Code, i: number): string => (c.toks[i]?.k === "word" ? c.toks[i]!.t : "");

// ------------------------------------------------------------- a refusal

const REFUSED = /(?<!\d)[45]\d\d(?!\d)|\b(?:notFound|forbidden|unauthorized|badRequest|HttpResponse(?:Forbidden|BadRequest|NotFound)|Status(?:Forbidden|Unauthorized|BadRequest|NotFound)|PermissionDenied|Http404)\b|\b\w*Error\b|^errors\.New|^fmt\.Errorf|\{error:"/;
/** Whether a body does nothing but refuse: its last statement ends it all, and nothing of what was to be guarded is in it. `thrown`: only by throwing, as a helper has to. */
export function isRefusal(c: Code, body: Span, ban: ReadonlySet<string>, thrown = false): boolean {
  let last = -1;
  for (let j = body.from; j < body.to; j = on(c, j)) if (c.toks[j]!.t !== ";" && (j === body.from || parts(c, j))) last = j;
  if (last < 0) return false;
  const first = word(c, last);
  // Express: with an error in its hand, `next` goes to nobody but the one who says no.
  const handsOver = c.lang === "js" && first === "return" && /^next\((?:new \w*Error\(|createError\(|createHttpError\()/.test(said(c, last + 1, body.to));
  for (let j = body.from; j < body.to; j += 1) { const t = c.toks[j]!; if (t.k === "word" && (ban.has(t.t) || (t.t === "next" && !(handsOver && j === last + 1))) && !isDot(c, j - 1)) return false; }
  if (handsOver) return !thrown;
  if (first === "throw" || first === "raise") return true;
  const end = Math.min(body.to, endOf(c, last, true));
  if (c.lang === "php" && (first === "exit" || first === "die")) return true;
  if ((c.lang === "py" || c.lang === "php") && first === "abort" && /^abort\([45]\d\d/.test(said(c, last, end))) return true;
  if (thrown || first !== "return") return false;
  const text = said(c, last + 1, end);
  if (/^(?:|null|false|undefined|None|False|nil|\[\]|\{\})$/.test(text) || REFUSED.test(text)) return true;
  if (c.lang === "go" && /(?:^|,)(?:err|Err\w+|\w+\.Err\w+)$/.test(text)) return true;
  // Its number was set a line before.
  if (/(?:\.(?:status|code)\(|\.(?:status|statusCode)=)[45]\d\d(?!\d)/.test(said(c, body.from, last)) && /^(?:res|response|reply|ctx|c)\.(?:send|end|json|render)\(/.test(text)) return true;
  // Sent away to a fixed place.
  return /^(?:\w+\.)?redirect\((?:\d+,)?"\/[\w/-]*"\)$/.test(text);
}

interface If { cond: Span; body: Span; to: number }
/** The `if` that starts here, taken apart. */
function ifAt(c: Code, j: number): If | null {
  if (word(c, j) !== "if") return null;
  const own = c.up[j]!;
  const last = own < 0 ? c.toks.length : c.pair[own]!;
  if (c.lang === "js" || c.lang === "php") {
    if (c.toks[j + 1]?.t !== "(") return null;
    const b = c.pair[j + 1]! + 1;
    if (b >= last || c.toks[b]!.t === ":") return null;
    const body = c.toks[b]!.t === "{" ? { from: b + 1, to: c.pair[b]! } : { from: b, to: endOf(c, b, true) };
    return { cond: { from: j + 2, to: b - 1 }, body, to: c.toks[b]!.t === "{" ? c.pair[b]! + 1 : body.to };
  }
  let from = j + 1;
  for (let k = j + 1; k < last; k = on(c, k)) {
    if (c.toks[k]!.t === ";") { from = k + 1; continue; }
    if (c.toks[k]!.t === "{" && c.kind.get(k) === "ctl") return { cond: { from, to: k }, body: { from: k + 1, to: c.pair[k]! }, to: c.pair[k]! + 1 };
  }
  return null;
}

// ------------------------------------------------------------ on the way

function envOf(side: Side, c: Code, stmt: Span): Env {
  const f: Frame = { c };
  const d = doing(c, stmt);
  const words = new Set(valuesIn(f, d).map((v) => c.toks[v.s.from]!.t).filter((w) => !/^(?:req|request|res|response|reply|ctx|c|w|r)$/.test(w)));
  // `item.remove()`: what it is done to is what it is about.
  for (let j = d.from; j < d.to; j += 1) if (c.toks[j]!.k === "word" && !isDot(c, j - 1) && isDot(c, j + 1)) { const l = lookup(c, c.toks[j]!.t, j); if (l.is === "one" && l.g.how === "set") words.add(c.toks[j]!.t); }
  const keys = new Set(valuesIn(f, d).map((v) => v.key).filter((k): k is string => k !== null));
  return { f, codes: side.codes, danger: { c, words, keys } };
}

/** The body of a function by the name it is called by here, with what it is handed bound to its parameters. */
export function helperOf(codes: Side["codes"], f: Frame, p: Path): { f: Frame; fn: number; async: boolean } | null {
  const c = f.c;
  const call = p.segs[0];
  if (p.segs.length !== 1 || call?.name !== "" || call.call === undefined) return null;
  let where: { c: Code; g: Given } | null = null;
  const l = lookup(c, p.root, p.at);
  if (l.is === "one") where = l.g.how === "import" ? madeIn(codes, c, l.g) : { c, g: l.g };
  else if (l.is === "none" && c.lang === "go") {
    const dir = (x: string): string => x.slice(0, x.lastIndexOf("/") + 1);
    const hits = [...codes.values()].filter((o) => o !== c && o.lang === "go" && dir(o.path) === dir(c.path)).flatMap((o) => { const y = lookup(o, p.root, -1); return y.is === "one" ? [{ c: o, g: y.g }] : []; });
    where = hits.length === 1 ? hits[0]! : null;
  }
  if (!where || (where.g.how !== "fn" && where.g.how !== "set")) return null;
  const o = where.c;
  const from = where.g.how === "fn" ? where.g.at : where.g.rhs!.from;
  const own = o.up[from]!;
  let fn = -1;
  for (let j = from; j < o.toks.length && j - from < 400; j = on(o, j)) { if (o.up[j] !== own) break; if (o.toks[j]!.t === "{" && o.kind.get(j) === "fn") { fn = j; break; } if (o.toks[j]!.t === ";") break; }
  if (fn < 0) return null;
  const ps = paramsOf(o, fn);
  const names = ps ? cut(o, ps.from, ps.to, [","]).filter((s) => s.to > s.from) : [];
  const args = listOf(c, call.call);
  const bind = new Map<string, { s: Span; in: Frame }>();
  names.forEach((s, i) => { const n = word(o, s.from); if (n && args[i] && !args.some((a) => c.toks[a.from]!.t === "..." || (c.lang === "py" && c.toks[a.from + 1]?.t === "="))) bind.set(n, { s: args[i]!, in: f }); });
  const lead = where.g.how === "fn" ? word(o, o.toks[from - 1]?.t === "*" ? from - 3 : from - 2) : word(o, from);
  return { f: { c: o, bind }, fn, async: lead === "async" || word(o, from - 2) === "async" };
}

/** The checks a helper makes for whoever calls it: each throws, at the top of its body, with no way out before it. */
function insideHelper(e: Env, p: Path, awaited: boolean, deep: number): Stop[] {
  const h = helperOf(e.codes, e.f, p);
  if (!h || (h.async && !awaited) || deep > 1) return [];
  const c = h.f.c;
  const end = c.pair[h.fn]!;
  const out: Stop[] = [];
  const env = { ...e, f: h.f };
  for (let j = h.fn + 1; j < end; j = on(c, j)) {
    if (!parts(c, j)) continue;
    // Whoever is let out before the check never meets it.
    if (word(c, j) === "return") break;
    const x = ifAt(c, j);
    if (x) {
      if (isRefusal(c, x.body, new Set(), true)) { const sigs = refuses(env, x.cond); if (sigs.length) out.push({ sigs, at: [{ path: c.path, from: lineOf(c, j), to: lineOf(c, x.to - 1) }] }); continue; }
      if (c.toks.slice(x.body.from, x.body.to).some((t) => t.t === "return")) break;
    } else if (/^(?:for|while|try|switch)$/.test(word(c, j)) || c.toks.slice(j, endOf(c, j, true)).some((t) => t.t === "return")) break;
    out.push(...callStop(env, j, deep + 1));
  }
  return out;
}
/** A statement that is one call of a helper: `await assertOwner(item, req.user);`. */
function callStop(e: Env, j: number, deep = 0): Stop[] {
  const c = e.f.c;
  const awaited = word(c, j) === "await";
  const p = pathAt(c, awaited ? j + 1 : j);
  if (!p || p.to !== endOf(c, j, true) || p.segs.at(-1)?.call === undefined) return [];
  return insideHelper(e, p, awaited, deep).map((s) => ({ ...s, at: [...s.at, { path: c.path, from: lineOf(c, j), to: lineOf(c, p.to - 1) }] }));
}
/** The sender's own seal, checked by the service's library, which throws. */
function sealStop(e: Env, j: number): Stop[] {
  const c = e.f.c;
  const end = endOf(c, j, true);
  for (let k = j; k < end; k = on(c, k)) {
    const p = pathAt(c, k);
    if (!p) continue;
    const s = p.segs.at(-1);
    if (s?.name === "constructEvent" && p.segs.at(-2)?.name === "webhooks" && s.call !== undefined) {
      const key = listOf(c, s.call)[2];
      if (key && isOurs(e.f, key) && c.toks[unwrapped(c, key).from]!.k !== "str" && !c.toks.slice(key.from, key.to).some((t) => t.t === "||" || t.t === "??")) return [{ sigs: ["sender"], at: [{ path: c.path, from: lineOf(c, j), to: lineOf(c, end - 1) }] }];
    }
    k = Math.max(k, p.to - 1);
  }
  return [];
}

/** The checks among the statements of a block, up to here. */
function inBlock(e: Env, open: number, until: number, ban: ReadonlySet<string>): Stop[] {
  const c = e.f.c;
  const out: Stop[] = [];
  for (let j = open + 1; j < until; j = on(c, j)) {
    if (!parts(c, j)) continue;
    const x = ifAt(c, j);
    if (x && x.to <= until) {
      const sigs = isRefusal(c, x.body, ban) ? refuses(e, x.cond) : [];
      if (sigs.length && !sigs.every((k) => changedSince(c, k, x.to, until))) out.push({ sigs: sigs.filter((k) => !changedSince(c, k, x.to, until)), at: [{ path: c.path, from: lineOf(c, j), to: lineOf(c, x.to - 1) }] });
      j = x.to - 1;
      continue;
    }
    if (word(c, j) === "try") {
      const b = j + 1;
      if (c.toks[b]?.t !== "{" || c.pair[b]! >= until) continue;
      let k = c.pair[b]! + 1;
      // Every way out of what went wrong has to be a refusal too.
      let all = false;
      while (k < until && /^(?:catch|except)$/.test(word(c, k))) { let o = k + 1; while (o < until && !(c.toks[o]!.t === "{" && c.kind.get(o) !== "obj")) o = on(c, o); if (o >= until) break; all = isRefusal(c, { from: o + 1, to: c.pair[o]! }, ban); if (!all) break; k = c.pair[o]! + 1; }
      if (all) for (let i = b + 1; i < c.pair[b]!; i = on(c, i)) if (parts(c, i)) out.push(...callStop(e, i), ...sealStop(e, i));
      continue;
    }
    if (/^(?:if|for|while|switch|do|function|def|class|async)$/.test(word(c, j))) continue;
    out.push(...callStop(e, j), ...sealStop(e, j));
  }
  return out;
}
const changedSince = (c: Code, sig: string, from: number, to: number): boolean => { const key = sig.slice(sig.indexOf(":") + 1); return sig.includes(":") && changedBetween(c, key, from, to); };

/** Every check that stands before a place on every way to it. */
export function stopsBefore(side: Side): { stops: Stop[]; stmt: Span; c: Code; e: Env } | null {
  const c = side.codes.get(side.path);
  const at = c ? tokenOn(c, side.line) : null;
  if (!c || at === null) return null;
  const stmt = statementAt(c, at);
  const e = envOf(side, c, stmt);
  const ban = e.danger.words;
  const out: Stop[] = [];
  const add = (sigs: string[], from: number, to: number): void => { if (sigs.length) out.push({ sigs, at: [{ path: c.path, from: lineOf(c, from), to: lineOf(c, to) }] }); };
  // `if (ok) danger();` without braces.
  const own = ifAt(c, stmt.from);
  if (own && at >= own.body.from && at < own.to && c.toks[own.cond.to + 1]?.t !== "{") add(passes(e, own.cond), stmt.from, own.cond.to);
  let place = stmt.from;
  for (let open = blockOf(c, stmt.from); ; open = blockOf(c, open)) {
    // A script that is no function: what is written further up in the file has been run.
    if (open < 0) { if (fnOf(c, stmt.from) < 0) out.push(...inBlock(e, -1, place, ban)); break; }
    const kind = c.kind.get(open);
    // What comes before in a `switch` may belong to another case.
    if (kind !== "switch") out.push(...inBlock(e, open, place, ban));
    if (kind === "ctl") {
      let head = open - 1;
      while (!parts(c, head) && !/^(?:if|elif|elseif|else|for|while|try|catch|do|finally|with)$/.test(word(c, head))) head = back(c, head);
      const w = word(c, head);
      if (w === "if" || w === "elif" || w === "elseif") {
        const cond = c.toks[head + 1]?.t === "(" && c.pair[head + 1] === open - 1 ? { from: head + 2, to: open - 1 } : { from: goCond(c, head + 1, open), to: open };
        add(passes(e, cond).filter((k) => !changedSince(c, k, open, place)), head, open);
      } else if (w === "else" && c.toks[head - 1]?.t === "}") {
        let h = c.pair[head - 1]! - 1;
        while (h > 0 && !parts(c, h) && !/^(?:if|elif|elseif)$/.test(word(c, h))) h = back(c, h);
        const x = ifAt(c, h);
        if (x) add(refuses(e, x.cond).filter((k) => !changedSince(c, k, open, place)), h, open);
      }
    }
    place = open;
  }
  return { stops: out, stmt, c, e };
}
const goCond = (c: Code, from: number, open: number): number => { let s = from; for (let j = from; j < open; j = on(c, j)) if (c.toks[j]!.t === ";") s = j + 1; return s; };

/** For a door: the checks at the very start of what answers it, before it does anything at all. */
function stopsAtDoor(side: Side): Stop[] {
  const c = side.codes.get(side.path);
  const at = c ? tokenOn(c, side.line) : null;
  if (!c || at === null) return [];
  const stmt = statementAt(c, at);
  const last = Math.min(c.toks.length, endOf(c, stmt.from, true));
  let fn = -1;
  for (let j = stmt.from; j < last && fn < 0; j += 1) if (c.kind.get(j) === "fn" && c.toks[j]!.line - side.line <= 8) fn = j;
  if (fn < 0) return [];
  const e = envOf(side, c, { from: stmt.from, to: stmt.from });
  const end = c.pair[fn]!;
  let quiet = fn + 1;
  for (let j = fn + 1; j < end; j = on(c, j)) {
    if (!parts(c, j)) continue;
    const x = ifAt(c, j);
    const to = x ? x.to : endOf(c, j, true);
    // Whatever is called before anyone is asked has been done for a stranger.
    const calls = [...Array(Math.max(0, (x ? x.cond.to : to) - j)).keys()].map((k) => j + k).filter((k) => c.toks[k]!.k === "word" && c.toks[k + 1]?.t === "(" && !isDot(c, k - 1) && word(c, k) !== "if");
    if (!x && calls.some((k) => { const p = pathAt(c, k); return !p || !who(e.f, { from: k, to: p.to }); })) break;
    if (!x && [...Array(Math.max(0, to - j)).keys()].some((k) => c.toks[j + k]!.t === "." && c.toks[j + k + 2]?.t === "(" && !/^(?:json|getUser|getSession|auth)$/.test(c.toks[j + k + 1]!.t))) break;
    if (x && !isRefusal(c, x.body, new Set())) break;
    quiet = to;
    j = Math.max(j, to - 1);
  }
  return inBlock(e, fn, quiet, new Set());
}

/** The answer of a database read is checked right after it, before anyone else has it: the danger's own line is the read. */
function checkedAfter(side: Side): Stop[] {
  const c = side.codes.get(side.path);
  const at = c ? tokenOn(c, side.line) : null;
  if (!c || at === null) return [];
  const stmt = statementAt(c, at);
  const name = [stmt.from, stmt.from + 1].map((j) => word(c, j)).find((w) => w && !/^(?:const|let|var)$/.test(w));
  const d = doing(c, stmt);
  if (!name || d.from === stmt.from) return [];
  const p = pathAt(c, bare(c, c.lang === "go" ? d : { from: d.from, to: d.to }).from);
  const calls = p?.segs.filter((x) => x.call !== undefined).map((x) => x.name || p.root) ?? [];
  // A write has happened by the time it is looked at.
  if (!p || !calls.length || !calls.every((n) => READS.test(n) || /^(?:where|eq|limit|filter|filter_by|from|table|collection|doc|lean|exec|populate|include|with|order|join|QueryRow|Scan)$/.test(n)) || !calls.some((n) => READS.test(n))) return [];
  const own = c.up[stmt.from]!;
  const end = own < 0 ? c.toks.length : c.pair[own]!;
  const e: Env = { f: { c }, codes: side.codes, danger: { c, words: new Set([name]), keys: new Set() } };
  for (let j = endOf(c, stmt.from, true); j < end; j = on(c, j)) {
    if (c.toks[j]!.t === ";" || !parts(c, j)) continue;
    const x = ifAt(c, j);
    if (x) {
      if (!isRefusal(c, x.body, new Set([name]))) return [];
      const sigs = refuses(e, x.cond).filter((k) => k === `owner:${name}`);
      if (sigs.length) return [{ sigs, at: [{ path: c.path, from: lineOf(c, j), to: lineOf(c, x.to - 1) }] }];
      j = x.to - 1;
      continue;
    }
    const hit = callStop(e, j).filter((s) => s.sigs.includes(`owner:${name}`));
    if (hit.length) return hit;
    // `const mine = item.userId === me;` gives nobody the thing.
    const own = c.toks.slice(j, endOf(c, j, true));
    if (/^(?:const|let|var)$/.test(own[0]!.t) && own.some((t) => /^[!=]==?$/.test(t.t)) && !own.some((t) => t.k === "open")) continue;
    // Anything else with the thing in it comes too early.
    if (c.toks.slice(j, endOf(c, j, true)).some((t) => t.k === "word" && t.t === name)) return [];
  }
  return [];
}

// ------------------------------------------------------- does it stop it

const ON_VALUES = new Set<ClassId>(["in.command", "in.sql", "in.path", "in.xss", "in.ssrf", "in.redirect", "in.code", "in.proto"]);
const KINDS: Partial<Record<ClassId, readonly string[]>> = {
  "in.command": ["chars", "list", "num"], "in.sql": ["chars", "list", "num"], "in.xss": ["chars", "list", "num"], "in.path": ["chars", "list", "num", "under"], "in.ssrf": ["list", "host"],
  "in.redirect": ["chars", "list", "host"], "in.code": ["list"], "in.proto": ["list"],
};
const ASKED: Partial<Record<ClassId, RegExp>> = { "auth.object": /^owner:/, "auth.missing": /^(?:signed|role|owner:.*)$/, "auth.role": /^role$/, "auth.webhook": /^sender$/ };

const meets = (a: { path: string; line: number }, s: Stop): boolean => s.at.some((p) => p.path === a.path && p.from <= a.line && a.line <= p.to);
/** Whether every value of the danger is held by one of these. */
function held(cls: ClassId, x: { c: Code; e: Env; stmt: Span }, sigs: ReadonlySet<string>): boolean {
  const values = valuesIn(x.e.f, doing(x.c, x.stmt)).filter((v) => !/^(?:res|response|reply|w|ctx|c|next)$/.test(x.c.toks[v.s.from]!.t) || (v.key !== null && isOutside(v.key)));
  let any = false;
  for (const v of values) {
    if (isOurs(x.e.f, v.s)) continue;
    if (v.key === null) return false;
    if (!KINDS[cls]!.some((k) => sigs.has(`${k}:${v.key}`))) return false;
    any = true;
  }
  return any;
}

/** Whether a check that is new, and that this line is part of, stops what was found: the same question asked of the code before, and of it now. */
export function stopHolds(cls: ClassId, now: Side, was: Side | null, pointed: { path: string; line: number }): boolean {
  const x = stopsBefore(now);
  if (!x) return false;
  const old = new Set((was ? [...(stopsBefore(was)?.stops ?? []), ...stopsAtDoor(was), ...checkedAfter(was)] : []).flatMap((s) => s.sigs));
  const fresh = (s: Stop): string[] => s.sigs.filter((k) => !old.has(k));
  if (ON_VALUES.has(cls)) {
    if (!x.stops.some((s) => meets(pointed, s) && fresh(s).length)) return false;
    return held(cls, x, new Set(x.stops.flatMap((s) => s.sigs)));
  }
  const wanted = ASKED[cls];
  if (!wanted) return false;
  return x.stops.some((s) => meets(pointed, s) && fresh(s).some((k) => wanted.test(k)));
}
/** The same for a door whose own function asks before it does anything: the finding stands on the door's line, above the check, where guard.ts looks for none. */
export function askedAtDoor(cls: ClassId, now: Side, was: Side | null, pointed: { path: string; line: number }): boolean {
  if (cls !== "auth.missing" && cls !== "auth.role") return false;
  const old = new Set((was ? [...(stopsBefore(was)?.stops ?? []), ...stopsAtDoor(was)] : []).flatMap((s) => s.sigs));
  return stopsAtDoor(now).some((s) => meets(pointed, s) && s.sigs.some((k) => ASKED[cls]!.test(k) && !old.has(k)));
}
/** The same for a read whose answer is looked at right after it. guard.ts calls such a check too late, for it cannot see that nothing has the thing yet. */
export function readThenHeld(cls: ClassId, now: Side, was: Side | null, pointed: { path: string; line: number }): boolean {
  if (cls !== "auth.object" || (was && checkedAfter(was).length)) return false;
  return checkedAfter(now).some((s) => meets(pointed, s));
}
