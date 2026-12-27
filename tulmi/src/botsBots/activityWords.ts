/**
 * ACTIVITIES: THE SMALL WORDS its rules share (activityWork.ts, activityTalk.ts): a name cut to fit, a number in its place, how long it ran, and what counts as an
 * amount of money.
 *
 * Pure.
 */
import { v, w, type Phrase } from "../experience/say.js";
import { MIN } from "./activityWhen.js";

/** "4 to-dos": the number goes into the words, so each language can put it where it wants. */
export const count = (n: number, one: string, many: string): Phrase => w(n === 1 ? one : many, { n });

export const trim = (s: unknown, n: number): string => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
/** The longest name a row has. */
export const TITLE = 120;
/** The first letter up: "school circular" is a name here, not the middle of a sentence. */
export const up = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** What a person or a thing is called, as a row has it. */
export const named = (s: unknown): string => up(trim(s, TITLE));

/** What an amount is made of, as it is written here: "1,299", "५००", and in English, Hinglish and Hindi "5 lakh", "20 hazaar", "500 rupaye", "५०० रुपये". */
const N = "[\\d०-९][\\d०-९,.]*";
const END = "(?![\\p{L}\\p{M}\\d])";
const MANY = `(?:lakhs?|lacs?|crores?|ha[jz]aa?r|हज़ार|हज़ार|हजार|लाख|करोड़|करोड़|करोड)${END}`;
const CODE = "(?:inr|usd|eur|gbp|aed|sgd|cad|aud|jpy)";
const BEFORE = `(?:₹|\\brs\\.?|\\b${CODE}|[$€£¥])`;
const AFTER = `(?:\\/-|[€£¥]|(?:rupees?|rup[ai]{0,2}y[ae]?|rs|inr|usd|eur|gbp|aed|sgd|dollars?|bucks|euros?|pounds|र[ुू](?:प[\\p{L}\\p{M}]*)?)${END})`;
const AMOUNT = `(?:${BEFORE}\\s?${N}(?:\\s?(?:k${END}|${MANY}))?(?:\\s?\\/-)?|(?<![\\p{L}\\d.,])${N}\\s?(?:(?:k|${MANY})\\s?)?${AFTER}|(?<![\\p{L}\\d.,])${N}\\s?${MANY})`;

/** An amount of money anywhere in some words. A number alone is not one: "Table for 4", "Draft 2". */
export const MONEY = new RegExp(`₹|\\binr\\b|${AMOUNT}`, "iu");

/** As much as a price is, with nothing on it that says so: three figures or more, or "20k". */
const PRICE = `(?:\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d{3,}(?:\\.\\d+)?|\\d{1,3}(?:\\.\\d+)?\\s?(?:k|thousand))${END}`;
/** What else is counted "under", "within" and "up to": how far, how long, how heavy, how many. */
const OTHER = "(?!\\s?(?:[ckm]?ms?|kms|met(?:re|er)s?|miles?|kgs?|gm?s?|grams?|mg|ml|l|lit(?:re|er)s?|secs?|seconds?|min(?:ute)?s?|h(?:ou)?rs?|days?|weeks?|months?|years?|people|persons?|guests?|log|words?|pages?|steps?|k?cal(?:ories)?|[kmgt]b|sq|ft|feet|inch(?:es)?|mah|mp|hz|w|watts?|characters?|photos?|files?|items?|%|°)(?![\\p{L}\\d]))";
/** A bare figure that is money all the same, by the word beside it: "Paid 1240 to BESCOM", "Your balance is 45,230", "Sent 500 to Ravi", "under 20k". */
const PAID = new RegExp(`\\b(?:paid|pay|costs?|price[ds]?|total(?:s|led)?|balance|bill|fare|cheapest|amount|budget|refund(?:ed)?|recharged?)\\b[^\\d.\\n]{0,14}(?<![\\d.,])${PRICE}${OTHER}|\\b(?:sent|send|pay|paid|transfer(?:red)?)\\s+\\d[\\d,.]+\\s+to\\b|\\b(?:under|below|less than)\\s+${PRICE}${OTHER}`, "iu");
/** Whether X0's own words, or a page's, name a sum in any of these ways. */
export const sumIn = (s: string): boolean => MONEY.test(s) || PAID.test(s);

const FOR = "(?:\\b(?:for|at|of|in|under|below|within|up\\s?to|around|about|over|above|less than|more than|between|to|from)\\s+){0,3}";
/** "20,000 ke andar", "₹500 wala": what is said after a sum in Hinglish and Hindi, and goes with it. */
const LIMIT = `\\s(?:tak|se\\s(?:kam|zyada|upar|ni?ee?che)|ke\\s(?:andar|ni?ee?che|upar|aas\\s?paas)|तक|से\\s(?:कम|ज़्यादा|ज़्यादा|ज्यादा)|के\\s(?:अंदर|नीचे|आसपास))${END}`;
const WALA = `\\s(?:wal[aei]|k[aei]|वाल[ाीे]|का|की|के)${END}`;
/** What somebody said it may cost, with the words that go with it: "under ₹20,000", "between 500 and 1000 rupees", "20k ke andar". */
const COSTS = new RegExp([
  `${FOR}(?:(?<=\\bbetween\\s+)${N}\\s+and\\s+|(?<![\\p{L}\\d.,])${N}(?:-|–|\\s(?:to|se|से)\\s))?${AMOUNT}(?:\\s?(?:-|–|\\b(?:to|and|se|aur)\\b)\\s?${AMOUNT})*(?:${LIMIT})?(?:${WALA})*`,
  // "2026 tak" is until 2026.
  `${FOR}(?<![\\p{L}\\d.,])(?!(?:19|20)[1-9]\\d\\s)${PRICE}${LIMIT}(?:${WALA})*`,
  `\\b(?:under|below|within|up\\s?to|less than|(?:my\\s+)?budget(?:\\s+(?:of|is))?:?)\\s+${PRICE}${OTHER}`,
  `(?<=\\b(?:send|pay|transfer)\\s)\\d[\\d,.]+\\s(?=to\\b)|(?<![\\p{L}\\d.,])\\d[\\d,.]+\\s(?=bhej)`,
].join("|"), "giu");
/** Somebody's own words without the sum in them; empty where there was nothing else, or one is left that could not be taken out. */
export function withoutSum(s: string): string {
  const t = s.slice(0, 4 * TITLE).replace(COSTS, " ").replace(/\s+/g, " ").replace(/\s+([,.?!])/g, "$1").replace(/^[\s,.;:-]+|[\s,;:-]+$/g, "").trim();
  return /[\d०-९]/.test(t) && MONEY.test(t) ? "" : t;
}

/** "42 min", "1 h 5 min": as long as it ran. Nothing under a minute. */
export function lasted(ms: number): Phrase[] {
  const min = Math.round(ms / MIN);
  if (!Number.isFinite(min) || min < 1) return [];
  const h = Math.floor(min / 60), m = min % 60;
  return [v(h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`)];
}
