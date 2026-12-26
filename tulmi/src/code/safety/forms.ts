/**
 * WHAT THE RIGHT FIXES ARE WRITTEN IN (docs/code-safety.md, "Closed takes proof"): a statement as one text, a refusal that is one and does nothing else, a call with its arguments, a
 * text with a mark for each value in it. For textbook.ts, query.ts and whose.ts, which hold a change against the forms they know. Pure.
 */
import { inTry, piecesOfText, replaced, textOf, type Edit } from "./edit.js";
import { isDot, lookup } from "./names.js";
import { listOf, on, type Code, type Span } from "./shape.js";

/** A right change, and the lines of it a reader has to have pointed at. null: nobody needs to, the code says it all. */
export interface Right { at: { from: number; to: number } | null }
export const RIGHT: Right = { at: null };

export const STR = '"(?:[^"\\\\]|\\\\.)*"';
/** A statement as one text, without the commas nobody needs. */
export const flat = (c: Code, s: Span): string => textOf(c, s).replace(/,(?=[}\])])/g, "");
/** The same with nothing in its strings. */
export const blank = (t: string): string => t.replace(new RegExp(STR, "g"), '""');
export const quoted = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const linesOf = (c: Code, s: Span): { from: number; to: number } => ({ from: c.toks[s.from]!.line, to: c.toks[s.to - 1]!.line });
export const isParam = (c: Code, name: string, at: number): boolean => lookup(c, name, at).is === "param";
/** Whether a name is the one a library gives. `none`: it is there without an import. */
export function isOf(c: Code, name: string, at: number, module: RegExp, none = false): boolean {
  const l = lookup(c, name, at);
  return l.is === "one" ? l.g.how === "import" && module.test(l.g.from ?? "") : none && l.is === "none";
}

// ----------------------------------------------------------- to refuse somebody

const CONST = '(?:(?:""|\\d+|true|false|null|\\{(?:\\w+:(?:""|\\d+|true|false|null),?)*\\})?)';
const NO = "4\\d\\d";
const REFUSALS: Partial<Record<Code["lang"], RegExp>> = {
  js: new RegExp(`^(?:return (?<a>res|reply|response)\\.(?:(?:status|code)\\(${NO}\\)\\.(?:end|send|json)\\(${CONST}\\)|sendStatus\\(${NO}\\)|redirect\\(""\\))|(?<b>res|reply|response)\\.(?:(?:status|code)\\(${NO}\\)\\.(?:end|send|json)\\(${CONST}\\)|sendStatus\\(${NO}\\));return`
    + `|return new (?<n>Response)\\((?:""|null),\\{status:${NO}\\}\\)|return (?<m>Response|NextResponse)\\.json\\(${CONST},\\{status:${NO}\\}\\)|return (?<c>c)\\.json\\(${CONST},${NO}\\)|(?:return )?(?<x>ctx)\\.throw\\(${NO}(?:,"")?\\)`
    + `|throw new (?<e>HttpException)\\("",${NO}\\)|throw new (?<f>ForbiddenException|NotFoundException|UnauthorizedException)\\((?:"")?\\)|throw (?<h>createError)\\(${NO}(?:,"")?\\))$`),
  py: new RegExp(`^(?:(?<a>abort)\\(${NO}\\)|raise (?<b>HTTPException)\\((?:status_code=)?${NO}(?:,(?:detail=)?"")?\\)|raise (?<d>PermissionDenied|Http404)(?:\\((?:"")?\\))?|return "",${NO}|return (?<d2>HttpResponseForbidden)\\((?:"")?\\))$`),
  php: new RegExp(`^(?:abort\\(${NO}\\)|http_response_code\\(${NO}\\);(?:exit|die)(?:\\((?:"")?\\))?)$`),
};
const WEB = /^(?:next\/server|@nestjs\/common|http-errors|h3)$/, PY_WEB = /^(?:flask|werkzeug\.exceptions|fastapi|starlette\.exceptions|django\.(?:core\.exceptions|http))$/;
/** The condition of an `if` that refuses and does nothing else. null: it is something else. */
export function refusing(c: Code, s: Span): string | null {
  if (c.toks[s.from]!.t !== "if" || c.toks[s.from]!.k !== "word") return null;
  let open = s.from + 1;
  if (c.lang === "py") while (open < s.to && !(c.toks[open]!.t === "{" && c.kind.get(open) === "ctl")) open = on(c, open);
  const cond = c.lang === "py" ? { from: s.from + 1, to: open } : { from: open + 1, to: c.pair[open]! };
  const body = { from: c.lang === "py" ? open : c.pair[open]! + 1, to: s.to };
  if (c.toks[open]?.k !== "open" || body.to <= body.from) return null;
  const said = blank(flat(c, body)).replace(/^\{(.*)\}$/, "$1").replace(/;+$/, "");
  const g = REFUSALS[c.lang]?.exec(said);
  if (!g || (/^(?:return ctx\.throw|ctx\.throw|throw|raise|abort)/.test(said) && inTry(c, s.from))) return null;
  for (const [k, name] of Object.entries(g.groups ?? {})) {
    if (!name) continue;
    if (c.lang === "py" ? !isOf(c, name, s.from, PY_WEB) : /^(?:a|b|c|x)$/.test(k) ? !isParam(c, name, s.from) : !isOf(c, name, s.from, WEB, name === "Response")) return null;
  }
  return flat(c, cond);
}

// ------------------------------------------------- the same thing, said another way

/** The first call in a statement whose way is one of these, with what stands before and after its brackets. */
export function callIn(c: Code, s: Span, way: RegExp): { name: string; args: Span[]; before: string; after: string; at: number; open: number } | null {
  for (let i = s.from; i < s.to; i += 1) {
    if (c.toks[i]!.t !== "(" || c.toks[i]!.k !== "open") continue;
    let from = i;
    while (from - 1 >= s.from && (c.toks[from - 1]!.k === "word" ? from === i || isDot(c, from) : isDot(c, from - 1))) from -= 1;
    const name = textOf(c, { from, to: i });
    if (way.test(name)) return { name, args: listOf(c, i), before: textOf(c, { from: s.from, to: from }), after: textOf(c, { from: c.pair[i]! + 1, to: s.to }), at: from, open: i };
  }
  return null;
}
/** A text with a mark for each value in it, and the values. */
export function shapeOf(c: Code, s: Span): { text: string; values: string[] } | null {
  // Go's way to put values in a text.
  if (c.lang === "go" && /^fmt\.Sprintf\("/.test(textOf(c, s)) && c.pair[s.from + 3] === s.to - 1) {
    const [form, ...rest] = listOf(c, s.from + 3);
    const text = form!.to - form!.from === 1 ? c.toks[form!.from]!.t : "%w";
    return text.replace(/%[sdv]/g, "").includes("%") || (text.match(/%/g) ?? []).length !== rest.length ? null : { text: text.replace(/%[sdv]/g, "\u0001"), values: rest.map((r) => flat(c, r)) };
  }
  const own = piecesOfText(c, s);
  if (!own) return null;
  return { text: own.map((p) => (typeof p === "string" ? p.replace(/\u0001/g, "") : "\u0001")).join(""), values: own.filter((p): p is Span => typeof p !== "string").map((p) => flat(c, p)) };
}
export const only = (e: Edit): Span | null => { const l = replaced(e); return l?.length === 1 ? l[0]! : null; };
