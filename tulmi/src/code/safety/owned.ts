/**
 * THE CALLER'S OWN, AND NOTHING THE CALLER SAID (docs/code-safety.md, "Closed takes proof"). Two right fixes that stand in the danger's own statement, as right.ts has the others.
 *
 *   ownedNow   somebody else's data: the question to the database itself asks for the caller's own ("where id and owner"), in a place where nothing can turn that off:
 *              no spread over it, no `or`, no `not`, no value that may be empty where the database would then leave the condition out
 *   oursNow    trusted from outside: every value in the statement is written out, or was read from our own database by a number and nothing else that came in, or says who is signed in
 *
 * Pure.
 */
import { bare, isDot, isOurs, isOutside, keyOf, lookup, pathAt, who, type Frame, type Path } from "./names.js";
import { callsIn, constText, isFrom, keysOf, literal, nothingBeside, objectAt, RESPONSE, sentenceAt, type Sentence } from "./right.js";
import { cut, lineOf, listOf, unwrapped, type Code, type Span } from "./shape.js";
import { isOwnerName, valuesIn } from "./asked.js";
import { stopsBefore, type Side } from "./stops.js";

const word = (c: Code, i: number): string => (c.toks[i]?.k === "word" ? c.toks[i]!.t : "");

// ----------------------------------------------------------- the caller's own

const FILTERS = /^(?:findUnique|findUniqueOrThrow|findFirst|findFirstOrThrow|findMany|findAll|findAndCountAll|findOne|update|updateMany|delete|deleteMany|destroy|count)$/;
const BY_FIELDS = /^(?:findOneBy|findBy|findOneByOrFail|countBy|filter_by|get_object_or_404|get_list_or_404)$/;
const BY_ID_TOO = /^(?:findOne|find|updateOne|updateMany|deleteOne|deleteMany|findOneAndUpdate|findOneAndDelete|exists)$/;
const HOLDS = /^(?:project|team|org|organi[sz]ation|account|workspace|company|store|shop|tenant|list|board|order|invoice|document|folder|course|channel|customer|booking|thread|post|album|report|site|property)$/;
/** Links of a chain that only ask for less, or say what is wanted. Any other, `or` first of all, and nobody can say what the question is. */
const LINKS = /^(?:from|table|collection|doc|select|update|delete|eq|match|where|andWhere|filter|filter_by|single|maybeSingle|limit|order|orderBy|order_by|returning|get|first|firstOrFail|find|findOrFail|one|one_or_none|scalar_one_or_none|scalars|query|execute|all|lean|exec|populate|First|Where|Find|Take|Delete|Model|Table|WithContext|Updates|objects|session|db|query_builder|prefetch|options|then|items|run)$/;

/** Whether this says who is signed in and is never just empty: with nothing in it, some databases leave the condition out. */
function callerHere(f: Frame, s: Span, held: ReadonlySet<string>, empty: boolean): boolean {
  const c = f.c;
  let r = s;
  const o = objectAt(c, r);
  if (o !== null) { const k = keysOf(c, o); if (k.length !== 1 || !k[0]!.plain || !/^(?:equals|eq|\$eq)$/.test(k[0]!.name)) return false; r = k[0]!.value; }
  const w = who(f, r);
  if (!w || (w.is !== "id" && !(w.is === "user" && c.lang !== "js" && c.lang !== "go"))) return false;
  return w.sure || !empty || held.has("signed");
}

/** Whether an object of conditions names the owner: every way to it written out, with nothing spread over it. */
function objectAsks(f: Frame, open: number, held: ReadonlySet<string>, deep = 0): boolean {
  const c = f.c;
  if (deep > 3) return false;
  const keys = keysOf(c, open);
  // One that is spread in, or has no name yet, may put another in its place.
  if (keys.some((k) => !k.name) || new Set(keys.map((k) => k.name)).size !== keys.length || c.toks.slice(open, c.pair[open]!).some((t) => t.t === "..." || t.t === "**")) return false;
  return keys.some((k) => {
    if (isOwnerName(k.name) && callerHere(f, k.value, held, true)) return true;
    const o = objectAt(c, k.value);
    if (o !== null && (/^(?:AND|\$and|is|some)$/.test(k.name) || HOLDS.test(k.name) || isOwnerName(k.name))) return objectAsks(f, o, held, deep + 1) || (isOwnerName(k.name) && keysOf(c, o).length === 1 && /^(?:id|_id)$/.test(keysOf(c, o)[0]!.name) && callerHere(f, keysOf(c, o)[0]!.value, held, true));
    const r = unwrapped(c, k.value);
    if (/^(?:AND|\$and)$/.test(k.name) && c.toks[r.from]?.t === "[") return listOf(c, r.from).some((a) => { const x = objectAt(c, a); return x !== null && objectAsks(f, x, held, deep + 1); });
    return false;
  });
}

