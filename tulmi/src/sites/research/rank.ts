/**
 * THREE TO LOOK AT CLOSELY, CHOSEN BY RULES (docs/site-research.md). Pure: the same page gives the same three every time.
 *
 *   shortlist(brief, candidates, n)   the best n of what the site offered, for this brief
 *   ruleWhy(brief, c, siteName)       the honest line for an option when no review was read, built from facts in hand
 *
 * WHAT A RATING IS WORTH DEPENDS ON HOW MANY GAVE IT. A 4.8 from six people is a hope; a 4.4 from nine thousand is a fact. So
 * a rating is pulled toward the middle (3.8) by fifty imaginary raters before it is weighed, and a result nobody rated
 * scores as the middle with no weight at all. Fit comes first (the words they asked for, their budget, the narrowing words
 * they said), then the damped rating, then, among equals, their lean: the lower price for value, the higher for premium.
 */
import type { Brief, Candidate } from "./types.js";
import { arrivalDays } from "./time.js";

const MIDDLE = 3.8, WEIGHT = 50;
const MEAT = /\b(?:chicken|mutton|lamb|goat|egg|eggs|fish|prawns?|shrimp|crab|beef|pork|keema|gosht|murg|seafood)\b/i;
const MEAT_FREE = new Set(["veg", "vegan", "jain", "eggless"]);

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, " ").replace(/\s+/g, " ").trim();
const wordsOf = (s: string): string[] => norm(s).split(" ").filter((w) => w.length >= 2);
const keyOf = (c: Candidate): string => `${norm(c.name)}|${norm(c.by ?? "")}`;

/** A rating pulled toward the middle by how few gave it. */
export const damped = (rating: number, ratings: number): number => (rating * ratings + MIDDLE * WEIGHT) / (ratings + WEIGHT);

function fit(brief: Brief, c: Candidate): number {
  const want = wordsOf(brief.want);
  if (!want.length) return 0;
  const name = new Set(wordsOf(c.name)), by = new Set(wordsOf(c.by ?? ""));
  return (want.filter((w) => name.has(w) || by.has(w)).length / want.length) * 10;
}

function money(brief: Brief, c: Candidate): number {
  const p = c.price, b = brief.budget;
  if (!p || !b) return 0;
  if (b.max !== undefined && p > b.max) return -Math.min(12, ((p - b.max) / b.max) * 8);
  if (b.min !== undefined && p < b.min) return -Math.min(6, ((b.min - p) / b.min) * 4);
  return 1.5;
}

function musts(brief: Brief, c: Candidate): number {
  const said = `${c.name} ${c.by ?? ""} ${c.note ?? ""}`;
  let s = 0;
  for (const m of brief.musts) {
    if (MEAT_FREE.has(m) && MEAT.test(c.name) && !(m === "eggless" && !/\beggs?\b/i.test(c.name))) { s -= 8; continue; }
    const re = new RegExp(`(?<!non[\\s-])\\b${m.replace(/ /g, "[\\s-]?")}\\b`, "i");
    if (re.test(said)) s += 0.5;
  }
  return s;
}

/**
 * HOW SOON IT COMES, FOR THE HOUR (brief.when). Food late at night, or at lunch on a working day, wants to come quickly; at
 * any hour, an hour and more is a long wait. Nothing for a thing to buy, which comes in days whatever the hour.
 */
function soon(brief: Brief, c: Candidate): number {
  if (brief.kind !== "food") return arrival(brief, c);
  if (!c.mins) return 0;
  const hurry = brief.when?.slot === "late" || brief.when?.slot === "lunch" || brief.when?.slot === "breakfast";
  if (c.mins <= 30) return hurry ? 1.2 : 0.4;
  if (c.mins > 60) return hurry ? -2.5 : -1;
  if (c.mins > 45) return hurry ? -1.2 : -0.3;
  return 0;
}

/**
 * WHEN A THING TO BUY COMES (time.ts arrivalDays, from what the page wrote; minutes, as quick commerce says, are today).
 * Needed by a day: one that cannot come by then all but drops out. Needed whenever: a little to what comes in a day, a little
 * taken from what takes a week or more. Nothing written, nothing either way.
 */
function arrival(brief: Brief, c: Candidate): number {
  const days = c.mins ? 0 : arrivalDays(c.arrives, brief.when);
  if (days === undefined) return 0;
  if (brief.by) return days > brief.by.days ? -12 : 1;
  // No day named: only enough to settle a near tie, never to put a worse one ahead.
  if (days <= 1) return 0.3;
  if (days >= 7) return -0.3;
  return 0;
}

/**
 * The best n, one for each distinct name and seller, in the page's order among equals. What the page says cannot be had now
 * (closed, opens later, sold out) is left out, unless nothing else is left.
 */
export function shortlist(brief: Brief, candidates: readonly Candidate[], n = 3): Candidate[] {
  const seen = new Set<string>();
  const all = candidates.filter((c) => { const k = keyOf(c); if (seen.has(k)) return false; seen.add(k); return true; });
  const open = all.filter((c) => !c.closed);
  const uniq = open.length ? open : all;
  const prices = uniq.map((c) => c.price).filter((p): p is number => !!p);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const lean = (c: Candidate): number => {
    if (!brief.lean || !c.price || hi <= lo) return 0;
    const cheap = (hi - c.price) / (hi - lo);
    return brief.lean === "value" ? cheap : 1 - cheap;
  };
  return uniq
    .map((c, i) => ({
      c, i,
      score: fit(brief, c) + (c.rating ? (damped(c.rating, c.ratings ?? 0) - MIDDLE) * 4 : 0) + money(brief, c) + musts(brief, c) + lean(c) * 0.8 + soon(brief, c),
    }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, n)
    .map((x) => x.c);
}

/** One honest line from facts in hand, for an option no review was read for. */
export function ruleWhy(brief: Brief, c: Candidate, siteName: string): string {
  const b = brief.budget;
  const spend = !c.price || !b ? "" : b.max !== undefined && c.price > b.max ? "but over your budget"
    : b.by === "orders" ? "and within what you usually spend" : "and within your budget";
  const days = brief.kind === "food" ? undefined : c.mins ? 0 : arrivalDays(c.arrives, brief.when);
  const mins = brief.kind === "food" && c.mins ? ` It comes in about ${c.mins} minutes.`
    : days === 0 ? " It can come today." : days === 1 ? " It can come tomorrow." : days !== undefined ? ` It comes in about ${days} days.` : "";
  if (c.rating) {
    const who = c.ratings ? `${c.ratings.toLocaleString("en-IN")} people` : "its buyers";
    return `Rated ${c.rating} by ${who} on ${siteName}${spend ? `, ${spend}` : ""}.${mins}`;
  }
  return `The closest match on ${siteName}${spend ? `, ${spend}` : ""}; I found no reviews to go on.${mins}`;
}
