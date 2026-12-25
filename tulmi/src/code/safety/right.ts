/**
 * A STATEMENT WRITTEN AS THE BOOKS SAY (docs/code-safety.md, "Closed takes proof"). The right fix of many flaws puts nothing in front of the danger: the danger's own statement is
 * written another way. These are the ways code knows to be right, and there is no other: a statement that is merely different proves nothing.
 *
 *   rightNow     a program without a shell, a query whose text is a constant, text that is put in a page as text, a reader that makes no code, a random number nobody foresees
 *   (owned.ts    the question to the database asks for the caller's own; nothing from outside is trusted any more.   hung.ts    a check hung on the route)
 *
 * What the statement was before may not have been right already: then the flaw was something else. Pure.
 */
import { bare, isDot, isOurs, isOutside, keyOf, lookup, pathAt, type Frame, type Path } from "./names.js";
import { cut, fnOf, listOf, on, said, statementAt, tokenOn, unwrapped, type Code, type Span } from "./shape.js";
import { doing, valuesIn } from "./asked.js";
import type { Side } from "./stops.js";
import type { ClassId } from "./types.js";

const word = (c: Code, i: number): string => (c.toks[i]?.k === "word" ? c.toks[i]!.t : "");

/** The one statement a finding is about, on one side. */
export interface Sentence { c: Code; f: Frame; whole: Span; s: Span }
export function sentenceAt(side: Side): Sentence | null {
  const c = side.codes.get(side.path);
  const at = c ? tokenOn(c, side.line) : null;
  if (!c || at === null) return null;
  const whole = statementAt(c, at);
  // The arms of an `if`, a loop and the body of a function are statements of their own.
  if (/^(?:if|for|while|switch|try|function|class|def|func)$/.test(word(c, whole.from))) return null;
  for (let j = whole.from; j < whole.to; j += 1) if (c.toks[j]!.t === "{" && c.kind.get(j) !== "obj" && c.kind.get(j) !== undefined) return null;
  return { c, f: { c }, whole, s: doing(c, whole) };
}

export interface Call { p: Path; name: string; full: string; args: Span[] }
const calls_ = new WeakMap<Code, Map<string, Call[]>>();
/** Every call in a range, the outer ones first. The same ones for the same range, so that one list can be held against another. */
export function callsIn(c: Code, s: Span): Call[] {
  const mine = calls_.get(c) ?? new Map<string, Call[]>();
  calls_.set(c, mine);
  const key = `${s.from}:${s.to}`;
  const had = mine.get(key);
  if (had) return had;
  const out: Call[] = [];
  mine.set(key, out);
  for (let j = s.from; j < s.to; j += 1) {
    if (c.toks[j]!.k !== "word" || isDot(c, j - 1)) {
      // `(cp as any)["ex" + "ec"](x)`, `("a").b(x)`: a call that has no name to know it by.
      if (c.toks[j]!.t === "(" && c.toks[j]!.k === "open" && j > s.from && c.toks[j - 1]!.k === "close" && c.toks[j - 1]!.t !== ")") out.push({ p: { root: "", at: j, segs: [], to: j }, name: "", full: "", args: [] });
      if (c.toks[j]!.k === "word" && c.toks[j + 1]?.t === "(" && !pathStart(c, j, s.from)) out.push({ p: { root: "", at: j, segs: [], to: j }, name: c.toks[j]!.t, full: `.${c.toks[j]!.t}`, args: listOf(c, j + 1) });
      continue;
    }
    const p = pathAt(c, j)!;
    let text = p.root;
    for (const x of p.segs) { if (x.name) text += `.${x.name}`; if (x.call !== undefined) { out.push({ p, name: x.name || p.root, full: text, args: listOf(c, x.call) }); text += "()"; } }
    if (c.toks[p.to]?.t === "`" && c.toks[p.to]!.k === "open") out.push({ p, name: `${p.segs.at(-1)?.name ?? p.root}\``, full: `${text}\``, args: [{ from: p.to, to: c.pair[p.to]! + 1 }] });
  }
  return out;
}
/** Whether a word after a dot belongs to a way that starts with a name, and was seen from there. */
function pathStart(c: Code, j: number, from: number): boolean {
  let k = j;
  while (k > from && isDot(c, k - 1)) { k -= 2; while (k > from && c.toks[k]!.k === "close") k = c.pair[k]! - (c.toks[c.pair[k]! - 1]?.k === "word" || c.toks[c.pair[k]! - 1]?.k === "close" ? 1 : 0); }
  return c.toks[k]?.k === "word";
}

