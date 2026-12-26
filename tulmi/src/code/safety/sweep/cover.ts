/**
 * WHAT A MODEL IS NOT SHOWN THOUGH NO RULE CAN SWEAR TO IT (docs/code-safety.md). For mask.ts; secrets.ts takes from here the few that are sure enough to be a finding.
 *
 * secrets.ts knows the ways a password is given to a name, one by one, and the next language has another. So here nothing rests on the form. A value is judged by
 * what stands NEAR it: a word that speaks of a password (near.ts), somebody's name, a command that takes one, the head of a column. How much a value has to look
 * like a password then depends on how much its place says (worth.ts).
 *
 * Covering too much costs a reader a word; covering too little gives a password away. But the reader has to find flaws in what is left, so names, routes,
 * commands of a database and everything that is not written out stay.
 *
 * What is code and not written out is never covered at all: in a language literal.ts reads, a value lies in a string, a comment or the text of a page, or is a number.
 *
 * Pure, and one pass over the text for each kind of quote: no stretch is looked at from more than a few places.
 */
import { extOf, languageOf } from "../../project/lang.js";
import { entropy, isMachineMade, nameOf } from "./judge.js";
import { commentsOf } from "./lines.js";
import { literalsOf, type Literal } from "./literal.js";
import { knownKeys } from "./known.js";
import { LABELS, PAIR, inside, isBare, isPassName, linesOf, speaksOfOne, stretches, type Line } from "./near.js";
import { HOLE, QUOTE, Search, VALUE_MAX, isMade, isMixedUp, isOdd, isPhrase, PHRASE_MAX, type Cover } from "./worth.js";

// ----------------------------------------------------------- straight after a name

/** From a name to what it is given, however a language writes that: quotes and brackets that close the name, a type, a sign or none, calls and marks around the value. */
const TO_VALUE = new RegExp([
  String.raw`(?:(?:["'][^<>"'\n]{0,2}(?:\s{1,4}[\w:]{1,30}=["'][^"'\n]{0,40}["']){0,3}\s{0,2}>|<\/[\w:-]{1,40}>)\s{0,60}<[\w:-]{1,40}(?=[\s>])[^<>\n]{0,80}(?=>)|(?:\s{1,4}[\w:]{1,30}=["'][^"'\n]{0,40}["']){1,3}(?=>))?(?:\.{2,8}|[*_]{1,3}|:[*_]{1,3})?["'\x60]?[?!]?(?:\s{0,2}[\])}]){0,3}[?!]?(?:\[\d{0,4}\])?`,
  String.raw`(?:\s{0,4}(?::\s{0,4}|\bAs\s{1,4}|\bPIC\s{1,4}|\bTYPE\s{1,4})?[&*]?(?!["'\x60])[A-Za-z_][\w.<>&*]{0,30}(?:\(\d{1,4}\)|\[\])?(?=\s{0,4}(?:=|:=|VALUE\b|by\b|\{)))?`,
  String.raw`(?:\s{0,20}(?:\|\|=|&&=|\?\?=|\?=|\+=|:=|<-|<<<?|===?|!==?|=~|=>|->|=|:|：|,|>|\bVALUES?\b|\b(?:IS|es|est|ist)\b|\bTO\b|\bwith\b|\bby(?:\s{1,4}lazy)?\b|\bequals\b|\beq\b|\bdefault\b)){0,2}`,
  String.raw`\s{0,40}(?:\\\n|[|>][-+]?\d?\s{0,4}\n)?\s{0,40}(?:(?:new\s{1,4})?[A-Za-z_][\w.:]{0,40}\s{0,2}(?:\(\s{0,10}|\{\s{0,4}|(?=[\x60]))|[([{]\s{0,20}|<\w{1,30}>\s{0,10}|<!\[CDATA\[|[*_]{1,3}(?=[^\s*_])|!!\w{1,10}\s{1,3}|\/\*[^*\n]{0,60}\*\/\s{0,4}|&\w{1,30}\s{1,4}|%[qQwW]?[([{<|!]|\bqq?[({[|]|\[=?\[){0,3}(?:[bBrRuUfFlL@$#]{1,3}(?=["'\x60]))?(?:\\?["'\x60]){0,3}`,
].join(""), "iy");

