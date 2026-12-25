/**
 * EVERY PLACE A SECRET STANDS IN A FILE, for /safety (docs/code-safety.md). Where, and what kind: never the value, not in an answer, an error or a log.
 *
 * scanForSecrets (policy.ts) decides what a commit may hold and has to be quiet, so it does not see `postgres://shop:hunter2@db`, `ADMIN_PASSWORD =
 * "Summer2026!"` or `jwt.sign(x, "word")`. Here being thorough matters more: secretPlaces gives all that scan finds, and the rules below add an address with
 * a password in it, a literal given to a name that says password, secret, token or key, the key argument of the calls that sign, check and lock, a
 * password in SQL, in a connection string or on a command line, and a Basic or Bearer header written out. judge.ts says which literals are only
 * stand-ins. Everything in the feature uses this one list: the findings, what a model is shown (mask.ts), the history and the fix.
 *
 * A key is searched for twice: in the text as it is, and in the text with its strings joined (`"sk_live_" + "4eC..."`), the characters nobody sees taken out and odd
 * spaces inside words closed. What is found there is given by where it stands in the file, pieces and all.
 *
 * Pure, and every pattern is bounded: a line made to stall one does not.
 */
import { scanForSecrets, secretPlaces } from "../../policy.js";
import { I18N_DIR, baseName, extOf, isCodeLanguage, languageOf } from "../../project/lang.js";
import { placer, type PlaceOptions, type SecretPlace } from "../../secrets/gitleaks.js";
import { bareBodies, type Block } from "../../secrets/keyBlocks.js";
import { coverings } from "./cover.js";
import { joinedUp } from "./hidden.js";
import { commentsOf } from "./lines.js";
import { literalsOf, type Literal } from "./literal.js";
import { entropy, isDefaultWord, isMachineMade, isSecretValue, isStandIn, nameOf, type Family, type SecretName, type Standing } from "./judge.js";

/** A place by its offsets. `rank`: which rule's word is kept where two find the same thing (3 a provider's own, 2 one of ours, 1 a guess by name). */
interface Span { from: number; to: number; rule: string; kind: string; rank: number }

const KIND: Record<Family, string> = { password: "a password", secret: "a secret value", token: "a token", key: "a key" };
/** The rules of secretPlaces that go by a name and not by the look of the value. */
const BY_NAME = new Set(["named-value", "generic-api-key", "env-file", "curl-auth-header", "curl-auth-user", "kubernetes-secret-yaml"]);

// ------------------------------------------------------------- a literal

/** What may stand between a name and the quotes: `b"`, `[]byte("`, `Buffer.from("`, `String("`. */
const WRAP = String.raw`(?:(?:\[\]byte|\[\]uint8|Buffer\.from|String(?:\.valueOf)?|Some|SecretStr|Secret|Array|Encoding\.\w{1,12}\.GetBytes|new\s{1,4}(?:TextEncoder\(\)\.encode|String)|(?:\w{1,20}\.)?encode|to_bytes|bytes|str|\w{0,20})\(\s{0,10}|\/\*[^*\n]{0,80}\*\/\s{0,10}|\(\s{0,2}\w{1,20}\s{0,2}\)\s{0,4}|<\w{1,20}>\s{0,4}){0,2}(?:[bBrRuUfF]{1,2}|\$|@|#)?`;
const OPEN = new RegExp(`\\s{0,40}${WRAP}("""|'''|["'\`])`, "y");

