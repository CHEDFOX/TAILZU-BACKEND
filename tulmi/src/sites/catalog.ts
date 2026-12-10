/**
 * THE SITES SOMEBODY MAY SIGN IN TO, AND WHERE EACH ONE'S SIGN-IN REALLY IS (docs/sites.md).
 *
 *   SITE_CATALOG     the vetted list: a name, the ways people write it, the host, and the page its sign-in is on
 *   searchSites(q)   the entries that match what was typed, best first
 *   catalogSite(h)   the entry for a host, if it is one of ours
 *   catalogHosts()   every host here, for the gate
 *
 * WHY THIS IS CODE AND NOT A SETTING. A search that sends somebody to sign in is the one screen in the product
 * where landing on the wrong host costs them their password, so what it may offer is a reviewed change with a
 * test beside it, never a line someone can mistype on a server — the same reasoning web/search/catalog.ts gives
 * for its own lists. CLOUD_BROWSER_SITES stays as it was, for a host an operator adds on purpose; this list is
 * what a person can FIND by typing, and nothing reaches the panel that is not on one of the two.
 *
 * WHAT AN ENTRY PROMISES. `signIn` is the site's own sign-in page, on `host` or a sign-in host the same company
 * runs, read from the site itself. It is not a search result and never a link anybody sent us: `sign-in by
 * search result` is how phishing works, and the whole value of typing a name here is that the name decides the
 * host rather than the person having to read one. A site that moves its sign-in gets an edit here, which is a
 * pull request somebody reads.
 *
 * Adding one: check the page is the real sign-in (open it, see the company's own certificate), keep `host` to
 * what the cookies belong to, and add the ways people say the name to `aliases` — searching is for people who
 * know the shop, not the domain. The high-demand sites of the world and of each country are directory.ts, checked by
 * scripts/verify-site-directory.ts; the six below are the ones whose orders and search pages are known as well.
 *
 *   suggestedSites(cc)  the list before anybody types: the person's country's high-demand sites and everybody's
 *   categoryOf(e)       what an entry is for, as sites/known.ts names kinds
 */
import { DIRECTORY } from "./directory.js";
import { isCategory, type SiteCategory } from "./known.js";
import { CATEGORY_WORDS } from "./dossier/category.js";

export interface SiteEntry {
  /** Stable id, and the key of a row in the store. */
  id: string;
  /** What it is called, as a person would say it. */
  name: string;
  /** The host the session belongs to: what store.ts keeps a cookie jar under. */
  host: string;
  /**
   * Where the phone starts to sign in: the site's own sign-in page, or — for a site that keeps its sign-in in a drawer
   * on the home page — the home page. It is only ever a START. The phone checks it really is a sign-in (phone.ts
   * PAGE_SHAPE) and, if not, presses the site's own "Sign in" (FIND_LOGIN), so an address that has moved since it
   * was written here degrades to one extra step instead of a 404.
   *
   * Seen working in a phone's browser on 21 Nov 2026: amazon (its home opens a sign-in sheet), flipkart and
   * swiggy (straight to the form), bluedart (home, then its own "Sign in"). Amazon's old /ap/signin is a 404
   * without its query string, and bluedart's /login is not a sign-in — both caught by testing, not by reading.
   */
  signIn: string;
  /**
   * The site's own list of the person's orders, to keep an eye on once they are signed in ("Keep an eye on my
   * orders"). Only where the site has one address for it: a site whose orders page carries the person's id in the
   * address, or that has no such page, has none, and is offered no watch.
   */
  orders?: string;
  /**
   * The site's own search, with `{q}` where the words go: where an order starts when the restaurant's own page is not
   * known yet (src/sites/history/plan.ts). Only on the site's host, like everything else here.
   */
  search?: string;
  /**
   * What the address of one restaurant's or product's page has in it on this site ("/restaurants/", "/dp/"), so a link to
   * it can be picked out of the orders page and an order can start there instead of at the search.
   */
  placePath?: string;
  /**
   * Where the site keeps its pictures (its image servers): the only hosts a dish's or product's photo is taken from, read
   * off its orders page on the phone (src/sites/history/pictures.ts). A picture anywhere else is not shown.
   */
  images?: string[];
  /** What it is for, shown beside the name ("Food", "Shopping", "Streaming"…; categoryOf reads it as a kind of site). */
  category: string;
  /** Other ways it is typed, lower case. Searching is by name, host and these. */
  aliases: string[];
  /**
   * Where it is in demand: ISO 3166 country codes ("IN", "GB"), or "*" for everywhere (directory.ts). What the suggested list
   * offers a person, and what a search puts first.
   */
  regions?: readonly string[];
  /** Countries an everywhere site is not open in (directory.ts): never offered there, and found there only by its name. */
  notIn?: readonly string[];
  /** How much it is asked for where it is listed, 1 to 100: the suggested list's order, and a search's tie-break. */
  rank?: number;
  /** What people look for that this site answers, lower case ("pizza", "cab", "iphone"), beside what its category answers. */
  keywords?: readonly string[];
}