const COLUMN = "(?:[\\w\"`]+\\.)?[\"`]?(\\w+)[\"`]?";
const MARK = "(\\$\\d+|\\?|%s|:\\w+|@\\w+)";
/** The arguments a command's text ties to an owner: which sign it is, or null when the text says anything but `this and that and that`. */
function ownerMark(text: string): { nth?: number; name?: string } | null {
  const t = text.replace(/\s+/g, " ").trim().replace(/;$/, "");
  if (/--|\/\*|;|\b(?:or|not|union|case|coalesce|ifnull|select .* select|exists|any|like|between)\b|\|\|/i.test(t)) return null;
  const m = /^(?:select|update|delete)\b.*? where (.+?)(?: (?:order by|limit|returning|for update|group by)\b.*)?$/i.exec(t);
  if (!m) return null;
  const parts_ = m[1]!.split(/ and /i);
  const one = new RegExp(`^\\(?${COLUMN} ?= ?(?:${MARK}|'[^']*'|\\d+|true|false)(?:::\\w+)?\\)?$`, "i");
  let hit: string | null = null;
  const start = t.length - (t.length - t.toLowerCase().indexOf(" where ")) + 7;
  let at = start;
  for (const p of parts_) {
    const x = one.exec(p.trim());
    if (!x) return null;
    if (hit === null && x[2] && isOwnerName(x[1]!)) { hit = x[2]!; at = t.indexOf(p, start) + p.lastIndexOf(x[2]!); }
  }
  if (hit === null) return null;
  if (hit.startsWith("$")) return { nth: Number(hit.slice(1)) - 1 };
  if (hit.startsWith(":") || hit.startsWith("@")) return { name: hit.slice(1) };
  return { nth: (t.slice(0, at).match(hit === "?" ? /\?/g : /%s/g) ?? []).length };
}

/** The arguments that are handed over beside a command's text: a list, or one by one. */
function handed(c: Code, args: readonly Span[]): { list: Span[]; named: Map<string, Span> } {
  const named = new Map<string, Span>();
  if (args.length === 1) {
    const r = unwrapped(c, args[0]!);
    const t = c.toks[r.from];
    if (t?.k === "open" && c.pair[r.from] === r.to - 1 && t.t === "{" ) { for (const k of keysOf(c, r.from)) if (k.name) named.set(k.name, k.value); return { list: [], named }; }
    if (t?.k === "open" && c.pair[r.from] === r.to - 1 && t.t === "[") {
      const inner = listOf(c, r.from);
      if (inner.some((s) => cut(c, s.from, s.to, ["=>"]).length > 1)) { for (const k of keysOf(c, r.from)) if (k.name) named.set(k.name.replace(/^:/, ""), k.value); return { list: [], named }; }
      return { list: inner, named };
    }
    const tuple = cut(c, r.from, r.to, [","]).filter((s) => s.to > s.from);
    if (c.lang === "py") return { list: tuple, named };
  }
  return { list: [...args], named };
}
function textAsks(f: Frame, text: string | null, args: readonly Span[], held: ReadonlySet<string>): boolean {
  const m = text === null ? null : ownerMark(text);
  if (!m) return false;
  if (args.some((a) => f.c.toks[a.from]!.t === "...")) return false;
  const h = handed(f.c, args);
  const a = m.name ? h.named.get(m.name) : h.list[m.nth!];
  return !!a && callerHere(f, a, held, false);
}

/** `eq(t.userId, me)`, `and(eq(..), eq(..))`, `Item.user_id == current_user.id`. */
function conditionAsks(f: Frame, s0: Span, held: ReadonlySet<string>): boolean {
  const c = f.c;
  const s = unwrapped(c, s0);
  const last = (x: Span): string => { const p = pathAt(c, x.from); return p && p.to === x.to && p.segs.length && p.segs.every((y) => y.call === undefined) ? p.segs.at(-1)!.name : ""; };
  const p = pathAt(c, s.from);
  const call = p?.segs[0];
  if (p && p.to === s.to && p.segs.length === 1 && call!.name === "" && call!.call !== undefined && c.lang === "js") {
    const a = listOf(c, call!.call);
    if (!isFrom(c, p, /^drizzle-orm/, new RegExp(`^${p.root}$`))) return false;
    return p.root === "and" ? a.some((x) => conditionAsks(f, x, held)) : p.root === "eq" && a.length === 2 && isOwnerName(last(a[0]!)) && callerHere(f, a[1]!, held, true);
  }
  if (c.lang !== "py") return false;
  const two = cut(c, s.from, s.to, ["=="]);
  if (two.length === 2 && cut(c, s.from, s.to, ["|", "&", "or", "and", "if", "~"]).length === 1) return isOwnerName(last(two[0]!)) && callerHere(f, two[1]!, held, false);
  return cut(c, s.from, s.to, ["=", "==", "|", "or", "if"]).length === 2 && isOwnerName(word(c, s.from).replace(/^.*__(?=user|owner)/, "")) && c.toks[s.from + 1]?.t === "=" && callerHere(f, { from: s.from + 2, to: s.to }, held, false);
}

