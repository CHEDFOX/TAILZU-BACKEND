/**
 * WHETHER WHAT STANDS NEAR A PASSWORD'S NAME MAY BE ONE. For the mask (cover.ts finds the place, this file weighs the value), where judge.ts is for findings and says
 * "no" in doubt; here doubt says "yes".
 *
 * The more the place says, the less the value has to look like a password:
 *
 *   given    straight after the name, in whatever way: all but a type, a path, a stand-in or the name said again
 *   paired   after somebody's name (`"root", "x"`, `admin / x`), or where a command takes it: as beside, and a name of the program's too
 *   beside   near the word: what somebody made up, and a plain word in quotes that is neither common in programs nor a name in this file
 *   alone    no word near: only what no person would write as a word
 *
 * Two to eight words are one password where a name gives them and they do not speak of signing in: "Enter your password" is said to a person (isPhrase).
 *
 * Pure.
 */
import { I18N_DIR } from "../../project/lang.js";
import { isMachineMade, isStandIn, nameOf, wordsOf } from "./judge.js";
import { langOf } from "./lines.js";

/**
 * `sure`: it stands where a password is given and looks like one, so it is told to the person as well. `made`: nobody would write it as a word, so it is taken
 * out of a sentence too (maskText), where a plain word near "password" is most often only a word.
 */
export interface Cover { from: number; to: number; sure: boolean; made: boolean }

// ---------------------------------------------------------------- the words