export const literal = (c: Code, s: Span): string | null => { const r = unwrapped(c, s); return r.to - r.from === 1 && c.toks[r.from]!.k === "str" ? c.toks[r.from]!.t : null; };
/** A text that is written out, in one piece or in several, here or under a name of its own. */
export function constText(f: Frame, s: Span, deep = 0): string | null {
  const c = f.c;
  const r = unwrapped(c, s);
  if (c.toks[r.from]?.t === "`" && c.pair[r.from] === r.to - 1) return r.to - r.from === 3 && c.toks[r.from + 1]!.k === "str" ? c.toks[r.from + 1]!.t : null;
  const pieces = cut(c, r.from, r.to, c.lang === "php" ? ["."] : ["+"]);
  const texts = pieces.map((x) => {
    // Python writes them side by side.
    if (x.to > x.from && c.toks.slice(x.from, x.to).every((t) => t.k === "str")) return c.toks.slice(x.from, x.to).map((t) => t.t).join("");
    if (x.to - x.from !== 1 || !word(c, x.from) || deep > 2) return null;
    const l = lookup(c, word(c, x.from), x.from);
    return l.is === "one" && l.g.how === "set" && !l.g.prop ? constText(f, l.g.rhs!, deep + 1) : null;
  });
  return texts.every((t): t is string => t !== null) ? texts.join("") : null;
}
/** Whether a name in this file is the one a module gives. */
export function isFrom(c: Code, p: Path, module: RegExp, orig?: RegExp): boolean {
  const l = lookup(c, p.root, p.at);
  if (l.is !== "one" || l.g.how !== "import" || !module.test(l.g.from ?? "")) return false;
  return !orig || (l.g.orig ? orig.test(l.g.orig) : true);
}
export const keysOf = (c: Code, open: number): Array<{ name: string; value: Span; plain: boolean }> => listOf(c, open).map((s) => {
  const two = cut(c, s.from, s.to, [":", "=>"]);
  const t = c.toks[s.from]!;
  const named = t.k === "word" || t.k === "str";
  if (two.length === 1) return { name: named ? t.t : "", value: s, plain: named && s.to - s.from === 1 && t.k === "word" };
  return { name: named && two[0]!.to - two[0]!.from === 1 ? t.t : "", value: { from: two[0]!.to + 1, to: s.to }, plain: named && two[0]!.to - two[0]!.from === 1 };
});
export const objectAt = (c: Code, s: Span | undefined): number | null => { if (!s) return null; const r = unwrapped(c, s); const t = c.toks[r.from]; return t?.k === "open" && (t.t === "{" || (c.lang === "php" && t.t === "[")) && c.pair[r.from] === r.to - 1 ? r.from : null; };

// ----------------------------------------------------------- the known ways

/** Calls that make nothing worse and do nothing: allowed anywhere in a statement that is known to be right. */
const HARMLESS = /^(?:String|Number|parseInt|parseFloat|Boolean|int|str|float|len|JSON\.stringify|Math\.\w+|path\.(?:join|resolve|basename|extname)|os\.path\.(?:join|basename)|filepath\.(?:Join|Base)|Date\.now|req\.params\.\w+|\w*\.?(?:trim|toString|toLowerCase|toUpperCase|strip|lower|upper))$/;
/** Programs that run what they are given, or read some of their arguments as orders. */
const RUNS = /(?:^|\/)(?:(?:ba|z|da|k|c|fi|tc)?sh|cmd|cmd\.exe|powershell|pwsh|python[\d.]*|node|deno|bun|perl|ruby|php|lua|osascript|env|xargs|find|sudo|su|ssh|scp|sftp|eval|nice|nohup|time|timeout|watch|make|awk|gawk|sed|vi|vim|ed|less|man|tclsh|expect|busybox|docker|podman|kubectl|npm|npx|pnpm|yarn|pip3?|systemd-run|start|wscript|cscript|mshta|rundll32|java)$/i;
const ORDERS = /(?:^|\/)(?:git|hg|svn|curl|wget|tar|rsync|zip|unzip|7z|ffmpeg|ffprobe|openssl|psql|mysql|mysqldump|pg_dump|sqlite3|gcc|cc|clang|go|cargo|mvn|gradle|chrome|chromium|google-chrome|wkhtmltopdf|pandoc|gs|dot|nmap|tcpdump|exiftool)$/i;

