/**
 * WHAT ONE PAGE OF A CONNECTED SITE TEACHES (docs/sites.md "Knowing the site").
 *
 *   paysOf(text)        the ways to pay a page shows, by rules; never a number
 *   readFacts(...)      what a page taught: the site's category, their addresses, what they saved, what is in their cart
 *   factsUser(...)      what the model is told: which page this is and what to copy, then the page, fenced
 *
 * THE MODEL POINTS AND THE PAGE DECIDES. A small model copies a few facts off a page; each one is then looked for on the
 * page itself, and what is not there is dropped (the way taste/discover.ts holds a quote to its page). An address keeps only its
 * label, its area, its city and its postal code, and each of those has to be on the page: a street line, a house number, a
 * name or a phone is never asked for and never survives. Payment ways need no model at all, and a home page needs one only
 * when its words do not settle what the site is (category.ts).
 */
import { z } from "zod";
import { askJson } from "../../code/work/model.js";
import { fenced } from "../../agent/prompt.js";
import { isCategory, SITE_CATEGORIES, type SiteCategory } from "../known.js";
import { categoryByRules } from "./category.js";
import type { DossierPage, PayWay, SavedItem, SiteAddress } from "./types.js";

/** What one read may cost: a tiny model on a page of words. The ceiling, not a budget anybody thinks about. */
export const SITE_FACTS_PAISE = 40;

const PAGE_CHARS = 12_000;
const ADDRESSES_MAX = 6, SAVED_MAX = 30, CART_MAX = 20, NAME_MAX = 100, PLACE_MAX = 60, LABEL_MAX = 24, PRICE_MAX = 10_000_000;

export const FactsReply = z.object({
  category: z.string().optional(),
  addresses: z.array(z.object({
    label: z.string().optional(), area: z.string().optional(), city: z.string().optional(),
    pin: z.union([z.string(), z.number()]).optional(), default: z.boolean().optional(),
  })).optional(),
  items: z.array(z.object({ name: z.string(), price: z.union([z.string(), z.number()]).optional() })).optional(),
}).strict();

export interface FactsDeps {
  call?: Parameters<typeof askJson>[0]["call"];
  gateway?: Parameters<typeof askJson>[0]["gateway"];
  maxPaise?: number;
}

/** What a page taught. A key is present only for what the page held. */
export interface Facts { category?: SiteCategory; addresses?: SiteAddress[]; items?: SavedItem[]; pays?: PayWay[] }

type ReadPage = { title: string; text: string; finalUrl: string };

const PAYS: Array<[PayWay, RegExp]> = [
  ["cod", /\b(?:cash[\s/-]*on[\s-]*delivery|pay[\s-]*on[\s-]*delivery|pay[\s-]*by[\s-]*cash|cash[\s-]*on[\s-]*arrival|cod)\b/i],
  ["upi", /\b(?:upi|google\s*pay|gpay|phonepe|bhim)\b/i],
  ["card", /\b(?:(?:credit|debit|atm|saved)\s*(?:\/\s*(?:credit|debit)\s*)?cards?|(?<!gift[\s-])cards?|visa|mastercard|rupay|amex)\b/i],
  ["netbanking", /\b(?:net[\s-]*banking|internet\s+banking)\b/i],
  ["wallet", /\bwallets?\b/i],
  ["emi", /\bemi\b/i],
  ["giftcard", /\bgift[\s-]*cards?\b/i],
];

/** The ways to pay a page shows. Rules only, and only whether a way is mentioned: no card, account or wallet number is read. */
export function paysOf(text: string): PayWay[] {
  return PAYS.filter(([, re]) => re.test(text)).map(([way]) => way);
}

const flat = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();
const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

const WHAT: Record<DossierPage, string> = {
  home: "This is the site's home page. Copy `category`, the one word from this list that says what the site is for",
  addresses: "This is a saved addresses page. Copy `addresses`",
  payments: "This is a payment methods page. Copy nothing",
  saved: "This is a wishlist or saved items page. Copy `items`",
  cart: "This is a cart page. Copy `items`",
};

/** What the model is told: the first line says which page this is and what to copy; then the page, fenced. */
export function factsUser(page: DossierPage, read: ReadPage, categories: readonly string[]): string {
  let host = "";
  try { host = new URL(read.finalUrl).host; } catch { /* no host is still a page */ }
  return [
    page === "home" ? `${WHAT.home}: ${categories.join(", ")}.` : `${WHAT[page]}.`,
    `The page: ${fenced(read.title)} (${fenced(host)})`,
    "<page>",
    fenced(read.text.slice(0, PAGE_CHARS)),
    "</page>",
  ].join("\n");
}

