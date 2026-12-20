/**
 * WHAT THEY ASKED FOR, AS A BRIEF TO SHORTLIST AGAINST (docs/site-research.md). Pure: no model, the same answer every time.
 *
 *   budgetFrom(words)               the money they said: "under 500", "2k se kam", "between 500 and 1000", "cheap"
 *   mustsFrom(words)                the words that narrow it: veg, jain, sugar free, halal
 *   budgetFromOrders(...)           what they usually spend on this, from their own orders that went through
 *   briefFor(o)                     all of it, with their taste, for one site
 *
 * A SAID BUDGET BEATS A HABIT. "Under 500" is an instruction; what they paid before is a guess about them, said as one
 * ("what you usually spend"). A bare number is no budget at all: "iphone 15" and "pack of 6" name things, not money.
 */
import { kindOf, type SiteKind } from "../history/kinds.js";
import type { OrderAsk } from "../history/ask.js";
import type { SiteOrder, Slot } from "../history/types.js";
import { DAY_NAMES, slotOf } from "../history/portrait.js";
import type { Taste } from "../history/taste/profile.js";
import type { Brief, When } from "./types.js";
import { needByFrom } from "./time.js";

export interface Budget { max?: number; min?: number; lean?: "value" | "premium" }

const AMT = String.raw`(?:₹\s*|rs\.?\s*|inr\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakhs?|lacs?)?(?:\s*(?:rs\b\.?|rupees?|inr|₹|/-))?`;
const UNDER = String.raw`(?:under|below|less\s+than|within|upto|up\s+to|max(?:imum)?|not\s+more\s+than|at\s+most|budget\s+of|budget)`;
const OVER = String.raw`(?:above|over|at\s+least|more\s+than|min(?:imum)?|starting\s+(?:at|from))`;

const RANGES = [
  new RegExp(String.raw`\bbetween\s+${AMT}\s+(?:and|to|&)\s+${AMT}`, "gi"),
  new RegExp(String.raw`(?<![\w.])${AMT}\s*(?:-|–|—|to)\s*${AMT}(?![\w])`, "gi"),
];
const MAXES = [
  new RegExp(String.raw`\b${UNDER}\s+${AMT}`, "gi"),
  new RegExp(String.raw`(?<![\w.])${AMT}\s+(?:se\s+kam|ke\s+andar|ke\s+neeche|tak|se\s+neeche)\b`, "gi"),
];
const MINS = [
  new RegExp(String.raw`\b${OVER}\s+${AMT}`, "gi"),
  new RegExp(String.raw`(?<![\w.])${AMT}\s+(?:se\s+(?:zyada|jyada|upar|jada)|ke\s+upar)\b`, "gi"),
];
// A sum with a money mark and no word before it ("charger 500 rs", "₹800 earbuds") is a ceiling: nobody names what they would pay more than.
const BARE = [
  new RegExp(String.raw`(?<![\w.])(?:₹|rs\.?|inr)\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakhs?|lacs?)?`, "gi"),
  new RegExp(String.raw`(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakhs?|lacs?)?\s*(?:rs\b|rupees?|inr\b|/-)`, "gi"),
];
const VALUE = /\b(?:cheap(?:er|est)?|budget|affordable|sasta|saste|value(?:\s+for\s+money)?|low\s+cost|economical)\b/i;
const PREMIUM = /\b(?:premium|best\s+quality|top\s+quality|high[\s-]?end|flagship|luxury)\b/i;

/** "2k", "1.5k", "2,000", "1 lakh" as rupees; anything outside 10 to 10,000,000 is not a price somebody meant. */
function amount(num: string | undefined, suffix: string | undefined): number | undefined {
  const n = Number((num ?? "").replace(/,/g, ""));
  if (!Number.isFinite(n)) return undefined;
  const s = (suffix ?? "").toLowerCase();
  const v = s === "k" || s === "thousand" ? n * 1000 : s.startsWith("lakh") || s.startsWith("lac") ? n * 100_000 : n;
  return v >= 10 && v <= 10_000_000 ? Math.round(v) : undefined;
}

