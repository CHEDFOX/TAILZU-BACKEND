/**
 * THE FEW FIXES THAT CODE KNOWS TO BE RIGHT (docs/code-safety.md, "Closed takes proof"). Each is one change, read whole: edit.ts says that nothing else in the function is
 * different, and here what is new is held against the form a textbook has for it, word by word, with what was there before beside it (forms.ts).
 *
 *   in.sql         the same query as before, with its values handed over after it, to a client known to bind them (query.ts)
 *   in.command     the same program as before without a shell, `--` in front of what came in; a short list of programs that read and do no more
 *   in.path        the full path held against the very folder it was joined to, which has a name of its own, or its last part alone, for reading
 *   in.xss         the same text put in as text, and read by nobody; or each value escaped between two plain tags
 *   in.redirect, in.ssrf   the value is one of a few that are written out, or its origin is; and what the server fetches is not let send it on
 *   auth.object, auth.missing   whose.ts
 *
 * There is no list of bad ones here, and nothing is said of a helper the fix wrote itself. Whoever wants to add a form: it has to be right for every value in every place it
 * can match, or it is no form. Pure.
 */
import { blockAt, inserted, replaced, stillAt, textOf, type Edit, type Sides } from "./edit.js";
import { callIn, flat, isOf, isParam, linesOf, only, quoted, refusing, RIGHT, shapeOf, STR, type Right } from "./forms.js";
import { isDot, lookup } from "./names.js";
import { sql } from "./query.js";
import { listOf, type Code } from "./shape.js";
import type { ClassId } from "./types.js";
import { door, object } from "./whose.js";

// ------------------------------------------------- the same thing, said another way

/** Programs that say something of what they are given and do no more, not even show what is in it, and that take what comes after `--` for a name; with options that take no word of their own. */
const READS_ONLY = /^(?:wc(?: -[clmwL]+)?|file(?: -[bi]+)?|stat|du(?: -[bchks]+)?|(?:md5|sha1|sha256)sum) (?:-- )?\u0001(?: \u0001)*$/;
const PLAIN_OPTION = /^(?:check|capture_output|text)=True$|^timeout=\d+$/;
function command(e: Edit): Right | null {
  const s = only(e);
  const lang = e.c0.lang;
  const a = callIn(e.c0, e.stmt, lang === "js" ? /^(?:\w+\.)?exec(?:Sync)?$/ : lang === "py" ? /^(?:os\.system|subprocess\.(?:run|call|check_call|check_output))$/ : /^exec\.Command$/);
  const b = s && callIn(e.c1, s, lang === "js" ? /^(?:\w+\.)?(?:execFile|spawn)(?:Sync)?$/ : lang === "py" ? /^subprocess\.(?:run|call|check_call|check_output)$/ : /^exec\.Command$/);
  if (!a || !s || !b || a.before !== b.before || a.after !== b.after) return null;
  const goShell = lang === "go" && a.args.length === 3 && /^"(?:ba)?sh","-c"$/.test(a.args.slice(0, 2).map((x) => flat(e.c0, x)).join(","));
  if (lang === "go" ? !goShell || !/"os\/exec"/.test(e.c1.toks.filter((t) => t.k === "str").map((t) => `"${t.t}"`).join(" ")) : lang === "php") return null;
  const root = b.name.split(".")[0]!;
  if (lang === "js" && !isOf(e.c1, root, b.at, /^(?:node:)?child_process$/)) return null;
  if (lang === "py" && !isOf(e.c1, "subprocess", b.at, /^subprocess$/)) return null;
  const old = shapeOf(e.c0, a.args[goShell ? 2 : 0]!);
  if (!old?.values.length) return null;
  const words = old.text.trim().replace(/'\u0001'|"\u0001"/g, "\u0001").split(/\s+/);
  if (!READS_ONLY.test(words.join(" "))) return null;
  let k = 0;
  const want = words.map((w) => (w === "\u0001" ? old.values[k++]! : JSON.stringify(w)));
  if (!words.includes("--")) want.splice(words.indexOf("\u0001"), 0, '"--"');
  // The rest is what it was: a callback, or nothing. No folder, no environment, no shell.
  const rest = a.args.slice(goShell ? 3 : 1).map((x) => flat(e.c0, x));
  if (lang === "go") return b.args.map((x) => flat(e.c1, x)).join("\n") === want.join("\n") ? RIGHT : null;
  const list = b.args[lang === "js" ? 1 : 0];
  if (!list || e.c1.toks[list.from]!.t !== "[" || e.c1.pair[list.from] !== list.to - 1) return null;
  const now = [...(lang === "js" ? [flat(e.c1, b.args[0]!)] : []), ...listOf(e.c1, list.from).map((x) => flat(e.c1, x))];
  if (now.join("\n") !== want.join("\n")) return null;
  const more = b.args.slice(lang === "js" ? 2 : 1).map((x) => flat(e.c1, x));
  return (lang === "py" ? rest.every((r) => r === "shell=True" || PLAIN_OPTION.test(r)) && more.every((m) => PLAIN_OPTION.test(m)) : !rest.some((r) => r.startsWith("{")) && more.join("\n") === rest.join("\n")) ? RIGHT : null;
}