function programOk(c: Code, prog: Span, args: readonly Span[]): boolean {
  const name = literal(c, prog);
  if (!name || RUNS.test(name) || /\s/.test(name)) return false;
  const words = args.map((a) => literal(c, a));
  if (args.some((a) => c.toks[a.from]!.t === "..." || c.toks[a.to - 1]!.t === "..." || c.toks[a.from]!.t === "*")) return false;
  // With `--` in front, what comes after is a name and no order.
  return !ORDERS.test(name) || words.every((w, i) => w !== null || words.slice(0, i).includes("--"));
}
const OPTIONS = new Set(["cwd", "timeout", "maxBuffer", "stdio", "encoding", "windowsHide", "input", "signal", "killSignal", "check", "capture_output", "text", "stdout", "stderr", "universal_newlines", "env"]);
function shellFree(c: Code, x: Call): boolean {
  if (c.lang === "js") {
    if (!/^(?:execFile|execFileSync|spawn|spawnSync)$/.test(x.name) || !isFrom(c, x.p, /^(?:node:)?child_process$/, new RegExp(`^${x.name}$`))) return false;
    const list = x.args[1] ? unwrapped(c, x.args[1]) : null;
    if (!list || c.toks[list.from]?.t !== "[" || c.pair[list.from] !== list.to - 1) return false;
    return programOk(c, x.args[0]!, listOf(c, list.from)) && x.args.slice(2).every((a) => { const o = objectAt(c, a); return o !== null ? keysOf(c, o).every((k) => k.plain && OPTIONS.has(k.name)) : c.toks.slice(a.from, a.to).some((t) => t.t === "=>") || word(c, a.from) === "function"; });
  }
  if (c.lang === "py") {
    if (!/^subprocess\.(?:run|call|check_call|check_output|Popen)$/.test(x.full) || !x.args[0]) return false;
    const list = unwrapped(c, x.args[0]);
    if (c.toks[list.from]?.t !== "[" || c.pair[list.from] !== list.to - 1) return false;
    const items = listOf(c, list.from);
    return !!items[0] && programOk(c, items[0], items.slice(1)) && x.args.slice(1).every((a) => c.toks[a.from + 1]?.t === "=" && (OPTIONS.has(word(c, a.from)) || said(c, a.from, a.to) === "shell=False"));
  }
  if (c.lang === "go") {
    if (!/^exec\.Command(?:Context)?$/.test(x.full)) return false;
    const own = x.args.slice(x.name === "Command" ? 0 : 1);
    return !!own[0] && programOk(c, own[0], own.slice(1));
  }
  return false;
}

/** What makes a value harmless where it is put, by what it is put into. */
const CLEAN: Partial<Record<ClassId, { js?: RegExp; from?: RegExp; py?: RegExp; php?: RegExp; go?: RegExp }>> = {
  "in.command": { py: /^shlex\.quote$/, php: /^escapeshellarg$/ },
  "in.xss": { js: /^(?:DOMPurify\.sanitize|escapeHtml|escapeHTML|he\.(?:encode|escape))$/, from: /^(?:(?:isomorphic-)?dompurify|escape-html|he)$/, py: /^(?:html\.escape|bleach\.clean|escape)$/, php: /^(?:htmlspecialchars|htmlentities)$/, go: /^(?:html\.EscapeString|template\.HTMLEscapeString)$/ },
  "in.path": { js: /^path\.basename$/, from: /^(?:node:)?path$/, py: /^(?:os\.path\.basename|secure_filename)$/, php: /^basename$/, go: /^filepath\.Base$/ },
};
function isCleaner(c: Code, cls: ClassId, x: Call): boolean {
  const own = CLEAN[cls];
  const re = own?.[c.lang];
  if (!re?.test(x.full) || !x.args.length) return false;
  if (c.lang === "js") return x.args.length === 1 && isFrom(c, x.p, own!.from!);
  if (c.lang === "py") return x.args.length === 1 && isFrom(c, x.p, /^(?:shlex|html|bleach|markupsafe|os|os\.path|werkzeug\.utils)$/);
  // Its flags may leave a quote as it is.
  return c.lang === "go" || x.args.length === 1 || /^(?:ENT_QUOTES|"UTF-8"|ENT_QUOTES\|ENT_SUBSTITUTE|ENT_QUOTES\|ENT_HTML5)$/.test(said(c, x.args[1]!.from, x.args[1]!.to));
}
/** Text around a value where cleaning does not help: an address, a script, a value without quotes, or quotes the cleaning brings itself. */
const NEAR_BAD: Partial<Record<ClassId, RegExp>> = { "in.command": /["'`]$/, "in.xss": /(?:\b(?:href|src|srcdoc|action|formaction|style|on\w+)\s*=\s*\\?["']?[^"'>]*|=\s*|<script\b[^<]*|<style\b[^<]*|<!--[^>]*)$/i };

