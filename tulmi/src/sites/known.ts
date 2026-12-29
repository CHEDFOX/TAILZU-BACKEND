/**
 * WHAT IS KNOWN OF A SITE, NOT OF A PERSON (docs/sites.md "Knowing the site").
 *
 *   knownSite(site)       what was learned of it: what it is for, and the address of its own search
 *   learnSite(site, k)    note what a page taught; true only when something changed
 *   searchUrlOf(site)     where its search is: the catalog's, else the one learned
 *   cleanSearchUrl(...)   a search address as it may be kept: https, on the site, "{q}" once, short, and shaped like a search
 *   knownSites()          everything known, for the store to keep (dossier/store.ts)
 *
 * The catalog names six sites. A person may connect any other, and the first time any of them reads that site's home page
 * the server learns what it is for (a category) and where its search box leads. That is true for everybody, so it is kept
 * once, for the site, and used by everyone: a second person who connects the same shop finds it already known.
 *
 * WHAT A PHONE SAYS IS JUDGED HERE. A search address comes from a page the phone read, so it is held to the site's own
 * host, to https, and to holding "{q}" exactly once before it is kept. The catalog always wins over what was learned.
 *
 * Reads are synchronous and from memory: dossier/service.ts loads the kept rows at start and writes a change as it learns it.
 */
import { catalogFor } from "./catalog.js";

export const SITE_CATEGORIES = ["food", "grocery", "shopping", "fashion", "pharmacy", "travel", "stays", "tickets", "parcels", "bills", "finance", "learning", "other"] as const;
export type SiteCategory = (typeof SITE_CATEGORIES)[number];

export interface KnownSite {
  site: string;
  category?: SiteCategory;
  /** https, on the site's own host, holding "{q}" once. */
  searchUrl?: string;
}

const SEARCH_MAX = 300;
const SEARCH_NAMES = /^(?:q|query|search|k|keyword|keywords|s|searchterm|text|term)$/i;
const SEARCH_PATH = /^\/(?:[a-z0-9_-]+\/){0,3}(?:s|search|find|results?|catalogsearch(?:\/result)?|search-results?|searchresults?)\/?$/i;
const known = new Map<string, KnownSite>();

export const isCategory = (v: unknown): v is SiteCategory => SITE_CATEGORIES.some((c) => c === v);

/** A search address as it may be kept for this site, or nothing: anything else a page says is ignored. */
export function cleanSearchUrl(site: string, url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  const s = url.trim();
  if (!s || s.length > SEARCH_MAX || /\s/.test(s) || s.split("{q}").length !== 2) return undefined;
  let u: URL;
  try { u = new URL(s); } catch { return undefined; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password || !(h === site || h.endsWith(`.${site}`))) return undefined;
  // What is learned from one phone is used for everybody, so it has to look like a search and nothing else: one question, by a
  // name a search box goes by, on the front page or a path that says search. A path that does something is never kept.
  const asked = [...u.searchParams.keys()];
  if (asked.length !== 1 || !SEARCH_NAMES.test(asked[0]!) || u.searchParams.get(asked[0]!) !== "{q}" || u.hash) return undefined;
  if (!(u.pathname === "/" || SEARCH_PATH.test(u.pathname))) return undefined;
  return s;
}

export function knownSite(site: string): KnownSite | undefined {
  const k = known.get(site.toLowerCase());
  return k ? { ...k } : undefined;
}

/** Note what a page taught. True only when what is known changed; a bad search address or an unknown category is ignored. */
export function learnSite(site: string, k: { category?: SiteCategory; searchUrl?: string }): boolean {
  const name = site.trim().toLowerCase();
  if (!name) return false;
  const category = isCategory(k.category) ? k.category : undefined;
  const searchUrl = cleanSearchUrl(name, k.searchUrl);
  const had = known.get(name);
  const next: KnownSite = {
    site: name,
    ...((category ?? had?.category) ? { category: (category ?? had?.category)! } : {}),
    ...((searchUrl ?? had?.searchUrl) ? { searchUrl: (searchUrl ?? had?.searchUrl)! } : {}),
  };
  if (!next.category && !next.searchUrl) return false;
  if (had && had.category === next.category && had.searchUrl === next.searchUrl) return false;
  known.set(name, next);
  return true;
}

/** The site's own search address, with "{q}" where the words go: the catalog's first, then the one learned. */
export function searchUrlOf(site: string): string | undefined {
  return catalogFor(site)?.search ?? knownSite(site)?.searchUrl;
}

export function knownSites(): KnownSite[] {
  return [...known.values()].map((k) => ({ ...k }));
}

export function resetKnownForTests(): void {
  known.clear();
}
