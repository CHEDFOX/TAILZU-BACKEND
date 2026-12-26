/**
 * LANGUAGES, AS PEOPLE AND FILES NAME THEM: "hindi", "hi", "pt-BR", "Brazilian Portuguese", values-pt-rBR, zh_Hans.
 *
 *   languageOf(words)     a language as a person or a model said it, to its tag (BCP 47), or null
 *   languagesIn(text)     the languages a request names, in order, and the words left once they are taken out
 *   nameOf(tag)           its English name, for a prompt or a plan
 *   sameLanguage(a, b)    whether two spellings are one locale (pt_BR, pt-br, pt-rBR)
 *   countForms(tag)       the plural forms the language counts with (CLDR, from the runtime's own Intl)
 *   isRtl(tag)            written right to left
 *   scriptOf(tag)         the script its words must be in, where that can be told from another language's
 */
export type PluralForm = "zero" | "one" | "two" | "few" | "many" | "other";
export const FORMS: readonly PluralForm[] = ["zero", "one", "two", "few", "many", "other"];

const NAMES: Record<string, string> = {
  af: "Afrikaans", am: "Amharic", ar: "Arabic", as: "Assamese", az: "Azerbaijani", be: "Belarusian", bg: "Bulgarian", bn: "Bengali", bs: "Bosnian", ca: "Catalan",
  cs: "Czech", cy: "Welsh", da: "Danish", de: "German", el: "Greek", en: "English", es: "Spanish", et: "Estonian", eu: "Basque", fa: "Persian", fi: "Finnish",
  fil: "Filipino", fr: "French", ga: "Irish", gl: "Galician", gu: "Gujarati", he: "Hebrew", hi: "Hindi", hr: "Croatian", hu: "Hungarian", hy: "Armenian",
  id: "Indonesian", is: "Icelandic", it: "Italian", ja: "Japanese", ka: "Georgian", kk: "Kazakh", km: "Khmer", kn: "Kannada", ko: "Korean", lo: "Lao",
  lt: "Lithuanian", lv: "Latvian", mk: "Macedonian", ml: "Malayalam", mn: "Mongolian", mr: "Marathi", ms: "Malay", my: "Burmese", nb: "Norwegian", ne: "Nepali",
  nl: "Dutch", or: "Odia", pa: "Punjabi", pl: "Polish", pt: "Portuguese", ro: "Romanian", ru: "Russian", si: "Sinhala", sk: "Slovak", sl: "Slovenian",
  sq: "Albanian", sr: "Serbian", sv: "Swedish", sw: "Swahili", ta: "Tamil", te: "Telugu", th: "Thai", tr: "Turkish", uk: "Ukrainian", ur: "Urdu",
  ast: "Asturian", br: "Breton", ckb: "Central Kurdish", eo: "Esperanto", ha: "Hausa", ig: "Igbo", kok: "Konkani", ku: "Kurdish", ky: "Kyrgyz", lb: "Luxembourgish",
  mai: "Maithili", mg: "Malagasy", mt: "Maltese", ps: "Pashto", rw: "Kinyarwanda", sd: "Sindhi", so: "Somali", tg: "Tajik", tk: "Turkmen", tt: "Tatar", ug: "Uyghur", xh: "Xhosa", yo: "Yoruba",
  uz: "Uzbek", vi: "Vietnamese", zh: "Chinese", zu: "Zulu",
};
/** Names a person uses for a language that are not its English name above, and the regional ones worth a tag of their own. */
const ALIASES: Record<string, string> = {
  "brazilian portuguese": "pt-BR", "portuguese brazil": "pt-BR", "european portuguese": "pt-PT", "simplified chinese": "zh-Hans", "chinese simplified": "zh-Hans",
  "traditional chinese": "zh-Hant", "chinese traditional": "zh-Hant", mandarin: "zh-Hans", "mexican spanish": "es-MX", "latin american spanish": "es-419",
  "canadian french": "fr-CA", "british english": "en-GB", "american english": "en-US", farsi: "fa", tagalog: "fil", norsk: "nb", "norwegian bokmal": "nb", bangla: "bn", oriya: "or",
  flemish: "nl-BE", castilian: "es-ES", hinglish: "hi-Latn",
};
/** Codes files still use for a language whose tag has changed. */
const OLD: Record<string, string> = { iw: "he", in: "id", no: "nb", tl: "fil" };
/** Codes that are also everyday English words: read as a language only when they stand in a list of languages, never inside a sentence. */
const WORDS = new Set(["am", "as", "be", "is", "it", "my", "no", "in", "or", "id", "he", "et", "so", "ms", "pa", "fi", "sq", "to", "el", "ha", "ps", "mt", "br"]);

