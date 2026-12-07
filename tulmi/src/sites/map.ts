/**
 * WHERE THINGS ARE ON A SITE A PERSON CONNECTED (docs/sites.md "The map of a site").
 *
 *   placeOf(label, href, site)     which kind of page a link opens (their cart, their addresses, returns, help…), or null
 *   placesOf(links, site)          the best link for each kind on a page
 *   mergePlaces(had, found)        the map so far, with what this page added
 *   MAP_PLACES                     the same choice, as the phone runs it inside its own signed-in WebView
 *   NAV_START / splitNav(text)     how the phone's read carries what it found, and how the server takes it off the words
 *   placesLine(places)             the map as a bot is told it
 *
 * The orders page was the one page of a site X0 knew (ordersPage.ts). So "how do I return this on Myntra", "open my
 * wishlist", "where do I change my address" were answered from what a model remembers of the site, which is how a person
 * gets sent to a page that moved two redesigns ago. Now every page of a site that is read while they are signed in
 * (the home page, their account, their orders) gives up its own links to the places people ask about, and those are kept
 * with the login. The bot is told them, so guidance is the site's own link, read off the site, as that person sees it.
 *
 * No guessed addresses, no search engine, no model: a link the site itself shows, matched by its words and its path, on
 * the site's own host, https only. An address is not a secret; it is kept beside the slip, not inside it.
 */
import { bestOrdersLink, type Link } from "./ordersPage.js";