/** The literal that opens at `at` (blanks and a wrapper before it allowed). `f`: it is a template whose holes make it no literal. */
function literalAt(text: string, at: number, max = 600): { from: number; to: number; end: number; f: boolean } | null {
  OPEN.lastIndex = at;
  const m = OPEN.exec(text);
  if (!m) return null;
  const q = m[1]!;
  const from = OPEN.lastIndex;
  const stop = Math.min(text.length, from + max);
  for (let i = from; i < stop; i++) {
    const c = text[i];
    if (c === "\\") { i++; continue; }
    if (c === "\n" && q.length === 1 && q !== "`") return null;
    if (text.startsWith(q, i)) return { from, to: i, end: i + q.length, f: /[fF]{1}[rR]?$|\$$/.test(m[0].slice(0, -q.length).trimEnd()) || q === "`" };
  }
  return null;
}
/** A string with its numbered characters written out: `"\\u0053ummer"`. */
const said = (v: string): string => (v.includes("\\") ? v.replace(/\\u\{?([0-9a-fA-F]{2,6})\}?|\\x([0-9a-fA-F]{2})/g, (m, u?: string, h?: string) => { const n = parseInt(u ?? h!, 16); return n >= 32 && n < 127 ? String.fromCharCode(n) : m; }) : v);
const hasHoles = (v: string, f: boolean): boolean => v.includes("${") || (f && /\{[\w.$[\]()"' ]{1,80}\}/.test(v));

// --------------------------------------------------------- given to a name

/** The words a secret's name ends in. The name is read backwards and forwards from there, so a file with none of them costs one pass. */
const WORD = /pass(?:word|wd|phrase|code)?|pwd|secret|token|credential|key/gi;
const NAME_CHAR = /[\w$-]/;
const NAME_MAX = 80;
/** A name that is itself the value of a field called name or key: what it is given stands in the field beside it. */
const NAMED_BY = /(?:^|[\s,{"'<;-])(?:name|key|variable|env)["']?\s{0,4}[:=]\s{0,4}["']?$/i;
const BESIDE = /["']?[ \t]{0,4},?\s{0,60}["']?(?:value|val|content|default(?:value)?)["']?\s{0,4}[:=][ \t]{0,4}/iy;
const BEFORE = /["']?(?:value|val|content|default(?:value)?)["']?\s{0,4}[:=]\s{0,4}(["']?)([^"'\n,{}]{3,200})\1[ \t]{0,4},?\s{0,60}(?:-\s{1,4})?["']?(?:name|key|variable)["']?\s{0,4}[:=]\s{0,4}["']?$/i;
/** Gradle and Ruby hand a value over with nothing between: `storePassword "x"`. */
const SPACED = /[ \t]{1,8}(?=["'])/y;
/** A block of YAML: the value stands on the line below. */
const BLOCK = /[ \t]{0,4}[|>][-+]?\d?[ \t]{0,4}\n[ \t]{1,60}/y;
/** Prose and comments: `The admin password is x`, `# password: x`. */
const IN_WORDS = /\s{0,2}(?::|=|\bis\b)[ \t]{1,4}[`"']?([^\s"'`<>()[\]{}|,;]{8,100})/y;
/** What closes the name: `["password"]`, `'password'`, `password?`, `password!`, and a typed language's type. */
const CLOSE = /["'`]?(?:\s{0,2}[\])]{1,2})?[?!]?/y;
const TYPED = /\s{0,4}:\s{0,4}[A-Za-z_&*][\w.<>[\]|&? ]{0,40}?\s{0,4}(?==(?![=>]))/y;
/** `string DB_PASSWORD`, `var password string =`: Go puts the type after the name. */
const GO_TYPED = /[ \t]{1,4}(?:string|\[\]byte|\*?\w{1,20})\s{0,4}(?==)/y;
const SIGN = /\s{0,20}(?:(===?|!==?|\|\||\?\?|\?:|\bor\b(?=\s{1,4}[bru]?["'])|:=|<-|=(?![=>~]))|(=>|:(?!:)))/y;
const COMMA = /["'`]\s{0,10},\s{0,20}(?:(?:default|fallback|defaultValue)\s{0,4}[=:]\s{0,4}|\|\|\s{0,4}|\?\?\s{0,4}|\?:\s{0,4}|or\s{1,4})?/y;
/** Reading or setting one named setting, as against a list of names. */
const READS = /(?:env|get|fetch|define|config|setting|option|default|param|getOrDefault|getProperty)\w{0,12}\s{0,3}\(\s{0,10}["'`]$/i;
const FALLBACK = /["'`]?\s{0,4}[\])]{1,2}(?:\s{0,4}(?:as|!)\s{0,4}\w{0,20})?\s{0,10}(?:\|\||\?\?|\?:|\bor\b)/y;
const TAGGED = /["']?\s{0,4}(?:>|"\s{1,8}(?:android:)?value\s{0,2}=\s{0,2}["'])/y;
/** Files whose values stand bare. */
const BARE = /(?:^|\/)(?:\.env[^/]*|[^/]*\.env|\.(?:npmrc|yarnrc|pypirc|netrc|pgpass|my\.cnf|condarc|flaskenv|envrc)|_netrc|credentials|dockerfile[^/]*|containerfile[^/]*|procfile|makefile)$|\.(?:ya?ml|properties|ini|cfg|cnf|conf|toml|env|sh|bash|zsh|fish|ps1|bat|cmd|tf|tfvars|service|config|dockerfile|mk)$/i;
const BARE_VALUE = /[ \t]{0,20}([^\s"'`#,;<>()[\]{}|&][^\s"'`,;<>|]{2,400})(?=[\s,;]|$)/y;

/** The line up to here, or the last of a long one. */
const lineTo = (text: string, at: number): string => { const own = text.slice(Math.max(0, at - 300), at); return own.slice(own.lastIndexOf("\n") + 1); };

function byName(path: string, text: string, add: (s: Span) => void): void {
  const bare = BARE.test(path);
  const words = I18N_DIR.test(path);
  const opt = words ? { words: true } : {};
  const put = (name: SecretName, from: number, to: number, how: Standing, f = false): boolean => {
    const v = said(text.slice(from, to));
    if (hasHoles(v, f) || !isSecretValue(name, v, how, opt)) return false;
    add({ from, to, rule: `named-${name.family}`, kind: KIND[name.family], rank: isMachineMade(v) ? 1.5 : 2 });
    return true;
  };
  const eat = (re: RegExp, at: number): RegExpExecArray | null => { re.lastIndex = at; return re.exec(text); };
  let done = 0;
  WORD.lastIndex = 0;
  for (let m = WORD.exec(text); m; m = WORD.exec(text)) {
    if (m.index < done) continue;
    let a = m.index;
    let b = m.index + m[0].length;
    while (a > 0 && m.index - a < NAME_MAX && NAME_CHAR.test(text[a - 1]!)) a--;
    while (b < text.length && b - m.index < NAME_MAX && NAME_CHAR.test(text[b]!)) b++;
    done = b;
    WORD.lastIndex = b;
    const name = nameOf(text.slice(a, b));
    if (!name) continue;
    const lit = (at: number, how: Standing): boolean => { const l = literalAt(text, at); return !!l && put(name, l.from, l.to, how, l.f); };

    // `"letmein" === password`
    const back = /(["'])([^"'\n]{3,80})\1\s{0,4}={2,3}\s{0,4}[\w$.]{0,40}$/.exec(text.slice(Math.max(0, a - 140), a));
    if (back) { const end = a - back[0].length + 1; put(name, end, end + back[2]!.length, "set"); }

    if (NAMED_BY.test(text.slice(Math.max(0, a - 40), a)) && !words) {
      if (eat(BESIDE, b)) {
        const at = BESIDE.lastIndex;
        if (lit(at, "given")) continue;
        const v = eat(BARE_VALUE, at);
        if (v && put(name, BARE_VALUE.lastIndex - v[1]!.length, BARE_VALUE.lastIndex, name.loud ? "given" : "loose")) continue;
      }
      const from = Math.max(0, a - 320);
      const v = BEFORE.exec(text.slice(from, a));
      if (v) { const at = from + v.index + v[0].indexOf(v[2]!, v[0].search(/[:=]/)); if (put(name, at, at + v[2]!.trimEnd().length, name.loud ? "given" : "loose")) continue; }
    }
    if (eat(SPACED, b) && !/\b(?:alter|create|role|user|identified|encrypted)\b/i.test(lineTo(text, a)) && lit(SPACED.lastIndex, /\.(?:gradle|groovy)$/.test(path) ? "given" : "loose")) continue;
    // `password("x")`, `.setPassword("x")`
    if (text[b] === "(") { lit(b + 1, "loose"); continue; }
    // `os.getenv("JWT_SECRET", "x")`, `getenv("X") ?: "x"`, `define('DB_PASSWORD', 'x')`
    const comma = eat(COMMA, b);
    if (comma && lit(COMMA.lastIndex, name.loud && READS.test(text.slice(Math.max(0, a - 40), a)) ? "set" : "loose")) continue;
    if (eat(FALLBACK, b) && lit(FALLBACK.lastIndex, "set")) continue;
    // `<password>x</password>`, `<add key="password" value="x"/>`
    if (eat(TAGGED, b)) {
      const from = TAGGED.lastIndex;
      const v = /^[^<>"'\n]{3,400}/.exec(text.slice(from, from + 401));
      if (v && v[0][0] !== "@" && /[<"']/.test(text[from + v[0].length] ?? "") && put(name, from, from + v[0].length, v[0].length < 4 ? "loose" : "given")) continue;
    }
    CLOSE.lastIndex = b;
    CLOSE.exec(text);
    let at = Math.max(b, CLOSE.lastIndex);
    if (eat(TYPED, at)) at = TYPED.lastIndex;
    // Not `type="password" name="new-password"`: there a quote closes the word, and what follows is another field.
    else if (!/["'`]/.test(text[b] ?? "") && eat(GO_TYPED, at)) at = GO_TYPED.lastIndex;
    const sign = eat(SIGN, at);
    const told = eat(IN_WORDS, b);
    if (told && (!isCodeLanguage(languageOf(path)) || /^\s{0,60}(?:\/\/|#|\*|\/\*|--|<!--)|\s(?:\/\/|#)\s/.test(lineTo(text, a)))) {
      const v = told[1]!.replace(/[.!?:]+$/, "");
      const from = IN_WORDS.lastIndex - told[1]!.length;
      if (/\d/.test(v) && /[A-Za-z]/.test(v) && entropy(v) >= 2.8 && put(name, from, from + v.length, "loose")) continue;
    }
    // `says "password" or "secure"`: words that are listed, not one that is given.
    if (!sign || (sign[1] === "or" && /["'`]/.test(text[b] ?? "") && /["'`]/.test(text[a - 1] ?? ""))) continue;
    at = SIGN.lastIndex;
    if (eat(BLOCK, at) && /\.ya?ml$/i.test(path)) at = BLOCK.lastIndex;
    const how: Standing = sign[1] ? "set" : "given";
    if (lit(at, how)) continue;
    // `password: process.env.X || "x"`, `secret = os.environ.get("X") or "x"`: the fallback of a name that says nothing itself.
    const line = text.slice(at, Math.min(text.length, at + 200)).split("\n", 1)[0]!;
    const or = /(?:\|\||\?\?|\bor\b|\?:)\s{0,4}(?=[bBrRuU]?["'`])/.exec(line);
    if (or && /env|config|get|param|option/i.test(line.slice(0, or.index)) && lit(at + or.index + or[0].length, "set")) continue;
    // `password = prod ? "x" : ""`: either may be the value.
    if (line.includes("?")) { let any = false; for (const c of [...line.matchAll(/[?:]\s{0,4}(?=["'`])/g)].slice(0, 4)) any = lit(at + c.index + c[0].length, "loose") || any; if (any) continue; }
    // A value with no quotes: in a file where values stand so, and `PGPASSWORD=x psql` anywhere.
    if (bare || (name.loud && sign[1] === "=" && at === SIGN.lastIndex && text[at] !== " ")) {
      const v = eat(BARE_VALUE, at);
      if (v) {
        const from = BARE_VALUE.lastIndex - v[1]!.length;
        const program = /[()]|^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$|^\$/.test(v[1]!);
        if (!program) put(name, from, BARE_VALUE.lastIndex, name.loud && /[A-Z_]/.test(v[1]!) && /^[A-Z_]+$/.test(v[1]!) ? "loose" : sign[1] && name.loud ? "given" : "loose");
      }
    }
  }
}

// -------------------------------------------------------- the key of a call

/** Calls that take a key or a password, and which argument it is. */
const CALLS: ReadonlyArray<readonly [RegExp, number, string]> = [
  [/\b(?:jwt|jsonwebtoken|JWT|Jwt|jose|JsonWebToken|jws)(?:\.|::)(?:sign|verify|encode|decode|signAsync|verifyAsync)\s?\(/g, 1, "the word a token is signed with"],
  [/\bJWT\.(?:encode|decode)[ \t]+(?=\w)/g, 1, "the word a token is signed with"],
  [/\bcreateHmac\s?\(/g, 1, "the key of a signature"],
  [/\bcreate(?:Cipher|Decipher)(?:iv)?\s?\(/g, 1, "the key of a lock"],
  [/\bCryptoJS\.(?:\w{2,12}\.(?:encrypt|decrypt)|Hmac\w{2,8})\s?\(/g, 1, "the key of a lock"],
  [/\bhmac\.New\s?\(/g, 1, "the key of a signature"],
  [/\b(?:hmac|HMAC)\.new\s?\(/g, 0, "the key of a signature"],
  [/\b(?:AES|DES3?|Blowfish|ARC4|ChaCha20(?:_Poly1305)?)\.new\s?\(/g, 0, "the key of a lock"],
  [/\b(?:Fernet|AESGCM|cookieParser|SecretKeySpec|SymmetricSecurityKey|HMACSHA(?:1|256|384|512)|HmacSHA256|NewCipher|SignedString|signWith|setSigningKey|hmacShaKeyFor|HMAC(?:256|384|512)|from_secret|URLSafeTimedSerializer|URLSafeSerializer|TimestampSigner)\s?\(/g, 0, "the key of a signature"],
  [/\bhash_hmac\s?\(/g, 2, "the key of a signature"],
  [/\bopenssl_(?:en|de)crypt\s?\(/g, 2, "the key of a lock"],
  [/\bOpenSSL::HMAC\.(?:hex|base64)?digest\s?\(/g, 1, "the key of a signature"],
  [/\bconstructEvent(?:Async)?\s?\(/g, 2, "the word a message is signed with"],
  [/\b(?:scrypt(?:Sync)?|pbkdf2(?:Sync)?|PBKDF2)\s?\(/g, 0, "a password"],
  [/\b(?:HTTPBasicAuth|SetBasicAuth|basicAuth|basic_auth|HttpBasicAuth|UsernamePasswordCredentials|NetworkCredential)\s?\(/g, 1, "a password"],
  [/\bauth\s{0,4}=\s{0,4}\(/g, 1, "a password"],
  [/\b(?:mysqli_connect|new\s{1,4}(?:PDO|mysqli)|DriverManager\.getConnection|\$?dbh?\s{0,4}=\s{0,4}DBI->connect)\s?\(/g, 2, "a password"],
];
/** `new TextEncoder().encode("word")`: a key only where a token library is in use. */
const ENCODED = /\bnew\s{1,4}TextEncoder\(\)\.encode\s?\(/g;
const TOKENS_HERE = /\bSignJWT\b|\bjwtVerify\b|importKey\s?\(|createHmac/;
const ARGS_SPAN = 700;

/** Where each argument starts and ends, from just after the "(". It stops at the closing bracket, or after `ARGS_SPAN` characters. */
function argsFrom(text: string, at: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const stop = Math.min(text.length, at + ARGS_SPAN);
  let depth = 0;
  let from = at;
  let quote = "";
  let i = at;
  for (; i < stop; i++) {
    const c = text[i]!;
    if (c === "\\") { i++; continue; }
    if (quote) { if (c === quote || (c === "\n" && quote !== "`")) quote = ""; continue; }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") { if (depth-- === 0) break; }
    else if (c === "," && depth === 0) { out.push([from, i]); from = i + 1; }
  }
  if (i < stop || i === text.length) out.push([from, i]);
  return out;
}

function byCall(text: string, add: (s: Span) => void): void {
  const at = (open: number, n: number, kind: string): void => {
    const arg = argsFrom(text, open)[n];
    if (!arg) return;
    let l = literalAt(text, arg[0]);
    if (!l || l.to > arg[1]) {
      const or = /(?:\|\||\?\?|\bor\b)\s{0,4}(?=[bBrRuU]?["'`])/.exec(text.slice(arg[0], arg[1]));
      l = or ? literalAt(text, arg[0] + or.index + or[0].length) : null;
    }
    if (!l || l.to > arg[1]) return;
    const v = text.slice(l.from, l.to);
    // What a name is looked up by, as in keys["main"], or a header's name, is not reached: only a literal that is the argument.
    if (hasHoles(v, l.f) || isStandIn(v) || /\s/.test(v) && v.length > 60) return;
    add({ from: l.from, to: l.to, rule: "key-argument", kind, rank: 2 });
  };
  for (const [re, n, kind] of CALLS) { re.lastIndex = 0; for (let m = re.exec(text); m; m = re.exec(text)) at(re.lastIndex, n, kind); }
  if (TOKENS_HERE.test(text)) for (const m of text.matchAll(ENCODED)) at(m.index + m[0].length, 0, "the word a token is signed with");
}

// ---------------------------------------------- written out in other shapes

const EXAMPLE_HOST = /^(?:[\w-]+\.)*example(?:\.\w+)*(?:[:/]|$)/i;
const LOCAL_HOST = /^(?:localhost|127\.|0\.0\.0\.0|\[?::1|host(?:name)?\b|[\w-]+(?::\d+)?$|server\b|ip\b)/i;
const URL_LOGIN = /([a-z][a-z0-9+.-]{1,20}):\/\/([^\s:@/"'`<>]{0,200}):([^\s"'`<>/]{1,300})@([^\s"'`<>/@]{1,250})/gi;
/** A database's address: its password may hold a slash, and nothing before the last `@` is the host's. */
const DB_LOGIN = /\b(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql):\/\/([^\s:@/"'`<>]{0,200}):([^\s"'`<>]{3,300})@([^\s"'`<>/@]{1,250})/gi;
const AUTH_CALL = /\.auth\(\s{0,9}["'`]([^"'`\n]{3,200})["'`]\s{0,9}\)/g;
const SEED = /\b\w{0,30}(?:mnemonic|seed_?phrase|recovery_?phrase)\w{0,10}["']?\s{0,4}[:=]{1,2}\s{0,4}["'`]([a-z]{3,8}(?: [a-z]{3,8}){11,23})["'`]/gi;
const JWK = /["']?\b(?:d|p|q|dp|dq|qi|k)["']?\s{0,4}:\s{0,4}["']([A-Za-z0-9+/_-]{20,2000}={0,2})["']/g;
const SQL_LOGIN = /\b(?:password|identified\s{1,8}(?:with\s{1,8}[\w"'`]{1,40}\s{1,8})?by(?:\s{1,8}password)?)\s{0,8}(=?)\s{0,8}'([^'\n]{1,200})'/gi;
const SQL_NEAR = /\b(?:create|alter|with|encrypted|role|login|identified|grant)\b[^;]{0,160}$/i;
const PGCRYPT = /\bcrypt\s{0,4}\(\s{0,8}'([^'\n]{1,200})'\s{0,4},\s{0,4}gen_salt/gi;
const BASIC = /\bBasic\s{1,4}([A-Za-z0-9+/]{6,600}={0,2})/g;
const BEARER = /\bBearer\s{1,4}([A-Za-z0-9._~+/-]{16,3000}=*)/g;
const FIELD = /(?:^|[;"'?&\s]|(?<=["'?&][\w./-]{0,60})[./_-])(?:Password|Pwd|AccountKey|SharedAccessKey|SharedSecretIssuer|access_token|api_?key|token|secret)=([^\s;"'`<>&]{3,400})(?=[;"'&\s]|$)/gim;
const CLI: readonly RegExp[] = [
  /\s--?(?:password|passwd|pass|token|api-?key|secret|auth-?token)(?:=|\s{1,4})["']?([^\s"'`$<>[\]|]{4,300})/gi,
  /\bmysql(?:dump|admin|import)?\b[^\n]{0,300}?\s-p["']?([^\s"'`$<>|]{4,200})/g,
  /\bsshpass\s{1,4}-p\s{0,4}["']?([^\s"'`$<>|]{3,200})/g,
  /\bcurl\b[^\n]{0,600}?\s(?:-u|--user)\s{0,4}["']?[^\s:"'`$]{1,100}:([^\s"'`$<>]{1,200})/g,
  /\bdocker\s{1,4}login\b[^\n]{0,300}?\s-p\s{1,4}["']?([^\s"'`$<>|]{3,200})/g,
];
const PASSWORD_NAME: SecretName = { family: "password", words: ["the", "password"], loud: false, about: false };

function byShape(path: string, text: string, add: (s: Span) => void): void {
  const put = (m: RegExpMatchArray, group: number, rule: string, kind: string): void => {
    // The value is the last thing in every one of these but the address, where its place is counted from the front.
    const v = m[group]!;
    const from = m.index! + (group === 3 ? m[1]!.length + 3 + m[2]!.length + 1 : m[0].lastIndexOf(v));
    add({ from, to: from + v.length, rule, kind, rank: 2 });
  };
  for (const m of text.matchAll(DB_LOGIN)) if (m[3]!.includes("/") && !isStandIn(m[3]!) && !hasHoles(m[3]!, false)) put(m, 3, "address-login", "a database address with a password in it");
  for (const m of text.matchAll(AUTH_CALL)) if (isSecretValue(PASSWORD_NAME, m[1]!, "loose")) put(m, 1, "key-argument", "a password");
  for (const m of text.matchAll(SEED)) put(m, 1, "seed-phrase", "the words a wallet is made from");
  if (/["']?\bkty\b/.test(text)) for (const m of text.matchAll(JWK)) if (!isStandIn(m[1]!)) put(m, 1, "jwk-private", "a private key");
  for (const m of text.matchAll(URL_LOGIN)) {
    let pw = m[3]!;
    try { pw = decodeURIComponent(pw); } catch { /* as it is written */ }
    if (isStandIn(pw) && !/^\d{4,}$/.test(pw)) continue;
    if (/^[A-Z][A-Z_]+$/.test(pw) || (pw === m[2] && !m[4]!.includes(".")) || (isDefaultWord(pw) && LOCAL_HOST.test(m[4]!)) || (/^[a-z]{1,10}$/.test(pw) && EXAMPLE_HOST.test(m[4]!))) continue;
    // `host:port@`, `a:b@c` with a path-like left side is not a login.
    if (/^(?:data|mailto|urn)$/i.test(m[1]!)) continue;
    put(m, 3, "address-login", /^(?:https?|ftp|ssh|git)/i.test(m[1]!) ? "an address with a password in it" : "a database address with a password in it");
  }
  const sql = /^(?:sql|psql|pgsql|ddl)$/.test(extOf(path));
  for (const m of text.matchAll(SQL_LOGIN)) {
    if (isStandIn(m[2]!) || (m[1] && !sql) || (!sql && !SQL_NEAR.test(text.slice(Math.max(0, m.index - 200), m.index)) && !/^identified/i.test(m[0]))) continue;
    put(m, 2, "sql-password", "a password in SQL");
  }
  for (const m of text.matchAll(PGCRYPT)) if (!isStandIn(m[1]!)) put(m, 1, "sql-password", "a password in SQL");
  for (const m of text.matchAll(BASIC)) {
    const said = Buffer.from(m[1]!, "base64").toString("latin1");
    const pw = said.slice(said.indexOf(":") + 1);
    if (said.indexOf(":") < 0 || !/^[\x20-\x7e]+$/.test(said) || isStandIn(pw) && isStandIn(said.split(":")[0]!) && pw !== "") continue;
    put(m, 1, "basic-header", "a Basic header");
  }
  for (const m of text.matchAll(BEARER)) if (isMachineMade(m[1]!) && !isStandIn(m[1]!)) put(m, 1, "bearer-header", "a Bearer header");
  for (const m of text.matchAll(FIELD)) if (!isStandIn(m[1]!) && isSecretValue(PASSWORD_NAME, m[1]!, "loose")) put(m, 1, "connection-field", "a password in a connection string");
  for (const re of CLI) for (const m of text.matchAll(re)) if (!isStandIn(m[1]!) && isSecretValue(PASSWORD_NAME, m[1]!, "loose")) put(m, 1, "command-line", "a password on a command line");
  if (/(?:^|\/)[._]netrc$/.test(path)) for (const m of text.matchAll(/\bpassword\s{1,8}(\S{1,300})/g)) if (!isStandIn(m[1]!)) put(m, 1, "netrc", "a password");
  if (baseName(path) === ".pgpass") for (const m of text.matchAll(/^[^:\n]{1,200}:[^:\n]{1,20}:[^:\n]{1,200}:[^:\n]{1,200}:([^\n]{1,300})$/gm)) if (!isStandIn(m[1]!)) put(m, 1, "pgpass", "a database password");
}

// ------------------------------------------------------------- all of them

const LINE_START = (text: string): number[] => {
  const out = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) out.push(i + 1);
  return out;
};

/** `["sk", "live", "4eC..."].join("_")`: the strings of a list, put together. */
const LIST = /\[((?:\s{0,40}(?:"[^"\n]{0,200}"|'[^'\n]{0,200}')\s{0,20},?){2,40})\s{0,40}\]\s{0,10}\.join\(\s{0,4}(?:"([^"\n]{0,4})"|'([^'\n]{0,4})'|)\s{0,4}\)/g;
const TOKEN = /[A-Za-z0-9+/_-]{24,8000}={0,2}/g;
/** Text that was locked up in base64 or hex is opened this often in one file. */
const OPENED_MAX = 200;
const isText = (s: string): boolean => /^[\x09\x0a\x0d\x20-\x7e]+$/.test(s);

/** Whole keys of a provider's that are written in base64 or hex, and ones a list is joined to. */
function byMaking(text: string, add: (s: Span) => void): void {
  for (const m of text.matchAll(LIST)) {
    const parts = [...m[1]!.matchAll(/"([^"\n]*)"|'([^'\n]*)'/g)];
    const whole = parts.map((x) => x[1] ?? x[2] ?? "").join(m[2] ?? m[3] ?? ",");
    const name = nameOf(/([\w$-]{1,80})["']?\s{0,4}[:=]\s{0,4}$/.exec(text.slice(Math.max(0, m.index - 100), m.index))?.[1] ?? "");
    if (whole.length < 6 || !(scanForSecrets([{ path: "", content: whole }]).length || (name && isSecretValue(name, whole, "set")))) continue;
    const base = m.index + 1;
    for (const x of parts) if (x[0].length > 2) add({ from: base + x.index + 1, to: base + x.index + x[0].length - 1, rule: "joined-list", kind: "a key put together from pieces", rank: 2 });
  }
  let opened = 0;
  for (const m of text.matchAll(TOKEN)) {
    const hex = m[0].length % 2 === 0 && /^[0-9a-fA-F]+$/.test(m[0]);
    const look = (s: string): string => Buffer.from(s, hex ? "hex" : "base64").toString("latin1");
    if (!isText(look(m[0].slice(0, 24)))) continue;
    if (++opened > OPENED_MAX) break;
    const open = look(m[0]);
    if (isText(open) && scanForSecrets([{ path: "", content: open }]).length) add({ from: m.index, to: m.index + m[0].length, rule: "encoded-key", kind: hex ? "a key written in hex" : "a key written in base64", rank: 2 });
  }
}

/**
 * What a model is not shown though no finding is made of it: lines of base64 one under the other, a key's own first letters (`MII...`), a number as long as a
 * wallet's key, forty mixed characters in quotes. Any of them may be a certificate, a picture or the mark of a file.
 */
export function likelyKeys(text: string): Block[] {
  const out = bareBodies(text);
  for (const m of text.matchAll(/\bMI[IGHM][A-Za-z0-9+/]{60,20000}={0,2}|\b0x[0-9a-fA-F]{64}\b|(?<=["'`])[A-Za-z0-9+/]{40,44}(?=["'`])/g)) {
    if (m[0].length <= 44 && !(/[a-z]/.test(m[0]) && /[A-Z]/.test(m[0]) && /\d/.test(m[0]) && entropy(m[0]) >= 4)) continue;
    out.push({ from: m.index, to: m.index + m[0].length });
  }
  return out;
}

/** What stands near a password's name and may be one, for the same reason (cover.ts): in the text as it is, and with its strings joined. `made`: only what nobody would write as a word. */
export function nearSecrets(path: string, text: string, made = false): Block[] {
  const out: Block[] = coverings(path, text).filter((c) => c.made || !made).map((c) => ({ from: c.from, to: c.to }));
  const joined = joinedUp(text);
  if (joined) for (const c of coverings(path, joined.text)) {
    const from = joined.at(c.from), to = joined.at(c.to - 1) + 1;
    if ((c.made || !made) && to - from !== c.to - c.from) out.push({ from, to });
  }
  return out;
}

/** A short word with a number, as tests write them: `secret1`, `abc123`. */
const IN_TESTS = /^(?:secret|value|hidden|password|pass|abc|test|token|foo|bar|user|admin|key|private|sensitive)[-_]?\d{0,4}$/i;

/** What has the form of a secret and is none: the pattern of a rule that looks for them, a header with no key under it, a line quoted in a comment to say what it means, the word a test tries, the key a site shows to a search engine. */
function onlySaid(path: string, text: string): (whole: { from: number; to: number }, own: Span) => boolean {
  const inTest = /(?:^|\/)(?:tests?|__tests__|spec|e2e)\/|[._-](?:test|spec)\.\w{1,5}$/i.test(path);
  const document = /^(?:Markdown|reStructuredText)$/.test(languageOf(path));
  const quoted = (from: number, at: number): boolean => (text.slice(from, at).match(/`/g) ?? []).length % 2 === 1;
  // Asked for once, and only by a file that has a place to ask about.
  let written: ReadonlyArray<Literal> | null = null;
  return (whole, own) => {
    if (whole.to <= whole.from) return false;
    const v = text.slice(own.from, own.to);
    const line = lineTo(text, whole.from);
    if (/^\s{0,20}["']?(?:regex|pattern)["']?\s{0,20}[:=]/.test(line)) return true;
    if (own.rule === "private-key") {
      const after = text.slice(whole.from, Math.max(whole.to, whole.from + 400)).replace(/-----[^\n]{0,80}?-----/g, " ");
      return !/[A-Za-z0-9+/=]{24}|^\s{0,20}[A-Za-z0-9+/=]{4,64}\s{0,9}$/m.test(after);
    }
    if (!/^(?:named-|key-argument$|address-login$)/.test(own.rule)) return false;
    if (own.rule === "named-key" && /^\s{0,20}(?:export\s)?\w{0,20}KEY\s{0,3}=/.test(line) && /indexnow/i.test(text) && /^[0-9a-f]{8,128}$/i.test(v)) return true;
    if (inTest && IN_TESTS.test(v)) return true;
    if (isMachineMade(v)) return false;
    // `ADMIN_PASSWORD = "letmein"` between two back quotes, in a comment or a document: somebody says how such a line looks. A document also says what the password is.
    if (document) return quoted(whole.from - line.length, own.from) && text[own.from - 1] !== "`" && !(/\d/.test(v) && /[!@#$%^&*]/.test(v));
    written ??= literalsOf(path, text) ?? commentsOf(path, text).map(([from, to]) => ({ from, to, quote: "#" }));
    const at = written.find((l) => l.from <= own.from && own.from < l.to);
    return at?.quote === "/" || (at?.quote === "#" && quoted(Math.max(at.from, own.from - 4_000), own.from));
  };
}

/**
 * Every place in a file that holds a secret, in order, none of them overlapping: secretPlaces and the rules above. Two that cover the same text are one,
 * as wide as both and with the more particular one's word. A place with no width says the file itself is one (an .env, a key store).
 * `said`: with what only has the form of one, for whoever is not to see it (mask.ts).
 */
export function safetySecrets(path: string, text: string, o: PlaceOptions & { said?: boolean } = {}): SecretPlace[] {
  if (!text) return [];
  const spans: Span[] = [];
  const add = (s: Span): void => { spans.push(s); };
  const search = (t: string, put: (s: Span) => void): void => {
    const starts = LINE_START(t);
    for (const p of secretPlaces(path, t, o.every === undefined ? {} : { every: o.every })) {
      put({ from: starts[p.line - 1]! + p.from, to: starts[p.lineTo - 1]! + p.to, rule: p.rule, kind: p.kind, rank: p.rule === "env-file" ? 0 : BY_NAME.has(p.rule) ? 1 : 3 });
    }
    byName(path, t, put);
    byCall(t, put);
    byShape(path, t, put);
    // What only its place gives away, in a language or a tool none of the rules above knows.
    for (const c of coverings(path, t)) if (c.sure) put({ from: c.from, to: c.to, rule: "named-near", kind: KIND.password, rank: 0.5 });
  };
  search(text, add);
  byMaking(text, add);
  const joined = joinedUp(text);
  // The value of an .env line and a file's name have been seen; here only what the joining brought together.
  if (joined) search(joined.text, (s) => { if (s.to > s.from && s.rule !== "env-file") { const from = joined.at(s.from), to = joined.at(s.to - 1) + 1; if (to - from !== s.to - s.from) add({ ...s, from, to }); } });
  spans.sort((a, b) => a.from - b.from || b.to - a.to);

  const place = placer(text, o.key);
  // `whole`: all the text the rules agree is one secret. `own`: the most particular rule's own part of it, which the mark is of, so that the same key gives
  // the same mark whatever stood around it.
  const merged: Array<{ whole: { from: number; to: number }; own: Span }> = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && (s.from < last.whole.to || (s.from === last.whole.from && s.to === last.whole.to))) {
      last.whole.to = Math.max(last.whole.to, s.to);
      if (s.rank > last.own.rank) last.own = s;
    } else merged.push({ whole: { from: s.from, to: s.to }, own: s });
  }
  const isOnlySaid = onlySaid(path, text);
  return merged.filter(({ whole, own }) => o.said || !isOnlySaid(whole, own)).map(({ whole, own }) => place(own.rule, own.kind, whole.from, whole.to, text.slice(own.from, own.to)));
}
