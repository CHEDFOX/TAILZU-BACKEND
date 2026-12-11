/**
 * TALK'S QUICK ROAD: A WHOLE MESSAGE THAT IS ONE PLAIN MONEY STATEMENT OR QUESTION, READ BY RULES.
 *
 * "I lent Rahul 500", "Rahul ne 200 wapas diye", "how much does Rahul owe me?" need no model: the words say exactly one thing.
 * Reading them here makes the answer instant, free and exact, and keeps a person's money line out of any prompt. The rules are
 * strict on purpose. Anything compound ("and", "also", "remind me", "tomorrow"), anything that is two sentences, a keep that is
 * a question, a name that is a pronoun or a common word, and anything these patterns do not match whole, is null, and the bot
 * answers as it always did. "gave Rahul 500" is null too: a gift or a loan, and only the person knows which.
 *
 * English and Hinglish in Latin script. Each form is one small named pattern, tried in order; the first that matches the whole
 * message decides.
 */
import { personKey, readAmount, secretLike } from "./words.js";

export type Quick =
  | { t: "keep"; person: string; way: "lent" | "borrowed" | "got_back" | "paid_back"; amount?: { minor: number; currency: string }; what?: string }
  | { t: "ask"; ask: "with" | "owed_to_me" | "i_owe" | "all"; person?: string };

const MAX_WORDS = 16;
const WHAT_MAX = 80;

/** Words that are never a person's name here: pronouns, "everyone", and the nouns money is spent on. */
const NOT_NAMES = new Set([
  "i", "me", "my", "mine", "you", "your", "we", "us", "our", "he", "she", "him", "her", "his", "hers", "they", "them", "their", "it",
  "this", "that", "these", "those", "someone", "somebody", "anyone", "anybody", "everyone", "everybody", "nobody", "people", "who",
  "whom", "what", "how", "much", "many", "money", "all", "anything", "something", "in", "total", "the", "a", "an", "of", "to", "for",
  "dinner", "lunch", "breakfast", "food", "rent", "ticket", "tickets", "taxi", "cab", "movie", "groceries", "bill", "coffee", "chai",
  "trip", "gift", "fuel", "petrol", "drinks", "party", "pizza", "uber", "ola", "recharge", "booking", "hotel", "flight", "train",
  "bus", "auto", "salary", "loan", "cash", "me", "back", "again", "also", "and", "or",
]);

/** Said alongside a second thing, or not a plain statement at all. */
const COMPOUND = /\b(?:and|also|or|but|then|remind\w*|reminder|tomorrow|today|tonight|yesterday|please|pls|because|if|when|next|every|daily|weekly|monthly|aur|bhi|kal|ya)\b/i;

const NAME = "[\\p{L}]+(?:['’-][\\p{L}]+)*(?:\\s+[\\p{L}]+(?:['’-][\\p{L}]+)*)?";
const WORD1 = "[\\p{L}]+";
const AMT =
  "(?:[₹$€£]\\s?|(?:rs|inr|usd|eur|gbp)\\.?\\s?)?\\d[\\d,]*(?:\\.\\d+)?(?:\\s?(?:k|lakhs?|lacs?|crores?|cr)\\b)?(?:\\s?(?:rs|rupees?|rupaye|inr|dollars?|usd|euros?|eur|pounds?|gbp)\\b)?";
const FOR = `(?:\\s+for\\s+(?<w>.{1,${WHAT_MAX}}))?`;

// Hinglish pieces
const UDHAAR = "(?:udhaar|udhar|uddhar|udhari)";
const WAPAS = "(?:wapas|vapas|wapis|vapis)";
const GAVE = "(?:de\\s+diy[ea]|diy[ea]|di|de\\s+di)";
const DID = "(?:kar\\s+diy[ea]|kar\\s+di|kiy[ea]|de\\s+diy[ea]|diy[ea]|de\\s+di|di|lauta\\s+diy[ea])";
const TOOK = "(?:le\\s+liy[ea]|le\\s+li|liy[ea]|li)";
const LENE = "lene\\s+(?:hai|hain|hein|he|h)";
const DENE = "dene\\s+(?:hai|hain|hein|he|h)";

