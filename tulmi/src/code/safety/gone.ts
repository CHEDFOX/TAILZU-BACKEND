/**
 * THE DANGER TAKEN OUT (docs/code-safety.md, "Closed takes proof"): the whole statement a finding stands in is there no more, or the whole door with all that was behind it, and in its
 * place is nothing, or an answer that is written out.
 *
 * Only where the statement itself does the harm. A weak check that is taken out makes nothing safer, so the thing that does the harm has to stand in it by name; and a door that nobody
 * asks at is shut only when it is gone as a whole. Moved is not gone: no other line of the branch may have to do with it. Pure.
 */
import { extOf } from "../project/lang.js";
import { blockAt, isAside, replaced, textOf, wrote, type Edit, type Sides } from "./edit.js";
import { isDot, namesAt } from "./names.js";
import { statementAt, tokenOn, type Code, type Span } from "./shape.js";
import type { ClassId } from "./types.js";

/** The names of what does the harm, by class. */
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
/** Those of them that are the names of harmless things as well. */
const LOOSE = /^(?:replace|assign|text|html|append|prepend|after|before|extend|set|push|parse|literal|find|findOne|call|all|get|post|put|request|header|http|https|choice|Sum|New|Int|store|open|random)$/;
const ANSWER = /^(?:send|end|echo|print|Fprintf|Fprint)$/;
/** An answer or a word in the log with nothing in it but what is written out. */
const CONSTANT = new RegExp('^(?:(?:return )?(?:res|reply|response)(?:\\.(?:status|code)\\(\\d+\\))?\\.(?:end|send|json|sendStatus)\\((?:""|\\d+|\\{(?:\\w+:(?:""|\\d+|true|false|null),?)*\\})?\\)|console\\.(?:log|info|warn|error)\\(""\\)|return ""(?:,\\d+)?|return|abort\\(\\d+\\)|echo "")$');
const isConstant = (c: Code, s: Span): boolean => CONSTANT.test(textOf(c, s).replace(/"(?:[^"\\]|\\.)*"/g, '""'));
const SPOKEN = /^(?:console\.(?:log|info|warn|error|debug)|(?:logger|log|logging)\.\w+|print|(?:return )?(?:res|reply|response)(?:\.status\(\d+\))?\.(?:send|json|end))\(/;
const FLOW = /^(?:if|for|while|do|switch|try|with|match|foreach|elif|else|func|def|function|class)$/;
/** Where a file by its place alone is a door. */
const DOOR_FILE = /(?:^|\/)(?:pages\/api\/.+|app\/(?:.+\/)?route)\.[jt]sx?$/;
const DOOR = /^(?:\w+\.(?:get|post|put|patch|delete|all)\("|@\w+\.(?:route|get|post|put|patch|delete)\()/;
/** What comes from outside, a file of the project, and a call by a name nobody can read: a line with one of these may be the same thing in another place. */
const MAY_BE_IT = /\b(?:query|body|params|args|form|headers|cookies|searchParams|FormValue|_GET|_POST|_REQUEST|import|require|include|from|eval|Function|Reflect|getattr)\b|\]\s*\(/;

/** Whether a range does the harm by its own name, as a call or by setting it. */
function harms(c: Code, s: Span, cls: ClassId, loose: boolean): boolean {
  const family = FAMILY[cls];
  for (let i = s.from; family && i < s.to; i += 1) {
    const t = c.toks[i]!;
    if (t.k !== "word" || !family.test(t.t) || (loose ? ANSWER.test(t.t) : LOOSE.test(t.t))) continue;
    const next = c.toks[i + 1]?.t;
    if (loose || next === "(" || (next === "=" && isDot(c, i - 1)) || t.t === "echo") return true;
  }
  return false;
}
/** Whether what else the branch wrote has nothing to do with it. `out`: the lines of its own function. */
function nothingLikeIt(x: Sides, path: string, cls: ClassId, names: ReadonlySet<string>, out: { from: number; to: number } | null): boolean {
  return [...x.changed.keys()].every((p) => isAside(p) || !x.texts.has(p) || wrote(x, p).every((l) => (p === path && out && l.line >= out.from && l.line <= out.to)
    || (!MAY_BE_IT.test(l.text) && !(l.text.match(/[A-Za-z_$][\w$]*/g) ?? []).some((w) => names.has(w) || (FAMILY[cls]?.test(w) && !ANSWER.test(w))))));
}
const COMMON = /^(?:const|let|var|await|return|async|function|def|new|if|else|true|false|null|None|req|request|res|response|reply|ctx|c|id|where|status|json|send|end|db|app|router|export|item|user|data|err|error|string|any)$/;
const namesOf = (c: Code, s: Span): Set<string> => new Set(c.toks.slice(s.from, s.to).filter((t) => t.k === "word" && t.t.length > 1 && !COMMON.test(t.t)).map((t) => t.t));

/** Whether a statement, and nothing that stops anybody, was taken out of its function. */
function outOf(e: Edit, cls: ClassId): boolean {
  const { c0, c1, stmt } = e;
  if (FLOW.test(c0.toks[stmt.from]!.t)) return false;
  if (cls === "data.exposed" ? !SPOKEN.test(textOf(c0, stmt)) : !harms(c0, stmt, cls, false)) return false;
  const block = blockAt(c0, stmt.from);
  const n = block.findIndex((s) => s.from === stmt.from);
  if (n < 0) return false;
  // What comes after it and only used it may go with it.
  for (let k = n; k < block.length && k < n + 4; k += 1) {
    const upTo = { from: stmt.from, to: Math.max(stmt.to, block[k]!.to) };
    if (k > n && (FLOW.test(c0.toks[block[k]!.from]!.t) || (k < block.length - 1 && /^(?:return|throw|raise|exit|die)$/.test(c0.toks[block[k]!.from]!.t)))) return false;
    const put = replaced({ ...e, stmt: upTo });
    if (!put || put.length > 1 || (put[0] && !isConstant(c1, put[0]))) continue;
    const made = new Set(namesAt(c0, upTo).map((g) => g.name));
    const uses = c1.toks.slice(e.to!.from, e.to!.to).some((t, i) => t.k === "word" && made.has(t.t) && !isDot(c1, e.to!.from + i - 1));
    return !uses && (cls === "data.exposed" || !harms(c1, e.to!, cls, true));
  }
  return false;
}

/** Whether the danger that stood on a line is gone, and nothing the branch wrote could be it in another place. */
export function goneNow(cls: ClassId, x: Sides, path: string, wasLine: number, e: Edit | null): boolean {
  const auth = cls === "auth.object" || cls === "auth.missing";
  if (!auth && cls !== "data.exposed" && !cls.startsWith("in.")) return false;
  const c = x.old.get(path);
  if (!c) return false;
  if (!x.texts.has(path)) {
    const at = tokenOn(c, wasLine);
    const stem = path.slice(0, path.length - extOf(path).length);
    if (at === null || [...x.texts.keys()].some((p) => p.startsWith(stem))) return false;
    const s = statementAt(c, at);
    if (!nothingLikeIt(x, path, cls, namesOf(c, { from: 0, to: c.toks.length }), null)) return false;
    return auth ? DOOR_FILE.test(path) || DOOR.test(textOf(c, s)) : cls === "data.exposed" ? SPOKEN.test(textOf(c, s)) : !FLOW.test(c.toks[s.from]!.t) && harms(c, s, cls, false);
  }
  if (!e) return false;
  if (!e.to) {
    if (e.c0.toks.some((t) => t.k === "word" && t.t === "extends")) return false;
    const own = auth ? DOOR.test(textOf(e.c0, e.from)) : cls === "data.exposed" ? SPOKEN.test(textOf(e.c0, e.stmt)) : harms(e.c0, e.stmt, cls, false);
    return own && nothingLikeIt(x, path, cls, namesOf(e.c0, e.from), null);
  }
  if (auth || !outOf(e, cls)) return false;
  return nothingLikeIt(x, path, cls, namesOf(e.c0, e.stmt), { from: e.c1.toks[e.to.from]!.line, to: e.c1.toks[e.to.to - 1]!.line });
}
