/**
 * FINDING ANY SITE, NOT ONLY THE CATALOG'S (docs/sites.md "Finding a site"). The search in Your sites answers three ways, in this order:
 *
 *   the catalog    searchSites (catalog.ts): the sites we have checked, found by name ("swiggy"), each with its own sign-in
 *                  page. Said first, and nothing else is said of them: they are the ones we know are the real thing.
 *   an address     addressSite: what was typed is a web address ("myntra.com", "https://www.zeptonow.com/login"). Its own
 *                  row at once, as it is typed, opening that address and nowhere else.
 *   the web        webSites: a name we do not know ("myntra"), looked up when they press Find. Our web search
 *                  (web/search/engine.ts) for its official site, kept only where the address carries the name they typed,
 *                  so "zepto" finds zeptonow.com and never a review of it on somebody else's site.
 *
 * Then what is theirs goes first (yours.ts), and an address off the directory is looked at before it is offered (standing.ts).
 *
 * THE ADDRESS IS ALWAYS SHOWN. Every row carries its host, which the screen draws under the name: the name picks the host
 * only for the sites we have checked; for the rest, what they are about to sign in to is there to read, never hidden.
 *
 * Every address is a public name (gate.ts publicHost) opened over https. The server's own browser is held to public
 * addresses again where it dials (web/browser/guard.ts); on the phone, the page is the person's own, as in any browser.
 */
import { catalogFor, searchSites, type SiteEntry } from "./catalog.js";
import { looksLike } from "./standing.js";
import { hostOf, publicHost, siteOf } from "./gate.js";
import { ownName } from "./ownName.js";
import type { SearchOptions, SearchOutcome } from "../web/search/engine.js";
import type { SearchPlan } from "../web/search/types.js";

/** One row of the search's answer. `checked`: one of ours (the catalog and its directory). */
export interface FoundSite {
  id: string;
  name: string;
  host: string;
  signIn: string;
  category: string;
  checked: boolean;
  /** What a row says under the name: what the site is for and its address ("Food · swiggy.com"), the address always in it. */
  line: string;
  /** Something to know before signing in there (standing.ts): "Not Swiggy, which is swiggy.com." */
  note?: string;
}

/** Lookups on the web a person may make in a rolling day: each one is a real search, and a runaway is not a person. */
export const WEB_FINDS_DAILY = 30;
/** Rows the web adds at most. */
const WEB_MOST = 3;

/** The line under a row's name: what it is for, then its address. The address is never left out (docs/sites.md). */
export const rowLine = (category: string, host: string): string => (category && category !== "Website" ? `${category} · ${host}` : host);

export const fromCatalog = (e: SiteEntry): FoundSite => ({
  id: e.id, name: e.name, host: e.host, signIn: e.signIn, category: e.category, checked: true, line: rowLine(e.category, e.host),
});

/** "myntra.com" → "Myntra"; "zeptonow.com" → "Zeptonow". A name to show over the address when the site gave none. */
export function nameOfHost(host: string): string {
  const first = siteOf(host).split(".")[0] ?? host;
  return first ? first[0]!.toUpperCase() + first.slice(1) : host;
}

/**
 * WHAT WAS TYPED, AS AN ADDRESS: one word with a dot in it, read as https whatever was written. A catalog site typed as
 * its address is the catalog's own row (its own sign-in page); anything else opens exactly what was typed.
 */
export function addressSite(q: string): FoundSite | null {
  const t = q.trim();
  if (!t || /\s/.test(t) || !t.includes(".") || t.length > 300) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || (u.port && u.port !== "443" && u.port !== "80")) return null;
  const host = hostOf(u.toString());
  if (!host || !publicHost(host)) return null;
  const entry = catalogFor(host);
  // One company's corner of a service ("acme.slack.com") is its own site, and is opened as it was typed.
  if (entry && (host === entry.host || ownName(host) !== host)) return fromCatalog(entry);
  u.protocol = "https:";
  u.port = "";
  u.hash = "";
  const site = siteOf(host);
  return { id: `site:${site}`, name: nameOfHost(host), host: site, signIn: u.toString(), category: "Website", checked: false, line: site };
}

