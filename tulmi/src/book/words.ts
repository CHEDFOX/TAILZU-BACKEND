/**
 * THE BOOK'S WORDS: NAMES, AMOUNTS AND DAYS, READ AND SAID BY RULES, NEVER BY A MODEL.
 *
 * Money in the book is only as good as the reading of "1.5k", "2 lakh" and "Rs.500", so that reading is here, in one place, with
 * tests. A person is one key however they were named ("Rahul", "rahul bhai", "RAHUL!" are "rahul"). An amount is an integer in
 * minor units (paise, cents), never a float; the number of minor units to the major one comes from Intl, so yen has none and
 * rupees have two. A day is "YYYY-MM-DD", or "--MM-DD" when it comes round every year and has no year. Everything that says a
 * day or a sum back to the person is here too, so the screens and the bots say them the same way.
 */
import { myTz } from "../clock/clock.js";
import { scanForSecrets } from "../code/policy.js";
import { LIMITS, type BookClock } from "./types.js";

// ---------------------------------------------------------------- people

/** Words said before or after a name that are not the name: kin and politeness. */
const HONORIFICS = new Set([
  "bhai", "bhaiya", "ji", "sir", "madam", "mam", "di", "didi", "da", "uncle", "aunty", "aunt", "bro", "sis", "mr", "mrs", "ms", "dr",
]);

/** A person's key: lower case, no punctuation, no honorific at either edge ("Rahul bhai" and "Rahul" are one person). */
export function personKey(name: string): string {
  if (typeof name !== "string") return "";
  const cleaned = name
    .normalize("NFC")
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim();
  const all = cleaned.split(/\s+/).filter(Boolean);
  const words = [...all];
  while (words.length && HONORIFICS.has(words[0]!)) words.shift();
  while (words.length && HONORIFICS.has(words[words.length - 1]!)) words.pop();
  // "Didi" on its own is the name they use for her: keep it rather than lose the person.
  return (words.length ? words : all).join(" ");
}

/** Same person: equal keys, or one is a single first name and the other starts with it ("rahul" and "rahul sharma"; not "rahulk"). */
export function samePerson(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const wa = a.split(" ");
  const wb = b.split(" ");
  if (wa.length === 1 && wb.length > 1 && wb[0] === a) return true;
  if (wb.length === 1 && wa.length > 1 && wa[0] === b) return true;
  return false;
}

// ---------------------------------------------------------------- amounts

/** Minor units to one major unit, as the currency has them (JPY 0, INR 2, KWD 3). */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

let known: Set<string> | null = null;

/** Is this a real ISO 4217 currency code? (Intl alone accepts any three letters, so its own list is asked.) */
export function validCurrency(code: string): boolean {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  if (!known) {
    try {
      known = new Set((Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("currency"));
    } catch {
      known = new Set(["INR", "USD", "EUR", "GBP", "AED", "JPY", "SGD", "CAD", "AUD", "CHF", "CNY", "HKD", "NZD", "SAR", "QAR", "KWD", "THB", "MYR", "NPR", "LKR", "BDT", "PKR"]);
    }
  }
  return known.has(code);
}

/** Major units (a number as a person says it) to minor units, rounded to the whole. */
export function toMinor(major: number, currency: string): number {
  return Math.round(major * 10 ** minorDigits(currency));
}

const SYMBOLS: Record<string, string> = { "₹": "INR", "$": "USD", "€": "EUR", "£": "GBP" };
const CODES = new Set(["INR", "USD", "EUR", "GBP", "AED", "JPY", "SGD", "CAD", "AUD"]);
const WORD_CURRENCY: Array<[RegExp, string]> = [
  [/^(?:rs|rupees?|rupaye|rupay|inr)\b/i, "INR"],
  [/^(?:dollars?|bucks|usd)\b/i, "USD"],
  [/^(?:euros?|eur)\b/i, "EUR"],
  [/^(?:pounds?|gbp)\b/i, "GBP"],
];
const NUMBER = /(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d+)?/;
const MULTIPLIER = /^\s*(k|lakhs?|lacs?|crores?|cr)\b/i;
const FACTOR: Record<string, number> = { k: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7, cr: 1e7 };

/**
 * An amount as people write it: "500", "₹500", "rs 500", "Rs.500", "500 rupees", "1,20,000", "1.5k", "2.5 lakhs", "$20", "20 euros".
 * Minor units, with the currency (INR when none is said). Null for zero, a negative, a sum past LIMITS.amountMajor, or no number.
 */
export function readAmount(text: string): { minor: number; currency: string } | null {
  if (typeof text !== "string") return null;
  const t = text.normalize("NFC").trim().replace(/\brs\.\s*/gi, "rs ");
  const m = NUMBER.exec(t);
  if (!m) return null;
  const before = t.slice(0, m.index);
  if (/-\s*$/.test(before)) return null;
  let rest = t.slice(m.index + m[0].length);
  let currency: string | null = null;
  const sym = /([₹$€£])\s*$/.exec(before);
  if (sym) currency = SYMBOLS[sym[1]!]!;
  else {
    const code = /\b([a-z]{3}|rs)\.?\s*$/i.exec(before);
    if (code) {
      const c = code[1]!.toUpperCase();
      if (c === "RS") currency = "INR";
      else if (CODES.has(c)) currency = c;
    }
  }
  let factor = 1;
  const mult = MULTIPLIER.exec(rest);
  if (mult) {
    factor = FACTOR[mult[1]!.toLowerCase()]!;
    rest = rest.slice(mult[0].length);
  }
  if (!currency) {
    const r = rest.trim();
    for (const [re, c] of WORD_CURRENCY) if (re.test(r)) { currency = c; break; }
    if (!currency) {
      const code = /^([a-z]{3})\b/i.exec(r);
      if (code && CODES.has(code[1]!.toUpperCase())) currency = code[1]!.toUpperCase();
    }
  }
  const cur = currency ?? "INR";
  const major = Number(m[1]!.replace(/,/g, "") + (m[2] ?? "")) * factor;
  if (!Number.isFinite(major) || major <= 0 || major > LIMITS.amountMajor) return null;
  const minor = toMinor(major, cur);
  if (!Number.isSafeInteger(minor) || minor <= 0) return null;
  return { minor, currency: cur };
}

/** A sum said back: "₹1,200" (Indian grouping for rupees, no ".00" when whole), "$20.50", "€15". The sign is dropped: the caller words the direction. */
export function money(minor: number, currency: string): string {
  const exp = minorDigits(currency);
  const abs = Math.abs(minor);
  const major = abs / 10 ** exp;
  const whole = abs % 10 ** exp === 0;
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency", currency, minimumFractionDigits: whole ? 0 : exp, maximumFractionDigits: exp,
  }).format(major);
}

