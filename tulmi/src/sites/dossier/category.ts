/**
 * WHAT A SITE IS FOR, FROM WHAT ITS HOME PAGE SAYS, BY RULES (docs/sites.md "Knowing the site").
 *
 *   categoryByRules(host, title, text)   the category the words point to, and whether that is sure; null when they point nowhere
 *   CATEGORY_TITLES                      what a screen calls each group of sites
 *
 * Most sites say what they are in their own name, their title and the first screen of their words: "Order food online",
 * "Book flights", "Recharge and pay bills". Counting those costs nothing, so a model is asked only when the count is not
 * clear (facts.ts). A word that starts or ends a part of the site's own host ("bigbasket" ends in "basket") or is in its title weighs more than one in the body, and one word counts once
 * however often the page repeats it, so a long page cannot talk its way to a category.
 */
import type { SiteCategory } from "../known.js";

/** What a screen calls each group. */
export const CATEGORY_TITLES: Readonly<Record<SiteCategory | "unknown", string>> = {
  food: "Food", grocery: "Groceries", shopping: "Shopping", fashion: "Fashion", pharmacy: "Pharmacy", travel: "Travel",
  stays: "Stays", tickets: "Tickets", parcels: "Parcels", bills: "Bills", finance: "Money", learning: "Learning", other: "Other", unknown: "Other",
};

/** The words that say what a site is for, by kind (also what a search reads a word as: catalog.ts searchSites). */
export const CATEGORY_WORDS: Readonly<Record<Exclude<SiteCategory, "other">, readonly string[]>> = {
  food: ["restaurant", "food", "biryani", "pizza", "burger", "dining", "cuisine", "eatery", "cafe", "thali", "dosa", "momos", "tiffin", "dishes", "swiggy", "zomato", "dominos", "mcdonald", "kfc", "dineout", "takeaway"],
  grocery: ["grocery", "groceries", "supermarket", "hypermarket", "vegetables", "fruits", "dairy", "kirana", "mart", "basket", "blinkit", "zepto", "instamart", "bigbasket", "jiomart", "daily essentials", "staples", "fresh produce", "10 minutes"],
  shopping: ["shop", "store", "marketplace", "electronics", "appliances", "mobiles", "laptops", "best price", "free delivery", "add to cart", "bestsellers", "deals of the day", "amazon", "flipkart", "snapdeal", "home and kitchen", "gadgets", "buy online"],
  fashion: ["fashion", "clothing", "apparel", "clothes", "shirts", "jeans", "kurta", "saree", "sneakers", "footwear", "dresses", "ethnic wear", "handbags", "myntra", "ajio", "new arrivals", "menswear", "womenswear", "lifestyle", "accessories"],
  pharmacy: ["pharmacy", "medicine", "medicines", "chemist", "prescription", "healthcare", "pharmeasy", "netmeds", "1mg", "apollo", "diagnostics", "lab tests", "drugs", "wellness", "upload prescription"],
  travel: ["flights", "flight", "airline", "airways", "train", "trains", "irctc", "railway", "pnr", "bus booking", "redbus", "makemytrip", "cabs", "holiday", "holidays", "tour packages", "airport", "travel", "yatra", "cleartrip"],
  stays: ["hotel", "hotels", "resort", "resorts", "homestay", "villa", "check-in", "check-out", "per night", "guests", "accommodation", "hostel", "stays", "airbnb", "oyo", "rooms", "booking"],
  tickets: ["movie", "movies", "cinema", "showtimes", "bookmyshow", "concert", "concerts", "live events", "match tickets", "theatre", "tickets", "pvr", "inox", "box office", "comedy shows", "events"],
  parcels: ["courier", "parcel", "parcels", "shipment", "shipments", "consignment", "cargo", "dtdc", "bluedart", "delhivery", "logistics", "freight", "awb", "tracking id", "pickup", "speed post", "track your shipment", "send a parcel"],
  bills: ["recharge", "bill payment", "pay bills", "electricity bill", "dth", "postpaid", "prepaid", "broadband", "fastag", "gas cylinder", "water bill", "utility", "mobile recharge", "credit card bill", "bbps"],
  finance: ["bank", "banking", "loan", "loans", "credit card", "insurance", "mutual fund", "mutual funds", "invest", "investing", "stocks", "demat", "net banking", "fixed deposit", "interest rate", "savings account", "trading", "zerodha", "ifsc"],
  learning: ["course", "courses", "learn", "learning", "tutorial", "certification", "online classes", "exam", "university", "e-learning", "upskill", "bootcamp", "udemy", "coursera", "byju", "unacademy", "lessons", "mock tests"],
};

const HOST_WEIGHT = 3, TITLE_WEIGHT = 2, BODY_WEIGHT = 1, BODY_CAP = 6, BODY_CHARS = 3000;

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LISTS = (Object.entries(CATEGORY_WORDS) as Array<[Exclude<SiteCategory, "other">, readonly string[]]>)
  .map(([category, words]) => ({ category, words: words.map((w) => ({ w, re: new RegExp(`(?:^|[^a-z0-9])${esc(w)}`, "i") })) }));

/**
 * The category the host, the title and the first of the words point to. `sure` when the winner has at least 3 points and
 * leads the next by 2: a site that says "food" in its name and its title and lists restaurants, not one that sells a
 * little of everything. Null when nothing on the page points anywhere.
 */
export function categoryByRules(host: string, title: string, text: string): { category: SiteCategory; sure: boolean } | null {
  const labels = host.toLowerCase().replace(/^www\./, "").split(/[.-]/).filter(Boolean);
  const t = title.toLowerCase();
  const body = text.slice(0, BODY_CHARS).toLowerCase();
  const scored = LISTS.map(({ category, words }) => {
    let score = 0, inBody = 0;
    for (const { w, re } of words) {
      const one = w.replace(/\s+/g, "");
      if (labels.some((l) => l.startsWith(one) || l.endsWith(one))) score += HOST_WEIGHT;
      if (re.test(t)) score += TITLE_WEIGHT;
      if (re.test(body)) inBody += BODY_WEIGHT;
    }
    return { category, score: score + Math.min(inBody, BODY_CAP) };
  }).sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  if (!first || first.score <= 0) return null;
  return { category: first.category, sure: first.score >= 3 && first.score - (second?.score ?? 0) >= 2 };
}
