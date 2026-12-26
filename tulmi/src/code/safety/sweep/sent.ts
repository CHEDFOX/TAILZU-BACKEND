/**
 * DOES WHAT A STRANGER SENDS GET THERE AS IT CAME? (docs/code-safety.md, rule.ts) A finding that no reader is asked about needs a yes with nothing left open.
 *
 * `fetch(req.query.u)` is a yes. These hold the same words, and are right code or may be:
 *
 *   looked up     `fetch(HOSTS[req.query.h])`, `PAGES.get(request.args["p"])`: it only picks one of what the program has
 *   compared      `exec(req.query.job === "build" ? "make build" : "make test")`: it only decides
 *   handed on     `redirect(store.linkOf(req.params.id))`: what comes back is whatever that makes of it
 *   checked       `if (!/^[a-z]+$/.test(req.params.name)) return`, above it: what comes through may be harmless
 *
 * Then the place stays a lead, and a reader who sees the whole file says which it is. Nothing here decides that a place is safe.
 *
 * Pure. What is looked at around one place has a length it stops at.
 */

/** What comes in with a request, in every language read here, as it is written inside a call. */
const SENT = new RegExp([
  String.raw`\b(?:req|request|ctx\.request|ctx\.req|c\.req|event\.request)\.(?:query|body|params|param|headers?|cookies|files?|form|args|values|json|GET|POST|COOKIES|FILES|data|url|originalUrl|nextUrl|rawBody|QueryString|Query|Form|Params|RouteValues|getParameter|getHeader|formData|text)\b`,
  String.raw`\b(?:ctx|context|event)\.(?:query|params|body|queryStringParameters|pathParameters|rawQueryString)\b`,
  String.raw`\bsearchParams\.get\(`, String.raw`\bparams\[:?["'\w]`, String.raw`\$_(?:GET|POST|REQUEST|COOKIE|FILES)\b`, String.raw`\$request->(?:input|query|get|post|all)\b`, String.raw`php://input`,
  String.raw`\br\.(?:URL\.(?:Query|Path|RawQuery)|FormValue|PostFormValue|Header\.Get|PathValue)`, String.raw`\bmux\.Vars\(`, String.raw`\bc\.(?:Query|Param|PostForm|DefaultQuery|FormValue|QueryParam)\(`,
  String.raw`\bgetParameter\(`, String.raw`\bRequest\.(?:Query|Form|QueryString|Params|Headers|Cookies)\b`, String.raw`\blocation\.(?:hash|search|href)\b`,
].join("|"));
const EACH_SENT = new RegExp(SENT.source, "g");
/** What takes the sting out of it, or decides what it may be. With one of these in the call it is a reader's to judge. */
const TAMED = /\b(?:parseInt|Number|parseFloat|int|float|uuid|UUID|Atoi|intval|parse_str|encodeURIComponent|escape\w*|sanitize\w*|Sanitize\w*|quote\w*|basename|Base|secure_filename|DOMPurify|purify|shellescape|escapeshellarg|htmlspecialchars|htmlentities|bleach|safeParse|validate\w*|is[A-Z]\w*|allow\w*|ALLOW\w*|safe\w*)\b|[sS]chema\.\w*parse/;

/** Whether anything a stranger sends stands in this text at all. */
export const holdsSent = (code: string): boolean => SENT.test(code);

const OPEN: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}" };
const CLOSED = new Set([")", "]", "}"]);