/** Whether a statement asks the database for the caller's own, in one of the ways that are known. */
function asksForOwn(x: Sentence, held: ReadonlySet<string>): boolean {
  const { c, f, s } = x;
  const p = pathAt(c, bare(c, s).from);
  if (!p || p.to !== bare(c, s).to) return false;
  const calls = p.segs.map((y) => ({ y, name: y.name || p.root })).filter((k) => k.y.call !== undefined);
  if (!calls.length || RESPONSE.test(p.root) || /^(?:console|logger|log|JSON)$/.test(p.root) || isOutside(keyOf(f, { from: p.at, to: p.to }) ?? "")) return false;
  // `current_user.items.get(id)`, `auth()->user()->items()->findOrFail($id)`: the question starts from the person.
  const first = p.segs.findIndex((_y, i) => { const end = endOfSeg(c, p, i); const w = who(f, { from: p.at, to: end }); return w?.is === "user"; });
  if (first >= 0 && first < p.segs.length - 1 && p.segs.slice(first + 1).every((y) => LINKS.test(y.name) || (y === p.segs[first + 1] && y.call === undefined) || (c.lang === "php" && y === p.segs[first + 1] && listOf(c, y.call!).length === 0)) && /^(?:find|findOrFail|get|first|firstOrFail|filter_by)$/.test(p.segs.at(-1)!.name)) return true;
  const chain = calls.every((k) => LINKS.test(k.name) || FILTERS.test(k.name) || BY_FIELDS.test(k.name) || BY_ID_TOO.test(k.name) || /^(?:queryrow|exec|query|prepare|scan)$/i.test(k.name));
  if (!chain) return false;
  return calls.some(({ y, name }, i) => {
    const args = listOf(c, y.call!);
    const o0 = objectAt(c, args[0]);
    const whereOf = (o: number | null): boolean => o !== null && !c.toks.slice(o + 1, c.pair[o]!).some((t, k) => t.t === "..." && c.up[o + 1 + k] === o) && keysOf(c, o).filter((k) => k.name === "where").length === 1 && keysOf(c, o).some((k) => k.name === "where" && ((w) => w !== null ? objectAsks(f, w, held) : conditionAsks(f, k.value, held))(objectAt(c, k.value)));
    if (c.lang === "js") {
      if (FILTERS.test(name) && (whereOf(o0) || (name === "update" && args.length === 2 && whereOf(objectAt(c, args[1]))))) return true;
      if (BY_FIELDS.test(name) && o0 !== null) return objectAsks(f, o0, held);
      if (BY_ID_TOO.test(name) && o0 !== null && keysOf(c, o0).some((k) => k.name === "_id")) return objectAsks(f, o0, held);
      if (name === "eq" && args.length === 2) return isOwnerName(literal(c, args[0]!) ?? "") && callerHere(f, args[1]!, held, false);
      if (name === "where" || name === "andWhere" || name === "match") {
        if (args.length === 1) return o0 !== null ? objectAsks(f, o0, held) : conditionAsks(f, args[0]!, held);
        const op = args.length === 3 ? literal(c, args[1]!) : "=";
        return (op === "=" || op === "==") && isOwnerName((literal(c, args[0]!) ?? "").replace(/^\w+\./, "")) && callerHere(f, args.at(-1)!, held, true);
      }
      if (/^(?:query|execute)$/.test(name)) return textAsks(f, args[0] ? constText(f, args[0]) : null, args.slice(1), held);
      if (/^(?:get|all|run)$/.test(name) && calls[i - 1]?.name === "prepare") { const t = listOf(c, calls[i - 1]!.y.call!)[0]; return textAsks(f, t ? constText(f, t) : null, args, held); }
      return false;
    }
    if (c.lang === "py") {
      if (/^(?:execute)$/.test(name)) return textAsks(f, args[0] ? constText(f, args[0]) : null, args.slice(1), held);
      const model = name === "get" ? p.segs.some((z) => z.name === "objects") : true;
      return model && /^(?:filter|filter_by|get|where|get_object_or_404)$/.test(name) && !args.some((a) => c.toks[a.from]!.t === "*" || c.toks[a.from]!.t === "**" || c.toks[a.from]!.t === "~") && args.some((a) => conditionAsks(f, a, held));
    }
    if (c.lang === "php") {
      if (name === "where" && args.length === 2) return isOwnerName(literal(c, args[0]!) ?? "") && callerHere(f, args[1]!, held, false);
      if (name === "execute" && calls[i - 1]?.name === "prepare") { const t = listOf(c, calls[i - 1]!.y.call!)[0]; return textAsks(f, t ? constText(f, t) : null, args, held); }
      return false;
    }
    if (/^(?:QueryRow|Query|Exec)(?:Context)?$/.test(name)) { const at = /Context$/.test(name) ? 1 : 0; return textAsks(f, args[at] ? constText(f, args[at]!) : null, args.slice(at + 1), held); }
    if (name === "Where" || name === "First") { const at = name === "First" ? 1 : 0; const t = args[at] ? constText(f, args[at]!) : null; return textAsks(f, t === null ? null : `select x where ${t}`, args.slice(at + 1), held); }
    return false;
  });
}
const endOfSeg = (c: Code, p: Path, i: number): number => { const y = p.segs[i]!; if (y.call !== undefined) return c.pair[y.call]! + 1; let j = p.at + 1; let k = 0; while (j < p.to) { if (isDot(c, j)) { if (k === i) return j + 2; j += 2; } else if (c.toks[j]!.k === "open") { if (p.segs[k]?.call === undefined && c.toks[j]!.t === "[") { if (k === i) return c.pair[j]! + 1; } j = c.pair[j]! + 1; if (p.segs[k]?.name === "" || c.toks[j - 1]!.t === "]") k += 1; continue; } else { j += 1; continue; } if (c.toks[j]?.t !== "(") k += 1; else { if (k === i) return c.pair[j]! + 1; j = c.pair[j]! + 1; k += 1; } } return p.to; };