/** The end of a value that starts at `at`: its own quote, or with none the blank, comma or bracket after it. */
function valueEnd(text: string, at: number, quote: string): number {
  const stop = Math.min(text.length, at + VALUE_MAX);
  for (let i = at; i < stop; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\" && text[i + 1] !== "\n" && text[i + 1] !== quote) { i++; continue; }
      if (c === "\\" && text[i + 1] === quote) { if (text[at - 2] === "\\") return i; i++; continue; }
      if (c === quote) return i;
      if (c === "\n" && quote !== "`") return -1;
    } else if (/[\s"'`,;<>]/.test(c)) return i;
  }
  return stop === text.length ? stop : -1;
}

/** Capitals, small letters and digits with no order to them, and no print of a file or a version. */
const isLoose = (v: string): boolean => isMixedUp(v) && !/^(?:sha\d{1,3}|md5)-|\/\w+\/|\.\w{1,4}$/.test(v);

/** A piece of a route, `/files/${id}/threads`; what somebody may, `may(user, "write")`; a field that takes one of a few words, `mode = "strict"`. */
function isAsked(text: string, from: number, to: number): boolean {
  if (/["'`}]\/(?:[\w.-]{1,40}\/){0,6}$/.test(text.slice(Math.max(0, from - 200), from)) && /^(?:\/|["'`]|\$\{)/.test(text.slice(to, to + 2))) return true;
  return /\.(?:has|is|can|may|get|send|emit|present|allow|allows|deny|push|publish|notify|track)\(\s{0,3}[\w$.]{1,40},\s{0,3}["'`]$|(?:type|kind|mode|method|action|event|state|status|format|encoding)["']?\s{0,3}(?:=|:)\s{0,3}["'`]$/i.test(text.slice(Math.max(0, from - 120), from));
}

const PROSE = /^(?:Markdown|Text|reStructuredText)$/;
/** One plain word that is a choice among others and not a value: what something is compared with, a case, a kind, a key, one of a list. In prose, any word in quotes. */
function isChoice(text: string, from: number, to: number, prose: boolean, code: boolean): boolean {
  if (to - from > 60 || !/^[A-Za-z]+(?:[-_.][A-Za-z]+)*$/.test(text.slice(from, to))) return false;
  if (prose) return true;
  const before = text.slice(Math.max(0, from - 120), from - 1), after = text.slice(to + 1, to + 120);
  if (!code) return false;
  if (isAsked(text, from, to)) return true;
  // `p == "x"`, `switch (password) { case "x"`: that is the very question.
  if (/^\s{0,3}[!=]==?\s{0,3}[\w$.]{0,40}(?:pass|pwd|pw|secret)/i.test(after) || /(?:pass|pwd|pw|secret)\w{0,20}(?:\.(?:text|value|trim\(\)|get\(\)))?[)\]]{0,2}\s{0,3}[=!]==?\s{0,3}$/i.test(before)) return false;
  if (/\b(?:p|pw|pwd|pass|code|pin)[)\]"']{0,2}\s{0,3}[=!]==?\s{0,3}$|\bswitch\s{0,3}\([^)\n]{0,40}(?:pass|pwd|pw|secret|token|pin)[^\n]{0,60}\bcase\s{1,3}$|\bcase\s{1,3}["']?\$\{?\w{0,30}(?:pass|pwd|pw|secret|token|pin)\w{0,20}\}?["']?\s{1,3}in\s{1,3}$/i.test(before)) return false;
  return /(?:[=!]==?|\bcase|["']\s{0,3}\||[\w>]\s{1,3}\||(?<!\?)\?|(?<!\?)\?\s{0,3}["'][^"'\n]{0,60}["']\s{0,3}:|\bin|\.(?:has|is|includes|getAttribute|startsWith|endsWith|indexOf|add|on|once|emit)\()\s{0,3}$/.test(before) || /^\s{0,3}(?:[=!]==?|\|(?!\|)|:|in\b)/.test(after)
    || /(?:["'][^"'\n]{0,30}["']\s{0,3},\s{0,12}){3}$/.test(before) || /^(?:\s{0,3},\s{0,12}["'][^"'\n]{0,30}["']){3}/.test(after);
}

/** What is written in base64 to be read back at once: `Buffer.from("x", "base64")`. */
const DECODED = /\b(?:Buffer\.from|b64decode|atob|decode64|DecodeString|base64_decode|Base64\.decode)\(\s{0,3}["'`]([\w+/=-]{12,400})(?=["'`])/g;
/** Somebody's name and a password, or a word somebody made up. */
function isLogin(v: string): boolean {
  try { const open = atob(v.replace(/-/g, "+").replace(/_/g, "/")); return /^[\x21-\x7e]{6,}$/.test(open) && (/^[\w.@+-]{1,60}:/.test(open) || isMade(open)); } catch { return false; }
}

/** Settings where the rest of the line is the value, blanks and all. */
const LINED = /(?:^|\/)\.env[^/]*$|\.(?:ya?ml|env|ini|cfg|cnf|conf|config|properties|sample)$/i;

const LABEL = new RegExp(LABELS, "iu");
const NAMED = new RegExp(String.raw`pass|pwd|(?<![a-z]|bind)pw|bindpw|secret|token|credential|key|auth|(?<![a-z])(?:mdp|pin)(?![a-z])|kennwort|contrase|senha|wachtwoord|parola|парол|密码|密碼|パスワード|psk|identified|rootpw|mot[\s_-]de[\s_-]passe|clave|has[lł]o|${LABELS}`, "giu");

/** What each name that speaks of a password is given. */
function given(s: Search, path: string, text: string, bare: boolean, isSaid: (at: number) => boolean): void {
  let done = 0;
  for (const m of text.matchAll(NAMED)) {
    if (m.index < done) continue;
    let a = m.index, b = m.index + m[0].length;
    while (a > 0 && m.index - a < 80 && /[\p{L}\p{M}\p{N}_$.-]/u.test(text[a - 1]!)) a--;
    while (b < text.length && b - m.index < 80 && /[\p{L}\p{M}\p{N}_$-]/u.test(text[b]!)) b++;
    done = b;
    const own = text.slice(a, b).replace(/^-{1,2}D?/, "");
    const name = nameOf(own.replace(/\./g, "_").replace(/(word|passwd|pwd|secret|credential|phrase)s$/i, "$1"));
    const word = /rootpw|^secret_key_base$|passwort|kennwort|contrase|senha|wachtwoord|parola|парол|密码|密碼|パスワード|passe$|^clave$|has[lł]o|(?:^|_)(?:mdp|pin|pw|w?psk)$|requirepass|masterauth|chpasswd|bindpw|^identified$|(?<!^com|^by|^tres|^sur|^over|^under|^encom|^mini|^im)pass(?:in|out)?$/i.test(own) || LABEL.test(own);
    if ((!name && !word) || (/(?:^|\.)pass$/i.test(own) && !isPassName(text, m.index))) continue;
    // `ds.setPassword("x")` gives one, for all that its name begins with what is done.
    const sets = /(?:^|\.)(?:set|with)_?[A-Z]\w{0,40}$|(?:^|\.)set_\w{1,40}$/.test(own) && /^\s{0,2}\(/.test(text.slice(b, b + 3));
    const quiet = !!name && ((name.about && !sets) || name.family === "key");
    const said = !bare && isSaid(m.index);
    const wide = bare || said;
    // `-pass:x`, `pass:x` and the flags of a command.
    TO_VALUE.lastIndex = b;
    const to = TO_VALUE.exec(text);
    if (!to) continue;
    let at = b + to[0].length;
    const q = QUOTE.test(text[at - 1] ?? "") && at > b ? text[at - 1]! : "";
    // Only the quote that closes the name, or a sign and then a name of the program's.
    const signed = /[=:：,>~({]|<<|\b(?:value|is|to|with|by|eq|equals|default)\b|\s/i.test(to[0]);
    if (!signed) continue;
    if (!q && !wide && !/%[qQwW]?[([{<|!]$|\bqq?[({[|]$|\[=?\[$/.test(to[0])) {
      // In a program only a number stands bare, or the line below a mark that opens a text.
      const n = /^\d{4,12}(?![\w.])/.exec(text.slice(at, at + 20));
      if (n && !quiet && /=|:/.test(to[0])) s.value(at, at + n[0].length, "given", "'");
      const doc = /<<[-~<]?\s{0,2}["']?(\w{1,30})["']?[ \t]{0,4}\n/.exec(text.slice(b, b + 80));
      if (doc) { const from = b + doc.index + doc[0].length; const eol = text.indexOf("\n", from); s.value(from, eol < 0 ? text.length : eol, "given", "'", !quiet); }
      continue;
    }
    if (!q && wide) {
      // The rest of the line, where a setting is written so; else one word.
      const line = text.slice(at, at + VALUE_MAX).split("\n", 1)[0]!;
      if (/^[&*!]\w/.test(line) && !/\s/.test(line)) continue;
      const v = /^[^\s"'`,;<>]{3,400}/.exec(line)?.[0];
      if (!v) continue;
      const strong = /[=:]\s{0,4}$|\n\s{0,40}$|\s$/.test(text.slice(b, at)) || at === b;
      const prose = said || /^(?:Markdown|Text|reStructuredText|)$/.test(languageOf(path)) && !/\.(?:conf|cnf|config|http|rest|csv|tsv|hcl|service|env)$/i.test(path);
      const back = /^\$\{[^{}\n]{1,300}\}/.exec(line)?.[0];
      if (back) { s.value(at, at + back.length, "given", "", true); continue; }
      if (/^[$(]|^\w+\(/.test(v)) continue;
      // Several words, where the whole line is the setting: `DB_PASSWORD=four yellow boats`.
      if (LINED.test(path) && !quiet && strong && /[=:]\s{0,20}$/.test(to[0])) {
        const all = line.replace(/\s+[#;].*$/, "").trimEnd();
        if (all.length <= PHRASE_MAX && /\s/.test(all) && isPhrase(all) && s.value(at, at + all.length, "given", "'", true)) { done = Math.max(done, s.till); continue; }
      }
      if (prose || quiet || !strong) s.word(v, at, quiet ? "beside" : /[=:：<>{]|\b(?:is|es|est|ist)\b/i.test(to[0]) ? "given" : !prose || /^\S+\s*$/.test(line) ? "paired" : "beside", !quiet);
      else { const cut = v.replace(/[)\]}]+$/, ""); s.value(at, at + cut.length, "given", "", true); }
      // A value is not read again from each name inside it.
      done = Math.max(done, s.till);
      continue;
    }
    const end = valueEnd(text, at, q);
    // `{ key: "hello" }`: a key of a list is any word.
    if (end < 0 || (/(?:^|\.)keys?$/i.test(own) && !isMade(text.slice(at, end)))) continue;
    if (!bare && /^[A-Za-z_-]+$/.test(text.slice(at, end)) && isAsked(text, at, end)) continue;
    // `t("forgot_password", "Forgot it?")`, `["password", "email"]`: a comma alone gives nothing to a name.
    const list = /^["'`]?\s{0,2}[\])]?\s{0,20},/.test(to[0]);
    s.value(at, end, quiet || list ? "beside" : "given", q || "'", !quiet && (!list || name?.loud === true));
  }
}

// ------------------------------------------------------------- everything near

/** `The password for the staging box is x`: further from the word, but in one sentence with it. */
const SENTENCE = /(?:password|passwort|passphrase|passcode|pwd|secret|credentials?|contraseña|mot de passe|senha)\b[^.\n:=]{1,80}(?:\b(?:is|es|est|ist)\b|[:=])\s{1,3}["'`*_]{0,3}([^\s"'`*,;<>()]{4,200})/giu;
/** Commands that take what one signs in with behind a letter. */
const LETTERED = /\b(?:redis-cli|openssl|ldap\w{2,10}|mongo\w{0,8}|mysql\w{0,8}|mariadb\w{0,8}|psql|sqlcmd|bcp|isql|smbclient|kinit|htpasswd|docker|podman|helm|curl|wget|sshpass|plink|pscp|7za?|zip|unzip|gpg|rabbitmqctl|rclone|influx|cqlsh|clickhouse-client|ftp|lftp|ncftp|xfreerdp|rdesktop|svn|az|skopeo|crane|buildah|oras|user(?:add|mod)|adduser|sshfs|cryptsetup|ansible\w{0,12}|snmp\w{1,10}|vncpasswd|mosquitto_\w{3}|osql|ssh-keygen|evil-winrm)\b[^\n]{0,300}/g;
const LETTER = /[\s"'](?:-(?:p|P|a|A|N|X|k|w|W|K|U|u|b)|--?(?:auth|pw|passin|passout))(?:["'],\s{0,4}(?=["'])|[ =]|(?=[^\s-]))\s{0,2}(["']?)([^\s"'|]{3,200})\1/g;

const SHAPES: readonly RegExp[] = [
  /["'][\w.@+-]{2,40}["']\s{0,3},\s{0,20}([bB]?["'])([^\s"']{6,80})(?=["']\s{0,3}(?:\.\w{2,20}\(\)\s{0,3})?[)\]},])/g,
  /(?:[=!]==?|\.equals\(|\beq\b)\s{0,3}(["'])([^\s"']{6,80})(?=["'])/g,
  /(["'`\s])(?!(?:https?|wss?|file|data|node|npm|git|sha\d+):)[A-Za-z][\w.@+-]{1,30}:(?=([^\s"'`:/,;<>()[\]{}]{6,80})(?:["'`\s]|:\d|$))\2/g,
];
/** Commands and settings that take it by its place in the line and not behind a name. The value is the last thing in each. */
const PLACES: readonly RegExp[] = [
  /\brabbitmqctl\s{1,4}(?:add_user|change_password|authenticate_user)\s{1,4}\S{1,60}\s{1,4}["']?([^\s"']{3,200})/g,
  /\bnet\s{1,4}user\s{1,4}\S{1,60}\s{1,4}["']?([^\s"'/*][^\s"']{2,200})/gi,
  /\bnet\s{1,4}use\s{1,4}[^\n]{0,120}?\s\\\\\S{1,200}\s{1,4}["']?([^\s"'/*][^\s"']{2,200})/gi,
  /\b(?:auth|login|basic_?auth|userpwd|credentials?|creds?|btoa|b64encode|encode64|Buffer\.from)["']?\s{0,3}(?:=>|[=:(]|\s)\s{0,3}["'`]?[\w.@+-]{1,60}:([^\s"'`,;)]{3,200})/gi,
  /\b(?:creds?|credentials?|login|account|user(?:name)?(?:\/pass\w{0,8})?)\s{0,2}(?:->|=>|[:=-])\s{0,3}["'`]?[\w.@+-]{1,60}["'`]?\s{0,2}[/|]\s{0,2}["'`]?([^\s"'`,;)<>]{3,200})/gi,
  /(?:^|[\s/])login[ \t]{1,4}[\w.@+-]{1,60}[ \t]{1,4}["']?([^\s"'|;&()=:-][^\s"'|;&()=:]{2,200})["']?[ \t]{0,4}(?=$|[\n;&|])/gm,
  /\b(?:snmp-server\s{1,4}community|r[ow]community6?|(?:secret|password)\s{1,4}\d)\s{1,4}([^\s"']{3,200})/gi,
  /\bopenssl\s{1,4}passwd(?:\s{1,4}-\w{1,8}){0,4}\s{1,4}["']?([^\s"'$)-][^\s"')]{2,200})/g,
  /\bbasic_?auth\w{0,8}\s{0,4}\{\s{0,20}[\w.@-]{1,60}\s{1,4}([^\s"'{}]{3,200})/gi,
  /\bsp_add\w{0,10}login\s{1,4}N?'[^'\n]{1,60}'\s{0,4},\s{0,4}N?'([^'\n]{3,200})/gi,
  /\{(?:PLAIN|CLEARTEXT|CRYPT|SSHA)\}([^\s"']{3,200})/g,
  /\s--from-literal[= ]["']?[\w.-]{1,80}=([^\s"']{3,300})/g,
  /\b[a-z][a-z0-9+.-]{1,20}:\/\/([^\s:@/"'`<>]{0,80}:[^\s"'`<>]{3,300}@[\w.*$%{}[\]-]{1,120})/gi,
  /["']?\b(?:value|val|content)["']?\s{0,4}[:=]\s{0,4}["']?([^\s"',{}]{3,200})["']?[ \t]{0,4},?\s{0,60}["']?(?:name|key)["']?\s{0,4}[:=]\s{0,4}["']?(?=[\w.-]{0,40}(?:pass|pwd|secret|token|credential))/gi,
  /\bhtpasswd\b(?:\s{1,4}\S{1,120}){1,6}?\s{1,4}["']?([^\s"'|;&-][^\s"'|;&]{2,200})["']?(?=\s{0,4}(?:$|[\n;&|]))/gm,
  /\bwpa_passphrase\s{1,4}(?:"[^"\n]{1,60}"|\S{1,60})\s{1,4}["']?([^\s"'|;&]{3,200})/g,
  /\b(?:sqlplus|expdp|impdp|jdbc:oracle:\w{1,8}:)\s{0,4}(?:-\w{1,3}\s{1,4}){0,3}["']?\w{1,40}\/["']?([^\s"'/]{3,200})(?=["']?@)/g,
  /\bAuthorization["']?\s{0,3}[:=]\s{0,3}["']?\w{2,20}\s{1,3}[\w.@+-]{1,60}\s{1,3}([^\s"',;]{3,300})/gi,
  /\baws\s{1,4}configure\s{1,4}set\s{1,4}\S{0,80}(?:secret|token)\w{0,30}\s{1,4}["']?([^\s"']{3,300})/g,
  /\b(?:vault\s{1,4}(?:kv\s{1,4})?(?:put|write)|(?:fly|flyctl|heroku|wrangler|gh|doppler|supabase|railway)\s{1,4}(?:secrets?|config|variables)(?::|\s{1,4})set)\s[^\n]{0,200}?\b[\w.-]{1,80}=["']?([^\s"']{3,300})/g,
  /\s-U\s{0,2}["']?[^\s%"']{1,60}%([^\s"']{3,200})/g,
  /^\s{0,8}user\s{1,4}\S{1,60}\s[^\n]{0,80}?\s?>([^\s"']{3,200})/gm,
  /\bidentified\s{1,9}by\s{1,9}(?:values\s{1,4})?["']?([^\s"',;)]{3,200})/gi,
  /[$<]\((?:echo|printf)\s{1,4}(?:-\w{1,3}\s{1,4})?["']?([^\s"'$|)]{3,200})/g,
  /\b(?:echo|printf)\s{1,4}(?:-\w{1,3}\s{1,4})?["']?(?:[\w.-]{1,40}:)?([^\s"'$|]{3,200})["']?\s{0,4}\|\s{0,4}(?:sudo|docker|podman|passwd|chpasswd|smbpasswd|openssl|gpg|helm|cryptsetup|su|kinit|sshpass|mysql|psql|security|vault|pass)\b/g,
];

type Opening = readonly [re: RegExp, how: "paired" | "made" | "phrase"];
/** What opens something by where it stands. `made`: only when somebody made it up, `phrase`: several words in quotes. The value is the last thing in each. */
const OPENING: readonly Opening[] = [
  // Asked of who comes in: `"x" === req.headers["x-admin"]`, `["x"].includes(req.query.k)`, `strcmp(given, "x")`.
  [/["']([^\s"']{6,80})(?=["']\s{0,3}(?:[!=]==?|\]\.includes\()\s{0,3}[\w$.?!]{0,40}(?:headers?|query|body|params|cookies?|input|code|pin)\b)/g, "made"],
  [/\b(?:headers?|query|body|params|cookies?|input|code|pin)\b(?:\??\.\w{1,40}|\[["'][\w-]{1,40}["']\]){0,2}\s{0,3}[!=]==?\s{0,3}["']([^\s"']{6,80})(?=["'])/g, "made"],
  [/\b(?:strn?cmp|strcasecmp|ConstantTimeCompare|timingSafeEqual|compare_digest|hash_equals|secure_compare)\([^\n;]{0,160}?["']([^\s"']{6,80})(?=["'])/g, "made"],
  [/\b(?:md5|sha1|sha256|sha512|crc32|hash|password_hash|bcrypt|hash_password|make_password)\(\s{0,3}["']([^\s"']{6,80})(?=["'])/g, "made"],
  [/["'`](?:Token|Bearer|ApiKey|Api-Key|Key)\s{1,2}([^\s"'`{}$<>]{4,400})(?=["'`])/gi, "paired"],
  [/["'`; ](?:sid|ssid|sess|session|sessionid|token|auth|jwt|connect\.sid|PHPSESSID|JSESSIONID)=([^\s"'`;{}<>]{6,400})(?=["'`;])/g, "made"],
  [/["'\s]X-[\w-]{0,30}(?:Auth|Key|Token|Secret|Pass)[\w-]{0,20}["']?\s{0,2}[:=,]\s{0,2}["']?([^\s"'`{}$<>]{4,400})/gi, "paired"],
  [/\bmaster\s{0,3}[:=]\s{0,3}["']([^\s"']{6,80})(?=["'])/gi, "made"],
  // Said in a sentence: `login with anna / x`, `the password x`, `x as the password`, `the pass, it was x`, `the token to use is x`.
  [/\b(?:log(?:s|ged)?[ -]?(?:in|on)|sign(?:s|ed)?[ -]?in|staging|vpn|ssh|wi-?fi|ftp|nas|router|account)\b[^\n"'`]{0,40}?(?:[:=]|\b(?:with|as|is))\s{1,3}[\w.+-]{1,40}(?:@[\w.-]{1,60})?(?:\s{0,2}\/\s{0,2}|\s)([^\s"'`,;()]{6,200})/gi, "made"],
  [/\b(?:password|passwort|passphrase|passcode|pass|token|pin|secret)\s{1,2}["'`*]{0,2}([^\s"'`*,;:()=]{6,200})/gi, "made"],
  [/(?<![^\s"'`*])([^\s"'`*,;:()=]{6,80})["'`*]{0,2}\s{1,2}(?:as|is|for|was)\s{1,2}(?:the|a|our|my|your|his|her)\s{1,2}(?:\w{1,20}\s{1,2})?(?:password|passphrase|passcode|token|pin|secret)\b/gi, "made"],
  [/\b(?:unlocks?|opens?|old one|new one|log(?:in|ged)? (?:in|failed)|login failed|authenticated)\b[^\n"'`]{0,30}\b(?:was|with|is)\s{1,2}([^\s"'`,;()]{6,80})/gi, "made"],
  [/\b(?:password|passphrase|pass|token|pin|secret|key)\b[^\n<>"'`]{0,20}(?:\bis|:)\s{0,2}<(?:code|b|strong|kbd|pre)>([^<>\s]{4,80})(?=<\/)/gi, "paired"],
  [/\bauth_?basic_?user\s{1,4}["']?[\w.@-]{1,60}:([^\s"';]{3,200})/gi, "paired"],
  // Several words, where nothing but a password is asked for.
  [/\b(?:log_?[iI]n|sign_?[iI]n(?:With\w{1,24})?|authenticate|createConnection|connect)\((?:\s{0,4}["'][^"'\n]{0,80}["']\s{0,3},){1,3}\s{0,4}["']([^"'\n]{5,80})(?=["'])/g, "phrase"],
  [/\(\s{0,3}["'`][^\n]{0,60}(?:pass|pwd|#pw)[^\n,]{0,30}["'`]\s{0,3}(?:,|\)\s{0,3}\.\w{2,20}\()\s{0,3}["']([^"'\n]{5,80})(?=["'])/gi, "phrase"],
  [/\b(?:bcrypt|bcryptjs|argon2|scrypt|pbkdf2)\w{0,10}\.\w{1,20}\(\s{0,3}["']([^"'\n]{5,80})(?=["'])/g, "phrase"],
  [/\bset(?:Password|Passphrase|Secret|Pwd|Pin)\]\s{0,3}=\s{0,3}\w{0,20}\.?useState(?:<[^>\n]{0,40}>)?\(\s{0,3}["']([^"'\n]{5,80})(?=["'])/g, "phrase"],
  [/["']--?(?:password|passphrase|pass|pwd)(?:=|["']\s{0,3},\s{0,3}["'])([^"'\n]{5,80})(?=["'])/g, "phrase"],
  [/\b(?:encryption|signing|secret|private|master|hmac|jwt|session|cookie|api)_?-?(?:access_?)?key["']?\]?\s{0,3}[:=]\s{0,3}["']([^"'\n]{5,80})(?=["'])/gi, "phrase"],
  [/(?:pass(?!es)(?:wor[dt]|phrase|code)?|pwd|contraseña|senha)\w{0,20}["']?\]?[^"'\n=;]{0,40}(?:=|\.equals\(|\beq\b|,)\s{0,3}[NLbru@$]?["']([^"'\n]{5,80})(?=["'])/gi, "phrase"],
  [/["']([^"'\n]{5,80})(?=["']\s{0,3}(?:\.equals\(|[=!]==?)\s{0,3}[\w$.]{0,40}(?:password|passwd|pwd|passphrase)\b)/gi, "phrase"],
  [/(?:password|passwd|pwd|pw|passphrase)=([^;"'&\n=]{5,80})(?=[;"'&]|\s\w{2,20}=|$)/gim, "phrase"],
  [/\s(?:-[pPakNW]|--?pass(?:word|wd|phrase|in|out)?|--body)[ =]?["']([^"'\n]{5,80})(?=["'])/g, "phrase"],
  [/\b(?:echo|printf)\s{1,4}(?:-\w{1,3}\s{1,4})?["'](?:[\w.-]{1,40}:)?([^"'\n:]{5,80})(?=["']\s{0,4}\|\s{0,4}[^\n]{0,60}(?:pass|sudo|login|openssl|gpg))/g, "phrase"],
  [/\bsudo\s{1,4}-S\s{0,4}<<<\s{0,4}["']([^"'\n]{5,80})(?=["'])/g, "phrase"],
  [/<(?:password|passwd|pwd|passphrase)>\s{0,20}([^<>\n]{5,80})(?=<\/)/gi, "phrase"],
  [/\b[a-z][a-z0-9+.-]{1,20}:\/\/[\w.%-]{0,60}:([^\s:@/"'<>][^:@/"'<>\n]{4,80})(?=@[\w.-]{1,120})/gi, "phrase"],
  [/["']?(?:name|key)["']?\s{0,4}:\s{0,4}["'][\w.-]{0,40}(?:password|passwd|pwd|passphrase|_pass)["']\s{0,4},\s{0,4}["']?value["']?\s{0,4}:\s{0,4}["']([^"'\n]{5,80})(?=["'])/gi, "phrase"],
];
/** On a label in notes, a document or a comment the rest of the line is the password: `Passwort: four yellow boats`. */
const LABELLED = new RegExp(String.raw`(?:^|[\s*_"'\x60>#|(-])(?:password|passwort|kennwort|passphrase|mot de passe|contraseña|senha|пароль|密码|密碼|パスワード|wachtwoord|hasło|${LABELS})["'*_]{0,3}\s{0,3}(?:[:：=]|\b(?:is|ist|est|es)\b)[*_\x60]{0,3}\s{1,4}["'\x60*_]{0,3}([^\n"'\x60*_|<>]{5,80})(?=["'\x60*_|<>\n]|$)`, "giu");

const GOES_ON = /^(?:[a-z]+(?:ed|en)|the|an?|in|on|at|for|to|from|by|with|not|never|always|also|only|then|still|what|kept|sent|read|held|built|put|set|one|no|as|of|part|your|our|his|her|their|used|just|now|already|checked)\b/;

/** `tokens = { staging: "x" }`, `"users": [["anna", "x"]]`: what is kept for each of several people. In it, what somebody made up. */
const FOR_EACH = /(?<![A-Za-z])(?:tokens|admins|logins|users|accounts|members|people|staff|login)["']?\s{0,3}(?::\s{0,3}[\w<>, ]{1,40}=|:|=>?)\s{0,3}[[{]([^;]{0,1500})/g;

/** `passwords:` and nothing after it: each value of the block under it. */
function under(s: Search, text: string, lines: readonly Line[]): void {
  let depth = -1;
  for (const l of lines) {
    if (l.to - l.from > 2_000) { depth = -1; continue; }
    const line = text.slice(l.from, l.to);
    const own = /^\s*/.exec(line)![0].length;
    if (own === line.length) continue;
    if (depth >= 0 && (own > depth || (own === depth && line[own] === "-"))) {
      const m = /^\s*(?:-\s{1,4})?(?:["']?[\w.@-]{1,80}["']?\s{0,4}[:=]\s{1,4})?["']?([^"'#]*?)["']?\s*(?:#.*)?$/.exec(line);
      if (m && m[1]!.length > 2 && !/:$/.test(m[1]!)) { const at = l.from + line.indexOf(m[1]!, own); s.value(at, at + m[1]!.length, "paired", "'"); }
      continue;
    }
    const m = /^\s*(?:-\s{1,4})?["']?([\w.-]{2,80})["']?\s{0,4}[:=]\s{0,4}(?:[|>][-+]?|&\w{1,30})?\s*$/.exec(line);
    const name = m && nameOf(m[1]!.replace(/s$/i, "").replace(/\./g, "_"));
    depth = name && !name.about ? own : -1;
  }
}

/** A list of so many people is a list of prints and not of passwords somebody forgot: it is covered, and no finding is made of each. */
const ROWS_TOLD = 30;
/** `name,password` over the rows of a file, `| User | Password |` over those of a table: the column under the name. */
function columns(s: Search, path: string, text: string, lines: readonly Line[]): void {
  const file = /^[ct]sv$/.exec(extOf(path));
  if (!file && !text.includes("|")) return;
  let cols: number[] = [], sep = "";
  lines.forEach((l, i) => {
    if (l.to - l.from > 4_000) return;
    const line = text.slice(l.from, l.to);
    if (file ? i === 0 : !sep && /^\s*\|.*\|\s*$/.test(line)) {
      sep = file ? (["\t", ";", ","].find((c) => line.includes(c)) ?? ",") : "|";
      cols = line.split(sep).flatMap((h, n) => (speaksOfOne(h) && h.length < 60 ? [n] : []));
      return;
    }
    if (!file && !/^\s*\|/.test(line)) { sep = ""; cols = []; return; }
    if (!cols.length) return;
    let from = l.from;
    line.split(sep).forEach((cell, n) => {
      const m = cols.includes(n) ? /^[\s"'`*]*([^"'`*\n]*?)[\s"'`*]*$/.exec(cell.slice(0, 400)) : null;
      if (m?.[1]) { const at = from + cell.indexOf(m[1]); s.value(at, at + m[1].length, "given", "'", lines.length <= ROWS_TOLD); }
      from += cell.length + sep.length;
    });
  });
}

const found: Array<{ path: string; text: string; is: Cover[] }> = [];
const FOUND_KEPT = 4;

/** The wide search. In order, and none overlapping. The last few answers are remembered: the rules ask for a text, and the mask for the same one. */
export function coverings(path: string, text: string): readonly Cover[] {
  if (text.length < 6) return [];
  const had = found.find((f) => f.path === path && f.text === text);
  if (had) return had.is;
  const is = searchIn(path, text);
  found.unshift({ path, text, is });
  found.length = Math.min(found.length, FOUND_KEPT);
  return is;
}

function searchIn(path: string, text: string): Cover[] {
  const bare = isBare(path);
  const lines = linesOf(text);
  const near = stretches(text, lines);
  // What is said in words and not in code: all of a file of settings or of prose, the comments of a program, and the text of a page inside one.
  const held: ReadonlyArray<readonly [number, number]> = bare ? [[0, text.length]] : commentsOf(path, text);
  const shown: Array<[number, number]> = bare ? [] : [...text.matchAll(/(?<![=\s-])>([^<>{}\n;]{6,200})<[/a-z]/g)].map((m) => [m.index + 1, m.index + 1 + m[1]!.length]);
  const inHeld = inside(held), inShown = inside(shown);
  const isSaid = (at: number): boolean => inHeld(at) || inShown(at);
  const lits = literalsOf(path, text);
  const inLit = inside((lits ?? []).map((l) => [l.from, l.to] as const));
  const s = new Search(path, text, bare, (at) => !isSaid(at) && !inLit(at));
  given(s, path, text, bare, isSaid);

  // `variable "db_password" { default = "x" }`: the name of the block, some lines above.
  for (const m of text.matchAll(/\b(?:variable|parameter|param)\s{1,9}["']?([\w.-]{1,80})["']?\s{0,9}\{[^{}]{0,400}?\bdefault\s{0,9}[=:]\s{0,9}(["'])([^"'\n]{3,300})(?=\2)/gi)) {
    const name = nameOf(m[1]!), at = m.index + m[0].length;
    if (name && !name.about && name.family !== "key") s.value(at - m[3]!.length, at, "given", m[2]!, true);
  }

  // Every string, whichever quotes. Where nobody can say what is a string, between two of one kind; so too for the quotes inside a string or a comment.
  const isNearLit = inside(near);
  const near2 = (from: number, to: number, q: string): void => {
    if (isNearLit(from) && isChoice(text, from, to, !bare || PROSE.test(languageOf(path)) ? isSaid(from) : false, lits !== null)) return;
    // Near the word, one that a machine made or that somebody mixed is told as well: `signWith(HS256, "x")`, `--requirepass "x"`.
    const by = isNearLit(from);
    s.value(from, to, by ? "beside" : "alone", q, by && isMixedUp(text.slice(from, to)));
  };
  for (const l of lits ?? []) {
    if (l.quote === "/") {
      // `/^x$/.test(password)`: a pattern with no sign of one in it is the word itself.
      const m = /^\^([\w!@#%&=~-]{6,80})\$$/.exec(text.slice(l.from, Math.min(l.to, l.from + 90)));
      if (m && isMade(m[1]!)) near2(l.from + 1, l.from + 1 + m[1]!.length, "'");
    } else if (l.quote !== "#" && l.to - l.from >= 3 && l.to - l.from <= VALUE_MAX) near2(l.from, l.to, l.quote);
  }
  for (const q of ['"', "'", "`"]) {
    const spans = lits ? lits.filter((l) => l.quote !== q && l.quote !== "/" && l.to - l.from > 4) : [{ from: 0, to: text.length }];
    // Both only go forward, so that a file with a thousand strings and one endless line is still read once.
    let nl = -1, i = text.indexOf(q);
    for (const span of spans) {
      let open = -1;
      if (i >= 0 && i < span.from) i = text.indexOf(q, span.from);
      for (; i >= 0 && i < span.to; i = text.indexOf(q, i + 1)) {
        if (open >= 0) {
          if (nl < open) { nl = text.indexOf("\n", open); if (nl < 0) nl = text.length; }
          if (text[i - 1] === "\\" && text[open - 1] !== "\\") continue;
          const from = open + 1, to = text[i - 1] === "\\" ? i - 1 : i;
          if (to - from >= 3 && to - from <= VALUE_MAX && (nl > i || q === "`")) near2(from, to, q);
        }
        open = i;
      }
      if (i < 0) break;
    }
  }
  // After who signs in.
  s.till = 0;
  for (const m of text.matchAll(PAIR)) {
    if (m.index < s.till) continue;
    const at = m.index + m[0].length;
    const q = QUOTE.test(text[at] ?? "") ? text[at]! : "";
    const from = q ? at + 1 : at;
    if (!q && !bare && !/["'`]/.test(text[m.index - 1] ?? "") && !isSaid(m.index)) continue;
    const end = valueEnd(text, from, q);
    if (end < 0) continue;
    const v = text.slice(from, end);
    // `user: "x"` is who, not with what, unless a list of people says so.
    if (/^user\w*$/i.test(/^[\w]+/.exec(m[0])?.[0] ?? "") && /[:=]/.test(m[1]!)) continue;
    // `test/fixtures`: two words of a path.
    if (/\s/.test(v) || (!q && m[1] === "/" && /^[a-z]+\W?$/i.test(v))) continue;
    if (q && lits && (/^\/(?:[a-z][\w.-]*|\$\{[^}]*\})\//.test(v) || (/^[A-Za-z_-]+$/.test(v) && isAsked(text, from, end)))) continue;
    if (q) s.value(from, end, "paired", q, true);
    else if (!/^["'`]?\]?\s{0,3}(?:,|=>|=)/.test(m[1]!)) s.word(v, from, "paired");
  }
  // Two strings side by side, a name and what goes with it, or `name:x` in one: whoever the first one is, when nobody would write the second as a word. And what a thing is compared with.
  for (const re of SHAPES) for (const m of text.matchAll(re)) { const v = m[2]!; if (isMade(v) && isOdd(v)) { const at = m.index + m[0].length - v.length; s.value(at, at + v.length, "beside", m[1]!); } }
  // Bare words near one.
  const isNear = inside(near);
  const words = (from: number, to: number): void => {
    for (const m of text.slice(from, to).matchAll(/[^\s"'`,;()<>[\]{}|]{6,300}/g)) if (isNear(from + m.index)) s.word(m[0], from + m.index, "beside");
  };
  for (const [a, b] of bare ? near : [...held, ...shown]) words(a, b);
  if (!bare || /^(?:Markdown|Text|reStructuredText)$/.test(languageOf(path))) {
    // A line that is one word and no code: inside a text over many lines.
    for (const [a, b] of near) for (const m of text.slice(a, b).matchAll(/(?<=\n)[ \t]{0,40}([^\s"'`(){}[\],;<>]{6,200})[ \t]{0,4}(?=\n|$)/g)) s.word(m[1]!, a + m.index + m[0].indexOf(m[1]!), "paired");
  }
  // A sentence of a model's has no file: what nobody would write as a word goes, whatever stands beside it.
  if (!path) for (const m of text.matchAll(/[^\s"'`,;()<>[\]{}|]{8,300}/g)) s.word(m[0], m.index, "alone");
  if (bare) under(s, text, lines);
  for (const c of text.matchAll(LETTERED)) for (const m of c[0].matchAll(LETTER)) {
    const v = m[2]!, at = c.index + m.index + m[0].lastIndexOf(v);
    const colon = /^[\w.@-]{1,60}[:%]/.exec(v)?.[0].length ?? 0;
    s.value(at + (colon < v.length ? colon : 0), at + v.length, "paired", "'", true);
  }
  for (const m of text.matchAll(SENTENCE)) if (isSaid(m.index)) s.word(m[1]!, m.index + m[0].length - m[1]!.length, "paired");
  for (const re of PLACES) for (const m of text.matchAll(re)) { const v = m[1]!; const at = m.index + m[0].lastIndexOf(v); s.value(at, at + v.length, "paired", "'", true); }
  if (/(?:^|\/)\.?htpasswd(?:\.\w{1,10})?$/.test(path)) for (const m of text.matchAll(/^[^\s:]{1,80}:([^\s:]{3,300})$/gm)) s.value(m.index + m[0].length - m[1]!.length, m.index + m[0].length, "paired", "'");
  if (/pgpass/.test(path)) for (const m of text.matchAll(/^[^\s:]{1,120}:[\d*]{1,5}:[^\s:]{1,80}:[^\s:]{1,80}:(\S{3,300})$/gm)) s.value(m.index + m[0].length - m[1]!.length, m.index + m[0].length, "paired", "'");
  columns(s, path, text, lines);
  for (const k of knownKeys(text)) s.out.push({ ...k, made: true });
  for (const [re, near3] of OPENING) for (const m of text.matchAll(re)) {
    const v = m[1]!, at = m.index + m[0].lastIndexOf(v);
    if (near3 === "phrase" ? isPhrase(v) : near3 === "paired" || isMade(v)) s.value(at, at + v.length, near3 === "phrase" ? "given" : "paired", "'");
  }
  for (const m of text.matchAll(FOR_EACH)) for (const v of m[1]!.matchAll(/["'][\w.@ -]{1,40}["']?\s{0,3}[:,]\s{0,3}["']([^\s"']{6,80})(?=["'])|\b[\w-]{1,40}\s{0,3}:\s{0,3}["']([^\s"']{6,80})(?=["'])/g)) {
    const w = v[1] ?? v[2]!;
    if (isMade(w) && (isOdd(w) || /[A-Z].*\d{2}|\d.*[A-Z]|[a-z]{4}\d{2}/.test(w))) { const at = m.index + m[0].length - m[1]!.length + v.index + v[0].length - w.length; s.value(at, at + w.length, "paired", "'"); }
  }
  for (const m of text.matchAll(LABELLED)) {
    const v = m[1]!.replace(/\s(?:-->|\*\/).*$|\\n.*$/, "").trimEnd();
    // "The password is compared with bcrypt": what is done with it, and not what it is.
    if (!/[:：=]/.test(m[0].slice(0, -m[1]!.length)) && GOES_ON.test(v)) continue;
    if (isSaid(m.index) && isPhrase(v)) { const at = m.index + m[0].length - m[1]!.length; s.value(at, at + v.length, "given", "'"); }
  }
  for (const m of text.matchAll(DECODED)) if (isLogin(m[1]!)) { const at = m.index + m[0].length - m[1]!.length; s.out.push({ from: at, to: at + m[1]!.length, sure: false, made: true }); }
  // What a machine made says so itself, wherever people write: in a comment, a log, notes.
  for (const [a, b] of [...held, ...shown]) for (const m of text.slice(a, b).matchAll(/(?<![\w/+=.-])[\w!@$%^&*+=/~.][\w!@$%^&*+=/~.-]{11,199}(?![\w/+=-])/g)) if (isLoose(m[0])) s.word(m[0], a + m.index, "alone");
  if (/^ya?ml$/.test(extOf(path)) && /^kind:\s{0,9}Secret\b/m.test(text)) secretFile(s, text, lines);

  if (lits) s.out.splice(0, s.out.length, ...writtenOut(s.out, text, lits, shown));
  s.out.sort((a, b) => a.from - b.from || b.to - a.to);
  const out: Cover[] = [];
  for (const c of s.out) {
    const last = out[out.length - 1];
    if (last && c.from < last.to) { last.to = Math.max(last.to, c.to); last.sure ||= c.sure; last.made ||= c.made; } else out.push({ ...c });
  }
  return out;
}

/** Of what is to go only what is written out: the part of it in a string, a comment or the text of a page, or a number. A condition, a call and a guard's name stay. */
function writtenOut(covers: readonly Cover[], text: string, lits: readonly Literal[], shown: ReadonlyArray<readonly [number, number]>): Cover[] {
  const held = [...lits.map((l) => [l.from, l.to] as const), ...shown].sort((a, b) => a[0] - b[0]);
  const out: Cover[] = [];
  for (const c of covers) {
    let lo = 0, hi = held.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (held[mid]![1] <= c.from) lo = mid + 1; else hi = mid; }
    const h = held[lo];
    if (h && h[0] < c.to) out.push({ ...c, from: Math.max(c.from, h[0]), to: Math.min(c.to, h[1]) });
    else if (/^\d[\d\s,]*$/.test(text.slice(c.from, c.to))) out.push({ ...c });
  }
  return out;
}

/** `kind: Secret`: all that stands under `data` and `stringData`, whatever it is called. */
function secretFile(s: Search, text: string, lines: readonly Line[]): void {
  let depth = -1;
  for (const l of lines) {
    const line = text.slice(l.from, Math.min(l.to, l.from + 2_000));
    const own = /^ */.exec(line)![0].length;
    if (!line.trim()) continue;
    if (/^\s*(?:data|stringData):\s*$/.test(line)) { depth = own; continue; }
    if (own <= depth) depth = -1;
    if (depth < 0) continue;
    const m = /^\s*(?:["']?[\w.-]{1,120}["']?:\s{1,9}(?:[|>][-+]?\s*$)?)?["']?([^"'\s#][^"'\n]*)/.exec(line);
    if (m && !HOLE.test(m[1]!)) s.out.push({ from: l.from + m[0].length - m[1]!.length, to: l.from + m[0].trimEnd().length, sure: isMachineMade(m[1]!.trim(), 8) || entropy(m[1]!) > 3, made: true });
  }
}
