/**
 * WHOSE A THING IS, AND WHO MAY COME IN (docs/code-safety.md, "Closed takes proof"): the two forms of textbook.ts that stand on who asks.
 *
 *   auth.object    the thing's owner is not who asks: refused. Or the question asks for both. In a function that does nothing else with what came in; and the field that says who asks
 *                  is one this project's sign-in always fills, for a question asked with nothing is a question asked of everybody's
 *   auth.missing   a check of the project's that stands on other doors of the file already, alone on each of them, and that is nothing but a check: nobody there, refused, and on
 *
 * Pure.
 */
import { bareLines, blockAt, fileOf, inserted, isAside, standsOnChanged, stillAt, textOf, wrote, type Edit, type Sides } from "./edit.js";
import { callIn, flat, isOf, isParam, linesOf, only, quoted, refusing, type Right } from "./forms.js";
import { isDot, lookup, namesAt } from "./names.js";
import { blockOf, endOf, listOf, on, statementAt, type Code, type Span } from "./shape.js";

const VALUE = "(?:req|request)\\.(?:query|body|params)\\.\\w+";
// ------------------------------------------------------------- whose thing it is

const OWNER = "(?:userId|user_id|ownerId|owner_id|authorId|author_id)";
const CALLER: Partial<Record<Code["lang"], string>> = { js: "(?:req|request)\\.user\\.(?:id|_id|uid|sub|userId)", py: "(?:current_user|g\\.user)\\.id", php: "(?:Auth::id\\(\\)|auth\\(\\)->id\\(\\)|\\$request->user\\(\\)->id)" };
const KEY = "(?:id|_id|pk|slug|uuid)";
interface Tongue { prep: RegExp; id: string; read: (id: string) => string; del: string; same: string; dot: string; both: (k: string) => string; tail: RegExp }
const TONGUES: Partial<Record<Code["lang"], Tongue>> = {
  js: {
    prep: /^(?:const|let)(?: (\w+)|\{([\w,]+)\})=(?:Number\()?(?:req|request)\.(?:params|query|body)(?:\.\w+)?\)?$/, id: VALUE, dot: "\\.", same: "!==",
    read: (id) => `^(?:const|let) (\\w+)=(?:await )?([\\w.]+)\\.(?:find|findUnique|findFirst|findOne|findById|findByPk|findUniqueOrThrow|findFirstOrThrow)\\((?:\\{where:\\{(?<k>${KEY}):(?:${id})(?<o>,[^{}]*)?\\}\\}|\\{(?<k2>${KEY}):(?:${id})(?<o2>,[^{}]*)?\\}|(?:${id}))\\)$`,
    del: "(?:delete|deleteMany|deleteOne|destroy|remove)", both: (caller) => `^,${OWNER}:${caller}$`, tail: /^(?:res|reply|response)$/,
  },
  py: {
    prep: /^(\w+)=(?:int\()?request\.(?:args|form)(?:\["\w+"\]|\.get\("\w+"\))\)?$/, id: 'request\\.(?:args|form)\\["\\w+"\\]', dot: "\\.", same: "!=",
    read: (id) => `^(\\w+)=(\\w+)\\.(?:query\\.(?:get|get_or_404)\\((?:${id})\\)|query\\.filter_by\\((?<k>${KEY})=(?:${id})(?<o>,[^()]*)?\\)\\.(?:first|one|first_or_404|one_or_none)\\(\\)|objects\\.get\\((?<k2>${KEY})=(?:${id})(?<o2>,[^()]*)?\\))$`,
    del: "(?:delete)", both: (caller) => `^,${OWNER}=${caller}$`, tail: /^(?:jsonify|JsonResponse)$/,
  },
  php: { prep: /^(?!)/, id: "(?!)", dot: "->", same: "!==", read: (id) => `^(\\$\\w+)=(\\w+)::(?:find|findOrFail)\\((?:${id})\\)$`, del: "(?!)", both: () => "(?!)", tail: /^(?:json_encode|response)$/ },
};
const SAYS = new Set(["return", "await", "echo", "true", "false", "null", "None", "True", "False"]);
const ANSWERS = new Set(["status", "code", "json", "send", "end", "type", "sendStatus"]);
/** Whether a statement hands out this one thing, or parts of it, or nothing. */
function handsOut(c: Code, s: Span, thing: string, tongue: Tongue): boolean {
  for (let i = s.from; i < s.to; i += 1) {
    const t = c.toks[i]!;
    if (t.k === "op" && !/^(?:[.,;:]|->|\?\.|\.\.\.|=>|=)$/.test(t.t)) return false;
    // An arrow is a key of a list in PHP and a function in JavaScript; a `=` names an argument in Python.
    if (t.t === "=>" && c.lang !== "php") return false;
    if (t.t === "=" && !(c.lang === "py" && c.toks[c.up[i]!]?.t === "(")) return false;
    if (t.k !== "word" || isDot(c, i - 1)) continue;
    const key = c.toks[i + 1]?.t;
    if ((key === ":" && c.toks[c.up[i]!]?.t === "{") || (key === "=" && c.lang === "py")) continue;
    if (SAYS.has(t.t) || t.t === thing) continue;
    if (!tongue.tail.test(t.t)) return false;
    if (c.lang === "js" && !isParam(c, t.t, i)) return false;
    for (let j = i + 1; j < s.to && (isDot(c, j) || c.toks[j]!.k === "open"); j = on(c, j)) if (isDot(c, j)) { if (!ANSWERS.has(c.toks[j + 1]?.t ?? "")) return false; j += 1; }
  }
  return true;
}
/** The function a statement stands in, when all it does is: take a name from the request, read one thing by it, ask whose it is, and hand it out. `asked`: the question is in the reading. */
function onlyIts(c: Code, at: number, guard: Span | null, caller: string): boolean {
  const tongue = TONGUES[c.lang]!;
  const ids = [tongue.id];
  const body = blockAt(c, at);
  if (c.kind.get(blockOf(c, at)) !== "fn") return false;
  let thing = "";
  let asked = false;
  /** What the thing was read by, to be able to say that it is the very one that goes. */
  let by = "";
  for (const s of body) {
    const text = flat(c, s);
    const prep = !thing && !asked ? tongue.prep.exec(text) : null;
    if (prep) { for (const n of (prep[1] ?? prep[2] ?? "").split(",")) if (n) ids.push(quoted(n)); continue; }
    if (!thing && !asked) {
      // Who is not signed in at all may be sent away first.
      if (/^!(?:req|request)\.(?:user|session\.user)$/.test(refusing(c, s) ?? "")) continue;
      // A parameter of the function is what it was called with.
      const params = c.lang === "js" ? [] : [...new Set(c.toks.slice(s.from, s.to).filter((t) => t.k === "word").map((t) => t.t))].filter((n) => isParam(c, n, s.from) && !/^(?:\$?request|\$?this|self)$/.test(n)).map(quoted);
      const id = [...ids, ...params].join("|");
      const long = text.replace(/\{where:\{(\w+)([,}])/, "{where:{$1:$1$2");
      const m = new RegExp(tongue.read(id)).exec(long);
      const more = m?.groups?.o ?? m?.groups?.o2;
      if (m) { thing = m[1]!; if (more) { if (!new RegExp(tongue.both(caller)).test(more)) return false; asked = true; } else if (c.lang === "js") by = `${m[2]!}\n${text.replace(/^.*?\(|\)$/g, "")}`; continue; }
      const gone = new RegExp(`^(?:return )?(?:await )?[\\w.]+\\.${tongue.del}\\(\\{where:\\{${KEY}:(?:${id})(,[^{}]*)\\}\\}\\)$`).exec(long);
      if (!gone || !new RegExp(tongue.both(caller)).test(gone[1]!)) return false;
      asked = true;
      thing = "\u0001";
      continue;
    }
    if (guard && s.from === guard.from) { asked = true; continue; }
    const cond = refusing(c, s);
    if (cond !== null && (cond === `!${thing}` || cond === `not ${thing}` || cond === `${thing} is None` || cond === `${thing}===null`)) continue;
    const [model, id] = by.split("\n");
    if (asked && model && id && new RegExp(`^(?:await )?${quoted(model)}\\.${tongue.del}\\(${quoted(id)}\\)$`).test(text)) continue;
    if (!asked || !handsOut(c, s, thing, tongue)) return false;
  }
  return asked;
}
/** The thing's owner held against who asks: `item.userId !== req.user.id`. The words of who asks, or null. */
function compared(c: Code, cond: string): { thing: string; caller: string } | null {
  const t = TONGUES[c.lang];
  if (!t) return null;
  const [own, me] = [`(\\$?\\w+)(?:${t.dot}|\\?\\.)${OWNER}(?:\\.toString\\(\\))?`, `(${CALLER[c.lang]!})`];
  const m = new RegExp(`^(?:!(\\$?\\w+)\\|\\|)?${own}${t.same}${me}$`).exec(cond);
  if (m && (!m[1] || m[1] === m[2])) return { thing: m[2]!, caller: m[3]! };
  const turned = new RegExp(`^${me}${t.same}${own}$`).exec(cond);
  return turned ? { thing: turned[2]!, caller: turned[1]! } : null;
}
const NAMED = /\b(?:user|session|auth|current_?user|passport|jwt|token|claims|principal|login|identity)\b|[uU]ser_?[iI][dD]|\breq(?:uest)?\s*\[|\bassign\s*\(\s*req|\breq(?:uest)?\.\w+\s*=(?!=)|\bg\.\w+\s*=(?!=)|x-user/i;
const ITS_FILE = /(?:^|\/)[^/]*(?:auth|session|login|passport|middleware|identity|current[_-]?user)[^/]*$/i;
/** What stands in a file that finds out who somebody is. */
const FINDS_OUT = /\.(?:user|session|auth)\s*=(?!=)|jwt|jsonwebtoken|jose\b|passport|clerk|next-auth|getServerSession|user_loader|verify\w*\s*\(|decode\w*\s*\(|\bcookies?\b|authorization|setUser|login_user/i;
/** Whether the branch touched a file that has to do with who somebody is, or the rest of this one when it has. */
const whoTouched = (x: Sides, e: Edit): boolean => [...x.changed].some(([p, lines]) => {
  if (isAside(p)) return false;
  const says = FINDS_OUT.test(bareLines(p, `${x.was.get(p) ?? ""}\n${x.texts.get(p) ?? ""}`).join("\n"));
  const own = linesOf(e.c1, e.to!);
  // A setting may turn off what no code did.
  if (!x.now.has(p) && wrote(x, p).some((l) => /auth|session|user|login|jwt|token|secret/i.test(l.text))) return true;
  return p === e.c1.path ? says && [...lines].some((n) => n < own.from || n > own.to) : says || ITS_FILE.test(p);
});
/** Every place a file of the project says who somebody is, `req.user = ...`: what it is given, and by which statement. null: one of them says it in a way nobody can follow. */
function signIns(x: Sides): Array<{ c: Code; s: Span; to: string }> | null {
  const out: Array<{ c: Code; s: Span; to: string }> = [];
  for (const [p, c] of x.old) {
    if (c.lang !== "js" || isAside(p)) continue;
    // A library that does it, or a word that writes a whole object over another.
    if (c.toks.some((t, i) => (t.k === "str" && /passport/.test(t.t)) || (t.t === "assign" && isDot(c, i - 1) && /^(?:req|request)$/.test(c.toks[i + 2]?.t ?? "")))) return null;
    for (let i = 1; i < c.toks.length; i += 1) {
      if (c.toks[i]!.t !== "user" || c.toks[i - 2]?.t === "session" || !(isDot(c, i - 1) || (c.toks[i]!.k === "str" && c.toks[i - 1]!.t === "["))) continue;
      const after = c.toks[i]!.k === "str" ? i + 2 : i + 1;
      // A field of it given or taken away by itself: then it is not what it was made.
      if (isDot(c, after) && c.toks[after + 2]?.t === "=") return null;
      if (!/^(?:=|\|\|=|\?\?=|&&=)$/.test(c.toks[after]?.t ?? "")) continue;
      const s = statementAt(c, i);
      const m = /^(?:req|request)\.user=(?!=)(.*)$/.exec(flat(c, s));
      if (!m) return null;
      out.push({ c, s, to: m[1]! });
    }
  }
  return out;
}
/** Whether this says who somebody is with a field that has something in it, whoever comes: `{ id: uid }`, where `if (!uid)` sent everybody else away. */
function fills(c: Code, s: Span, to: string, field: string): boolean {
  const open = c.pair[s.to - 1];
  if (!/^\{.*\}$/.test(to) || open === undefined || c.toks[open - 1]?.t !== "=") return false;
  const own = listOf(c, open).map((p) => flat(c, p));
  const value = own.flatMap((t) => (t === field ? [field] : t.startsWith(`${field}:`) ? [t.slice(field.length + 1)] : []));
  if (own.some((t) => t.startsWith("...")) || value.length !== 1 || !/^\w+(?:\.\w+)*$/.test(value[0]!)) return false;
  const root = lookup(c, value[0]!.split(".")[0]!, s.from);
  const block = blockAt(c, s.from);
  return root.is === "one" && root.g.how === "set" && block.some((b) => b.to <= s.from && (refusing(c, b) ?? "").replace(/\?\./g, ".").split("||").includes(`!${value[0]}`));
}
/** Whether who asks is known by a name this project filled before the fix, and nothing the branch wrote elsewhere has to do with who somebody is. */
function callerStands(x: Sides, e: Edit, caller: string): boolean {
  const c = e.c1;
  if (c.lang === "js") {
    const field = caller.split(".").at(-1)!;
    const all = signIns(x);
    if (!all?.length || !all.every((a) => fills(a.c, a.s, a.to, field)) || !checksKnown(x, e)) return false;
  } else {
    const re = new RegExp(`(?<![\\w.$])${quoted(caller).replace(/\\\./g, "\\s*\\.\\s*")}(?!\\w)(?!\\s*=(?!=))`);
    if (![...x.was].some(([p, t]) => !isAside(p) && re.test(bareLines(p, t).join("\n")))) return false;
    if (caller.startsWith("current_user") && !isOf(c, "current_user", e.to!.from, /^flask_login$/)) return false;
  }
  const own = linesOf(c, e.to!);
  const plain = new RegExp(`[$\\w?.>-]*\\b${OWNER}(?:\\.toString\\(\\))?\\s*(?:!==?|[:=])\\s*${quoted(caller)}(?!\\w)`, "g");
  return !whoTouched(x, e) && ![...x.changed].some(([p, lines]) => !isAside(p) && ((!lines.size && x.was.has(p) && NAMED.test(x.was.get(p)!))
    || wrote(x, p).some((l) => !(p === c.path && l.line >= own.from && l.line <= own.to) && NAMED.test(l.text.replace(plain, "")))));
}
/** Whether every check in front of the finding's own door is one whose code is at hand: it may be the one that says who somebody is. */
function checksKnown(x: Sides, e: Edit): boolean {
  const s = doorOf(e.c0, e.stmt.from);
  return !s || onDoor(x, e.c0, s).length === hung(e.c0, s).length && onDoor(x, e.c0, s).every((g) => x.old.has(g.def));
}
export function object(x: Sides, e: Edit): Right | null {
  const c = e.c1;
  const tongue = TONGUES[c.lang];
  if (!tongue || !e.to) return null;
  for (const s of inserted(e)) {
    const cond = c.toks[s.from]!.t === "if" && blockAt(c, s.from).some((y) => y.from === s.from && y.to >= s.to) ? refusing(c, s) : null;
    const who = cond === null ? null : compared(c, cond);
    // In front of the finding's own thing, and not of the one in the next function.
    if (who && blockAt(c, s.from).some((y) => y.from === stillAt(e, s)) && isWhole(c, s, who.caller) && callerStands(x, e, who.caller) && readsIt(c, s, who.thing)) return { at: linesOf(c, s) };
  }
  const s = only(e);
  if (!s) return null;
  const caller = new RegExp(`,${OWNER}[:=](${CALLER[c.lang]!})(?=[)}])`).exec(flat(c, s));
  // The question that was there, and one word more.
  const bare = (t: string): string => t.replace(/\.find(?:Unique|First|One)\(/, ".find(").replace(/\.delete(?:Many|One)?\(/, ".delete(");
  if (!caller || bare(flat(c, s).replace(caller[0], "")) !== bare(flat(e.c0, e.stmt)) || (c.lang === "js" && !isParam(c, caller[1]!.split(".")[0]!, s.from))) return null;
  return onlyIts(c, s.from, null, quoted(caller[1]!)) && callerStands(x, e, caller[1]!) ? { at: linesOf(c, s) } : null;
}
const readsIt = (c: Code, guard: Span, thing: string): boolean => blockAt(c, guard.from).some((s) => s.to <= guard.from && namesAt(c, s).some((g) => g.name === thing && g.how === "set"));
const isWhole = (c: Code, s: Span, caller: string): boolean => (c.lang !== "js" || isParam(c, caller.split(".")[0]!, s.from)) && onlyIts(c, s.from, s, quoted(caller));

// ------------------------------------------------------------- a check on a door

const DOOR = /^\w+\.(?:get|post|put|patch|delete|all)$/, ROUTE = /^@\w+\.(?:route|get|post|put|patch|delete)\(/;
/** What hangs between the address of a door and what it does, or right under it in Python. */
function hung(c: Code, s: Span): Span[] {
  if (c.lang === "py") {
    const out: Span[] = [];
    for (let i = s.from; i < s.to && c.toks[i]!.t !== "def"; i += 1) if (c.toks[i]!.t === "@" && c.toks[i]!.k === "op" && !(isDot(c, i + 2) && /^(?:route|get|post|put|patch|delete)$/.test(c.toks[i + 3]?.t ?? ""))) { let to = i + 1; while (to < s.to && c.toks[to]!.t !== ";" && c.toks[to]!.t !== "@" && c.toks[to]!.t !== "def") to = on(c, to); out.push({ from: i + 1, to }); i = to - 1; }
    return out;
  }
  const call = c.lang === "js" ? callIn(c, s, DOOR) : null;
  return call && c.toks[call.args[0]!?.from]?.k === "str" ? call.args.slice(1, -1) : [];
}
/** The checks on a door, each with the file it is from. */
function onDoor(x: Sides, c: Code, s: Span): Array<{ text: string; key: string; def: string; name: string }> {
  const out: Array<{ text: string; key: string; def: string; name: string }> = [];
  const add = (span: Span): void => {
    const text = flat(c, span);
    const name = /^(\w+)(?:\((?:"[\w-]*"(?:,"[\w-]*")*)?\))?$/.exec(text)?.[1];
    const l = name ? lookup(c, name, span.from) : null;
    if (!name || l?.is !== "one" || (l.g.how !== "import" && l.g.how !== "fn" && l.g.how !== "set")) return;
    const file = l.g.how === "import" ? fileOf(x, c.path, l.g.from ?? "", c.lang) : c.path;
    if (file === null) return;
    out.push({ text, key: `${file || l.g.from}#${(l.g.how === "import" && l.g.orig) || name}#${text.slice(name.length)}`, def: file || (l.g.how === "import" ? `lib:${l.g.from}` : ""), name: (l.g.how === "import" && l.g.orig) || name });
  };
  hung(c, s).forEach(add);
  return out;
}
/** The door a place stands behind, or is: the nearest one. */
function doorOf(c: Code, at: number): Span | null {
  for (let i = at; i >= 0; i = c.up[i]!) {
    const s = statementAt(c, i);
    const call = callIn(c, { from: s.from, to: endOf(c, s.from, true) }, DOOR);
    if (call && call.at === s.from) return { from: s.from, to: c.pair[call.open]! + 1 };
  }
  return null;
}
export function door(x: Sides, e: Edit): Right | null {
  if (!e.to || whoTouched(x, e)) return null;
  const { c0, c1 } = e;
  const py = c1.lang === "py";
  for (const at of inserted(e)) {
    const text = textOf(c1, at);
    const [was, is] = py ? [e.from, e.to] : [doorOf(c0, e.stmt.from), doorOf(c1, stillAt(e, at))];
    if (!was || !is || at.from < is.from || at.to > is.to) continue;
    // The first one after the address: nothing is done before it. In Python right under the line that makes it a door.
    const [g, ...rest] = onDoor(x, c1, is).filter((n) => !onDoor(x, c0, was).some((o) => o.key === n.key));
    if (!g || rest.length || (py ? text !== `@${g.text}` || !/^@\w+\.(?:route|get|post|put|patch|delete)\([^@]*\);?@\w+;/.test(`${textOf(c1, is)};`) : flat(c1, callIn(c1, is, DOOR)!.args[1]!) !== g.text || (text !== `${g.text},` && text !== `,${g.text}`))) continue;
    // Other doors of this file have it already, with the same words, and none has another: where one asks for more than this, nobody can say that this is enough.
    const others = doorsOf(c0).filter((s) => (!py || ROUTE.test(textOf(c0, s))) && !(s.from <= e.stmt.from && e.stmt.from < s.to)).map((s) => hung(c0, s).map((h) => flat(c0, h))).filter((l) => l.length);
    if (!others.length || !others.every((l) => l.length === 1 && l[0] === g.text) || MORE.test(bareLines(c0.path, x.was.get(c0.path) ?? "").join("\n"))) continue;
    if (g.def.startsWith("lib:")) { if (/^lib:(?:flask_login|django\.contrib\.auth\.decorators)$/.test(g.def) && g.name === "login_required") return { at: linesOf(c1, at) }; continue; }
    const [before, after] = [x.old.get(g.def), x.now.get(g.def)];
    const moved = g.def === c1.path ? [...(x.changed.get(c1.path) ?? [])].some((n) => n < linesOf(c1, e.to!).from || n > linesOf(c1, e.to!).to) : standsOnChanged(x, g.def);
    if (before && after && !moved && defOf(before, g.name) === defOf(after, g.name) && stopsNobody(x, after, g.name)) return { at: linesOf(c1, at) };
  }
  return null;
}
/** Every place of a file where a door is made. */
function doorsOf(c: Code): Span[] {
  const out: Span[] = [];
  for (let i = 0; i < c.toks.length; i += 1) {
    if (c.lang === "js" && c.toks[i]!.t === "(" && c.pair[i]! > i && DOOR.test(textOf(c, { from: Math.max(0, i - 3), to: i }))) out.push({ from: i - 3, to: c.pair[i]! + 1 });
    if (c.lang === "py" && c.toks[i]!.t === "@" && c.toks[i]!.k === "op") { const from = i; while (i < c.toks.length && c.toks[i]!.t !== "def") i += 1; out.push({ from, to: Math.min(i + 1, c.toks.length) }); }
  }
  return out;
}
/** The whole of what a name stands for in a file, and the block of its function. */
function bodyOf(c: Code, name: string): { from: number; open: number } | null {
  const l = lookup(c, name, c.toks.length - 1);
  if (l.is !== "one" || (l.g.how !== "fn" && l.g.how !== "set")) return null;
  let to = l.g.at;
  while (to < c.toks.length && c.toks[to]!.t !== ";" && c.kind.get(to) !== "fn") to = on(c, to);
  return c.kind.get(to) === "fn" ? { from: l.g.at, open: to } : null;
}
const defOf = (c: Code, name: string): string | null => { const b = bodyOf(c, name); return b && textOf(c, { from: b.from, to: c.pair[b.open]! + 1 }); };

/** Words of a file where more is asked of somebody than to be there. */
const MORE = /admin|role|staff|super_?user|permission|privilege/i;
const TYPED = "(?::[\\w.]+(?:<[\\w.,<>]*>)?)?";
const CHECK = new RegExp(`^\\w+${TYPED}=?(?:async )?(?:function)?\\((req|request)${TYPED},(\\w+)${TYPED},(\\w+)${TYPED}\\)${TYPED}(?:=>)?$`);
const PERSON = "(?:req|request)\\.(?:user|session\\.(?:userId|user_id|uid))";
const PY_PERSON = '(?:session\\.get\\("(?:user|user_id|userid|uid)"\\)|g\\.user)';
/**
 * Whether a check of the project's own lets in nobody who is not there. Its whole body is known: names for who asks, a refusal when there is nobody, and on. One that reads a token
 * itself, asks for more, or lets some by first is not here: it may be right, and a person has a look.
 */
function stopsNobody(x: Sides, c: Code, name: string): boolean {
  const fn = bodyOf(c, name);
  if (!fn) return false;
  const [head, body] = [textOf(c, { from: fn.from, to: fn.open }), blockAt(c, fn.open + 1)];
  if (c.lang === "js") {
    const next = CHECK.exec(head)?.[3];
    // And who somebody is, is said nowhere in a way that makes a guest one.
    if (!next || !signIns(x)?.every((a) => /^(?:await )?[\w.]+(?:\(.*\))?$/.test(a.to) || ["id", "_id", "uid", "sub", "userId"].some((f) => fills(a.c, a.s, a.to, f)))) return false;
    const names = [PERSON];
    while (body.length > 2) { const m = new RegExp(`^const (\\w+)=${PERSON}$`).exec(flat(c, body.shift()!).replace(/\?\./g, ".")); if (!m) return false; names.push(m[1]!); }
    return body.length === 2 && new RegExp(`^!(?:${names.join("|")})$`).test((refusing(c, body[0]!) ?? "").replace(/\?\./g, ".")) && new RegExp(`^(?:return )?${next}\\(\\)$`).test(flat(c, body[1]!));
  }
  // `def check(view): @wraps(view) def inner(...): if nobody: refuse; return view(...)`, and `return inner`.
  const view = /^\w+\((\w+)\)$/.exec(head)?.[1];
  const inner = body.length === 3 && flat(c, body[0]!) === `@wraps(${view})` && isOf(c, "wraps", fn.open, /^functools$/) ? /^def (\w+)\(\*args,\*\*kwargs\)\{/.exec(flat(c, body[1]!))?.[1] : undefined;
  if (!view || !inner || flat(c, body[2]!) !== `return ${inner}`) return false;
  let open = body[1]!.from;
  while (open < body[1]!.to && c.kind.get(open) !== "fn") open = on(c, open);
  const own = blockAt(c, open + 1);
  const cond = own.length === 2 ? refusing(c, own[0]!) ?? "" : "";
  const nobody = new RegExp(`^(?:not ${PY_PERSON}|${PY_PERSON} ?is None|"(?:user|user_id|userid|uid)" ?not in session|not current_user\\.is_authenticated)$`).test(cond);
  const from = /current_user/.test(cond) ? isOf(c, "current_user", open + 1, /^flask_login$/) : isOf(c, /\bsession\b/.test(cond) ? "session" : "g", open + 1, /^flask$/);
  return nobody && from && flat(c, own[1]!) === `return ${view}(*args,**kwargs)`;
}
