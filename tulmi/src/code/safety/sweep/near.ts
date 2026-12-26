/**
 * WHERE A PASSWORD IS SPOKEN OF (docs/code-safety.md, cover.ts): the words for one in the languages people name things in, the calls that take one, and how far such a
 * word reaches: its own line, the one above, the two below, and the brackets or the columns it opens. Pure, and one pass over the text.
 */
import { isCodeLanguage } from "../../project/lang.js";
import { langOf } from "./lines.js";

/** What stands on a label for one in languages whose words are in no name of a program's: a label then gives what is after it, like a name. */
export const LABELS = String.raw`l[oö]senord|adgangskode|salasana|sifre|şifre|口令|비밀번호|पासवर्ड|كلمة[\s_]?(?:السر|المرور)|رمز[\s\u200c]?عبور|گذرواژه|סיסמ[הא]|סיסמת|mật\s?khẩu|jelsz(?:ó|av)|(?<!\p{L})heslo(?!\p{L})|(?:kata\s)?sandi(?!\p{L})|geheim(?:nis|wort)|(?<!\p{L})geheim(?!\p{L})|кодовое\sслово`;
/** `pass` alone is a password's short name, and also what a test, a request and an argument do: `t.pass("done")`, `you pass the id`, `all checks pass`. */
const PASS = String.raw`(?<![a-z]|\.|\b(?:to|not|you|we|they|it|will|would|must|should|can|may|all|tests?|checks?|callers?|let|first|second|third|one|every|single|per)\s)pass(?![a-z]|\s{0,2}\(|\s{1,3}(?:the|a|an|it|in|on|to|this|that|these|those|through|along|them|each|all|any|no|your|one|over|by|as|if|when|only|either|both|its|and|or|for|down|here|with|arguments?|args|options?|undefined|null|quiet|as-is)(?![a-z])|\s{1,3}\x60|\s{0,3}(?:/|or|and|:|,|\|)\s{0,3}["']?fail)`;
/** Words for a password, in the languages people name things in, and what locks or signs with one. The mask's own `[secret]` is none: a second look would see a password beside it. */
const STRONG = new RegExp([
  String.raw`pass(?:wo?r?d|phrase|code|wrd)|(?<![a-z])p(?:wd?|swd|asswd)(?![a-z])|${PASS}|(?:_|user|db|my|admin|root|smtp|imap|mail|ftp|ssh|http|login|proxy|redis|pg|sql|the|old|new|test|wifi|api|auth|app|key|cert|store|host|repo|git|vpn)(?:pass|pwd)(?![a-z])|(?<!\[|holds a )secret|credential|(?<![a-z])creds?(?![a-z])|assword\b|chpasswd|requirepass|masterauth|securestring|bindpw|key_?store|(?<![a-z])(?:w?psk|wpa\d?|ssid|wi-?fi)(?![a-z])|identified\s{1,9}(?:by|with)|sudo\s{1,4}-S|http_?basic|basic_?auth|_pw\w{0,20}|(?<![a-z])pw(?:field|input|box|hash|controller|ok)|x509\w{0,20}|keychain|rootpw`,
  String.raw`(?:api|private|signing|encryption|access|master|auth|license|account|shared|hmac|session|jwt|service|admin)[\s_-]?(?:key|token)|(?<![a-z])(?:pin|otp|passkey)(?![a-z])`,
  String.raw`(?<![a-z])(?:jwt|jwts|jws|jose|\w{0,12}hmac\w{0,8}|bcrypt|argon2|scrypt|pbkdf2|fernet|signwith|cookieparser|secretkeyspec|crypt|encrypt|decrypt|cipher\w{0,4}|bearer|dsn)(?![a-z])`,
  String.raw`passwort|kennwort|mot[\s_-]?de[\s_-]?passe|(?<![a-z])mdp(?![a-z])|contrase[nñ]a|(?<![a-z])(?:clave|senha|parola|has[lł]o|wachtwoord)(?![a-z])|парол|密码|密碼|パスワード`,
  LABELS,
].join("|"), "giu");
const PASS_HERE = new RegExp(PASS, "iuy");
/** Whether `pass` at an offset is the short name of a password, and not what is done with a value. */
export function isPassName(text: string, at: number): boolean { PASS_HERE.lastIndex = at; return PASS_HERE.test(text); }
const STRONG_ONE = new RegExp(STRONG.source, "iu");
export const speaksOfOne = (s: string): boolean => STRONG_ONE.test(s);
/** Calls that take somebody's name and what they sign in with, or that take the word a thing is locked with. All they are given is near it. */
const SIGN_IN = /(?:\b(?:\w{0,20}login|log_?in|sign_?in|authenticate\w{0,20}|\w{0,20}auth|\w{0,20}connect(?:ion|or)?|sql\.open|open(?:db|database)?|Sequelize|PDO|mysqli|pool|dial\w{0,10}|\w{0,24}credentials?|\w{0,20}authentication|\w{0,12}session|(?:create_?|add_?|new\s)user|getsession|load_?pkcs12|sign|verify|set_?key))\s{0,2}(?:::new|\.new|\.create)?\s{0,2}\(/gi;
/** Who signs in: what stands after it is what they sign in with. */
const WHO = String.raw`(?:root|admin\w{0,12}|administrator|sa|sys|system|postgres|mysql|user\w{0,12}|guest|demo|owner|superuser|test\w{0,6}|dev|deploy|login|me|[\w.+-]{1,60}@[\w-]{1,40}(?:\.[\w-]{1,20}){1,4})`;
export const PAIR = new RegExp(String.raw`(?<![\w/.-])${WHO}(["'\x60]?\]?\s{0,3}(?:,|=>|:|\/|\||=)\s{0,8}(?:[bBrRuU@]{0,2}(?=["'\x60]))?|["'\x60*]{0,2}\s{1,3}(?:with|and|using|mit|avec|con)\s{1,3}(?:(?:the\s{1,3})?pass\w{0,12}\s{1,3})?|["'\x60]\)?\s{0,3}(?:&&|and|AND)\s{0,3}[\w$.[\]()"']{1,40}?\s{0,3}={1,3}\s{0,3})(?=\S)`, "gi");

// ------------------------------------------------------------- the text

/** Files where values stand with no quotes round them, and words are only words. */
const BARE = /(?:^|\/)(?:dockerfile[^/]*|containerfile[^/]*|procfile|makefile|jenkinsfile|credentials|\.[^/]*rc|_netrc|\.pgpass|my\.cnf)$|\.(?:ya?ml|properties|ini|cfg|cnf|conf|config|toml|env|sh|bash|zsh|fish|ksh|ps1|psm1|bat|cmd|tf|tfvars|hcl|service|dockerfile|mk|csv|tsv|http|rest|ldif|reg|plist|xml|html?|txt|md|mdx|rst|adoc|log)$/i;
export const isBare = (path: string): boolean => BARE.test(path) || !isCodeLanguage(langOf(path));

export interface Line { from: number; to: number }
export const linesOf = (text: string): Line[] => {
  const out: Line[] = [];
  let from = 0;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", from)) { out.push({ from, to: i }); from = i + 1; }
  out.push({ from, to: text.length });
  return out;
};

/** On one endless line a word speaks for this much around it. */
const FAR = 240;
/** Lines below a word that it still speaks for, and how many the brackets it opened may go on. */
const BELOW = 2;
const SCOPE_LINES = 60;
const SCOPE_CHARS = 6_000;
/** `password = [`, `credentials: {`, `insert into users (name, password)`: what is inside belongs to the name. */
const OPENS = /(?:["'`]?\]?\s{0,4}(?::=|=>|[:=])\s{0,4}(?:new\s\w{1,30})?\s{0,2}(?:%[wWiI])?[[{(]|["']\s{1,4}\{)\s{0,40}$/;

/** Where the bracket that stands at `open` closes, or how far is looked. */
function closing(text: string, open: number): number {
  let depth = 0, lines = 0;
  const end = Math.min(text.length, open + SCOPE_CHARS);
  for (let i = open; i < end; i++) {
    const c = text.charCodeAt(i);
    if (c === 40 || c === 91 || c === 123) depth++;
    else if (c === 41 || c === 93 || c === 125) { if (--depth <= 0) return i; }
    else if (c === 10 && ++lines > SCOPE_LINES) return i;
  }
  return end;
}

/** The stretches where a password is near, in order and not overlapping. */
export function stretches(text: string, lines: readonly Line[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const put = (from: number, to: number): void => { out.push([from, to]); };
  const marks: Array<[number, number, boolean]> = [];
  for (const m of text.matchAll(STRONG)) marks.push([m.index, m.index + m[0].length, false]);
  for (const m of text.matchAll(SIGN_IN)) marks.push([m.index, m.index + m[0].length, true]);
  marks.sort((a, b) => a[0] - b[0]);
  let row = 0, till = 0;
  for (const [from, end, call] of marks) {
    while (row + 1 < lines.length && lines[row + 1]!.from <= from) row++;
    const own = lines[row]!;
    if (call) {
      if (from < till) continue;
      till = closing(text, end - 1);
      put(from, till);
      continue;
    }
    const last = lines[Math.min(lines.length - 1, row + BELOW)]!;
    put(Math.max(lines[Math.max(0, row - 1)]!.from, from - FAR), Math.min(last.to, end + FAR * (1 + BELOW)));
    if (from < till) continue;
    // The name opens a list or a block: all of it is its own.
    let e = end;
    while (e < own.to && e - end < 60 && /[\w$-]/.test(text[e]!)) e++;
    const rest = text.slice(e, Math.min(own.to, e + 80));
    const at = OPENS.exec(rest.trimEnd() === rest ? rest : rest.trimEnd()) ? e + rest.trimEnd().length - 1 : -1;
    if (at >= 0) { till = closing(text, at); put(at, till); }
    else {
      // Columns of a table, then the rows for them.
      const head = text.slice(Math.max(0, from - 400), from);
      if (/\b(?:insert\s{1,9}(?:ignore\s{1,9})?into|copy|replace\s{1,9}into)\b[^;]*$/i.test(head)) { const semi = text.indexOf(";", end); till = Math.min(semi < 0 ? text.length : semi, end + SCOPE_CHARS); put(end, till); }
    }
  }
  const one: Array<[number, number]> = [];
  for (const [from, to] of out.sort((a, b) => a[0] - b[0])) {
    const last = one[one.length - 1];
    if (last && from <= last[1]) { if (to > last[1]) last[1] = to; } else one.push([from, to]);
  }
  return one;
}

/** Whether an offset is in one of some stretches, asked in rising order. */
export function inside(list: ReadonlyArray<readonly [number, number]>): (at: number) => boolean {
  let i = 0;
  return (at) => {
    while (i > 0 && list[i - 1]![1] > at) i--;
    while (i < list.length && list[i]![1] <= at) i++;
    return i < list.length && list[i]![0] <= at;
  };
}