/** Whether every value of the statement goes through the cleaning of its class. */
function allCleaned(x: Sentence, cls: ClassId): boolean {
  const { c, f, s } = x;
  const clean = callsIn(c, s).filter((k) => isCleaner(c, cls, k));
  if (!clean.length) return false;
  const inside = (j: number): boolean => clean.some((k) => k.args[0]!.from <= j && j < k.args[0]!.to);
  const values = valuesIn(f, s).filter((v) => !RESPONSE.test(c.toks[v.s.from]!.t) && !isOurs(f, v.s));
  if (values.some((v) => !inside(v.s.from))) return false;
  if (callsIn(c, s).some((k) => !clean.includes(k) && !inside(k.p.at) && !HARMLESS.test(k.full) && !DOES[cls]!.test(k.name))) return false;
  const bad = NEAR_BAD[cls];
  if (bad) {
    let text = "";
    for (let j = s.from; j < s.to; j += 1) {
      if (c.toks[j]!.k === "str" && !inside(j)) text += c.toks[j]!.t;
      if (clean.some((k) => k.p.at === j)) { if (bad.test(text)) return false; text += "x"; }
    }
  }
  // A name without a folder in front of it is a file of the program's own.
  if (cls === "in.path") return callsIn(c, s).some((k) => /^(?:path\.(?:join|resolve)|os\.path\.join|filepath\.Join)$/.test(k.full) && k.args.length >= 2 && isOurs(f, k.args[0]!) && k.args.slice(1).every((a) => isOurs(f, a) || clean.some((y) => y.p.at === a.from && y.p.to === a.to)));
  return true;
}
export const RESPONSE = /^(?:res|response|reply|w|ctx|c|next|document|window|el|element|node|fs|os|err|error)$/;
/** What does the thing itself, in each class: allowed around what is cleaned. */
const DOES: Partial<Record<ClassId, RegExp>> = {
  "in.command": /^(?:exec|execSync|system|shell_exec|passthru|run|call|check_output|popen)$/, "in.xss": /^(?:send|write|end|echo|status|type|set|Fprint|Fprintf|WriteString|Markup|Response|make_response|HTMLResponse|setHeader|print)$/,
  "in.path": /^(?:readFile|readFileSync|createReadStream|sendFile|download|open|send_file|FileResponse|ReadFile|Open|ServeFile|file_get_contents|readfile|join|resolve|read|writeFile|writeFileSync|createWriteStream|unlink)$/,
};
/** What the danger of a class is called by. None of it may be left in a statement that is said to be right, but for the way that is known. */
export const FAMILY: Partial<Record<ClassId, RegExp>> = {
  "in.command": /^(?:exec|execSync|execFile|execFileSync|execa|spawn|spawnSync|fork|system|popen|Popen|shell_exec|passthru|proc_open|check_output|check_call|getoutput|getstatusoutput|run|call|Command|CommandContext|\$|sh|shell)`?$/,
  "in.sql": /^(?:query|raw|rawQuery|queryRaw|queryRawUnsafe|\$queryRaw|\$queryRawUnsafe|\$executeRaw|\$executeRawUnsafe|execute|executemany|executescript|exec|Exec|Query|QueryRow|QueryContext|QueryRowContext|ExecContext|Raw|whereRaw|orderByRaw|havingRaw|selectRaw|joinRaw|literal|unsafe|extra|RawSQL|text|prepare|all|run|\$where|aggregate|find|findOne|updateMany|updateOne|deleteOne|deleteMany)`?$/,
  "in.xss": /^(?:innerHTML|outerHTML|insertAdjacentHTML|write|writeln|dangerouslySetInnerHTML|__html|bypassSecurityTrustHtml|mark_safe|html_safe|Markup|SafeString|srcdoc|srcDoc|html|append|prepend|after|before|createContextualFragment|parseFromString|setHTMLUnsafe|send|end|echo|print|Fprintf|Fprint|HTML|render_template_string|HTMLResponse|HttpResponse)$/,
  "in.code": /^(?:eval|Function|execScript|runInContext|runInNewContext|runInThisContext|Script|compileFunction|setTimeout|setInterval|exec|compile|load|loads|unserialize|deserialize|readObject|render_template_string|from_string|Template|assert|create_function|include|require|import|include_once|require_once|full_load|unsafe_load|load_all)$/,
  "in.path": /^(?:readFile|readFileSync|createReadStream|writeFile|writeFileSync|createWriteStream|appendFile|sendFile|sendfile|download|send_file|unlink|unlinkSync|rm|rmSync|open|openSync|Open|ReadFile|WriteFile|ServeFile|file_get_contents|file_put_contents|fopen|readfile|FileResponse|extractall|extract|extractAll|extractAllTo|read_text|read_bytes)$/,
  "in.ssrf": /^(?:fetch|axios|request|get|post|put|urlopen|got|goto|setContent|Get|Post|NewRequest|curl_init|curl_setopt|curl_exec|file_get_contents|undici|http|https)$/,
  "in.redirect": /^(?:redirect|location|href|assign|replace|RedirectResponse|HttpResponseRedirect|Redirect|header|writeHead|setHeader|open|push)$/,
  "in.proto": /^(?:merge|mergeWith|assign|defaultsDeep|extend|set|setWith|create|createMany|update|updateMany|updateOne|insert|insertOne|insertMany|save|upsert|fill|forceFill|setattr|Bind|ShouldBind|BindJSON)$/,
  "in.xml": /^(?:parse|parseXml|parseXmlString|parseString|fromstring|XMLParser|loadXML|simplexml_load_string|simplexml_load_file|DOMParser|make_parser|iterparse)$/,
  "in.upload": /^(?:multer|move_uploaded_file|save|mv|diskStorage|store|storeAs|SaveUploadedFile|writeFile|createWriteStream)$/,
  "data.crypto": /^(?:random|randint|randrange|choice|rand|mt_rand|uniqid|createHash|createCipher|md5|sha1|MD5|SHA1|Intn|Int|Sum|New)$/,
};

