/**
 * WHERE A PERSON'S ORDERS ARE, ON ANY SITE (docs/sites.md "Orders on any site").
 *
 *   ordersLinkScore(label, href, site)   how much a link looks like the site's own "Your orders" (0: not at all)
 *   bestOrdersLink(links, site)          the one to open, or undefined
 *   accountLink(links, site)             where "Your orders" usually hides when the home page does not show it
 *   findOrdersPage(visit, state, site)   the server's browser, signed in as them: the home page, then their account page
 *   FIND_ORDERS                          the same choice, as the phone runs it inside its own signed-in WebView
 *
 * The catalog names the orders page of the six sites it knows (catalog.ts `orders`). Every other site somebody connects is
 * read the way a person finds their orders: from the site's own links — "Your orders", "My bookings", "Order history",
 * "Purchases", "Trips" — on the site's own host. No guessing addresses, no search engine, no model: a link the site itself
 * shows a signed-in person, matched by its words and its path. What was found is kept with the login (store.ts ordersUrl),
 * so it is looked for once.
 */
import type { SiteState, VisitedPage, VisitOptions } from "../web/browser/types.js";

export interface Link { label?: string; href?: string }

/** A link's words that say "your orders": the strongest first. Kept as sources, so the phone's copy is the same list. */
const WORDS: Array<[number, string]> = [
  [12, "\\b(?:your|my|past|recent|all) (?:orders?|order history|purchases|bookings|trips|reservations)\\b"],
  [11, "\\border(?:s| history|s & returns|s and returns)\\b"],
  [9, "\\b(?:purchase history|purchases|bookings?|my trips|trips|reservations|my tickets|booked tickets)\\b"],
  [5, "\\b(?:track (?:an |your )?order|order status|subscriptions)\\b"],
];
/** A path that is an orders page. */
const PATHS: Array<[number, string]> = [
  [8, "/(?:my-?|account/|user/|profile/)?orders?(?:-history|history)?(?:/|$|\\?)"],
  [7, "/(?:my-?)?(?:purchases|bookings|trips|reservations)(?:/|$|\\?)"],
  [6, "order-?history|orderhistory|my-?orders|myorders|your-?orders|purchase-?history"],
];
/** Words and paths that are anything but their orders: ordering something new, help, the rules. */
const NOT = "\\b(?:order (?:now|online|food|here)|place (?:an |your )?order|start (?:an |your )?order|help|support|faq|policy|policies|terms|privacy|careers|return policy|cancellation policy|shipping policy|track your parcel)\\b";
const NOT_PATH = "/(?:help|support|faq|policy|policies|terms|privacy|careers|blog|legal)(?:/|$)";
/** Their account, where the orders link often is when the home page shows only a menu. */
const ACCOUNT = "\\b(?:my account|your account|account|profile|my profile|hello,|hi,)\\b";
const ACCOUNT_PATH = "/(?:my-?)?(?:account|profile|user)(?:/|$|\\?)";

const words = WORDS.map(([n, s]) => [n, new RegExp(s, "i")] as const);
const paths = PATHS.map(([n, s]) => [n, new RegExp(s, "i")] as const);
const not = new RegExp(NOT, "i"), notPath = new RegExp(NOT_PATH, "i");
const account = new RegExp(ACCOUNT, "i"), accountPath = new RegExp(ACCOUNT_PATH, "i");

/** The link as an address on the site's own host (or a name under it), https only; else nothing. */
function onSite(href: string | undefined, site: string): URL | null {
  let u: URL;
  try { u = new URL(String(href ?? "")); } catch { return null; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || !(h === site || h.endsWith(`.${site}`))) return null;
  return u;
}

const squash = (s: string | undefined): string => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 120);

/** How much a link looks like their orders on this site; 0 when it is not one. */
export function ordersLinkScore(label: string | undefined, href: string | undefined, site: string): number {
  const u = onSite(href, site);
  if (!u) return 0;
  const said = squash(label), path = `${u.pathname}${u.search}`.toLowerCase();
  if ((said && not.test(said)) || notPath.test(u.pathname)) return 0;
  let n = 0;
  for (const [w, re] of words) if (said && re.test(said)) { n += w; break; }
  for (const [w, re] of paths) if (re.test(path)) { n += w; break; }
  // A link that only says it in its path is half as sure as one a person would read.
  return said || n >= 8 ? n : 0;
}

/** The link to their orders, best first; nothing that scored under 7 (a word alone, or a path alone that is not plain). */
export function bestOrdersLink(links: readonly Link[], site: string): string | undefined {
  let best: { url: string; n: number } | undefined;
  for (const l of links) {
    const n = ordersLinkScore(l.label, l.href, site);
    if (n < 7 || (best && best.n >= n)) continue;
    const u = onSite(l.href, site)!;
    best = { url: `${u.origin}${u.pathname}${u.search}`, n };
  }
  return best?.url;
}