// ---------------------------------------------------------------- days

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number): string => String(n).padStart(2, "0");

/** Today's date in the person's own time: "YYYY-MM-DD". */
export function dayOf(ms: number, tz = myTz()): string {
  const d = new Date(ms + tz * 60_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** A day that is a real date: "YYYY-MM-DD", or "--MM-DD" (29 Feb allowed there). */
export function validDay(day: string): boolean {
  const m = /^(?:(\d{4})|-)-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return false;
  const y = m[1] ? Number(m[1]) : 2000;
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1000) return false;
  return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

interface Parts { y: number | null; m: number; d: number }
function parts(day: string): Parts | null {
  if (!validDay(day)) return null;
  const m = /^(?:(\d{4})|-)-(\d{2})-(\d{2})$/.exec(day)!;
  return { y: m[1] ? Number(m[1]) : null, m: Number(m[2]), d: Number(m[3]) };
}

/** A day said: "today", "tomorrow", "14 Mar", and "3 Dec 2025" when it is not this year. "--MM-DD" is always "14 Mar". */
export function dayWords(day: string, clock: BookClock): string {
  const p = parts(day);
  if (!p) return day;
  const now = dayOf(clock.now, clock.tz);
  if (p.y !== null) {
    if (day === now) return "today";
    const tomorrow = dayOf(clock.now + 86_400_000, clock.tz);
    if (day === tomorrow) return "tomorrow";
  }
  const base = `${p.d} ${MONTHS[p.m - 1]}`;
  const thisYear = Number(now.slice(0, 4));
  return p.y !== null && p.y !== thisYear ? `${base} ${p.y}` : base;
}

const dayNumber = (y: number, m: number, d: number): number => Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);

/**
 * Days until the next time this day comes round, in the person's time (0 is today). A day with no year, or a full one that is
 * `yearly`, comes round by its month and day; any other full date counts only today or later. Null when it has gone or is no date.
 */
export function nextDay(day: string, clock: BookClock, yearly = false): { inDays: number } | null {
  const p = parts(day);
  if (!p) return null;
  const now = dayOf(clock.now, clock.tz);
  const ny = Number(now.slice(0, 4));
  const today = dayNumber(ny, Number(now.slice(5, 7)), Number(now.slice(8, 10)));
  if (p.y !== null && !yearly) {
    const n = dayNumber(p.y, p.m, p.d) - today;
    return n >= 0 ? { inDays: n } : null;
  }
  let n = dayNumber(ny, p.m, p.d) - today;
  if (n < 0) n = dayNumber(ny + 1, p.m, p.d) - today;
  return { inDays: n };
}

// ---------------------------------------------------------------- secrets

const SECRET_WORD = /\b(?:password|passwd|passcode|pin|otp|cvv2?|cvc|upi\s+pin|atm\s+pin)\b/i;
const SECRET_VALUE = /\b(?:password|passwd|passcode)\b\s*(?:is|are|=|:|-)?\s*\S+|\b(?:pin|otp|cvv2?|cvc)\b[^\n]{0,20}?\b\d{3,}\b/i;
const CARD = /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/;

/** Anything that looks like a password, PIN, OTP, CVV, card number, or whatever the code's own secret scan flags. */
export function secretLike(text: string): boolean {
  if (typeof text !== "string" || !text) return false;
  if (SECRET_WORD.test(text) && SECRET_VALUE.test(text)) return true;
  if (CARD.test(text)) return true;
  return scanForSecrets([{ path: "book.txt", content: text }]).length > 0;
}