/**
 * THE SIX KNOWN IN FULL: their sign-in, orders and search pages read off each site by hand. Every line is a host somebody's
 * password may be typed at, so this and the directory grow by review, one site at a time, and an operator who wants a host
 * that is in neither adds it to CLOUD_BROWSER_SITES instead.
 */
const KNOWN_IN_FULL: readonly SiteEntry[] = [
  {
    id: "amazon-in", name: "Amazon", host: "amazon.in", category: "Shopping", regions: ["IN"], rank: 99,
    signIn: "https://www.amazon.in/", orders: "https://www.amazon.in/gp/css/order-history",
    search: "https://www.amazon.in/s?k={q}", placePath: "/dp/",
    images: ["m.media-amazon.com", "images-eu.ssl-images-amazon.com", "images-na.ssl-images-amazon.com"],
    aliases: ["amazon", "amazon india", "amzn", "orders"],
  },
  {
    id: "flipkart", name: "Flipkart", host: "flipkart.com", category: "Shopping", regions: ["IN"], rank: 96,
    signIn: "https://www.flipkart.com/account/login", orders: "https://www.flipkart.com/account/orders",
    search: "https://www.flipkart.com/search?q={q}", placePath: "/p/",
    images: ["rukminim1.flixcart.com", "rukminim2.flixcart.com", "rukmini1.flixcart.com"],
    aliases: ["flipkart", "orders"],
  },
  {
    id: "swiggy", name: "Swiggy", host: "swiggy.com", category: "Food", regions: ["IN"], rank: 94,
    signIn: "https://www.swiggy.com/auth", orders: "https://www.swiggy.com/my-account/orders",
    search: "https://www.swiggy.com/search?query={q}", placePath: "/restaurants/",
    images: ["media-assets.swiggy.com"],
    aliases: ["swiggy", "food", "order food", "instamart"],
  },
  {
    id: "zomato", name: "Zomato", host: "zomato.com", category: "Food", regions: ["IN"], rank: 92,
    signIn: "https://www.zomato.com/login", images: ["b.zmtcdn.com"],
    aliases: ["zomato", "food", "order food", "blinkit"],
  },
  {
    id: "irctc", name: "IRCTC", host: "irctc.co.in", category: "Travel", regions: ["IN"], rank: 90,
    signIn: "https://www.irctc.co.in/nget/train-search",
    aliases: ["irctc", "train", "trains", "railway", "rail", "pnr", "ticket"],
  },
  {
    id: "bluedart", name: "Blue Dart", host: "bluedart.com", category: "Parcels", regions: ["IN"], rank: 58,
    signIn: "https://www.bluedart.com/",
    aliases: ["blue dart", "bluedart", "courier", "parcel", "shipment"],
  },
];

/**
 * EVERY SITE A PERSON CAN FIND BY TYPING, OR PICK FROM THE LIST: the six known in full, then the directory (directory.ts), the
 * high-demand sites of the world and of each country. One host, one entry: a test holds it.
 */
export const SITE_CATALOG: readonly SiteEntry[] = [...KNOWN_IN_FULL, ...DIRECTORY];

const norm = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ");

/** Directory labels that are one of known.ts's kinds by another name: an insurer is finance, a power company bills. */
const AS_KIND: Readonly<Record<string, SiteCategory>> = { insurance: "finance", utilities: "bills" };

/**
 * What a site is for, as the rest of sites knows kinds (known.ts): its category lower-cased, Insurance as finance and
 * Utilities as bills, and "other" for the rest (Streaming, Government, Health, Jobs…).
 */
export function categoryOf(e: Pick<SiteEntry, "category">): SiteCategory {
  const c = e.category.toLowerCase();
  return AS_KIND[c] ?? (isCategory(c) ? c : "other");
}