/** Their account page on this site, when the home page has no orders link of its own. */
export function accountLink(links: readonly Link[], site: string): string | undefined {
  for (const l of links) {
    const u = onSite(l.href, site);
    if (!u || notPath.test(u.pathname)) continue;
    if (account.test(squash(l.label)) || accountPath.test(u.pathname)) return `${u.origin}${u.pathname}${u.search}`;
  }
  return undefined;
}

/** The links on a page the server's browser read (engine.ts READ_PAGE gives a link its href). */
export const linksOf = (page: Pick<VisitedPage, "elements">): Link[] =>
  page.elements.filter((e) => e.role === "link" && e.href).map((e) => ({ ...(e.label ? { label: e.label } : {}), href: e.href! }));

/** The site's front door: its own name, over https. */
export const homeOf = (site: string): string => `https://${site}/`;

/**
 * THEIR ORDERS PAGE, FOUND BY THE SERVER'S BROWSER AS THEM: the home page, signed in; if it shows no orders link, the account
 * page it links to. Two looks at most, and never a guessed address. Undefined when neither shows one (or the site sent a
 * sign-in: a signed-out home page has no orders on it to find).
 */
export async function findOrdersPage(
  visit: (o: VisitOptions) => Promise<VisitedPage>, state: SiteState, site: string,
): Promise<{ url?: string; state: SiteState; links: Link[] }> {
  // `links`: every link the looks passed, for the map of the site (sites/map.ts): nothing is opened twice to draw it.
  const home = await visit({ url: homeOf(site), state });
  const first = bestOrdersLink(linksOf(home), site);
  const acct = accountLink(linksOf(home), site);
  // The account page is opened even when the home page had the orders link: it is where addresses, payments and the rest are.
  if (!acct) return { ...(first ? { url: first } : {}), state: home.state, links: linksOf(home) };
  const page = await visit({ url: acct, state: home.state });
  // The account page may itself be where orders are listed ("Your account · Your orders · …").
  const found = first ?? bestOrdersLink(linksOf(page), site);
  return { ...(found ? { url: found } : {}), state: page.state, links: [...linksOf(home), ...linksOf(page)] };
}

/**
 * THE SAME CHOICE ON THE PHONE (history/phone.ts historyRead): a function of the site that returns the address of the page's
 * best orders link, or "" — the lists above, word for word, so the phone and the server never disagree about what is an
 * orders link. The phone opens it in the same WebView and reads it there.
 */
export const FIND_ORDERS = `function (site) {
  var WORDS = ${JSON.stringify(WORDS)}, PATHS = ${JSON.stringify(PATHS)};
  var NOT = new RegExp(${JSON.stringify(NOT)}, "i"), NOT_PATH = new RegExp(${JSON.stringify(NOT_PATH)}, "i");
  var best = "", top = 0, as = document.querySelectorAll("a[href]");
  for (var i = 0; i < as.length && i < 600; i++) {
    var a = as[i], u;
    try { u = new URL(a.href); } catch (e) { continue; }
    var h = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || !(h === site || h.slice(-site.length - 1) === "." + site)) continue;
    var said = String(a.innerText || a.getAttribute("aria-label") || a.getAttribute("title") || "").replace(/\\s+/g, " ").trim().slice(0, 120);
    var path = (u.pathname + u.search).toLowerCase();
    if ((said && NOT.test(said)) || NOT_PATH.test(u.pathname)) continue;
    var n = 0, j;
    for (j = 0; j < WORDS.length; j++) if (said && new RegExp(WORDS[j][1], "i").test(said)) { n += WORDS[j][0]; break; }
    for (j = 0; j < PATHS.length; j++) if (new RegExp(PATHS[j][1], "i").test(path)) { n += PATHS[j][0]; break; }
    if (!said && n < 8) n = 0;
    if (n >= 7 && n > top) { top = n; best = u.origin + u.pathname + u.search; }
  }
  return best;
}`;

/**
 * THEIR ACCOUNT PAGE, AS THE PHONE FINDS IT: accountLink above, word for word. The phone's first read of a site passes
 * through it on the way to their orders (history/phone.ts), as the server's two looks do: it is where the orders link
 * hides on a phone-sized page, and where their addresses, payments and the rest are linked from (sites/map.ts).
 */
export const FIND_ACCOUNT = `function (site) {
  var ACCOUNT = new RegExp(${JSON.stringify(ACCOUNT)}, "i"), ACCOUNT_PATH = new RegExp(${JSON.stringify(ACCOUNT_PATH)}, "i"), NOT_PATH = new RegExp(${JSON.stringify(NOT_PATH)}, "i");
  var as = document.querySelectorAll("a[href]");
  for (var i = 0; i < as.length && i < 600; i++) {
    var a = as[i], u;
    try { u = new URL(a.href); } catch (e) { continue; }
    var h = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || !(h === site || h.slice(-site.length - 1) === "." + site) || NOT_PATH.test(u.pathname)) continue;
    var said = String(a.innerText || a.getAttribute("aria-label") || a.getAttribute("title") || "").replace(/\\s+/g, " ").trim().slice(0, 120);
    if (ACCOUNT.test(said) || ACCOUNT_PATH.test(u.pathname)) return u.origin + u.pathname + u.search;
  }
  return "";
}`;