/** What each calls itself: "español", "हिन्दी", "日本語". Not Indonesian, whose name for itself is the country's. */
const OWN = Object.keys(NAMES).flatMap((c): Array<readonly [string, string]> => {
  try { const n = new Intl.DisplayNames([c], { type: "language" }).of(c)?.toLowerCase(); return n && n !== c && c !== "id" ? [[n, c]] : []; } catch { return []; }
});
const BY_NAME = new Map<string, string>([...OWN, ["हिंदी", "hi"], ...Object.entries(NAMES).map(([c, n]) => [n.toLowerCase(), c] as const), ...Object.entries(ALIASES)]);

const LONGEST = [...BY_NAME.keys()].sort((a, b) => b.length - a.length);
/** One of the names, whole, at the start of what is left. */
const NAMED = new RegExp(`^(${LONGEST.join("|")})(?![\\p{L}\\p{M}])`, "iu");

/** A tag in its usual spelling: pt_br, pt-rBR and PT-BR are pt-BR. Null when it is not a language this knows. */
export function tagOf(raw: string): string | null {
  const bits = raw.trim().replace(/^b\+/, "").split(/[-_+]/).filter(Boolean);
  let lang = (bits.shift() ?? "").toLowerCase();
  lang = OLD[lang] ?? lang;
  if (!NAMES[lang] || bits.length > 2) return null;
  const rest: string[] = [];
  for (const b of bits) {
    if (/^[a-z]{4}$/i.test(b)) rest.push(b[0]!.toUpperCase() + b.slice(1).toLowerCase());
    else if (/^r[a-z]{2}$/i.test(b)) rest.push(b.slice(1).toUpperCase());
    else if (/^(?:[a-z]{2}|\d{3})$/i.test(b)) rest.push(b.toUpperCase());
    else return null;
  }
  return [lang, ...rest].join("-");
}

export function languageOf(words: string): string | null {
  const w = words.trim().toLowerCase().replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  if (!w) return null;
  return BY_NAME.get(w) ?? tagOf(w);
}

/**
 * The languages a request names, and what is left of it. Codes are read from the list a command opens with ("hi, es, pt-BR only settings"); names are read
 * anywhere ("make the settings screen Tamil"). A code that is also an English word ("my", "it") counts only beside a comma or an "and", or alone.
 */
export function languagesIn(text: string): { languages: string[]; rest: string } {
  const found = new Set<string>();
  let rest = ` ${text.trim()} `;
  // The opening list: "hi, es", "hi es pt-BR", "Hindi, ar". It ends at the first word that is neither a language's name nor its code.
  let i = /^\s*(?:(?:in)?to\s+)?/i.exec(rest)![0].length;
  let end = 0;
  let between = "";
  for (;;) {
    const name = NAMED.exec(rest.slice(i))?.[1];
    const code = name ? undefined : /^[A-Za-z]{2,3}(?:[-_][A-Za-z\d]{2,4}){0,2}(?![\p{L}\p{M}\d_-])/u.exec(rest.slice(i))?.[0];
    const word = name ?? code;
    const tag = name ? BY_NAME.get(name.toLowerCase())! : code ? tagOf(code) : null;
    if (!word || !tag) break;
    const listed = /(?:[,&]|\band)\s*$/i.test(between) || /^\s*(?:[,&]|and\b|$)/i.test(rest.slice(i + word.length));
    if (code && WORDS.has(code.toLowerCase()) && !listed) break;
    found.add(tag);
    end = i + word.length;
    between = /^(?:\s*[,&]\s*(?:and\s+)?|\s+and\s+|\s+)?/i.exec(rest.slice(end))![0];
    if (!between) break;
    i = end + between.length;
  }
  if (end) rest = ` ${rest.slice(end)}`;
  // Names, longest first, so "Brazilian Portuguese" is not read as "Portuguese". Where each stood keeps their order.
  const at: Array<{ i: number; tag: string }> = [];
  for (const name of LONGEST) {
    const re = new RegExp(`(^|[^\\p{L}])${name}(?=$|[^\\p{L}])`, "giu");
    rest = rest.replace(re, (all, before: string, i: number) => { at.push({ i, tag: BY_NAME.get(name)! }); return `${before}${" ".repeat(all.length - before.length)}`; });
  }
  for (const a of at.sort((x, y) => x.i - y.i)) found.add(a.tag);
  const words = rest.replace(/\s+/g, " ").trim().replace(/^(?:(?:,|&|and|in|into|to|for|the)(?:\s+|$))+/i, "").split(" ");
  while (words.length && /^(?:,|&|and|in|into|to|for)$/i.test(words.at(-1)!)) words.pop();
  rest = words.join(" ").replace(/\s+,/g, ",").replace(/,(?:\s*,)+/g, ",").replace(/^[\s,:;.-]+|(?<![\s,:;-])[\s,:;-]+$/g, "").trim();
  return { languages: [...found], rest };
}