/** `req.query.to.startsWith("/")`, `params[:to].match?(...)`: a question about it. */
const ASKED_OF = /^\s{0,20}(?:\?\.|->|&?\.)\s{0,3}(?:match\w{0,10}\??|starts\w{0,10}|start_with\?|ends\w{0,10}|end_with\?|includes?\??|indexOf|search|equals\w{0,12}|test|contains\w{0,8}|in\?|isdigit|isalnum|isalpha|isdecimal|isidentifier)\s{0,2}\(/;
/** Longer than this is no name of a thing that was sent. */
const SENT_MAX = 300;

/** Where the whole of it ends: `req.query.h`, `$_GET['tab']`, `r.FormValue("n")`, from the start and the end of what SENT found. */
function endOf(text: string, from: number, found: number): number {
  let i = found;
  let depth = 0;
  for (let k = from; k < found; k++) { const c = text[k]!; if (OPEN[c]) depth++; else if (CLOSED.has(c)) depth--; }
  for (; i < text.length && i - from <= SENT_MAX; i++) {
    const c = text[i]!;
    if (OPEN[c] && (depth > 0 || c !== "{")) { depth++; continue; }
    if (CLOSED.has(c)) { if (depth === 0) break; depth--; continue; }
    if (depth > 0 || /[\w$!]/.test(c)) { if (depth === 0 && c === "!" && text[i + 1] === "=") break; continue; }
    const on = /^(?:\?\.|->|\.)(?=[\w$[(])/.exec(text.slice(i, i + 4));
    if (!on || ASKED_OF.test(text.slice(i, i + 60))) break;
    i += on[0].length - 1;
  }
  return i;
}

/** Asked of a thing the program has, with it as the question. Not asked of what fetches or opens. */
const ASKS = /(?:^|[^\w$])(?:([\w$.\])]{0,60}?)(?:\.|->|::))?(has|hasOwn|hasOwnProperty|includes?\??|contains?(?:Key)?|ContainsKey|containsKey|in_array|array_key_exists|array_search|key\?|member\?|indexOf|index|test|match\w{0,6}|fullmatch|preg_match|isset|empty|strcmp|equals\w{0,10}|get|getOrDefault|Get|TryGetValue|fetch|dig|Contains|HasPrefix|HasSuffix|starts_?[wW]ith|start_with\?|startswith|endswith)\s{0,2}$/;
const FETCHES = /(?:axios|https?|requests?|session|client|fetch|got|curl|net|urllib\d?|agent|needle|ky|fs|page|res|res\w{0,4})$/i;

/** What hands on what it was given, as it was or put together with something. */
const HANDS_ON = /^(?:String|str|string|trim|strip|strtolower|strtoupper|decodeURI(?:Component)?|(?:raw)?urldecode|unquote\w*|unescape|stripslashes|base64_decode|atob|b64decode|format|[sS]printf|printf|Sprint|print|join|resolve|concat|implode|URL|URI|Uri|Buffer|from|bytes|byte|encode|decode|expand\w*|abspath|normalize|path|Path|nl2br|html|HTML|Markup|mark_safe|raw|text|literal|[rR]esponse|HttpResponse|make_response|Request|append|ToString|replace\w*|if|await|return|echo|print|and|or|not|function)$/;

/** Whether the bracket at `i` opens the call that is asked about: the first of the piece, with nothing in front of its name (`echo count(` is another's). */
const isOwn = (text: string, i: number): boolean => { const head = text.slice(0, i); return head.length < 120 && !head.includes("(") && /^\s{0,20}(?:new\s{1,4})?[^\s"'`,]{0,100}\s{0,3}$/.test(head); };

/** Whether it only picks or decides here: an index, a question, one side of a comparison, what comes before the `?`, what another function is given. */
function onlyDecides(text: string, from: number, to: number): boolean {
  const after = text.slice(to, to + 40);
  const before = text.slice(Math.max(0, from - 40), from);
  if (ASKED_OF.test(after)) return true;
  if (/^\s{0,9}(?:[!=]==?|=~|!~|<=?(?![/a-z])|>=(?!>)|\b(?:eq|ne|in|not\s{1,3}in|is)\b)/.test(after) || /(?:[!=]==?|\bin|\beq)\s{0,9}$/.test(before)) return true;
  if (/^\s{0,9}\?(?![.?:>])/.test(after) || /(?:(?<![!=])!|\btypeof|\bnot)\s{0,3}$/.test(before)) return true;
  // `a if request.args.get("l") == "en" else b`
  const said = text.slice(0, from);
  if (/\bif\b(?![\s\S]*\belse\b)/.test(said) && /\belse\b/.test(text.slice(to))) return true;
  // The path of the page itself, behind a host that is written out.
  if (/(?:originalUrl|url|path)$/.test(text.slice(from, to)) && /https?:\/\/[\w.:-]{3,40}(?:\$\{|["'`]\s{0,3}\+\s{0,3})$/.test(text.slice(Math.max(0, from - 60), from))) return true;
  let depth = 0;
  for (let i = from - 1; i >= 0; i--) {
    const c = text[i]!;
    if (CLOSED.has(c)) depth++;
    else if (OPEN[c]) {
      if (depth > 0) { depth--; continue; }
      const own = text.slice(Math.max(0, i - 80), i);
      if (c === "[" && /[\w$)\]!]\??\.?$/.test(own) && !/\b(?:return|in|of|case|await|yield)$/.test(own)) return true;
      const asks = c === "(" ? ASKS.exec(own) : null;
      if (asks && !(/^(?:get|Get|fetch|index)$/.test(asks[2]!) && (!asks[1] || FETCHES.test(asks[1])))) return true;
      const to2 = c === "(" ? /([\w$]{1,60})[!?]?\s{0,2}$/.exec(own)?.[1] : undefined;
      if (to2 && !HANDS_ON.test(to2) && !isOwn(text, i)) return true;
    }
  }
  return false;
}

/** How far above a place a check of the same thing is looked for. */
const ABOVE_LINES = 12;
const ABOVE_CHARS = 2_400;
/** Something reads all that is sent before the code does: a schema, a validator, a list of what is let through. */
const VALIDATES = /[vV]alidat|[sS]chema|SCHEMA|celebrate|[sS]anitiz|[wW]hitelist|[aA]llow(?:ed|list)|ALLOW|safeParse|\bassert[A-Z_(]/g;
/** What a check is called. Not `mark_safe`, `queryRawUnsafe` and `shell_exec`: those are where it goes wrong. */
const CHECK = /^(?:test|match\w*|Match\w*|(?:preg|re|reg)_?match\w*|fullmatch|includes?|has[A-Z_]?\w*|contains?\w*|Contains\w*|in_array|indexOf|array_\w+|filter_var|ctype_\w+|is_?[A-Za-z]\w*|allow\w*|\w*[aA]llowed\w*|valid\w*|\w*(?:_v|V)alid\w*|check\w*|verify\w*|ensure\w*|assert\w*|Is[A-Z]\w*|(?:new)?UR[LI]|Uri|urlparse|urlsplit|parse_url|safe[A-Z_]?\w*|(?:to|as|get|make)_?[sS]afe\w*|guard\w*|starts\w*|start_with|HasPrefix|parse\w*|compile|equals\w*|resolve\w*|key|member)$/;
/** `RE.exec(x)`, `/^a$/.exec(x)` asks; `db.exec(x)` and `child.exec(x)` do. */
const PATTERN_EXEC = /(?:\/[a-z]{0,6}|\b[A-Z][A-Z0-9_]{1,40}|(?:[rR]e|[rR]x|[rR]egexp?|[pP]attern))\.exec$/;
const NOTHING = /^\s{0,9}[!=]==?\s{0,9}(?:null|undefined|None|nil|""|''|0(?![\w.]))/;

const flat = (s: string): string => s.replace(/\s+/g, "").replace(/["`]/g, "'").replace(/\?\./g, ".");

/** Whether what stands at `from` is handed to something that checks: the name before the bracket it is in. */
function inCheck(code: string, from: number): boolean {
  const start = Math.max(0, from - 160);
  const before = code.slice(start, from);
  const open = before.lastIndexOf("(");
  if (open < 0 || before.indexOf(")", open) >= 0) return false;
  const name = /[\w$]{1,60}[?!]?$/.exec(before.slice(Math.max(0, open - 64), open).trimEnd());
  return !!name && (CHECK.test(name[0].replace(/[?!]$/, "")) || (name[0] === "exec" && PATTERN_EXEC.test(before.slice(Math.max(0, open - 64), open))));
}

/** Whether what stands from `from` to `end` is compared or handed to a check there. That it is there at all is no check. */
function isAsked(code: string, from: number, end: number): boolean {
  const after = code.slice(end, end + 60);
  if (ASKED_OF.test(after)) return true;
  if (/^\s{0,9}(?:[!=]==?|=~|!~|\bin\b|\bnot\s{1,3}in\b)/.test(after) && !NOTHING.test(after)) return true;
  const before = code.slice(Math.max(0, from - 24), from);
  if (/["'`\w)]\s{0,5}[!=]==?\s{0,9}$/.test(before) || /\b(?:switch|case|when|match)\b[\s(]{1,4}$/.test(before)) return true;
  // `if (!HOSTS[req.query.h])`
  return /[\w$)\]]\[\s{0,5}$/.test(before) || inCheck(code, from);
}

interface Checks {
  /** Where something reads all that is sent. */
  all: number[];
  /** Where each thing that is sent is checked, by how it is written. */
  own: Map<string, number[]>;
}
/** The file last asked about: its checks are found once, however many places it has. */
let known: { code: string; checks: Checks } | undefined;

function checksOf(code: string): Checks {
  if (known?.code === code) return known.checks;
  const own = new Map<string, number[]>();
  for (const m of code.matchAll(EACH_SENT)) {
    const end = endOf(code, m.index, m.index + m[0].length);
    if (end - m.index > SENT_MAX || !isAsked(code, m.index, end)) continue;
    const what = flat(code.slice(m.index, end));
    const at = own.get(what);
    if (at) at.push(m.index); else own.set(what, [m.index]);
  }
  known = { code, checks: { all: [...code.matchAll(VALIDATES)].map((m) => m.index), own } };
  return known.checks;
}

/** Whether one of these places, which go up, is from `from` to before `to`. */
function anyWithin(places: readonly number[], from: number, to: number): boolean {
  let lo = 0;
  let hi = places.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (places[mid]! < from) lo = mid + 1; else hi = mid; }
  return lo < places.length && places[lo]! < to;
}

/** Whether the very thing was compared or handed to a check on the lines above, or in front of it on its own line, or in the call itself (up to `end`). */
function isChecked(what: string, code: string, at: number, end: number): boolean {
  let from = at;
  for (let n = 0; n <= ABOVE_LINES && from > 0 && at - from < ABOVE_CHARS; n++) from = code.lastIndexOf("\n", from - 1);
  from = Math.max(0, from, at - ABOVE_CHARS);
  // `redirect_to x if ALLOWED.include?(x)`
  const eol = code.indexOf("\n", end);
  const rest = code.slice(end, Math.min(eol < 0 ? code.length : eol, end + 200));
  const to = /^\s{1,4}(?:if|unless)\b/.test(rest) ? end + rest.length : end;
  const { all, own } = checksOf(code);
  if (anyWithin(all, from, at)) return true;
  // What holds it was checked whole: `shape.parse(req.body)`, and then `req.body.id`.
  for (let w = flat(what), n = 0; w && n < 6; n++) {
    if (anyWithin(own.get(w) ?? [], from, to)) return true;
    const up = w.replace(/(?:\.[\w$]+(?:\([^()]*\))?|\[[^\]]*\]|->\w+)$/, "");
    if (up === w || !/^\w+[.[]/.test(up)) break;
    w = up;
  }
  return false;
}

/** Whether what a stranger sends stands in this piece of a call as it came, and nothing around it speaks of a check. `at`: where the call starts in the code. */
export function isSentThere(piece: string, code: string, at: number): boolean {
  if (TAMED.test(piece)) return false;
  const last = Math.max(at, code.indexOf(piece, at)) + piece.length;
  for (const m of piece.matchAll(EACH_SENT)) {
    const end = endOf(piece, m.index, m.index + m[0].length);
    if (!onlyDecides(piece, m.index, end) && !isChecked(piece.slice(m.index, end), code, at, last)) return true;
  }
  return false;
}