/** A pattern with {P} (a person), {A} (an amount) and {FOR} (an optional "for dinner") filled in. */
function rx(src: string): RegExp {
  const full = src.replace("{P}", `(?<p>${NAME})`).replace("{P1}", `(?<p>${WORD1})`).replace("{A}", `(?<a>${AMT})`).replace("{FOR}", FOR);
  return new RegExp(`^${full}$`, "iu");
}

type Keep = Extract<Quick, { t: "keep" }>;
type Way = Keep["way"];
interface Rule { name: string; re: RegExp; make: (g: Record<string, string | undefined>) => Quick | null }

const keep = (way: Way, amountNeeded = true) => (g: Record<string, string | undefined>): Quick | null => {
  const person = cleanName(g["p"]);
  if (!person) return null;
  let amount: Keep["amount"];
  if (g["a"]) {
    const a = readAmount(g["a"]);
    if (!a) return null;
    amount = a;
  } else if (amountNeeded) return null;
  const what = cleanWhat(g["w"]);
  if (what === null) return null;
  return { t: "keep", person, way, ...(amount ? { amount } : {}), ...(what ? { what } : {}) };
};

const ask = (kind: "with" | "owed_to_me" | "i_owe" | "all", named = false) => (g: Record<string, string | undefined>): Quick | null => {
  if (!named) return { t: "ask", ask: kind };
  const person = cleanName(g["p"]);
  return person ? { t: "ask", ask: kind, person } : null;
};

/** A name fit to keep: one or two words, none a pronoun or a thing; else null. */
function cleanName(raw: string | undefined): string | null {
  const name = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!name || name.length > 60) return null;
  const tokens = name.toLowerCase().split(" ");
  if (tokens.some((t) => NOT_NAMES.has(t))) return null;
  if (!personKey(name)) return null;
  return name;
}

/** What it was for: empty is fine (undefined); too long, or secret, is a "no" (null). */
function cleanWhat(raw: string | undefined): string | undefined | null {
  if (raw === undefined) return undefined;
  const w = raw.replace(/\s+/g, " ").trim();
  if (!w) return undefined;
  if (w.length > WHAT_MAX || secretLike(w)) return null;
  return w;
}