/** Take what a pattern matched out of the words, so a "not more than 500" is not read again as a "more than 500". */
function take(text: string, res: readonly RegExp[], f: (m: RegExpExecArray) => void): string {
  let out = text;
  for (const re of res) {
    re.lastIndex = 0;
    out = out.replace(re, (...a) => {
      const m = a.slice(0, -2) as unknown as RegExpExecArray;
      f(m);
      return " ";
    });
  }
  return out;
}

export function budgetFrom(words: string): Budget {
  const b: Budget = {};
  let rest = words.replace(/\s+/g, " ");
  rest = take(rest, RANGES, (m) => {
    const x = amount(m[1], m[2]), y = amount(m[3], m[4]);
    if (x !== undefined && y !== undefined && b.max === undefined && b.min === undefined) { b.min = Math.min(x, y); b.max = Math.max(x, y); }
  });
  rest = take(rest, MAXES, (m) => { const v = amount(m[1], m[2]); if (v !== undefined && b.max === undefined) b.max = v; });
  rest = take(rest, MINS, (m) => { const v = amount(m[1], m[2]); if (v !== undefined && b.min === undefined) b.min = v; });
  take(rest, BARE, (m) => { const v = amount(m[1], m[2]); if (v !== undefined && b.max === undefined && b.min === undefined) b.max = v; });
  if (b.min !== undefined && b.max !== undefined && b.min > b.max) { const t = b.min; b.min = b.max; b.max = t; }
  if (PREMIUM.test(words)) b.lean = "premium";
  else if (VALUE.test(words)) b.lean = "value";
  return b;
}

/** The money and the lean taken out of words, so what is left names the thing. */
function withoutBudget(words: string): string {
  let rest = words.replace(/\s+/g, " ");
  for (const res of [RANGES, MAXES, MINS, BARE]) rest = take(rest, res, () => undefined);
  return rest.replace(VALUE, " ").replace(PREMIUM, " ");
}

const BUDGET_WORDS = new Set("under below less than within upto max maximum above over least between rupees inr budget kam andar neeche zyada jyada upar".split(" "));

const MUSTS: Array<[string, RegExp]> = [
  ["non veg", /\bnon[\s-]?veg(?:etarian)?\b/gi],
  ["veg", /\b(?:pure\s+)?veg(?:etarian)?\b/gi],
  ["vegan", /\bvegan\b/gi],
  ["jain", /\bjain\b/gi],
  ["eggless", /\begg[\s-]?less\b/gi],
  ["sugar free", /\bsugar[\s-]?free\b/gi],
  ["gluten free", /\bgluten[\s-]?free\b/gi],
  ["organic", /\borganic\b/gi],
  ["halal", /\bhalal\b/gi],
];

/** The narrowing words they said, normalised, in the order they said them, at most five. */
export function mustsFrom(words: string): string[] {
  const found: Array<[number, string]> = [];
  let rest = words;
  for (const [name, re] of MUSTS) {
    re.lastIndex = 0;
    rest = rest.replace(re, (...a) => { found.push([a[a.length - 2] as number, name]); return " ".repeat(String(a[0]).length); });
  }
  return [...new Set(found.sort((a, b) => a[0] - b[0]).map((f) => f[1]))].slice(0, 5);
}

function withoutMusts(words: string): string {
  let rest = words;
  for (const [, re] of MUSTS) { re.lastIndex = 0; rest = rest.replace(re, " "); }
  return rest;
}

const wordsOf = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, " ").split(" ").filter((w) => w.length >= 3);

function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

/**
 * What they usually spend on this, from their own orders that went through. Orders of ONE thing whose name shares a word
 * with what they want: with three or more, the middle half of what they paid. For food with fewer than three of those,
 * a meal a half over their usual meal. Otherwise nothing: no band is better than an invented one.
 */
