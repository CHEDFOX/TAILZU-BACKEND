/**
 * IS THIS LITERAL A SECRET? The judging half of the safety-only secret rules (secrets.ts finds the literal, this file says what it is worth).
 *
 * A password a person made up is short and looks like a word, and so do most strings in a program. What tells them apart is where the word stands:
 * `ADMIN_PASSWORD = "letmein"` is one, `PASSWORD_LABEL = "Password"` and `t("forgot_password", "Forgot it?")` are not. So the name's own words are read
 * first (nameOf), then the value is weighed against them (isSecretValue). A stand-in that anyone can see is one ("changeme", "example", "${...}") never counts.
 *
 * Pure. Nothing here keeps or returns a value.
 */

/** Words and shapes that say: somebody else fills this in. */
const STAND_IN = /example|placeholder|change[_-]?(?:me|this|it)|your[_-]?|replace|dummy|redacted|insert|goes[_-]?here|todo|fixme|^\*\.|x{3,}|\*{3,}|•{2,}|…|\.{3,}|_{4,}|0{6,}|#{3,}|^-+$|not[_-]?a[_-]?real|\bfake\b|\bmock\b|\bsample\b|\[secret\]|line withheld/i;
const STAND_IN_WHOLE = /^(?:my[-_]?(?:password|passwd|pass|secret)|key[-_]\d{1,4}|none|null|nil|undefined|true|false|yes|no|on|off|empty|blank|unset|default|foo|bar|baz|test|testing|test[_-]?(?:key|token|secret|password)|string|str|text|value|n\/a|tbd|optional|required|hidden|masked|removed|some[_-]?(?:key|token|secret|password)|my[_-]?(?:token|key)|the[_-]?(?:key|token|secret|password)|a|b|c|x|y|z|abc|key|bearer|basic|jwt|env|vault|keychain)$/i;
/** `${X}`, `{{ x }}`, `<your-key>`, `$VAR`, `%s`, `@x@`, and the name of another setting (`JWT_SECRET`): the value comes from somewhere else. */
const FILLED_IN = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$|^SECRET$|\$\{|\$\(|\{\{|<%|#\{|%[sdv](?![a-z0-9])|%\(|%\{|^\$[A-Za-z_]|^<[^<>]*>$|^\{[^{}]*\}$|^\[[^\]]*\]$|^@[A-Z_]+@$|^%[A-Z_]+%$|^!(?:Ref|GetAtt|Sub|vault|reference)\b|^(?:vault|secret|op|ssm|sm|env|awssm|gcpsm|keyvault|file|arn|projects)[:/]{1,3}/;

/** The characters a value may have, written as ranges ("a-z0-9-"): what a key looks like, not one. */
const CHARACTERS = /^(?=.*(?:a-z|A-Z|0-9))(?:a-z|A-Z|0-9|a-f|A-F|[-_.+/])+$/;

/** Whether the value is no secret at all, whoever holds it. */
export const isStandIn = (v: string): boolean => {
  const t = v.trim();
  return t.length < 3 || FILLED_IN.test(t) || STAND_IN.test(t) || STAND_IN_WHOLE.test(t) || CHARACTERS.test(t) || new Set(t).size < 3 && !/^\d+$/.test(t);
};

/** Passwords that say nothing about whose they are: worth a word on a machine others can reach, not in a local setup. */
export const isDefaultWord = (v: string): boolean =>
  /^(?:pass(?:word|wd)?|pwd|secret|token|user(?:name)?|admin|root|postgres|mysql|mariadb|redis|mongo|rabbitmq|guest|minio(?:admin)?|elastic|sa|login|db|app|api[_-]?key|access[_-]?token)$/i.test(v);

export function entropy(s: string): number {
  const n = new Map<string, number>();
  for (const c of s) n.set(c, (n.get(c) ?? 0) + 1);
  let h = 0;
  for (const k of n.values()) h -= (k / s.length) * Math.log2(k / s.length);
  return h;
}

/** A long value made by a machine: letters and digits, enough variety. */
export const isMachineMade = (v: string, min = 16): boolean => v.length >= min && /[A-Za-z]/.test(v) && /\d/.test(v) && !/\s/.test(v) && entropy(v) >= 3;

// ----------------------------------------------------------------- the name

export type Family = "password" | "secret" | "token" | "key";
export interface SecretName {
  family: Family;
  /** The whole name in lower-case words: "adminPassword" is admin, password. */
  words: string[];
  /** Written as a constant or a setting: ADMIN_PASSWORD. */
  loud: boolean;
  /** Its first words say it is about a password (a button, a message, a field), not one. */
  about: boolean;
}

/** The words a name is made of. */
export const wordsOf = (name: string): string[] =>
  name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

const RUN_IN = /^(.*?)(password|passwd|passphrase|passcode|secret|token|credentials?|apikey|pwd|pass)s?$/;
const FAMILY: Readonly<Record<string, Family>> = {
  password: "password", passwd: "password", passphrase: "password", passcode: "password", pwd: "password", pass: "password", pw: "password",
  secret: "secret", credential: "secret", credentials: "secret", token: "token", key: "key", apikey: "key",
};
/** What may follow the word and leave the name a secret's: `password_1`, `JWT_SECRET_PROD`, `tokenValue`. */
const TAIL = /^(?:value|val|default|fallback|prod|production|live|dev|development|test|staging|stage|local|base64|b64|hex|raw|plain|plaintext|text|str|string|new|old|current|primary|secondary|main|v?\d{1,4}|env|key|seed)$/;
/** A key by that name is meant to be seen. */
const PUBLIC_KEY = /^(?:public|pub|anon|publishable|primary|foreign)$/;
/** A key to a lock, by the word before it. Any other ("cacheKey", "period_key") is more often a name something is kept under: only a value no person would write counts. */
const LOCK_KEY = /^(?:api|secret|private|signing|sign|signature|encryption|encrypt|decrypt|enc|aes|rsa|hmac|jwt|crypto|cipher|master|auth|admin|service|access|account|license|deploy|app|application|client|server|webhook|token|shared|role|bot|consumer|subscription|integration|partner|merchant|security|vault)$/;
const ABOUT = /^(?:request|reset|forgot|forget|change|confirm|confirmation|repeat|re|retype|show|hide|toggle|update|enter|verify|invalid|wrong|incorrect|missing|no|bad|weak|strong|has|is|with|without|need|needs|require|requires|required|get|set|use|on|handle|validate|check|create|recover|expired|expire|revoke|refresh|save|remove|delete|clear|max|min|num|count|total|next|prev|label|type|input|field|placeholder|error|empty|csrf|xsrf|page|stop|eos|bos|pad|unk|sep|mask|start|end)$/;

/** What a name says about its value, or null when it does not speak of a secret at its end. */
export function nameOf(name: string): SecretName | null {
  let words = wordsOf(name);
  while (words.length > 1 && TAIL.test(words[words.length - 1]!) && !(words[words.length - 1] === "key")) words = words.slice(0, -1);
  if (words[words.length - 1] === "value" || !words.length) return null;
  let last = words[words.length - 1]!;
  let family = FAMILY[last];
  if (!family) {
    const m = RUN_IN.exec(last);
    // "authtoken", "dbpassword", "clientsecret"; "compass" and "bypass" are words of their own.
    if (!m || !m[1] || (m[2] === "pass" && !/^(?:db|user|admin|root|my|sql|mysql|smtp|mail|ftp|redis|mongo|pg)$/.test(m[1]))) return null;
    words = [...words.slice(0, -1), m[1], m[2]!];
    last = m[2]!;
    family = FAMILY[last]!;
  }
  const before = words[words.length - 2] ?? "";
  if (family === "key" && words.some((w) => PUBLIC_KEY.test(w))) return null;
  if (family === "token" && /^(?:max|min|num|stop|eos|bos|pad|unk|sep|design|access)$/.test(before) && words.length === 2 && before !== "access") return null;
  return { family, words, loud: /^[A-Z][A-Z0-9_]*$/.test(name), about: words.slice(0, -1).some((w) => ABOUT.test(w)) || (family === "key" && last === "key" && !LOCK_KEY.test(before)) };
}

// ----------------------------------------------------------------- the value

/** An address, a path, a file, a type, a colour, a pattern, a class list: strings that hold digits and signs and are no secret. */
const OTHER_THING = /^(?:https?|wss?|ftp|data|urn|mailto|tel):|^(?:\.{0,2}\/|~\/|@\/|[A-Za-z]:\\)|\.(?:js|ts|tsx|jsx|json|ya?ml|pem|key|crt|cer|txt|py|rb|go|php|html?|css|png|jpe?g|svg|env|md|sql|sh|toml|ini|conf|local|com|org|net|io|dev)$|^#[0-9a-f]{3,8}$|^[a-z]+\/[a-z0-9.+-]+$|\\[dwsbu]|^\^|\$$|\.\*\.|\[\d*\*?\]|^v?\d+\.\d+(?:\.\d+)?$|^\d{4}-\d\d-\d\d|^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;
const ALGO = /^(?:sha|hs|rs|es|ps|md|aes|ed|x|p|oauth|base|utf|latin|iso|argon|rfc|pbkdf)[-_]?\d[\w-]*$/i;
/** What the word means elsewhere: `fetch(u, { credentials: "include" })`; the number of a thing (`1.2.840.113549`); a place in a page (`pwd#module-pwd`); where a program runs. */
const NO_VALUE = /^(?:include|omit|same-origin|localhost)$|^\d+(?:\.\d+){2,}$|^[a-z_]\w*#[a-z_][\w.-]*$/i;
/** What a reader of programs calls a piece: `?InterpolationInJSX`, `<EndOfFile`. */
const KIND_OF = /^[?<@#$]?[A-Z][a-z]+(?:[A-Z]+[a-z]*){1,8}>?$/;
/** One word, or words joined by one sign, as a program names things: "reset-password", "auth.token", "accessToken". */
const SLUG = /^[A-Za-z]+(?:[-_.:/ ][A-Za-z]+)*(?:[-_.]?v?\d{1,2})?$/;
const camel = (v: string): boolean => /^[A-Za-z][a-z]+(?:[A-Z][a-z]+)+\d{0,2}$/.test(v);

/** Letters with digits, or a sign no name has, or capitals where a name has none. */
const isMixed = (v: string): boolean => /[A-Za-z]/.test(v) && (/\d/.test(v) || /[!@#$%^&*+=?~]/.test(v)) || /\d/.test(v) && /[!@#$%^&*+=?~]/.test(v)
  || (/[a-z]/.test(v) && /[A-Z]/.test(v) && !camel(v) && !/^[A-Z][a-z]+$/.test(v) && !/[-_. ]/.test(v) && v.length >= 8);

/** What stands around the name when a value only says the name: "a secret value", "your password". */
const SAID_ABOUT = /^(?:my|your|the|an?|new|old|this|value|here)$/;

/**
 * How sure the place is that what stands there is the value itself.
 *   set      set to the name with a sign of its own, compared to it, or its fallback: a plain word counts
 *   given    a field by that name: a plain word counts when the name is a setting's, or has a word of its own before "password"
 *   loose    anything near the name (an argument, a query, an unquoted line): only what looks like a made-up password or a machine's
 */
export type Standing = "set" | "given" | "loose";

/** Whether a literal, standing where it does under this name, is a secret. */
export function isSecretValue(name: SecretName, value: string, standing: Standing, o: { words?: boolean } = {}): boolean {
  const v = value.trim();
  const given = standing !== "loose";
  if (isStandIn(v) || v.length > 4_000) return false;
  const said = wordsOf(v);
  // "password", "db_password", "jwtSecret": the name said again.
  if (said.length && said.every((w) => name.words.includes(w) || FAMILY[w] !== undefined || SAID_ABOUT.test(w) || /^\d$/.test(w))) return name.family === "password" && given && name.loud && /\d{2,}/.test(v);
  if (/\s/.test(v)) {
    // Words with spaces are a label or a sentence, except the lower-case phrase a session is signed with.
    if (!given || o.words || name.about || /[.:?!,]$|^[A-Z]/.test(v) || v.length > 60) return false;
    const n = v.split(/\s+/).length;
    return n <= 5 && (name.family === "secret" ? n >= 2 : /\d/.test(v) && name.family === "password");
  }
  if (OTHER_THING.test(v) || ALGO.test(v) || NO_VALUE.test(v) || KIND_OF.test(v)) return false;
  if (name.family === "token" || name.family === "key") {
    const min = name.family === "key" ? 12 : 10;
    if (SLUG.test(v) && said.length > 1) return false;
    if (name.family === "key" && name.about) return /^[A-Za-z0-9+/=_-]{20,}$/.test(v) && (v.match(/\d/g) ?? []).length >= 3 && isMachineMade(v, 20);
    return isMachineMade(v, min) || (given && !name.about && name.words.length > 1 && v.length >= 8 && isMixed(v) && !SLUG.test(v));
  }
  if (/^\d+$/.test(v)) return name.family === "password" && given && !name.about && v.length >= 4;
  const strong = v.length >= 6 && isMixed(v) && !(SLUG.test(v) && said.some((w) => FAMILY[w] !== undefined && name.about));
  if (o.words) return strong && v.length >= 12 && /\d/.test(v);
  if (strong) return !name.about || isMachineMade(v, 12) || /[!@#$%^&*]/.test(v);
  // A plain word: only where a value is what stands there, and the name is a particular one's.
  return given && !name.about && v.length >= 4 && !camel(v) && (standing === "set" || name.loud || name.words.length > 1);
}