const ESCAPES: Partial<Record<Code["lang"], Array<[way: RegExp, name: RegExp | null, module: RegExp | null]>>> = {
  js: [[/^\w+$/, null, /^escape-html$/], [/^he\.(?:escape|encode)$/, /^he$/, /^he$/]], py: [[/^html\.escape$/, /^html$/, /^html$/], [/^escape$/, /^escape$/, /^(?:html|markupsafe)$/]], php: [[/^htmlspecialchars$/, null, null]],
};
/** Tags whose inside is text and nothing but text. */
const PLAIN_TAG = /<(?:\/?(?:h[1-6]|p|div|span|b|i|em|strong|small|li|ul|ol|td|th|tr|table|section|article|main|label|br)|a href=(?:"\/[\w/-]*"|'\/[\w/-]*'))>\s*[\w ,.:!?-]*$/i;
function page(e: Edit): Right | null {
  const s = only(e);
  if (!s) return null;
  const [t0, t1] = [flat(e.c0, e.stmt), flat(e.c1, s)];
  const html = /^([\w.]+|document\.getElementById\("[\w-]+"\))\.innerHTML=(?!=)(.+)$/.exec(t0);
  if (html) {
    const [, box, value] = html as unknown as [string, string, string];
    const l = lookup(e.c1, box.split(".")[0]!, s.from);
    // The text of a script is a script.
    if (/script|style|frame/i.test(box) || (l.is === "one" && l.g.how === "set" && /createElement/.test(textOf(e.c1, l.g.rhs!)))) return null;
    // What was put in as text and is read again may be put in as something else next. A library that cleans is not here: any file may have told it to be kind.
    if (e.c1.toks.some((k, i) => k.k === "word" && /^(?:textContent|innerText|nodeValue|innerHTML|outerHTML)$/.test(k.t) && e.c1.toks[i + 1]?.t !== "=")) return null;
    return t1 === `${box}.textContent=${value}` ? RIGHT : null;
  }
  const out = e.c0.lang === "php" ? /^echo $/ : /^return $/;
  const sent = e.c0.lang === "js" ? callIn(e.c0, e.stmt, /^(?:res|response)\.send$/) : null;
  const now = e.c0.lang === "js" ? callIn(e.c1, s, /^(?:res|response)\.send$/) : null;
  let [a, b] = [sent?.args[0], now?.args[0]];
  if (e.c0.lang === "js") { if (!sent || !now || sent.args.length !== 1 || now.args.length !== 1 || !/^(?:return )?$/.test(`${sent.before} `.replace(/^ $/, "")) || sent.before !== now.before || sent.after || now.after) return null; } else {
    if (!out.test(`${e.c0.toks[e.stmt.from]!.t} `) || e.c0.toks[e.stmt.from]!.t !== e.c1.toks[s.from]!.t) return null;
    a = { from: e.stmt.from + 1, to: e.stmt.to };
    b = { from: s.from + 1, to: s.to };
  }
  const [old, is] = [shapeOf(e.c0, a!), shapeOf(e.c1, b!)];
  if (!old?.values.length || !is || old.text !== is.text) return null;
  const ways = ESCAPES[e.c0.lang] ?? [];
  if (!is.values.every((v, i) => { const m = /^([\w.]+)\((.*)\)$/.exec(v); return !!m && m[2] === old.values[i] && ways.some(([way, name, from]) => way.test(m[1]!) && (!name || name.test(m[1]!.split(".")[0]!)) && (from ? isOf(e.c1, m[1]!.split(".")[0]!, s.from, from) : lookup(e.c1, m[1]!, s.from).is === "none")); })) return null;
  // Only between two tags: in a tag, a script or a comment to escape something is not enough.
  if (/<(?:script|style|svg|math|iframe|noscript|template|textarea|title|xmp|plaintext|!--|!\[)/i.test(is.text)) return null;
  const parts = is.text.split("\u0001");
  let upTo = "";
  for (const p of parts.slice(0, -1)) { upTo += p; if (!PLAIN_TAG.test(upTo)) return null; upTo += "x"; }
  return RIGHT;
}

// ------------------------------------------------------------- a check in front

const VALUE = "(?:req|request)\\.(?:query|body|params)\\.\\w+";
/** The words in a list that is written out, here or once at the top of the file and touched by nobody. */
function listed(c: Code, said: string, at: number): string[] | null {
  let text = said;
  if (/^\w+$/.test(said)) {
    const l = lookup(c, said, at);
    if (l.is !== "one" || l.g.how !== "set" || c.up[l.g.at] !== -1 || c.toks[l.g.at - 1]?.t !== "const" || c.toks[l.g.at - 2]?.t === "export") return null;
    if (c.toks.some((t, i) => t.k === "word" && t.t === said && i !== l.g.at && !isDot(c, i - 1) && !(isDot(c, i + 1) && /^(?:includes|has)$/.test(c.toks[i + 2]?.t ?? "")))) return null;
    text = flat(c, l.g.rhs!).replace(/^new Set\((.*)\)$/, "$1");
  }
  if (!new RegExp(`^\\[${STR}(?:,${STR})*\\]$`).test(text)) return null;
  return JSON.parse(text) as string[];
}
const PUBLIC_HOST = /^(?!(?:.*\.)?(?:localhost|local|internal|lan|home|corp|localdomain|nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me|vcap\.me|lacolhost\.com|traefik\.me)$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z-]+$/;
function oneOf(e: Edit, cls: ClassId): Right | null {
  const l = replaced(e);
  if (e.c1.lang !== "js" || l?.length !== 2) return null;
  const c = e.c1;
  const cond = refusing(c, l[0]!);
  const does = (cls === "in.redirect" ? new RegExp(`^(?:return )?(res|reply|response)\\.redirect\\((?:30\\d,)?(${VALUE}|\\w+)\\)$`) : new RegExp(`^(?:(?:const|let) \\w+=)?(?:await )?(fetch)\\((${VALUE}|\\w+)\\)$`)).exec(flat(e.c0, e.stmt));
  if (!cond || !does) return null;
  const [way, value] = [does[1]!, does[2]!];
  if (cls === "in.redirect" ? !isParam(c, way, l[1]!.from) : lookup(c, way, l[1]!.from).is !== "none") return null;
  // A good host may send the server on to any other.
  if (flat(c, l[1]!) !== (cls === "in.redirect" ? does[0] : does[0].replace(/\)$/, ',{redirect:"error"})'))) return null;
  const v = quoted(value);
  const m = new RegExp(`^(?:!(\\[.*\\]|\\w+)\\.(?:includes|has)\\((?:${v}|new URL\\(${v}\\)\\.(origin))\\)|(?:${v}|new URL\\(${v}\\)\\.(origin))!==(${STR}))$`).exec(cond);
  if (!m || (/new URL/.test(cond) && lookup(c, "URL", l[0]!.from).is !== "none")) return null;
  const part = m[2] ?? m[3];
  const words = m[4] ? [JSON.parse(m[4]) as string] : listed(c, m[1]!, l[0]!.from);
  // Where a browser is sent, a scheme with a good host is not enough: `javascript://shop.dev/...`.
  const address = (w: string): boolean => { const u = /^https:\/\/([^/:@?#\\]+)(\/[\w./?=&#%-]*)?$/.exec(w); return !!u && PUBLIC_HOST.test(u[1]!); };
  const good = (w: string): boolean => (part === undefined ? address(w) || (cls === "in.redirect" && /^\/(?!\/)[\w./?=&#%-]*$/.test(w)) : address(w) && !/^https:\/\/[^/]+\//.test(w));
  return words?.length && words.every(good) ? { at: linesOf(c, l[0]!) } : null;
}

/** A folder with a name of its own: not the project's, and not all there is. */
const NAME = '(?:\\./)?\\w[\\w -]*(?:/\\w[\\w -]*)*/?';
const ROOTED = `(?:"/${NAME}"|path\\.(?:resolve|join)\\((?:__dirname|process\\.cwd\\(\\)|import\\.meta\\.dirname)(?:,"${NAME}")+\\)|path\\.resolve\\("${NAME}"\\))`;
/** Whether a name is a folder that is written out at the top of the file, and stays what it is. */
function folder(c: Code, name: string, at: number): boolean {
  const l = lookup(c, name, at);
  if (l.is !== "one" || l.g.how !== "set" || c.up[l.g.at] !== -1) return false;
  const said = flat(c, l.g.rhs!);
  return c.lang === "py" ? new RegExp(`^"/${NAME}"$`).test(said) : c.toks[l.g.at - 1]?.t === "const" && new RegExp(`^${ROOTED}$`).test(said);
}
const JOIN = `path\\.(?:join|resolve)\\((\\w+),(${VALUE}|\\w+)\\)`;
const READS = /^(?:(?:const|let) \w+=)?(?:return )?(?:await )?(?:(?:fs|fsp|fs\.promises)\.(?:readFile|readFileSync|createReadStream)|(?:res|reply|response)\.(?:sendFile|download))\(\u0001(?:,"[\w-]+")?\)$/;
function path(e: Edit): Right | null {
  const c = e.c1;
  if (c.lang === "py") {
    const s = only(e);
    const read = /^((?:return |\w+=)?open\(os\.path\.join\((\w+),)(\w+|request\.args\["\w+"\])(\)(?:,"rb?")?\)(?:\.read\(\))?)$/.exec(flat(e.c0, e.stmt));
    return s && read && flat(c, s) === `${read[1]}os.path.basename(${read[3]})${read[4]}` && isOf(c, "os", s.from, /^os$/) && lookup(c, "open", s.from).is === "none" && folder(c, read[2]!, s.from) ? RIGHT : null;
  }
  if (c.lang !== "js") return null;
  const l = replaced(e);
  const old = flat(e.c0, e.stmt);
  const joined = new RegExp(JOIN).exec(old);
  const lib = (at: number): boolean => isOf(c, "path", at, /^(?:node:)?path$/) && (!/\bfs\w*\./.test(old) || isOf(c, "fs", at, /^(?:node:)?fs(?:\/promises)?$/) || isOf(c, "fsp", at, /^(?:node:)?fs\/promises$/));
  if (l?.length === 1 && joined) {
    const s = l[0]!;
    const cut_ = old.replace(joined[0], "\u0001");
    return READS.test(cut_) && flat(c, s) === old.replace(joined[0], () => `path.join(${joined[1]},path.basename(${joined[2]}))`) && lib(s.from) && folder(c, joined[1]!, s.from) ? RIGHT : null;
  }
  // The full path under a name, the check, and then the name alone: made by the fix, or there before it.
  const put = l && l.length > 1 ? null : inserted(e).find((s) => c.toks[s.from]!.t === "if" && refusing(c, s) !== null);
  const check = put ?? (l && l.length > 1 ? l.find((s) => refusing(c, s) !== null) : undefined);
  if (!check) return null;
  const block = blockAt(c, check.from);
  if (put && !block.some((s) => s.from === stillAt(e, put))) return null;
  const n = block.findIndex((s) => s.from === check.from);
  const [made, does] = [block[n - 1], block[n + 1]];
  const name = made ? new RegExp(`^const (\\w+)=${JOIN}$`).exec(flat(c, made)) : null;
  if (!made || !does || !name || check.to > (block[n]?.to ?? 0)) return null;
  const [, full, root, value] = name as unknown as [string, string, string, string];
  if (!new RegExp(`^!${full}\\.startsWith\\(${root}\\+(?:path\\.sep|"/")\\)$`).test(refusing(c, check)!) || !folder(c, root, check.from) || !lib(check.from)) return null;
  const last = flat(c, does);
  if (!READS.test(last.replace(new RegExp(`\\b${full}\\b(?=[,)])`), "\u0001"))) return null;
  // The one it stands for is the one it was, and nobody takes the raw value past the check.
  if (l && l.length > 1 && !(l.length === 3 && l[0]!.from === made.from && joined?.[1] === root && joined[2] === value && last === old.replace(joined[0], full)) && !(l.length === 2 && l[0]!.from === made.from && flat(c, made) === old) && !(l.length === 2 && l[1]!.from === does.from && last === old)) return null;
  const again = new RegExp(`(?<![\\w.])${quoted(value)}(?!\\w)`);
  return block.slice(n + 1).some((s) => again.test(flat(c, s))) ? null : { at: linesOf(c, check) };
}

export function textbook(cls: ClassId, x: Sides, e: Edit): Right | null {
  switch (cls) {
    case "in.sql": return sql(x, e);
    case "in.command": return command(e);
    case "in.path": return path(e);
    case "in.xss": return page(e);
    case "in.redirect": case "in.ssrf": return oneOf(e, cls);
    case "auth.object": return object(x, e);
    case "auth.missing": return door(x, e);
    default: return null;
  }
}