// ------------------------------------------------------------------------------------------------ where it is in demand

/** The countries some entry is listed for: a country nobody listed is offered what everybody uses. */
export const DIRECTORY_COUNTRIES: ReadonlySet<string> = new Set(SITE_CATALOG.flatMap((e) => e.regions ?? []).filter((r) => r !== "*"));

const everywhere = (e: SiteEntry, cc?: string): boolean => !!e.regions?.includes("*") && !(cc && e.notIn?.includes(cc));
const listedIn = (e: SiteEntry, cc: string | undefined): boolean => !!cc && !!e.regions?.includes(cc);

/** How much where a site is in demand counts for this person: their country's own, then everybody's, then another country's. */
function placeBoost(e: SiteEntry, cc: string | undefined): number {
  if (listedIn(e, cc)) return 18;
  if (everywhere(e, cc)) return 8;
  return cc ? -20 : 0;
}

// ------------------------------------------------------------------------------------------------ the smart search

/** Words that say what somebody wants to do, not where: dropped when the query has any other word ("order food" is "food"). */
const FILLER = new Set([
  "a", "an", "the", "my", "me", "i", "to", "for", "on", "in", "at", "of", "and", "near", "app", "apps", "site", "sites", "website", "web",
  "online", "official", "login", "log", "sign", "signin", "account", "open", "connect", "www", "com", "order", "orders", "buy", "book", "get",
  "pay", "check", "track", "want", "need", "some",
]);

/** The words a query is made of, lower case, letters and digits only; the filler goes when anything else is left. */
export function queryWords(q: string): string[] {
  const all = norm(q).split(/[^a-z0-9&+]+/).map((w) => w.replace(/^[&+]+|[&+]+$/g, "")).filter((w) => w.length >= 2);
  const content = all.filter((w) => !FILLER.has(w));
  return content.length ? content : all;
}

/**
 * How far apart two words are, in letters changed, added, dropped or swapped (optimal string alignment), stopping at
 * `most` + 1: "flipcart" is 1 from "flipkart", "zomatto" 1 from "zomato", "amzon" 1 from "amazon".
 */
export function editDistance(a: string, b: string, most = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > most) return most + 1;
  const prev2: number[] = new Array(b.length + 1).fill(0);
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      cur[j] = v;
      if (v < low) low = v;
    }
    if (low > most) return most + 1;
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j]!;
    prev = cur;
  }
  return prev[b.length]!;
}

/** How many letters a word may be off by and still be meant: none under four letters, one up to six, two from seven. */
const slack = (w: string): number => (w.length < 4 ? 0 : w.length < 7 ? 1 : 2);

/** What each entry is searched by, worked out once. */
interface Index {
  e: SiteEntry;
  name: string;
  nameWords: string[];
  aliases: string[];
  aliasWords: string[];
  /** The host without its ending, run together: "zeptonow", "marksandspencer", "canadapostpostescanada". */
  body: string;
  keywords: string[];
  kind: SiteCategory;
  label: string;
}
const lettersOf = (s: string): string => norm(s).replace(/[^a-z0-9]/g, "");
/**
 * Built on the first search, not when this file loads: known.ts and this file read each other, and whichever loads second
 * finds the other half-made.
 */
let index: readonly Index[] | null = null;
const INDEX = (): readonly Index[] => (index ??= SITE_CATALOG.map((e) => {
  const aliases = e.aliases.map(norm);
  return {
    e, name: norm(e.name), nameWords: norm(e.name).split(/[^a-z0-9&+]+/).filter(Boolean), aliases,
    aliasWords: [...new Set(aliases.flatMap((a) => a.split(/[^a-z0-9&+]+/)).filter((w) => w.length >= 2))],
    body: lettersOf(e.host.split(".")[0] ?? e.host),
    keywords: (e.keywords ?? []).map(norm), kind: categoryOf(e), label: e.category.toLowerCase(),
  };
}));