const RULES: Rule[] = [
  // ---- lent: they owe me
  { name: "I lent P A", re: rx("(?:i\\s+)?(?:lent|loaned)\\s+{P}\\s+{A}{FOR}"), make: keep("lent") },
  { name: "lent A to P", re: rx("(?:i\\s+)?(?:lent|loaned)\\s+{A}\\s+to\\s+{P}{FOR}"), make: keep("lent") },
  { name: "P owes me A", re: rx("{P}\\s+owes\\s+me\\s+{A}{FOR}"), make: keep("lent") },
  { name: "P has to pay me A", re: rx("{P}\\s+(?:has|have|needs|need)\\s+to\\s+pay\\s+me\\s+{A}{FOR}"), make: keep("lent") },
  { name: "I paid A for P", re: rx("(?:i\\s+)?paid\\s+{A}\\s+for\\s+{P1}(?:['’]s\\s+(?<w>[\\p{L}]+(?:\\s+[\\p{L}]+)?))?"), make: keep("lent") },
  { name: "P ko A udhaar diye", re: rx(`{P}\\s+ko\\s+{A}\\s+${UDHAAR}\\s+${GAVE}`), make: keep("lent") },
  { name: "P se A lene hai", re: rx(`{P}\\s+se\\s+{A}\\s+${LENE}`), make: keep("lent") },
  // ---- borrowed: I owe
  { name: "I owe P A", re: rx("i\\s+owe\\s+{P}\\s+{A}{FOR}"), make: keep("borrowed") },
  { name: "I have to pay P A", re: rx("i\\s+(?:have|need|must)\\s+to\\s+pay\\s+{P}\\s+{A}{FOR}"), make: keep("borrowed") },
  { name: "I borrowed A from P", re: rx("i\\s+borrowed\\s+{A}\\s+from\\s+{P}{FOR}"), make: keep("borrowed") },
  { name: "P lent me A", re: rx("{P}\\s+(?:lent|loaned)\\s+me\\s+{A}{FOR}"), make: keep("borrowed") },
  { name: "P paid A for me", re: rx("{P}\\s+paid\\s+{A}\\s+for\\s+me"), make: keep("borrowed") },
  { name: "P se A udhaar liye", re: rx(`{P}\\s+se\\s+{A}\\s+${UDHAAR}\\s+${TOOK}`), make: keep("borrowed") },
  { name: "P ne mujhe A udhaar diye", re: rx(`{P}\\s+ne\\s+(?:mujhe|mujhko)\\s+{A}\\s+${UDHAAR}\\s+${GAVE}`), make: keep("borrowed") },
  { name: "P ko A dene hai", re: rx(`{P}\\s+ko\\s+{A}\\s+${DENE}`), make: keep("borrowed") },
  // ---- got_back: they paid me back
  { name: "P paid me back A", re: rx("{P}\\s+(?:has\\s+)?paid\\s+me\\s+back(?:\\s+{A})?{FOR}"), make: keep("got_back", false) },
  { name: "P paid back A", re: rx("{P}\\s+(?:has\\s+)?paid\\s+back\\s+{A}{FOR}"), make: keep("got_back") },
  { name: "P repaid me A", re: rx("{P}\\s+(?:has\\s+)?repaid\\s+me(?:\\s+{A})?{FOR}"), make: keep("got_back", false) },
  { name: "P returned A", re: rx("{P}\\s+(?:has\\s+)?returned\\s+{A}(?:\\s+to\\s+me)?{FOR}"), make: keep("got_back") },
  { name: "P gave me back A", re: rx("{P}\\s+gave\\s+me\\s+back\\s+{A}{FOR}"), make: keep("got_back") },
  { name: "P gave back A", re: rx("{P}\\s+gave\\s+back\\s+{A}{FOR}"), make: keep("got_back") },
  { name: "got A back from P", re: rx("(?:i\\s+)?got\\s+{A}\\s+back\\s+from\\s+{P}{FOR}"), make: keep("got_back") },
  { name: "P ne A wapas diye", re: rx(`{P}\\s+ne\\s+{A}\\s+${WAPAS}\\s+${DID}`), make: keep("got_back") },
  { name: "P ne mujhe A wapas diye", re: rx(`{P}\\s+ne\\s+(?:mujhe|mujhko)\\s+{A}\\s+${WAPAS}\\s+${DID}`), make: keep("got_back") },
  // ---- paid_back: I paid them back
  { name: "I paid P back A", re: rx("(?:i\\s+)?paid\\s+{P}\\s+back(?:\\s+{A})?{FOR}"), make: keep("paid_back", false) },
  { name: "I paid back P A", re: rx("(?:i\\s+)?paid\\s+back\\s+{P}(?:\\s+{A})?{FOR}"), make: keep("paid_back", false) },
  { name: "I paid back A to P", re: rx("(?:i\\s+)?paid\\s+back\\s+{A}\\s+to\\s+{P}{FOR}"), make: keep("paid_back") },
  { name: "I returned A to P", re: rx("(?:i\\s+)?returned\\s+{A}\\s+to\\s+{P}{FOR}"), make: keep("paid_back") },
  { name: "I gave P back A", re: rx("(?:i\\s+)?gave\\s+{P}\\s+back\\s+{A}{FOR}"), make: keep("paid_back") },
  { name: "I gave back A to P", re: rx("(?:i\\s+)?gave\\s+back\\s+{A}\\s+to\\s+{P}{FOR}"), make: keep("paid_back") },
  { name: "P ko A wapas diye", re: rx(`{P}\\s+ko\\s+{A}\\s+${WAPAS}\\s+${DID}`), make: keep("paid_back") },
  // ---- asks about one person
  { name: "how much does P owe me", re: rx("how\\s+much\\s+(?:money\\s+)?(?:does|did)\\s+{P}\\s+owe\\s+me"), make: ask("with", true) },
  { name: "how much do I owe P", re: rx("how\\s+much\\s+(?:money\\s+)?do\\s+i\\s+owe\\s+{P}"), make: ask("with", true) },
  { name: "what does P owe me", re: rx("what\\s+does\\s+{P}\\s+owe\\s+me"), make: ask("with", true) },
  { name: "what do I owe P", re: rx("what\\s+do\\s+i\\s+owe\\s+{P}"), make: ask("with", true) },
  { name: "does P owe me anything", re: rx("does\\s+{P}\\s+owe\\s+me\\s+(?:anything|any\\s+money|money)"), make: ask("with", true) },
  { name: "do I owe P anything", re: rx("do\\s+i\\s+owe\\s+{P}\\s+(?:anything|any\\s+money|money)"), make: ask("with", true) },
  { name: "my balance with P", re: rx("(?:what(?:['’]s|\\s+is)\\s+|show\\s+)?(?:my\\s+)?balance\\s+with\\s+{P}"), make: ask("with", true) },
  { name: "P ka hisaab", re: rx("{P}\\s+ka\\s+(?:hisaab|hisab|hisaab\\s+kitaab|hisab\\s+kitab)"), make: ask("with", true) },
  { name: "P ka kitna baaki hai", re: rx("{P}\\s+ka\\s+kitna\\s+(?:baaki|baki|bakaya|baqi)\\s+(?:hai|hain|h)"), make: ask("with", true) },
  // ---- asks about everyone
  { name: "who owes me", re: rx("who(?:\\s+all)?\\s+(?:owes?|owe)\\s+me(?:\\s+(?:any\\s+)?money)?"), make: ask("owed_to_me") },
  { name: "how much do people owe me", re: rx("how\\s+much\\s+(?:money\\s+)?do\\s+(?:people|others|they|my\\s+friends)\\s+owe\\s+me"), make: ask("owed_to_me") },
  { name: "mujhe kitne paise lene hai", re: rx(`(?:mujhe|mujhko)\\s+kitn[ea]\\s+(?:paise|paisa|rupaye|rupay|money)\\s+(?:lene|lena)\\s+(?:hai|hain|hein|he|h)`), make: ask("owed_to_me") },
  { name: "who do I owe", re: rx("who(?:\\s+all)?\\s+do\\s+i\\s+owe(?:\\s+(?:any\\s+)?money)?"), make: ask("i_owe") },
  { name: "how much do I owe", re: rx("how\\s+much\\s+(?:money\\s+)?do\\s+i\\s+owe(?:\\s+in\\s+total|\\s+in\\s+all|\\s+people|\\s+everyone)?"), make: ask("i_owe") },
  { name: "what do I owe", re: rx("what\\s+do\\s+i\\s+owe"), make: ask("i_owe") },
  { name: "mujhe kitne paise dene hai", re: rx(`(?:mujhe|mujhko)\\s+kitn[ea]\\s+(?:paise|paisa|rupaye|rupay|money)\\s+(?:dene|dena)\\s+(?:hai|hain|hein|he|h)`), make: ask("i_owe") },
  { name: "money book", re: rx("(?:show\\s+(?:me\\s+)?)?(?:my\\s+)?money(?:\\s+book)?|money\\s+i\\s+lent|show\\s+(?:me\\s+)?money\\s+i\\s+lent"), make: ask("all") },
];