const TO_NUMBER: Partial<Record<Code["lang"], RegExp>> = { js: /^(?:Number|parseInt|parseFloat)$/, py: /^(?:int|float)$/, php: /^(?:intval|floatval)$/ };
/** Whether a range is made a number, whatever came in. */
function isNumber(c: Code, s: Span): boolean {
  const r = unwrapped(c, s);
  if (c.lang === "php" && c.toks[r.from]?.t === "(" && c.pair[r.from] === r.from + 2 && /^(?:int|integer|float)$/.test(word(c, r.from + 1))) { const p = pathAt(c, r.from + 3, r.to); return p !== null && p.to === r.to; }
  return !!TO_NUMBER[c.lang]?.test(word(c, r.from)) && c.toks[r.from + 1]?.t === "(" && c.pair[r.from + 1] === r.to - 1 && lookup(c, word(c, r.from), r.from).is === "none";
}
/** A text that is written out but for numbers in it. */
function fixedText(f: Frame, s: Span): string | null {
  const c = f.c;
  let out = "";
  for (const x of cut(c, s.from, s.to, c.lang === "php" ? ["."] : ["+"])) {
    const r = unwrapped(c, x);
    const whole = constText(f, x);
    if (whole !== null) { out += whole; continue; }
    if (isNumber(c, x)) { out += "0"; continue; }
    if (c.toks[r.from]?.t !== "`" || c.pair[r.from] !== r.to - 1) return null;
    for (let j = r.from + 1; j < r.to - 1; j = on(c, j)) {
      if (c.toks[j]!.k === "str") out += c.toks[j]!.t;
      else if (c.toks[j]!.k === "open" && isNumber(c, { from: j + 1, to: c.pair[j]! })) out += "0";
      else return null;
    }
  }
  return out;
}