/** Words that name a kind of site, beyond each kind's own word lists (dossier/category.ts): what people type for each. */
const KIND_WORDS: Readonly<Partial<Record<SiteCategory, readonly string[]>>> = {
  food: ["food", "eat", "meal", "lunch", "dinner", "breakfast", "delivery", "takeout", "restaurant", "restaurants", "coffee"],
  grocery: ["grocery", "groceries", "milk", "vegetables", "fruits", "essentials", "supermarket", "instant"],
  shopping: ["shopping", "shop", "electronics", "mobile", "phone", "laptop", "tv", "furniture", "deals", "sale", "gifts"],
  fashion: ["fashion", "clothes", "clothing", "shoes", "dress", "beauty", "makeup", "skincare"],
  pharmacy: ["pharmacy", "medicine", "medicines", "chemist", "doctor", "health"],
  travel: ["travel", "flight", "flights", "train", "trains", "bus", "cab", "cabs", "taxi", "ride", "airline", "trip", "holiday"],
  stays: ["hotel", "hotels", "stay", "stays", "room", "rooms", "resort", "hostel", "homestay"],
  tickets: ["tickets", "ticket", "movie", "movies", "cinema", "concert", "events", "show", "shows"],
  parcels: ["parcel", "parcels", "courier", "package", "shipment", "tracking", "post", "mail"],
  bills: ["bill", "bills", "recharge", "mobile", "broadband", "internet", "electricity", "dth", "wifi"],
  finance: ["wallet", "payments", "money", "transfer"],
  learning: ["learn", "learning", "course", "courses", "classes", "study", "exam", "language"],
};
/**
 * The words of the labels that are not a kind of their own (catalog categoryOf reads them as "other", or as a kind by another
 * name), keyed by the label lower-cased: "passport" finds Government sites, "doctor" Health ones.
 */
const LABEL_WORDS: Readonly<Record<string, readonly string[]>> = {
  streaming: ["streaming", "stream", "movies", "movie", "series", "shows", "tv", "music", "songs", "podcasts", "watch", "cricket", "anime"],
  utilities: ["electricity", "power", "gas", "water", "energy", "lpg", "cylinder"],
  insurance: ["insurance", "insure", "policy", "premium", "claim"],
  government: ["government", "gov", "passport", "tax", "taxes", "visa", "licence", "license", "id", "aadhaar", "pan", "pension", "benefits"],
  health: ["health", "doctor", "doctors", "appointment", "clinic", "hospital", "gp", "gym", "fitness", "lab", "tests"],
  jobs: ["job", "jobs", "career", "careers", "hiring", "work", "resume", "cv", "freelance"],
  property: ["property", "rent", "rental", "flat", "flats", "apartment", "house", "home", "real estate", "pg"],
  cars: ["car", "cars", "used car", "bike", "bikes", "vehicle", "auto"],
  gaming: ["game", "games", "gaming", "console"],
  news: ["news", "newspaper", "headlines"],
  apps: ["app", "apps", "software", "subscription", "ai", "productivity"],
  "home services": ["cleaning", "repair", "plumber", "electrician", "salon", "maid", "pest control", "home services"],
};

/** The kinds a word names: "biryani" is food, "pnr" travel, "recharge" bills (dossier/category.ts's lists and these). */
function kindsOfWord(w: string): Set<string> {
  const out = new Set<string>();
  for (const [kind, words] of Object.entries(KIND_WORDS)) if (words!.includes(w)) out.add(kind);
  for (const [kind, words] of Object.entries(CATEGORY_WORDS)) if (words.some((x) => x === w)) out.add(kind);
  for (const [label, words] of Object.entries(LABEL_WORDS)) if (words.includes(w)) out.add(label);
  return out;
}

/**
 * Every word the directory is searched by: its names, other names, keywords and the kinds' words. A word typed exactly as one
 * of these is meant as itself, and is never read as a slip of another ("iphone" is Apple's, not one letter off "phone pe").
 */
let vocabulary: ReadonlySet<string> | null = null;
const VOCABULARY = (): ReadonlySet<string> => (vocabulary ??= new Set([
  ...INDEX().flatMap((x) => [...x.nameWords, ...x.aliasWords, ...x.keywords.flatMap((k) => k.split(" "))]),
  ...Object.values(KIND_WORDS).flat(), ...Object.values(CATEGORY_WORDS).flat(), ...Object.values(LABEL_WORDS).flat().flatMap((w) => w.split(" ")),
]));

/** What a "kind" word (food, parcel, train) scores where it is the start of a site's name or one of its words: not a name. */
const GENERIC = 30;
/** And where the site is listed under it, by another name or what it sells ("cab" is one of Uber's): more than its kind alone. */
const SAYS_KIND = 38;