export function budgetFromOrders(orders: readonly SiteOrder[], want: string | readonly string[], kind: SiteKind): { min?: number; max?: number; by: "orders" } | undefined {
  const ws = new Set(wordsOf(typeof want === "string" ? want : want.join(" ")));
  const live = orders.filter((o) => !o.cancelled && o.total && o.total > 0);
  const matching = ws.size
    ? live.filter((o) => o.items.length === 1 && wordsOf(o.items[0]!.name).some((w) => ws.has(w))).map((o) => o.total!).sort((a, b) => a - b)
    : [];
  if (matching.length >= 3) return { min: Math.round(quantile(matching, 0.25)), max: Math.round(quantile(matching, 0.75)), by: "orders" };
  if (kind === "food" && live.length >= 3) {
    const all = live.map((o) => o.total!).sort((a, b) => a - b);
    return { max: Math.round(quantile(all, 0.5) * 1.5), by: "orders" };
  }
  return undefined;
}

const clip = (v: string, max: number): string => v.replace(/\s+/g, " ").trim().slice(0, max).trim();

/**
 * WHEN THEY ARE ASKING, on their own clock: the part of the day (the one they named, else the hour's: portrait.ts slotOf),
 * and "Thursday, 11:40 pm". What suits the hour, what is open now and how soon it must come all hang on it.
 */
export function whenOf(now: number, tz: number, slot?: Slot): When {
  const local = new Date(now + tz * 60_000);
  const hour = local.getUTCHours(), min = local.getUTCMinutes();
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const date = local.toISOString().slice(0, 10);
  const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][local.getUTCMonth()];
  const said = `${DAY_NAMES[local.getUTCDay()]} ${local.getUTCDate()} ${month}, ${h12}:${String(min).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
  return { slot: slot ?? slotOf(hour), said, hour, date, day: local.getUTCDay() };
}

/** The meal a part of the day is, as a line says it: "for dinner", "for a late-night bite". */
export const MEAL_WORDS: Record<Slot, string> = { breakfast: "breakfast", lunch: "lunch", evening: "an evening snack", dinner: "dinner", late: "a late-night bite" };

export function briefFor(o: { site: string; ask: OrderAsk; words: string; orders: readonly SiteOrder[]; taste?: Taste; near?: string; when?: When }): Brief {
  const kind = kindOf(o.site).kind;
  const musts = mustsFrom(o.words);
  const said = budgetFrom(o.words);
  const spoken = said.max !== undefined || said.min !== undefined;
  // The amount a said budget names may still be in the words as a token of its own ("500" left by "500 rs").
  // By when they need it ("by Friday", "tomorrow"): its words are not the thing.
  const need = o.when ? needByFrom(o.words, o.when) : undefined;
  const needWordsSaid = new Set((need?.said ?? "").split(/\s+/));
  const named = o.ask.want.filter((w) => !(spoken && (/^\d[\d.,]*k?$/.test(w) || BUDGET_WORDS.has(w))) && !needWordsSaid.has(w));
  const want = withoutMusts(withoutBudget(named.join(" "))).replace(/\s+/g, " ").trim();
  const byOrders = said.max === undefined && said.min === undefined ? budgetFromOrders(o.orders, want, kind) : undefined;
  const budget = said.max !== undefined || said.min !== undefined
    ? { ...(said.max !== undefined ? { max: said.max } : {}), ...(said.min !== undefined ? { min: said.min } : {}), by: "said" as const }
    : byOrders;
  const likes = o.taste
    ? [...o.taste.insights.slice(0, 4), ...[...o.taste.palate, ...o.taste.motives].slice(0, 4).map((t) => t.trait)].map((s) => clip(s, 160)).filter(Boolean)
    : [];
  return {
    site: o.site, kind, want,
    ...(o.near ? { near: o.near } : {}),
    ...(budget ? { budget } : {}),
    ...(said.lean ? { lean: said.lean } : {}),
    likes, musts,
    ...(o.when ? { when: o.when } : {}),
    ...(need ? { by: need } : {}),
  };
}