export const PLACE_KINDS = ["orders", "account", "cart", "saved", "addresses", "payments", "returns", "track", "offers", "membership", "settings", "help"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export interface Place { kind: PlaceKind; label: string; url: string }

/** What each kind is called to a bot and a person. */
export const PLACE_NAMES: Readonly<Record<PlaceKind, string>> = {
  orders: "their orders", account: "their account", cart: "their cart", saved: "wishlist and saved items", addresses: "saved addresses",
  payments: "payment methods, wallet and gift cards", returns: "returns, refunds and cancellations", track: "tracking an order",
  offers: "offers, coupons and rewards", membership: "membership and subscriptions", settings: "settings and notifications", help: "help and support",
};

/** Each kind's words (what a person reads on the link) and paths, as sources, so the phone's copy is the same list. Orders are ordersPage.ts's. */
const RULES: Array<[PlaceKind, string, string]> = [
  ["cart", "\\b(?:cart|bag|basket|trolley|checkout)\\b", "/(?:view-?)?(?:cart|bag|basket|checkout)(?:/|$|\\?)"],
  ["saved", "\\b(?:wish ?list|favou?rites?|saved (?:items|for later)|my list|shortlist)\\b", "/(?:my-?)?(?:wish-?list|favou?rites?|saved|shortlist)(?:/|$|\\?)"],
  ["addresses", "\\b(?:(?:saved |my |your |manage )?address(?:es)?(?: book)?)\\b", "/(?:my-?|account/|user/)?address(?:es)?(?:-?book)?(?:/|$|\\?)"],
  ["payments", "\\b(?:payments?(?: methods?| options)?|saved cards?|wallet|gift ?cards?|upi|credits?|pay balance|refund status)\\b", "/(?:payments?|wallet|saved-?cards?|gift-?cards?|credits)(?:/|$|\\?)"],
  ["returns", "\\b(?:returns?(?: (?:&|and) (?:refunds?|exchanges?|orders))?|refunds?|exchanges?|cancel(?:lations?| (?:an |your )?order)?)\\b", "/(?:returns?|refunds?|exchange|cancel(?:lation)?s?)(?:/|$|\\?)"],
  ["track", "\\b(?:track (?:an |your |my )?(?:order|package|parcel|shipment|booking)|order status|pnr status|where is my order)\\b", "/(?:track(?:ing|-?order)?|order-?status|pnr)(?:/|$|\\?)"],
  ["offers", "\\b(?:offers?|coupons?|vouchers?|rewards?|deals|promo(?:tion)?s?|super ?coins?|points)\\b", "/(?:offers?|coupons?|vouchers?|rewards?|deals)(?:/|$|\\?)"],
  ["membership", "\\b(?:membership|subscriptions?|my plan|prime|premium)\\b", "/(?:membership|subscriptions?|prime|premium)(?:/|$|\\?)"],
  ["settings", "\\b(?:settings|preferences|notifications?|privacy settings|security|change password|language)\\b", "/(?:settings|preferences|notifications?|security)(?:/|$|\\?)"],
  ["help", "\\b(?:help(?: cent(?:er|re))?|support|customer (?:care|service|support)|contact us|faqs?|chat with us|report (?:an |a )?(?:issue|problem))\\b", "/(?:help|support|contact(?:-?us)?|customer-?(?:care|service)|faqs?)(?:/|$|\\?)"],
  ["account", "\\b(?:my account|your account|account|my profile|profile)\\b", "/(?:my-?)?(?:account|profile|user)(?:/|$|\\?)"],
];
/** Pages that are the site's own small print or its shop window, never a place a person keeps something. */
const NOT_PATH = "/(?:terms|privacy(?:-policy)?|policy|policies|legal|careers|blog|press|about(?:-us)?|investors?|sitemap|sell(?:er)?s?)(?:/|$)";
const NOT_WORDS = "\\b(?:conditions of (?:use|sale)|terms|privacy policy|careers|press|about us|investor|sitemap|sell on|become a|download (?:the )?app|gift card terms)\\b";

const rules = RULES.map(([k, w, p]) => [k, new RegExp(w, "i"), new RegExp(p, "i")] as const);
const notPath = new RegExp(NOT_PATH, "i"), notWords = new RegExp(NOT_WORDS, "i");

const squash = (s: string | undefined): string => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

function onSite(href: string | undefined, site: string): URL | null {
  let u: URL;
  try { u = new URL(String(href ?? "")); } catch { return null; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || !(h === site || h.endsWith(`.${site}`))) return null;
  return u;
}

/** The kind of place a link opens and how sure that is (words and path 2, one of them 1), or null. A long label is prose, not a menu entry. */
export function placeOf(label: string | undefined, href: string | undefined, site: string): { kind: PlaceKind; sure: number; url: string; label: string } | null {
  const u = onSite(href, site);
  if (!u) return null;
  const said = squash(label), path = u.pathname.toLowerCase();
  if (!said || said.length > 40 || notPath.test(path) || notWords.test(said)) return null;
  const url = `${u.origin}${u.pathname}${u.search}`.slice(0, 400);
  for (const [kind, words, paths] of rules) {
    const w = words.test(said), p = paths.test(path);
    // Help may live under a path the others may not; every other kind needs the link's own words to say it.
    if (w) return { kind, sure: p ? 2 : 1, url, label: said };
    if (p && kind !== "account") return { kind, sure: 1, url, label: said };
  }
  return null;
}

/** The best link for each kind on one page: the surest, then the shortest address (a menu entry, not a deep page). */
export function placesOf(links: readonly Link[], site: string): Place[] {
  const best = new Map<PlaceKind, { sure: number; url: string; label: string }>();
  const orders = bestOrdersLink(links, site);
  if (orders) best.set("orders", { sure: 3, url: orders, label: "Your orders" });
  for (const l of links) {
    const p = placeOf(l.label, l.href, site);
    if (!p) continue;
    const had = best.get(p.kind);
    if (!had || p.sure > had.sure || (p.sure === had.sure && p.url.length < had.url.length)) best.set(p.kind, p);
  }
  return PLACE_KINDS.flatMap((kind) => { const b = best.get(kind); return b ? [{ kind, label: b.label, url: b.url }] : []; });
}

/** The map so far with what a page added: a kind found again takes the newer address (sites move their pages). */
export function mergePlaces(had: readonly Place[], found: readonly Place[]): Place[] {
  const by = new Map<PlaceKind, Place>();
  for (const p of [...had, ...found]) by.set(p.kind, p);
  return PLACE_KINDS.flatMap((k) => { const p = by.get(k); return p ? [p] : []; });
}

/** A kept map, read back: only what is still the shape of one. */
export function placesFrom(v: unknown, site: string): Place[] {
  if (!Array.isArray(v)) return [];
  const out: Place[] = [];
  for (const x of v) {
    const o = (x ?? {}) as Record<string, unknown>;
    const kind = PLACE_KINDS.find((k) => k === o.kind), u = onSite(typeof o.url === "string" ? o.url : "", site);
    if (kind && u) out.push({ kind, label: squash(typeof o.label === "string" ? o.label : "") || PLACE_NAMES[kind], url: `${u.origin}${u.pathname}${u.search}`.slice(0, 400) });
  }
  return mergePlaces([], out);
}

export const NAV_START = "[x0-nav]";
export const NAV_END = "[/x0-nav]";
const NAV_LINES = 40;

/**
 * THE SAME CHOICE ON THE PHONE: a function of the site that returns "label\taddress" lines for the page's links that open one
 * of these places, the lists above word for word. The phone only gathers; the server decides again what each one is
 * (splitNav), so a page cannot name its own links.
 */
export const MAP_PLACES = `function (site) {
  var RULES = ${JSON.stringify(RULES.map(([, w, p]) => [w, p]))};
  var NOT_PATH = new RegExp(${JSON.stringify(NOT_PATH)}, "i"), NOT_WORDS = new RegExp(${JSON.stringify(NOT_WORDS)}, "i");
  var ORDERS = /\\b(?:orders?|order history|purchases|bookings|trips|reservations)\\b/i;
  var out = [], seen = {}, as = document.querySelectorAll("a[href]");
  for (var i = 0; i < as.length && i < 800 && out.length < ${NAV_LINES}; i++) {
    var a = as[i], u;
    try { u = new URL(a.href); } catch (e) { continue; }
    var h = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || !(h === site || h.slice(-site.length - 1) === "." + site)) continue;
    var said = String(a.innerText || a.getAttribute("aria-label") || a.getAttribute("title") || "").replace(/\\s+/g, " ").trim().slice(0, 80);
    if (!said || said.length > 40 || NOT_PATH.test(u.pathname) || NOT_WORDS.test(said)) continue;
    var hit = ORDERS.test(said);
    for (var j = 0; j < RULES.length && !hit; j++) hit = new RegExp(RULES[j][0], "i").test(said) || new RegExp(RULES[j][1], "i").test(u.pathname);
    var url = u.origin + u.pathname + u.search;
    if (!hit || seen[url]) continue;
    seen[url] = 1;
    out.push(said.replace(/\\t/g, " ") + "\\t" + url.slice(0, 400));
  }
  return out;
}`;

/** The nav block the phone's read wrote, taken off the words and judged here. The model that reads the page is never shown it. */
export function splitNav(text: string, site: string): { text: string; places: Place[] } {
  const a = text.indexOf(NAV_START), b = text.indexOf(NAV_END);
  if (a < 0 || b < a) return { text, places: [] };
  const links: Link[] = [];
  for (const line of text.slice(a + NAV_START.length, b).split("\n").slice(0, NAV_LINES * 2 + 2)) {
    const [label, href] = line.split("\t");
    if (label && href) links.push({ label, href });
  }
  return { text: (text.slice(0, a) + text.slice(b + NAV_END.length)).trim(), places: placesOf(links, site) };
}

/** The map as a bot is told it: "their cart https://…; saved addresses https://…". */
export function placesLine(places: readonly Place[]): string {
  return places.map((p) => `${PLACE_NAMES[p.kind]} ${p.url}`).join("; ");
}

/** Whether these words name this site: its host's own name ("myntra" of myntra.com), or the name it goes by. */
export function namesSite(words: string, site: string, name?: string): boolean {
  const w = ` ${words.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, " ")} `;
  const own = site.toLowerCase().split(".")[0] ?? "";
  return (own.length >= 3 && w.includes(` ${own} `)) || w.includes(` ${site.toLowerCase()} `) || (!!name && name.length >= 3 && w.includes(` ${name.toLowerCase()} `));
}

/**
 * THE MAPS AS A BOT IS TOLD THEM, in the least room: a site the words name (this message, or the one before it) gets its
 * places with their addresses; every other site only the names of what is known, so the bot knows it can ask for them
 * (site_places). With one or two sites there is room for all of it.
 */
export function placesTold(sites: ReadonlyArray<{ site: string; name?: string; places?: ReadonlyArray<{ kind: string; label: string; url: string }> }>, words: string): string[] {
  const mapped = sites.map((s) => ({ ...s, places: placesFrom(s.places, s.site) })).filter((s) => s.places.length);
  const few = mapped.length <= 2;
  return mapped.slice(0, 12).map((s) => (few || namesSite(words, s.site, s.name)
    ? `${s.name ?? s.site} (${s.site}): ${placesLine(s.places)}`
    : `${s.name ?? s.site} (${s.site}): known pages: ${s.places.map((p) => p.kind).join(", ")}`));
}