const REGIONS: Record<string, string> = { "pt-BR": "Brazilian Portuguese", "pt-PT": "European Portuguese", "zh-Hans": "Simplified Chinese", "zh-CN": "Simplified Chinese", "zh-Hant": "Traditional Chinese", "zh-TW": "Traditional Chinese (Taiwan)", "zh-HK": "Traditional Chinese (Hong Kong)", "es-419": "Latin American Spanish", "hi-Latn": "Hinglish (Hindi in Latin letters, as people text)" };
export function nameOf(tag: string): string {
  const t = tagOf(tag) ?? tag;
  if (REGIONS[t]) return REGIONS[t]!;
  const [lang, ...rest] = t.split("-");
  const name = NAMES[lang!] ?? t;
  return rest.length ? `${name} (${rest.join(", ")})` : name;
}

export const sameLanguage = (a: string, b: string): boolean => (tagOf(a) ?? a).toLowerCase() === (tagOf(b) ?? b).toLowerCase();

const formsKept = new Map<string, PluralForm[]>();
/** The forms its whole numbers need, in CLDR's order, "other" always the last. A form only a fraction or a million takes is not asked for (French "many"). */
export function countForms(tag: string): PluralForm[] {
  const key = tagOf(tag) ?? tag;
  const had = formsKept.get(key);
  if (had) return had;
  const seen = new Set<PluralForm>(["other"]);
  try {
    const rules = new Intl.PluralRules(key);
    for (let n = 0; n <= 200; n += 1) seen.add(rules.select(n) as PluralForm);
  } catch { seen.add("one"); }
  const forms = FORMS.filter((f) => seen.has(f));
  formsKept.set(key, forms);
  return forms;
}

/** The first whole numbers that take a form, at most `max`: 2, 3, 4 for Russian's "few". None for one only fractions take. */
export function numbersFor(tag: string, form: PluralForm, max: number): number[] {
  const out: number[] = [];
  try { const rules = new Intl.PluralRules(tagOf(tag) ?? tag); for (let n = 0; n <= 120 && out.length < max; n += 1) if (rules.select(n) === form) out.push(n); } catch { /* a language the runtime does not know */ }
  return out;
}

const RTL = new Set(["ar", "ckb", "fa", "he", "ps", "sd", "ug", "ur"]);
export const isRtl = (tag: string): boolean => RTL.has((tagOf(tag) ?? tag).split("-")[0]!);

const INDIC = new Set(["kok", "mai", "sd", "as", "bn", "gu", "hi", "kn", "ml", "mr", "ne", "or", "pa", "ta", "te", "ur"]);
export const isIndic = (tag: string): boolean => INDIC.has((tagOf(tag) ?? tag).split("-")[0]!);

const SCRIPTS: Record<string, RegExp> = {
  ckb: /\p{Script=Arabic}/u, ps: /\p{Script=Arabic}/u, sd: /\p{Script=Arabic}/u, ug: /\p{Script=Arabic}/u, mai: /\p{Script=Devanagari}/u, kok: /\p{Script=Devanagari}/u,
  ky: /\p{Script=Cyrillic}/u, tg: /\p{Script=Cyrillic}/u, tt: /\p{Script=Cyrillic}/u,
  ar: /\p{Script=Arabic}/u, fa: /\p{Script=Arabic}/u, ur: /\p{Script=Arabic}/u, he: /\p{Script=Hebrew}/u, hi: /\p{Script=Devanagari}/u, mr: /\p{Script=Devanagari}/u,
  ne: /\p{Script=Devanagari}/u, bn: /\p{Script=Bengali}/u, as: /\p{Script=Bengali}/u, gu: /\p{Script=Gujarati}/u, pa: /\p{Script=Gurmukhi}/u, ta: /\p{Script=Tamil}/u,
  te: /\p{Script=Telugu}/u, kn: /\p{Script=Kannada}/u, ml: /\p{Script=Malayalam}/u, or: /\p{Script=Oriya}/u, si: /\p{Script=Sinhala}/u, th: /\p{Script=Thai}/u,
  lo: /\p{Script=Lao}/u, km: /\p{Script=Khmer}/u, my: /\p{Script=Myanmar}/u, ka: /\p{Script=Georgian}/u, hy: /\p{Script=Armenian}/u, am: /\p{Script=Ethiopic}/u,
  el: /\p{Script=Greek}/u, ru: /\p{Script=Cyrillic}/u, uk: /\p{Script=Cyrillic}/u, bg: /\p{Script=Cyrillic}/u, be: /\p{Script=Cyrillic}/u, mk: /\p{Script=Cyrillic}/u,
  ko: /\p{Script=Hangul}/u, zh: /\p{Script=Han}/u, ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
};
/** Null for a language in Latin letters, one written in more than one script (Serbian), or a tag that names Latin itself (hi-Latn, pa-Arab). */
export function scriptOf(tag: string): RegExp | null {
  const [lang, second] = (tagOf(tag) ?? tag).split("-");
  if (second && /^[A-Z][a-z]{3}$/.test(second) && lang !== "zh") return null;
  return SCRIPTS[lang!] ?? null;
}