/** Whether what is asked for at this place is now asked for with its owner, on a line that is new and that the reader points at: whether the owner is the right one to ask for is a reader's to say. */
export function ownedNow(now: Side, was: Side, lines: ReadonlySet<number>, pointed: { path: string; line: number }): boolean {
  const [x, old] = [sentenceAt(now), sentenceAt(was)];
  if (!x || !old || pointed.path !== now.path || pointed.line < lineOf(x.c, x.whole.from) || pointed.line > lineOf(x.c, x.whole.to - 1)) return false;
  const signed = new Set((stopsBefore(now)?.stops ?? []).flatMap((s) => s.sigs).filter((k) => k === "signed"));
  if (!asksForOwn(x, signed) || asksForOwn(old, new Set(["signed"]))) return false;
  // The question that was there is not asked a second time beside it.
  const model = (y: Sentence): string => { const p = pathAt(y.c, bare(y.c, y.s).from); return p ? [p.root, ...p.segs.map((z) => z.name)].filter(Boolean).join(".") : ""; };
  const asked = model(old);
  const table = asked.split(".").slice(0, 2).join(".");
  if (!asked) return false;
  return nothingBeside(x, lines, undefined, table);
}

// ----------------------------------------------------------- trusted, no more

/** Whether everything the statement hands on is ours now: written out, who is signed in, or read from the database by a number and nothing else that came in. */
export function oursNow(now: Side, was: Side): boolean {
  const [x, old] = [sentenceAt(now), sentenceAt(was)];
  if (!x || !old) return false;
  const mine = (y: Sentence): boolean => {
    const { c, f, s } = y;
    const top = callsIn(c, s)[0];
    if (!top || c.toks.slice(s.from, s.to).some((t) => t.t === "...")) return false;
    if (callsIn(c, s).some((k) => k !== top && !/^(?:Number|String|Math\.(?:round|floor|ceil|trunc)|int|round)$/.test(k.full))) return false;
    return valuesIn(f, s).every((v) => {
      if (isOurs(f, v.s) || who(f, v.s)) return true;
      const p = pathAt(c, v.s.from)!;
      const l = lookup(c, p.root, p.at);
      if (!p.segs.length || l.is !== "one" || l.g.how !== "set" || l.g.prop) return false;
      const from = bare(c, l.g.rhs!);
      const q = pathAt(c, from.from);
      if (!q || q.to !== from.to || !/^(?:db|prisma|knex|supabase|pool|Product|Plan|Price|Order|Item|Cart)$/.test(q.root) || !q.segs.some((z) => z.call !== undefined && /^(?:find\w*|get|first|one|single)$/.test(z.name))) return false;
      return valuesIn(f, from).every((z) => isOurs(f, z.s) || who(f, z.s) !== null || (z.key !== null && /\.(?:id|\w*Id|\w+_id)$/.test(z.key)));
    });
  };
  const said_ = (y: Sentence): boolean => valuesIn(y.f, y.s).some((v) => v.key !== null && isOutside(v.key));
  return said_(old) && !said_(x) && mine(x);
}