const AREA_WORDS = /^[\p{L}\p{N}][\p{L}\p{N} .,'&()/-]*$/u;

/** What the model said of addresses, held to the page: only fields the page shows, only the four kept. */
function addressesOf(reply: z.infer<typeof FactsReply>["addresses"], on: string): SiteAddress[] {
  const out: SiteAddress[] = [];
  for (const a of (reply ?? []).slice(0, ADDRESSES_MAX * 2)) {
    const area = clip(a.area, PLACE_MAX), city = clip(a.city, PLACE_MAX);
    const keptArea = area && AREA_WORDS.test(area) && on.includes(flat(area)) ? area : "";
    const keptCity = city && AREA_WORDS.test(city) && on.includes(flat(city)) ? city : "";
    if (!keptArea && !keptCity) continue;
    const pin = String(a.pin ?? "").replace(/\s+/g, "");
    const label = clip(a.label, LABEL_MAX);
    const keptLabel = label && /^[\p{L} ]+$/u.test(label) && on.includes(flat(label)) ? label : "";
    out.push({
      ...(keptLabel ? { label: keptLabel } : {}),
      ...(keptArea ? { area: keptArea } : {}), ...(keptCity ? { city: keptCity } : {}),
      ...(/^\d{5,6}$/.test(pin) && on.includes(pin) ? { pin } : {}),
      ...(a.default === true && !out.some((x) => x.default) ? { default: true as const } : {}),
    });
    if (out.length >= ADDRESSES_MAX) break;
  }
  return out;
}

/** A price as a number: "₹1,299", "1299.00", 1299. Nothing that is not a sensible amount. */
function priceOf(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^\d.]/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 && n < PRICE_MAX ? Math.round(n * 100) / 100 : undefined;
}

/** What the model said of items, held to the page: the name is on it, and so are the digits of the price. */
function itemsOf(reply: z.infer<typeof FactsReply>["items"], on: string, max: number): SavedItem[] {
  const digits = on.replace(/(\d),(?=\d)/g, "$1");
  const out: SavedItem[] = [];
  for (const it of (reply ?? []).slice(0, max * 2)) {
    const name = clip(it.name, NAME_MAX);
    if (!name || !on.includes(flat(name))) continue;
    const price = priceOf(it.price);
    out.push({ name, ...(price && digits.includes(String(Math.floor(price))) ? { price } : {}) });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * What this page taught, or null when the read gave nothing at all (a page with no words, a model that failed): the page is
 * tried again soon. A page read fine with nothing usable on it, or with no model to read it, is an empty object. Payments is rules; a home page is rules
 * when they are sure; everything else is the model, and what it said is held to the page. Never throws.
 */
export async function readFacts(
  userId: string, site: string, page: DossierPage, read: ReadPage, d: FactsDeps | undefined, _now: number,
): Promise<Facts | null> {
  const text = read.text;
  if (text.length < 20) return null;
  if (page === "payments") {
    const pays = paysOf(text);
    return pays.length ? { pays } : {};
  }
  if (page === "home") {
    let host = site;
    try { host = new URL(read.finalUrl).hostname; } catch { /* the site's own name serves */ }
    const rules = categoryByRules(host, read.title, text);
    if (rules?.sure) return { category: rules.category };
  }
  if (!d) return {};
  try {
    const r = await askJson({
      ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}),
      userId, budget: { maxPaise: d.maxPaise ?? SITE_FACTS_PAISE },
    }, {
      tier: "tiny", purpose: "site.facts", role: "site_facts",
      user: factsUser(page, read, SITE_CATEGORIES), schema: FactsReply, maxTokens: 900,
    });
    if (!r.ok) return null;
    const on = flat(text);
    if (page === "home") return isCategory(r.value.category) ? { category: r.value.category } : {};
    if (page === "addresses") { const addresses = addressesOf(r.value.addresses, on); return addresses.length ? { addresses } : {}; }
    const items = itemsOf(r.value.items, on, page === "saved" ? SAVED_MAX : CART_MAX);
    return items.length ? { items } : {};
  } catch {
    return null;
  }
}