/** How well one word of a query matches one entry: 0 for not at all. Its name beats its other names, which beat what it sells. */
function wordScore(x: Index, w: string): number {
  if (lettersOf(x.name) === w) return 78;
  // A word that names a kind of site ("food", "parcel") is not a name even where it is one word of the name ("Saudi
  // Electricity", "Income Tax", "Pizza Hut"), a site lists it among its other names ("order food" is one of Swiggy's) or its
  // name starts with it (foodpanda): it finds the site the way its kind does, from where the person is.
  const kinds = kindsOfWord(w);
  const generic = kinds.size > 0;
  if (x.nameWords.includes(w)) return generic ? SAYS_KIND : 78;
  if (x.aliases.includes(w)) return generic ? SAYS_KIND : 72;
  if (x.nameWords.some((n) => n.startsWith(w)) || lettersOf(x.name).startsWith(w)) return generic ? GENERIC : 66;
  if (x.aliasWords.includes(w)) return generic ? GENERIC : 58;
  if (w.length >= 3 && x.body.startsWith(w)) return generic ? GENERIC : 54;
  if (w.length >= 3 && x.aliases.some((a) => a.startsWith(w))) return generic ? GENERIC : 50;
  if (w.length >= 4 && x.body.includes(w)) return generic ? GENERIC : 46;
  const s = VOCABULARY().has(w) ? 0 : slack(w);
  if (s && [...x.nameWords, lettersOf(x.name), x.body, ...x.aliasWords].some((n) => n.length >= 4 && editDistance(w, n, s) <= s)) return 44;
  // What it sells: a keyword that is the word (40, or 32 for a kind's word: "train" is ixigo's and every rail site's), then a
  // keyword it is one word of ("dog food" is not a food site). A kind's word the site itself is listed under ("cab" for Uber,
  // "train" for IRCTC) is above its kind alone.
  if (x.keywords.includes(w)) return generic ? SAYS_KIND : 40;
  if (x.keywords.some((k) => k.split(" ").includes(w))) return generic ? (kinds.has(x.label) || kinds.has(x.kind) ? GENERIC : 24) : 36;
  if (w.length >= 4 && x.keywords.some((k) => k.startsWith(w))) return 32;
  if (x.label === w || x.label.startsWith(w) && w.length >= 4) return 30;
  // A label narrower than its kind is the closer match: "electricity" is a power company's (Utilities) before a phone company's (Bills).
  if (kinds.has(x.label) && x.label !== x.kind) return 28;
  if (kinds.has(x.kind) && x.kind !== "other" || kinds.has(x.label)) return 26;
  return 0;
}

/** The score at and above which a match is a name, not only something the site sells: those are found from any country. */
const NAMED = 44;

/** What was typed looks like an address ("evil.net", "https://…", "javascript:…"): then only the host decides, never a word of it. */
const looksLikeAddress = (q: string): boolean =>
  /:\/\//.test(q) || /^\s*[a-z][a-z0-9+.-]*:\S/i.test(q) || (!/\s/.test(q.trim()) && /\.[a-z]{2,}/i.test(q));

/**
 * The host of what was typed as an address, held as find.ts addressSite holds one: http or https, no name or password in it
 * ("user:pw@myntra.com" is not Myntra), no port but the usual. Anything else is no host at all.
 */