/** The message as the rules see it: one line, plain quotes, "Rs." made "rs", a closing "." "!" or "?" taken off. */
function tidy(said: string): { text: string; question: boolean } | null {
  let t = said.normalize("NFC").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  t = t.replace(/\brs\.\s*/gi, "rs ").trim();
  const question = /\?\s*$/.test(t);
  t = t.replace(/[\s.!?]+$/, "");
  if (!t || t.length > 200) return null;
  if (t.split(" ").length > MAX_WORDS) return null;
  // A second sentence, a stray question mark or a list is not one plain statement.
  if (/[!?;:\n]/.test(t) || /\.\s+\S/.test(t)) return null;
  if (COMPOUND.test(t)) return null;
  return { text: t, question };
}

/** One plain money statement or question, read whole; else null (the bot answers). */
export function readQuick(said: string): Quick | null {
  if (typeof said !== "string") return null;
  const t = tidy(said);
  if (!t) return null;
  if (secretLike(t.text)) return null;
  for (const rule of RULES) {
    const m = rule.re.exec(t.text);
    if (!m) continue;
    const q = rule.make({ ...m.groups });
    if (!q) continue;
    // A keep that asks a question ("Rahul owes me 500?") is a question about it, not a statement to keep.
    if (q.t === "keep" && t.question) return null;
    return q;
  }
  return null;
}