/** Words a program is full of. In quotes beside a password's name they are kept: what is kept here can be a password nobody should have, and is known to everyone. */
const COMMON = new Set((`
string text number integer boolean object array buffer bytes binary unknown symbol function varchar bigint double float decimal date time datetime timestamp uuid json jsonb blob file files folder path
name names username email mail phone address user users admin root owner member guest role roles group groups team account accounts profile person people customer client server host hostname localhost port
password passwords passwd passphrase passcode secret secrets token tokens credential credentials apikey bearer basic digest cookie cookies session sessions login logout signin signup register auth oauth
authorization authentication authenticated anonymous invalid valid missing required optional expired wrong incorrect empty error errors failed failure success status message reason detail details warning
title label value values type types kind input output field fields column columns table tables schema public private protected default production development staging testing local remote internal external
database postgres postgresql mysql mariadb sqlite mongodb redis memcached rabbitmq kafka elastic oracle mssql dynamodb firebase supabase docker kubernetes nginx apache github gitlab google facebook twitter
apple amazon azure stripe paypal razorpay twilio sendgrid mailgun slack discord openai anthropic linkedin microsoft auth0 cognito clerk vault keychain keystore generic opaque
select insert update delete create remove replace append prefix suffix start stop begin finish before after first last next previous current latest order limit offset count total query params param header
headers body content request response method action event events handler route router index level debug trace fatal verbose silent string enabled disabled active inactive pending open closed locked blocked
latin1 ascii unicode base64url binary buffer signature sign verify encrypt decrypt encoded decoded encoding algorithm cipher hash hashed salt salted issuer audience subject scope scopes grant refresh access
hidden visible submit reset change confirm cancel close save edit view show copy paste click focus blur change form button image video audio document window screen page pages html xhtml markdown
true false null undefined none nil strict loose lax secure httponly samesite domain origin referer accept language location redirect callback webhook webhooks express fastify passport helmet crypto
import export module require package version build test tests main app apps web api apis http https tcp udp smtp imap ldap ssh ftp sftp get set post put patch head options keep forever never always
month months week weeks year years day days hour hours minute minutes second seconds monday friday sunday english french german spanish hindi primary secondary foreign unique normal bold italic center left
right black white green yellow orange purple small medium large auto inherit block inline flex grid absolute relative fixed admins viewer editor writer reader manager support billing payment payments invoice
which what whose where when while with without within this that these those every everything nothing anyone nobody anything other another include omit same only still used given checked stored kept made written write typed taken
matched dropped skipped shared refused replaced returned resolved requires requested confirmed approved approval limited permission permissions withheld unavailable unsupported malformed forget forgotten generated
security privacy support desktop browser platform config feature check match search style category language languages keyboard number numbers notes space style board tasks calendar example examples
`).split(/\s+/).filter(Boolean));
/** What a program calls a way of locking, writing down or counting: letters and digits, and nobody's password. */
const TERM = /^\?[A-Z][A-Za-z]+$|^(?:(?:sha|hs|rs|es|ps|eddsa|md|aes|des|3des|rc|ed|oauth|base|utf|ucs|iso|argon|rfc|latin|pbkdf|bcrypt|scrypt|ipv?|ip|http|tls|ssl|tlsv|sslv|ec|k8s|i18n|l10n|a11y|e2e|win|amd|arm|int|uint|float|web|gpt|mp|log|mysql|cp|col|row|step|test|user|page|item|level|tier|node|ecma|varchar|char|decimal|chacha|poly|blake|keccak|shake|urllib|ripemd|whirlpool|secp|prime|curve|rsa|dsa|ecdsa|hmac|crc|murmur|xx|siphash|n8n|y2k|nosql|cve|route)[-_]?\d{0,5}(?:[-_./][\w.-]{1,20}|[a-z]{0,3}\d{0,2})?|[a-z][-_]?\d{1,4}(?:[-_./][\w.-]{1,20}|[a-z]{0,2})?|[a-z]{2,12}(?:8|16|32|64|128|256|512)(?:[a-z]{2,3})?|armv\d\w{0,4})$/i;
const STANDARD = /^(?:[A-Z\d]{2,8}[-#])*(?:HMAC|SHA|CWE|CVE|PKCS|RFC|ISO|FIPS|AES|RSA)[-#]?[\w-]{0,16}=?$|^sha\d{1,3}=$|^[A-Z]{1,8}#\d+$|^X-[A-Z][\w-]{2,40}$|^\d{1,4}-[a-z]{2,10}$|^[a-z]\w*(?:\.\w+)*\.[A-Z][A-Z0-9_]{2,}$/;
const TYPE_NAME = /^(?:string|str|text|char|bytes?|int(?:eger)?|bool(?:ean)?|number|object|any|void|varchar\w*|nvarchar\w*|unknown|SecretStr|SecureString|Secret)$/i;

/** Strings that say where something is or what it is: a path of words, a file, an address, a header, a date, a colour, a pattern, a place to fill in. */
const PLACE = /^(?:[a-z][a-z0-9+.-]{1,20}:)?\/\/|^(?:\.{0,2}|~|@)\/|^(?:data|urn|mailto|tel|arn|blob|file):|^[\w@-]+(?:\/[\w.@:*{}[\]-]+)+\/?$|^[\w-]+(?:\.[\w-]+)+(?:\/[\w@.~-]+)+\/?$|^#[0-9a-f]{3,8}$|^[\w-]+\/[\w.+-]+$|^\\\\/i;
const FILE = /^\.env[\w.]{0,20}$|^[\w@.-]{1,80}\.(?:[cm]?[jt]sx?|json|ya?ml|pem|key|crt|cer|p12|pfx|jks|txt|py|rb|go|rs|php|java|kt|cs|html?|css|png|jpe?g|svg|gif|webp|pdf|csv|env|md|sql|sh|toml|ini|conf|cfg|xml|lock|log|local|com|org|net|io|dev|co|in)$/i;
const DATED = /^\d{1,4}([-/.:])\d{1,2}(?:\1\d{1,4})?(?:[T ][\d:.Z+-]{0,20})?$|^v?\d+(?:\.\d+){1,3}(?:-[\w.]+)?$|^\d+(?:\.\d+)?(?:px|r?em|ms|s|m|h|d|w|y|%|vh|vw|fr|deg|[kmgt]i?b?|x)$/i;
const MAIL = /^[^@\s:]+@[^@\s:]+\.[a-z]{2,}$/i;
/** Filled in by something else: `${x}`, `{{ x }}`, `<your-key>`, `%s`, `$1`, `:id`, `DB_PASSWORD`; or taken out already. */
const FILLED = /^\$?\{\{?[^{}]*\}?\}$|^<[^<>]*>$|^%[\w({]?[^%]{0,40}[sdvr)}%]?$|^\$\d{1,2}$|^:[a-z_]\w*$|^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$|^\[[^\]]*\]$|^[x*•.#_0-]{3,}$|\[secret\]|line withheld|\[removed/i;
const STAND_IN = /^(?:none|null|nil|undefined|true|false|yes|no|on|off|change[_-]?(?:me|this|it)|replace[_-]?me|todo|fixme|tbd|redacted|placeholder|(?:your|my|the|some|a)[_-][a-z_-]{2,40}|example|dummy|n\/a)$/i;
const CAMEL = /^[A-Za-z][a-z]+(?:[A-Z][a-z]+)+$|^[a-z]+[A-Z][A-Za-z]*$/;
/**
 * Three parts and more of one name (nine at most), a number among them: `authenticationMD5Password`, `OAuth2PasswordBearer`. A part is a word with or without
 * its capital, or two to five capitals. The parts are counted and not matched: a row of capitals comes apart in more ways than there is time to try.
 */
function isLongName(v: string): boolean {
  if (/^[A-Z]{2,4}[a-z]{3,20}\d$/.test(v)) return true;
  if (!/^(?:[a-z]{2,20}(?![a-z])\d{0,2}(?!\d))?(?:[A-Z]+(?![A-Z])[a-z]{0,20}(?![a-z])\d{0,2}(?!\d))+$/.test(v)) return false;
  let least = 0, most = 0;
  for (const m of v.matchAll(/([A-Z]+)([a-z]*)/g)) {
    // The last capital is the word's that follows it. The part the name begins with, a word or one to five capitals, is not counted.
    const word = m[2] ? 1 : 0, first = m.index === 0;
    const caps = m[1]!.length - word;
    if (first && word && !caps) continue;
    if (!first && caps === 1) return false;
    least += word + Math.ceil(Math.max(0, first ? caps - 5 : caps) / 5);
    most += word + Math.floor((first ? caps - 1 : caps) / 2);
  }
  return least <= 8 && most >= 2;
}
/** `checkUser2`, `OrderServiceV2Impl`, `getS3Url`. */
const CODE_NAME = /^(?:[a-z]{2,20}|[A-Z][a-z]{1,20})(?:[A-Z][a-z]{1,20}\d?(?![0-9])|[A-Z]\d{1,2}(?![0-9])){1,8}\d{0,2}$/;
const SIGN = /[!@#$%^&*+=?~]/;
/** A search pattern, and a thing reached through another (`data.token`): code between two strings looks like a string. */
const PATTERN = /\\{1,2}[sdwbSDWB]|\[\^?\\?\w-\\?\w|\{\d{1,5}(?:,\d{0,5})?\}|\(\?[:=!<]|\\u[0-9a-f]{4}|a-z|A-Z|0-9/;
const MEMBER = /^!?[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+[([]?$/;
const CALL = /[A-Za-z_$][\w$]*\([\w$]+[.(,)[]|[A-Za-z_$]\(\)|\)\.[a-z]|=>|\.(?:map|filter|slice|replace|test|toString)\(|\w\[\d\]!?$/;

const count = (v: string, re: RegExp): number => (v.match(re) ?? []).length;

/** What nobody writes as a word: capitals, small letters and digits in turns, or a sign among all three. */
function isWild(v: string): boolean {
  if (v.length < 8 || v.length > 400 || !/[a-z]/.test(v) || !/[A-Z]/.test(v) || !/\d/.test(v)) return false;
  if (/^[\w!@#$%^&*+=?~.-]+$/.test(v) === false || TERM.test(v)) return false;
  return count(v, /\d[A-Za-z]|[A-Za-z]\d/g) >= 3 || (/[!@#$%^&*?~]/.test(v) && !/^[$@#%&*]|[=+]/.test(v) && !/\$[a-z_{]/.test(v));
}
/** Digits inside it, or more than two behind a word, or capitals and digits, or a sign: `item12`, `grid-cols-2` and `3.12-slim` are none of them. */
export const isOdd = (v: string): boolean => /[!@#$%^&*~]/.test(v) ? /\d/.test(v) : /^[A-Za-z\d]+$/.test(v) && (/\d[A-Za-z]+\d|[A-Za-z]\d+[A-Za-z]{2}|[a-z][A-Za-z]{3,}\d{3,}$/.test(v)) && !/^(?:[0-9a-f]{6,8}|\d+[a-z]+)$/i.test(v);
/** Made up by somebody: letters with digits or with signs, and no term, version or numbered name. */
export function isMade(v: string): boolean {
  if (v.length < 6 || !/[A-Za-z]/.test(v) || TERM.test(v)) return /^\d[\d!@#$%^&*]{5,}$/.test(v) && SIGN.test(v);
  if (/\d/.test(v)) return !/^[A-Za-z]+(?:[-_.:][A-Za-z]+)+[-_.:]?v?\d{1,2}$|^[a-z]+(?:-[a-z0-9.]+)+$|^[a-z]\w*(?:\.\w+)+$/.test(v) && !(/^[A-Za-z]+\d$/.test(v) && COMMON.has(v.slice(0, -1).toLowerCase()));
  return /[A-Za-z]{2}/.test(v) && /[!@#$%^&*~]/.test(v) && !/^[@#$%&*:!]|[*%&]$|^\w+[!*]$/.test(v);
}

/** Words of a sentence about signing in, or of a label over a field that asks for a password. One of them, and it is no password of several words. */
const ABOUT = new RegExp([
  String.raw`pass(?:wor[dt]|phrase|code|key)|(?<!\p{L})(?:pwd|pin|otp|secrets?|tokens?|keys?|credentials?|log(?:in|ged)?|sign(?:ed|ing|in)?|auth\p{L}*|user(?:name)?s?|accounts?|e-?mail|characters?|chars?|letters|digits?|fields?|values?|strings?|column|config\p{L}*)(?!\p{L})`,
  String.raw`(?<!\p{L})(?:enter|type|choose|repeat|confirm\p{L}*|forg[eo]t\p{L}*|reset\p{L}*|show|hide|change[ds]?|creat\p{L}+|updat\p{L}+|provide\p{L}*|specif\p{L}+|set|new|current|minimum|maximum|least|required?s?|requires|optional|must|should|cannot|can't|could|couldn't|invalid|wrong|incorrect|missing|empty|expired|failed|unable|denied|does(?:n't)?|didn't|isn't|too|right)(?!\p{L})|^please|please\s(?:try|wait|contact|see|use)`,
  String.raw`kennwort|contrase|mot de passe|wachtwoord|senha|parola|has[lł]o|(?<!\p{L})(?:bitte|eingeben|introduce|ingrese|escriba|entrez|saisi\p{L}*|digite|inserisci|wprowad\p{L}*|voer)(?!\p{L})|парол|密码|密碼|パスワード|비밀번호`,
  // A command, a column's kind, a rule of a style sheet, a scope: words with a grammar of their own.
  String.raw`(?<!\p{L})(?:not null|varchar|insert into|from \w+ where|text-\w+|openid|read:\w+|write:\w+|https?)(?!\p{L})|^(?:select|echo|cat|node|npm|npx|openssl|grep|sudo)\s`,
].join("|"), "iu");
/** The most words, and characters, of a password that is a sentence. */
const PHRASE_WORDS = 8;
export const PHRASE_MAX = 100;
/** Several words given to a password's name: a password too, unless they speak of signing in or ask for one. */
export function isPhrase(v: string): boolean {
  if (v.length > PHRASE_MAX) return false;
  const words = v.split(/\s+/);
  return words.length >= 2 && words.length <= PHRASE_WORDS && !HOLE.test(v) && !ABOUT.test(v) && !/[<>{}|\\]|[=;]|^[-/.]|%[sd]|\w\(|\.{3}$|…$/.test(v) && words.filter((w) => /[\p{L}\d]/u.test(w)).length >= 2
    // `sm:flex p-2`, `--a b`, `a.b c.d`: several names of a program's.
    && !words.some((w) => /^--?\w|^\w+(?:[-:.]\w+)+$|^\w[^\W_]*_\w+$/.test(w));
}

/** No hash, no alphabet, no address: what a machine made to be secret, or a person who was told to. */
export const isMixedUp = (v: string): boolean => /^[\w!@$^&*+=.-]{8,200}$/.test(v) && !/^[0-9a-f]+$|abcd|1234/i.test(v) && isOdd(v) && isMachineMade(v, 10);

type Near = "given" | "paired" | "beside" | "alone";

// ----------------------------------------------------------- one value

/** The names a program of this text uses: a word in quotes that is one of them is that name. */
function namesIn(text: string, isCode: (at: number) => boolean): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?<![\w"'`$-])[A-Za-z_]\w{3,40}(?![\w"'`-])/g)) { if (isCode(m.index)) out.add(m[0]); if (out.size > 20_000) break; }
  return out;
}

export const QUOTE = /["'`]/;
/** How many characters one value may have. */
export const VALUE_MAX = 600;

export class Search {
  readonly out: Cover[] = [];
  /** Where the last value ended. */
  till = 0;
  private names: Set<string> | null = null;
  private readonly lang: string;
  private readonly words: boolean;

  /** A sentence of a model's: it speaks of the code, so a name of the code's stays in it. */
  private readonly told: boolean;

  constructor(path: string, private readonly text: string, private readonly bare: boolean, private readonly isCode: (at: number) => boolean) {
    this.lang = langOf(path);
    this.words = I18N_DIR.test(path);
    this.told = path === "";
  }

  /** In a file of settings or of words nothing is a name of the program's. */
  private isName(v: string): boolean { return !this.bare && (this.names ??= namesIn(this.text, this.isCode)).has(v); }

  /** Whether a whole value, with nothing around it, is to go. */
  private goes(v: string, near: Near, quoted: boolean): boolean {
    if (v.length < 3 || CALL.test(v) || /^\.[+*]\??\$?$|^[\w-]{0,60}=?%[sd]$/.test(v) || /abcdefgh|0123456789/i.test(v) || STANDARD.test(v) || FILLED.test(v) || STAND_IN.test(v) || TYPE_NAME.test(v) || (/^\^|\$$/.test(v) && PATTERN.test(v))) return false;
    if (PLACE.test(v) && !(near === "given" && count(v, /\//g) < 2 && !/^[.~@]?\//.test(v) && isMade(v.replace(/\//g, "")) && /[A-Z]/.test(v) && /\d/.test(v))) return false;
    if (FILE.test(v) && !(near === "given" && SIGN.test(v))) return false;
    if (near === "alone") return isWild(v) && !PATTERN.test(v);
    // The name said again, or another's: `config.get("auth.jwt.secret")`, `name="new-password"`.
    if (/^[a-z]{2,20}(?:[-_.:][a-z]{2,20})+$/.test(v) && /(?:password|passwd|secret|token|credentials?|key|login|auth)$/.test(v)) return false;
    if (near === "beside" || near === "paired") {
      if (quoted && /^\d{4,12}$/.test(v)) return v.length >= (near === "paired" ? 4 : 6) && !/^(?:19|20)\d\d$|0{3,}$/.test(v);
      if (DATED.test(v) || MAIL.test(v) || PATTERN.test(v) || MEMBER.test(v)) return false;
      if (this.told && !quoted && near === "beside" && CODE_NAME.test(v)) return false;
      if (isMade(v) || isWild(v)) return !(!quoted && /^[A-Za-z_]\w*(?:[([]|\.[A-Za-z_$])|^-/.test(v)) && (near === "paired" || !this.isName(v));
      return (quoted || near === "paired") && !this.words && /^(?:[a-z]{5,40}|[A-Z][a-z]{6,40}|[a-z]{3,20}(?:[-_.][a-z]{3,20}){2,6})$/.test(v) && !wordsOf(v).some((w) => COMMON.has(w)) && (near === "paired" || !this.isName(v));
    }
    const said = wordsOf(v);
    if (isMade(v) || isWild(v)) return true;
    if (this.words) return false;
    if (/^\d+$/.test(v)) return v.length >= 4;
    // The name said again ("db_password"), a field's name, a name of the program's.
    if (said.every((w) => COMMON.has(w) || w === "key" || w === "my" || w === "id" || w.length < 3) || TERM.test(v) || CAMEL.test(v)) return false;
    return !(this.isName(v) && !quoted) && v.length >= 4;
  }

  private put(from: number, to: number, sure = false): void { const v = this.text.slice(from, to); if (!v) return; this.till = to; this.out.push({ from, to, sure: sure && isMade(v) && this.strict(v), made: isMade(v) || isWild(v) }); }

  /** A value as it stands: whole, or the parts of it that are one. */
  value(from: number, to: number, near: Near, quote = "", sure = false): boolean {
    let a = from, b = to;
    while (a < b && /\s/.test(this.text[a]!)) a++;
    while (b > a && /\s/.test(this.text[b - 1]!)) b--;
    // A new line written out before or after it, and the letter a command takes it behind: `-px`.
    for (let m; (m = /^(?:\\[rnt]|-[pPaw](?=[^\s=-]{4}))/.exec(this.text.slice(a, a + 8)));) a += m[0].length;
    while (b - a > 2 && /\\[rnt]/.test(this.text.slice(b - 2, b))) b -= 2;
    if (b - a < 3 || b - a > VALUE_MAX) return false;
    const typed = /\{[A-Za-z]{2,12}\}$/.exec(this.text.slice(Math.max(a, b - 14), b));
    if (typed && b - a - typed[0].length >= 3 && this.text[b - typed[0].length - 1] !== "$") b -= typed[0].length;
    const v = this.text.slice(a, b);
    if (v.includes("\\n") && !/\s/.test(v)) {
      let at = a, any = false;
      for (const line of v.split("\\n")) { any = this.value(at, at + line.length, near, quote, sure) || any; at += line.length + 2; }
      return any;
    }
    const before = this.out.length;
    if (this.parts(v, a, near, quote, sure)) return this.out.length > before;
    const spaced = /\s/.test(v);
    if (!spaced && this.goes(v, near, quote !== "")) { this.put(a, b, sure); return true; }
    // Words, one of which can be the value: `The admin password is x`, `mysql -u root x`.
    if (spaced || /[,;|&()<>[\]{}=:]/.test(v)) {
      if (near === "given" && spaced && quote && !this.words && isPhrase(v)) { this.put(a, b); return true; }
      for (const m of v.matchAll(/[^\s,;|()<>[\]{}"'`]{4,300}/g)) this.word(m[0], a + m.index, near === "given" ? "beside" : near);
    }
    return this.out.length > before;
  }

  private strict(v: string): boolean {
    return v.length >= 6 && !CODE_NAME.test(v) && !isLongName(v) && !isStandIn(v) && !/\.\w{1,5}:\d{1,5}(?:-\d{1,5})?$|\d{4}-\d\d-\d\d|:\/\//.test(v) && !/^\.[+*]/.test(v) && !/%[sd]\b|^tag:/.test(v) && !/[(){}[\]\\<>|]|^[#@/!$&]|^[a-z_]\w*#[a-z_][\w.-]*$|^\d\*|^[a-z]+\d?[?&]/.test(v) && !STANDS_IN.test(v) && !MAIL.test(v) && !DATED.test(v) && ((/\d/.test(v) && /[A-Za-z]/.test(v)) || SIGN.test(v)) && !/^(?:[a-z]+[-_.:])+[a-z]*\d{0,3}$/i.test(v);
  }

  /** One bare word, with what stands around it in a sentence or a command taken off. */
  word(raw: string, at: number, near: Near, sure = false): void {
    let a = 0, b = raw.length;
    while (b > a && /[.,:;?)\]}>"'`]/.test(raw[b - 1]!)) b--;
    if (b === raw.length - 1 && raw[b] === "!" && !/\d/.test(raw)) b--;
    while (a < b && /[("'`<[{*]/.test(raw[a]!)) a++;
    let v = raw.slice(a, b);
    // `name=value`, `name:value`: the value alone.
    const cut = /^[\w.$%-]{1,80}?(?:=|:(?!\/\/))/.exec(v);
    if (cut && cut[0].length < v.length) { a += cut[0].length; v = raw.slice(a, b); }
    // `the secret is rejected`: said of it, and not the thing itself.
    if (SAID_OF.test(v) && !/[=:]\s{0,3}["'`*]{0,3}$/.test(this.text.slice(Math.max(0, at + a - 8), at + a))) return;
    if (this.goes(v, near, false)) this.put(at + a, at + b, sure);
  }

  /** The ways a string holds a value among other things. True: the string was one of those, and what had to go has gone. */
  private parts(v: string, at: number, near: Near, quote: string, sure: boolean): boolean {
    // The line of a drawing: `M12 3l7 3v5.5c0 4.4`.
    if (/^[Mm][\d.\s-]{1,12}[\s\d.,A-Za-z-]*$/.test(v) && !/[b-gi-km-pru-yB-GI-KM-PRU-Y]{2}/.test(v) && /\s/.test(v)) return true;
    if (/^mailto:/i.test(v)) return true;
    // `root:x@tcp(db:3306)/shop`, `amqp://u:x@host`: up to the last @ before the host.
    const login = /^((?:[a-z][a-z0-9+.:-]{0,30}:\/\/)?[^\s:@/"'`<>(){}]{0,80}:)([^\s]{1,300})@(?=[\w.*[$%{}<-]{0,120}(?:[(:/?]|$))/i.exec(v);
    if (login && !/^\d{1,5}(?:\/|$)/.test(login[2]!) && !(MAIL.test(v) && !login[2])) {
      const pw = login[2]!, from = at + login[1]!.length;
      if (!FILLED.test(pw) && !HOLE.test(pw) && !/^(?:pass(?:word)?|pwd|pw|secret|token)$/i.test(pw)) this.put(from, from + pw.length, true);
      return true;
    }
    // `${db.password:x}`, `${DB_PASSWORD:-x}`: what it falls back to.
    let some = false;
    for (const m of v.matchAll(/\$\{([\w.$-]{1,80}):[-=?]?([^{}]{1,200})\}/g)) {
      some = true;
      const near2: Near = nameOf(m[1]!.replace(/\./g, "_")) ? "given" : near === "given" ? "beside" : near;
      const from = at + m.index + 2 + m[1]!.length + m[0].slice(2 + m[1]!.length).search(/[^:=?-]/);
      if (this.goes(m[2]!, near2, true)) this.put(from, at + m.index + m[0].length - 1, near2 === "given");
    }
    if (some) return true;
    // A value that is put together with the program's own: what is written out of it.
    if (this.fills(v, quote)) {
      let last = 0;
      const piece = (a: number, b: number): void => { for (const m of v.slice(a, b).matchAll(/[^\s,;|()<>[\]{}"'`=:/]{6,300}/g)) this.word(m[0], at + a + m.index, near === "given" ? "beside" : near); };
      for (const m of v.matchAll(HOLES)) { piece(last, m.index); last = m.index + m[0].length; }
      piece(last, v.length);
      return true;
    }
    // `Server=x;Password=y;`, `user=x password=y`, `{"password":"y"}` inside a string.
    if (/[=:]/.test(v)) {
      for (const m of v.matchAll(/([\w.$-]{2,60})(["'`\\]{0,2}\s{0,2}[=:]\s{0,2}["'`\\]{0,2})([^\s;&"'`,<>]{3,300})/g)) {
        // Over more than one line it can be what stands between two strings.
        if (!nameOf(m[1]!.replace(/\./g, "_")) || (MEMBER.test(m[3]!) && v.includes("\n"))) continue;
        const from = at + m.index + m[1]!.length + m[2]!.length;
        if (this.goes(m[3]!, "given", true) && !HOLE.test(m[3]!)) { this.put(from, from + m[3]!.length, true); some = true; }
      }
    }
    return some && sure === false && near !== "given";
  }

  /** Whether something is filled into a string with these quotes. Between single ones most languages fill in nothing. */
  private fills(v: string, quote: string): boolean {
    if (quote === "'" && /^(?:TypeScript|JavaScript|Vue|Svelte|Astro|PHP|Ruby|Perl|Shell|Groovy)$/.test(this.lang)) return false;
    return HOLE.test(v);
  }
}
/** `${name}`, `#{call(x)}`, `{{ x }}`, `<%= x %>`, `%(x)s`: something that has a name. `${9z}` has none. */
const HOLES = /[$#]\{\s{0,4}[A-Za-z_$@(!][^{}]{0,200}\}|\{\{[^{}]{0,200}\}\}|<%[^%]{0,200}%>|\$\([^()]{0,200}\)|%\([\w.]{1,60}\)[sd]|\\\([^()]{0,100}\)/g;
export const HOLE = new RegExp(HOLES.source);
/** What is said of a password in a sentence, by how the word ends, and little words after it. */
const SAID_OF = /^(?:[a-z]{3,}(?:ed|ing|able|ible|[ts]ion|ment|ness)|[a-z]{3,}ly|ever|there|their|until|instead|others?|reads?|enough|already|here|good|bad|sent|gone|known|seen|held|healthy|broken|hidden|shown|found|about|between|again|also|both|either|neither|once|twice|today|later|alone|safe|weak|strong|short)$/;
/** Not told to the person: anyone sees that it is no real one. The reader is not shown it all the same. */
const STANDS_IN = /example|placeholder|change[_-]?(?:me|this|it)|your[_-]?|replace|dummy|redacted|insert|goes[_-]?here|x{3,}|\*{3,}|\.{3,}|0{6,}|\bfake\b|\bmock\b|\bsample\b|^(?:pass(?:word)?|secret|test|admin|user|root|demo)\d{0,4}$/i;