function addressHost(q: string): string {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(q.trim()) ? q.trim() : `https://${q.trim()}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    if (u.username || u.password || (u.port && u.port !== "443" && u.port !== "80")) return "";
    return u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  } catch {
    return "";
  }
}

export interface SearchOptions {
  /** The person's country (ISO 3166, region.ts): its sites come first, and a site only another country uses is found by name. */
  country?: string;
  limit?: number;
}

/**
 * THE ENTRIES THAT MATCH WHAT WAS TYPED, BEST FIRST. A site is found by its name, the other ways people write it, its address,
 * a slip of the keyboard ("flipcart", "amzon"), what it sells ("pizza", "iphone"), or what kind of site it is ("groceries",
 * "train", "recharge"); with several words, each that matches adds to it. Where it is in demand decides between equals:
 * the person's country's own sites first, then everybody's, and a site only another country uses is found by its name, never
 * by what it sells. The same name in two countries (Amazon) shows twice at most, the person's own first.
 *
 * Nothing matches an empty query or one letter: the list before anybody types is suggestedSites, not a search. And an
 * address finds only the entry whose host it is, so no address reaches the open web from here.
 */
export function searchSites(q: string, o: number | SearchOptions = {}): SiteEntry[] {
  const { country, limit = 8 } = typeof o === "number" ? { limit: o } : o;
  const cc = country?.toUpperCase();
  const needle = norm(q);
  if (needle.length < 2) return [];
  if (looksLikeAddress(needle)) {
    const h = addressHost(needle);
    return h ? SITE_CATALOG.filter((e) => h === e.host || h.endsWith(`.${e.host}`)).slice(0, limit) : [];
  }
  const words = queryWords(needle);
  if (!words.length) return [];
  const whole = lettersOf(needle);
  // One word that names a kind of site ("food") is not a name, though a site lists it among its other names or its name
  // starts with it: it is scored word by word, as a kind (wordScore).
  const kindOnly = words.length === 1 && kindsOfWord(words[0]!).size > 0;
  const scored: Array<{ e: SiteEntry; score: number }> = [];
  for (const x of INDEX()) {
    let match = 0;
    if (x.name === needle || lettersOf(x.name) === whole) match = 100;
    else if (!kindOnly && x.aliases.includes(needle)) match = 90;
    else if (!kindOnly && (x.name.startsWith(needle) || lettersOf(x.name).startsWith(whole) && whole.length >= 3)) match = 84;
    else {
      const each = words.map((w) => wordScore(x, w)).filter((v) => v > 0);
      if (each.length) match = Math.max(...each) + 8 * (each.length - 1);
    }
    if (!match) continue;
    // Something it sells, or the kind of site it is, finds a site where this person is, or one everybody uses: a Brazilian
    // pharmacy is no answer to "medicine" in Delhi. Its name finds it from anywhere.
    if (match < NAMED && cc && DIRECTORY_COUNTRIES.has(cc) && !listedIn(x.e, cc) && !everywhere(x.e, cc)) continue;
    scored.push({ e: x.e, score: match + placeBoost(x.e, cc) + (x.e.rank ?? 50) / 10 });
  }
  scored.sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name));
  const perName = new Map<string, number>();
  const out: SiteEntry[] = [];
  for (const { e } of scored) {
    const n = norm(e.name);
    const seen = perName.get(n) ?? 0;
    if (seen >= 2) continue;
    perName.set(n, seen + 1);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ before anybody types

/** How many of one kind the first screenful of suggestions holds, so it is not twelve shops. */
const SAME_KIND_FIRST = 3;

/**
 * THE SITES TO OFFER BEFORE ANYBODY TYPES, best first: the high-demand sites of the person's country and the ones everybody
 * uses, by how much each is asked for (their own country's a little ahead), at most three of a kind at the top so the list
 * reads as the things people do (shop, eat, travel, pay a bill, watch), and one entry a name. A country the directory does
 * not list, or none, is offered what everybody uses.
 */
export function suggestedSites(country?: string, limit = 12): SiteEntry[] {
  const cc = country?.toUpperCase();
  const pool = SITE_CATALOG
    .filter((e) => everywhere(e, cc) || listedIn(e, cc))
    .map((e) => ({ e, score: (e.rank ?? 50) + (listedIn(e, cc) ? 12 : 0) }))
    .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name))
    .map((x) => x.e);
  const names = new Set<string>();
  const kinds = new Map<string, number>();
  const first: SiteEntry[] = [], later: SiteEntry[] = [];
  for (const e of pool) {
    const n = norm(e.name);
    if (names.has(n)) continue;
    names.add(n);
    const k = e.category;
    const had = kinds.get(k) ?? 0;
    if (had < SAME_KIND_FIRST && first.length < limit) { kinds.set(k, had + 1); first.push(e); } else later.push(e);
  }
  return [...first, ...later].slice(0, limit);
}

export const catalogSite = (host: string): SiteEntry | undefined => SITE_CATALOG.find((e) => e.host === norm(host));
/** The entry a host belongs to, subdomains included ("www.swiggy.com" is Swiggy's). */
export const catalogFor = (host: string): SiteEntry | undefined => {
  const h = norm(host).replace(/\.$/, "");
  return SITE_CATALOG.find((e) => h === e.host || h.endsWith(`.${e.host}`));
};

/**
 * Where a site's sign-in may hand off to, as well as the site: the sign-in pages people actually use to get into
 * a shop with — Google's and Apple's. The phone lets the page go to these and nowhere else.
 */
export const SIGN_IN_HANDOFFS: readonly string[] = ["accounts.google.com", "appleid.apple.com"];
export const catalogHosts = (): string[] => SITE_CATALOG.map((e) => e.host);