const SQL_TAG = /^(?:sql|(?:\w+\.)*\$(?:queryRaw|executeRaw)|Prisma\.sql)`$/;
/** Whether the text of every command in the statement is a constant, so that no value can become part of it. */
function constantQuery(x: Sentence): boolean {
  const { c, f, s } = x;
  const own = callsIn(c, s).filter((k) => FAMILY["in.sql"]!.test(k.name));
  let any = false;
  for (const k of own) {
    if (SQL_TAG.test(k.full)) {
      const l = lookup(c, k.p.root, k.p.at);
      if (k.p.root === "sql" && !(l.is === "one" && l.g.how === "import" && !/^[.@~]\/?/.test(l.g.from!.replace(/^@(?=\w)/, "x")))) return false;
      if (callsIn(c, k.args[0]!).some((y) => !HARMLESS.test(y.full)) || c.toks.slice(k.args[0]!.from, k.args[0]!.to).some((t) => /^(?:raw|unsafe)$/i.test(t.t))) return false;
      any = true;
      continue;
    }
    if (/^(?:query|execute|executemany|exec|Exec|Query|QueryRow|prepare|all|run|raw|Raw|\$queryRawUnsafe|\$executeRawUnsafe|QueryContext|QueryRowContext|ExecContext|text)$/.test(k.name)) {
      const at = /Context$/.test(k.name) ? 1 : 0;
      // `.all(x)` of a statement that is prepared, `->execute([$x])` too.
      if (at === 0 && (k.name === "all" || k.name === "run" || k.name === "execute" || k.name === "exec" || k.name === "Query") && preparedIn(c, f, k)) { any = true; continue; }
      const text = k.args[at] ? fixedText(f, k.args[at]!) : null;
      if (text === null || !/\b(?:select|insert|update|delete|with|call|replace)\b/i.test(text) || /\bexec(?:ute)?\b\s+(?:immediate|\()/i.test(text)) return false;
      any = true;
      continue;
    }
    return false;
  }
  return any && callsIn(c, s).every((k) => own.includes(k) || HARMLESS.test(k.full) || /^(?:rows|fetch\w*|first|get|then|scalar\w*|one\w*|cursor|connect|db|pool|Scan|json|send|status|end)$/.test(k.name));
}
function preparedIn(c: Code, f: Frame, k: Call): boolean {
  const before = k.p.segs.find((y) => y.name === "prepare" && y.call !== undefined);
  if (before) { const a = listOf(c, before.call!)[0]; return !!a && constText(f, a) !== null; }
  const l = lookup(c, k.p.root, k.p.at);
  if (k.p.segs.length !== 1 || l.is !== "one" || l.g.how !== "set") return false;
  const p = pathAt(c, bare(c, l.g.rhs!).from);
  const call = p?.segs.at(-1);
  const a = call?.name === "prepare" && call.call !== undefined ? listOf(c, call.call)[0] : undefined;
  return !!a && constText(f, a) !== null;
}

/** Text that is given to a page as text. */
function asText(x: Sentence): boolean {
  const { c, whole } = x;
  const text = said(c, whole.from, whole.to);
  if (c.lang !== "js") return false;
  if (/^[\w.$]+\.(?:textContent|innerText)=(?!=)/.test(text)) return callsIn(c, whole).every((k) => HARMLESS.test(k.full) || /^document\.(?:getElementById|querySelector)$/.test(k.full));
  // What is sent as JSON is no page.
  return /^(?:return )?res(?:\.status\(\d+\))?\.json\(/.test(text) && callsIn(c, whole).every((k) => HARMLESS.test(k.full) || /^(?:status|json)$/.test(k.name));
}

const PLAIN_READER: Partial<Record<Code["lang"], RegExp>> = { js: /^JSON\.parse$/, py: /^(?:json\.loads?|ast\.literal_eval|yaml\.safe_load)$/, php: /^json_decode$/, go: /^json\.(?:Unmarshal|NewDecoder)$/ };
function readsPlainly(x: Sentence): boolean {
  const { c, s } = x;
  const calls = callsIn(c, s);
  const mine = calls.filter((k) => PLAIN_READER[c.lang]!.test(k.full) && (c.lang !== "py" || isFrom(c, k.p, /^(?:json|ast|yaml)$/)));
  return mine.length > 0 && calls.every((k) => mine.includes(k) || HARMLESS.test(k.full));
}

const FAIR: Partial<Record<Code["lang"], RegExp>> = { js: /^(?:(?:crypto|webcrypto|globalThis\.crypto)\.)?(?:randomUUID|randomBytes|randomInt|getRandomValues)$/, py: /^(?:secrets\.(?:token_hex|token_urlsafe|token_bytes|choice|randbelow)|uuid\.uuid4)$/, php: /^(?:random_bytes|random_int)$/ };
const SLOW: Partial<Record<Code["lang"], RegExp>> = { js: /^(?:bcrypt|bcryptjs|argon2)\.hash(?:Sync)?$/, py: /^(?:bcrypt\.hashpw|generate_password_hash)$/, php: /^password_hash$/ };
function soundCrypto(x: Sentence, old: Sentence): boolean {
  const { c, f, s } = x;
  const calls = callsIn(c, s);
  const was = callsIn(old.c, old.s);
  const foreseen = was.some((k) => /^(?:Math\.random|random\.\w+|rand|mt_rand|uniqid)$/.test(k.full));
  const fast = was.some((k) => /^(?:crypto\.createHash|hashlib\.\w+|md5|sha1|hash)$/.test(k.full));
  const rest = /^(?:toString|hex|slice|join|from|Uint8Array|Buffer|bin2hex|encode|decode|gensalt|digest)$/;
  if (foreseen) {
    const mine = calls.filter((k) => FAIR[c.lang]?.test(k.full) && fromLibrary(c, k));
    // Too short a one is guessed however it was made.
    const long = mine.every((k) => { const a = k.args.at(-1); const n = a && a.to - a.from === 1 && c.toks[a.from]!.k === "num" ? Number(c.toks[a.from]!.t.replace(/_/g, "")) : null; return /UUID|uuid4/.test(k.full) || (n === null ? !k.args.length && c.lang === "py" : /nt$|below$/.test(k.full) ? n >= 100_000 : n >= 16); });
    return mine.length > 0 && long && !c.toks.slice(s.from, s.to).some((t) => t.t === "slice") && calls.every((k) => mine.includes(k) || rest.test(k.name));
  }
  if (!fast) return false;
  const mine = calls.filter((k) => SLOW[c.lang]?.test(k.full) && fromLibrary(c, k));
  return mine.length === 1 && calls.every((k) => mine.includes(k) || rest.test(k.name)) && (c.lang !== "js" || mine[0]!.full.startsWith("argon2") || (() => { const n = mine[0]!.args[1]; return !!n && n.to - n.from === 1 && Number(c.toks[n.from]!.t) >= 10; })()) && isOutsideOrName(f, mine[0]!.args[0]);
}
const isOutsideOrName = (f: Frame, a: Span | undefined): boolean => !!a && !isOurs(f, a);
function fromLibrary(c: Code, k: Call): boolean {
  const l = lookup(c, k.p.root, k.p.at);
  if (l.is === "none") return c.lang === "php" || /^(?:crypto|globalThis)$/.test(k.p.root);
  return l.is === "one" && l.g.how === "import" && /^(?:node:)?(?:crypto|bcrypt|bcryptjs|argon2|secrets|uuid|werkzeug\.security)$/.test(l.g.from ?? "");
}

function checkedToken(x: Sentence): boolean {
  const { c, f, s } = x;
  const calls = callsIn(c, s);
  const k = calls[0];
  if (!k || calls.some((y) => y !== k && !HARMLESS.test(y.full) && !/^(?:replace|split)$/.test(y.name))) return false;
  const key = k.args[1];
  // A key that is written out, or has one to fall back on, is anybody's.
  if (!key || !isOurs(f, key) || constText(f, key) !== null || !/^[\w.]+!?$/.test(said(c, key.from, key.to))) return false;
  const named = lookup(c, word(c, key.from), key.from);
  if (named.is === "one" && named.g.how === "set" && !/^(?:process\.env\.\w+!?|os\.environ\["\w+"\])$/.test(said(c, named.g.rhs!.from, named.g.rhs!.to))) return false;
  if (c.lang === "js" && isFrom(c, k.p, /^jsonwebtoken$/) && k.name === "verify") {
    const o = k.args[2] ? objectAt(c, k.args[2]) : null;
    return k.args.length === 2 || (k.args.length === 3 && o !== null && keysOf(c, o).every((y) => y.plain && (/^(?:issuer|audience|maxAge)$/.test(y.name) || (y.name === "algorithms" && /^\["(?:HS|RS|ES|PS)\d{3}"\]$/.test(said(c, y.value.from, y.value.to))))));
  }
  return c.lang === "py" && k.full === "jwt.decode" && isFrom(c, k.p, /^jwt$/) && k.args.slice(2).length === 1 && /^algorithms=\["(?:HS|RS|ES|PS)\d{3}"\]$/.test(said(c, k.args[2]!.from, k.args[2]!.to));
}

/** Fields nobody may set for themselves. */
const GUARDED = /^(?:role|roles|is_?admin|admin|is_?staff|is_?superuser|plan|tier|credits?|balance|price|amount|total|verified|email_?verified|permissions?|scopes?|status|banned|approved|paid|password|password_?hash|id|_id|__proto__|constructor|prototype|.*_?ids?|created_?by|owner|user)$/i;
/** Every field that is taken over is named, and none of them is one of those. */
function namedFields(x: Sentence): boolean {
  const { c, s } = x;
  let any = false;
  for (let j = s.from; j < s.to; j += 1) {
    if (c.toks[j]!.t === "...") return false;
    const p = word(c, j) && !isDot(c, j - 1) ? pathAt(c, j) : null;
    if (!p) continue;
    const key = keyOf(x.f, { from: j, to: p.to });
    if (key !== null && isOutside(key)) {
      const colon = c.toks[j - 1]?.t === ":" ? word(c, j - 2) : "";
      const inWhere = c.toks[c.up[j]! - 2] !== undefined && word(c, c.up[j]! - 2) === "where";
      if (inWhere) { j = p.to - 1; continue; }
      const field = /^(?:req\.(?:body|query|args|form|json)|\$_POST)\.(\w+)$/.exec(key)?.[1];
      if (!field || colon !== field || GUARDED.test(field) || !["}", ","].includes(c.toks[p.to]?.t ?? "")) return false;
      any = true;
    }
    if (p.segs.every((y) => y.call === undefined)) j = p.to - 1;
  }
  return any && callsIn(c, s).every((k) => /^(?:create|update|insert|insertOne|updateOne|save|assign)$/.test(k.name) || HARMLESS.test(k.full));
}

function right(cls: ClassId, x: Sentence, old: Sentence): boolean {
  const calls = callsIn(x.c, x.s);
  switch (cls) {
    case "in.command": {
      const own = calls.filter((k) => FAMILY["in.command"]!.test(k.name));
      return (own.length > 0 && own.every((k) => shellFree(x.c, k)) && calls.every((k) => own.includes(k) || HARMLESS.test(k.full) || (x.c.lang === "go" && /^exec\.Command(?:Context)?\(\)\.(?:Run|Output|CombinedOutput|Start)$/.test(k.full)) || insideCallback(x.c, k))) || allCleaned(x, cls);
    }
    case "in.sql": return constantQuery(x);
    case "in.xss": return asText(x) || (allCleaned(x, cls) && !/insertAdjacentHTML|srcdoc|document\.write/i.test(said(x.c, x.whole.from, x.whole.to)));
    case "in.code": return readsPlainly(x);
    case "in.path": return allCleaned(x, cls);
    case "in.proto": return namedFields(x);
    case "data.crypto": return soundCrypto(x, old);
    case "auth.token": return checkedToken(x);
    default: return false;
  }
}
const insideCallback = (c: Code, k: Call): boolean => /^(?:res|reply|next|console)\b/.test(k.full) && c.up[k.p.at]! >= 0;

/** Whether the danger's own statement is now one of the ways that are known to be right, and was none before. */
export function rightNow(cls: ClassId, now: Side, was: Side, lines: ReadonlySet<number>): boolean {
  const [x, old] = [sentenceAt(now), sentenceAt(was)];
  return !!x && !!old && right(cls, x, old) && !right(cls, old, old) && nothingBeside(x, lines, FAMILY[cls]);
}

/** Whether the other new lines of its function leave the danger alone: nobody does the same thing beside the statement, or hands what came in to something else. */
export function nothingBeside(x: Sentence, lines: ReadonlySet<number>, family?: RegExp, table = ""): boolean {
  const { c } = x;
  const fn = fnOf(c, x.whole.from);
  // The names on the way of an answer (`res.status(403).send(...)`) are no danger; what stands in its brackets may be.
  const answer = new Set<number>();
  // The second half of a command that was prepared: only values are handed over there.
  if (family === FAMILY["in.sql"]) for (const k of callsIn(c, { from: 0, to: c.toks.length })) if (preparedIn(c, x.f, k)) for (let i = k.p.at; i < k.p.to; i += 1) answer.add(i);
  for (let j = 0; j < c.toks.length; j += 1) {
    const t = c.toks[j]!;
    if (t.k !== "word" || !lines.has(t.line) || (x.whole.from <= j && j < x.whole.to) || fnOf(c, j) !== fn) continue;
    if (/^(?:res|reply|response|console)$/.test(t.t) && !isDot(c, j - 1)) { const p = pathAt(c, j)!; for (let k = j; k < p.to; k = on(c, k)) answer.add(k); }
    if (family?.test(t.t) && !answer.has(j)) return false;
    if (family === FAMILY["in.sql"] && answer.has(j)) continue;
    if (isDot(c, j - 1)) continue;
    const p = pathAt(c, j)!;
    if (!p.segs.some((y) => y.call !== undefined)) continue;
    const name = [p.root, ...p.segs.map((y) => y.name)].filter(Boolean).join(".");
    if (table && name.startsWith(table)) return false;
    if (HARMLESS.test(p.segs[0]!.call === undefined ? `${p.root}.${p.segs[0]!.name}` : p.root) || word(c, j) === "if") continue;
    if (valuesIn(x.f, { from: j, to: p.to }).some((v) => v.key !== null && isOutside(v.key))) return false;
  }
  return true;
}