/** Sites that are about every other site, and so never one somebody means by its name: an encyclopaedia, a shop's app page, a review. */
const NOT_THE_SITE = [
  "wikipedia.org", "wikimedia.org", "wikidata.org", "google.com", "youtube.com", "facebook.com", "instagram.com", "x.com", "twitter.com",
  "linkedin.com", "reddit.com", "quora.com", "medium.com", "apple.com", "microsoft.com", "crunchbase.com", "glassdoor.com", "glassdoor.co.in",
  "ambitionbox.com", "justdial.com", "trustpilot.com", "tracxn.com", "zaubacorp.com", "pitchbook.com", "bloomberg.com", "reuters.com",
  "economictimes.indiatimes.com", "indiatimes.com", "moneycontrol.com", "livemint.com", "business-standard.com", "thehindu.com",
  "ndtv.com", "similarweb.com", "semrush.com", "sitejabber.com", "mouthshut.com", "bing.com", "duckduckgo.com", "yahoo.com",
];
const aboutOthers = (host: string): boolean => NOT_THE_SITE.some((h) => host === h || host.endsWith(`.${h}`));

/** The letters of a name, run together: "Big Basket" → "bigbasket", "Domino's" → "dominos". */
const lettersOf = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

/** The address carries the name: all of it run together, or one word of it of four letters or more. */
export function carriesName(host: string, q: string): boolean {
  const body = lettersOf(siteOf(host).split(".").slice(0, -1).join("") || host);
  const whole = lettersOf(q);
  if (whole.length >= 2 && body.includes(whole)) return true;
  return q.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length >= 4 && body.includes(w));
}

/** A page's title, as a site's name: the part before " - ", " | " or ": " ("Myntra - Online Shopping…" → "Myntra", "Zepto: 10-minute…" → "Zepto"). */
export function nameFromTitle(title: string, host: string): string {
  const first = title.split(/\s+[-|–—:·•]\s+|\s*\|\s*|:\s+/)[0]?.trim() ?? "";
  return first && first.length <= 40 && carriesName(host, first) ? first : nameOfHost(host);
}

type SearchFn = (q: string, o: SearchOptions) => Promise<SearchOutcome>;

/** Lookups per person in a rolling day, in memory (a restart forgets: the point is a ceiling on a runaway, not a bill). */
const finds = new Map<string, number[]>();
export function takeWebFind(userId: string, now: number, cap = WEB_FINDS_DAILY): boolean {
  const list = (finds.get(userId) ?? []).filter((t) => now - t < 86_400_000);
  finds.delete(userId);
  if (list.length >= cap) { finds.set(userId, list); return false; }
  finds.set(userId, [...list, now]);
  while (finds.size > 5_000) finds.delete(finds.keys().next().value!);
  return true;
}
export function resetWebFindsForTests(): void { finds.clear(); }

/**
 * A NAME WE DO NOT KNOW, LOOKED UP ON THE WEB: its official site, from our web search. A result is kept only when its
 * address carries the name (carriesName), is not a site about other sites (NOT_THE_SITE) and is not one that only looks like
 * another (standing.ts: nobody who asked for a name by its name wants its imitation), one row a site, at most three. Each opens the site's front page, where the site's own sign-in is a tap away.
 */
export async function webSites(q: string, search: SearchFn, o: { signal?: AbortSignal } = {}): Promise<FoundSite[]> {
  const name = q.trim().replace(/\s+/g, " ").slice(0, 60);
  if (lettersOf(name).length < 2) return [];
  const plan: SearchPlan = { intent: "general", queries: [`${name} official website`, `${name} login`], sources: [], freshness: "any", confidence: 1 };
  const out = await search(`${name} official website`, { plan, depth: "quick", limit: 10, ...(o.signal ? { signal: o.signal } : {}) });
  const seen = new Set<string>();
  const found: FoundSite[] = [];
  for (const r of out.results) {
    const host = hostOf(r.url);
    if (!host || !publicHost(host) || aboutOthers(host) || !carriesName(host, name) || looksLike(host)) continue;
    const entry = catalogFor(host);
    const site = entry?.host ?? siteOf(host);
    if (seen.has(site)) continue;
    seen.add(site);
    found.push(entry ? fromCatalog(entry) : {
      id: `site:${site}`, name: nameFromTitle(r.title, host), host: site, signIn: `https://${host}/`, category: "Website", checked: false, line: site,
    });
    if (found.length >= WEB_MOST) break;
  }
  return found;
}

/**
 * THE SEARCH'S ANSWER, AS IT IS TYPED: the directory's sites by name, by a slip of the keyboard, by what they sell or what kind
 * of site they are, the person's country's first (catalog.ts searchSites); then what was typed as an address (when it is not
 * one of those already). The web is the route's to add, on Find (webSites).
 */
export function typedSites(q: string, country?: string): FoundSite[] {
  const rows = searchSites(q, { ...(country ? { country } : {}) }).map(fromCatalog);
  const addr = addressSite(q);
  if (addr && !rows.some((r) => r.host === addr.host)) rows.unshift(addr);
  return rows;
}
