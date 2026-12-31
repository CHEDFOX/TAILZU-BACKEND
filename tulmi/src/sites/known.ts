/**
 * WHAT IS KNOWN OF A SITE, NOT OF A PERSON (docs/sites.md "Knowing the site").
 *
 *   knownSite(site)       what was learned of it: what it is for, and the address of its own search
 *   learnSite(site, k)    note what a page taught; true only when something changed
 *   searchUrlOf(site)     where its search is: the catalog's, else the one learned
 *   cleanSearchUrl(...)   a search address as it may be kept: https, on the site, "{q}" once, short, and shaped like a search
 *   signInOf(site)        where its sign-in is: the catalog's where that is not just the front page, else the one learned
 *   knownSites()          everything known, for the store to keep (dossier/store.ts)
 *
 * The catalog names six sites. A person may connect any other, and the first time any of them reads that site's home page
 * the server learns what it is for (a category) and where its search box leads. That is true for everybody, so it is kept
 * once, for the site, and used by everyone: a second person who connects the same shop finds it already known.
 *
 * WHERE THE SIGN-IN IS, TOO. The first person to sign in to a site walks from its front page to its sign-in; the address they were on is kept, so the
 * next one starts there, one page and one press sooner. It is a path on the site that says sign-in and nothing after it (phone.ts signInNote), and a
 * wrong or an old one costs nothing: the app goes to the front page and finds the way again.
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
  /** https, on the site's own host or its "www.", a path that says sign-in and nothing after it. */
  signIn?: string;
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

/** A sign-in's address as it may be kept: everybody who adds this site is started there, so it is the site's own front host and plainly a sign-in. */
export function cleanSignIn(site: string, url: unknown): string | undefined {
  if (typeof url !== "string" || url.length > 160) return undefined;
  let u: URL;
  try { u = new URL(url); } catch { return undefined; }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.search || u.hash || !(u.hostname === site || u.hostname === `www.${site}`)) return undefined;
  return /^(?:\/[a-z0-9_.-]{1,40}){1,5}\/?$/i.test(u.pathname) && /log-?_?in|sign-?_?in|logon|auth|anmelden/i.test(u.pathname) && !/\d{4,}|[a-f0-9]{12,}|log-?_?out|sign-?_?out/i.test(u.pathname) ? u.toString() : undefined;
}

export function knownSite(site: string): KnownSite | undefined {
  const k = known.get(site.toLowerCase());
  return k ? { ...k } : undefined;
}

/** Note what a page taught. True only when what is known changed; a bad search address or an unknown category is ignored. */
export function learnSite(site: string, k: { category?: SiteCategory; searchUrl?: string; signIn?: string }): boolean {
  const name = site.trim().toLowerCase();
  if (!name) return false;
  const category = isCategory(k.category) ? k.category : undefined;
  const searchUrl = cleanSearchUrl(name, k.searchUrl), signIn = cleanSignIn(name, k.signIn);
  const had = known.get(name);
  const next: KnownSite = {
    site: name,
    ...((category ?? had?.category) ? { category: (category ?? had?.category)! } : {}),
    ...((searchUrl ?? had?.searchUrl) ? { searchUrl: (searchUrl ?? had?.searchUrl)! } : {}),
    ...((signIn ?? had?.signIn) ? { signIn: (signIn ?? had?.signIn)! } : {}),
  };
  if (!next.category && !next.searchUrl && !next.signIn) return false;
  if (had && had.category === next.category && had.searchUrl === next.searchUrl && had.signIn === next.signIn) return false;
  known.set(name, next);
  return true;
}

/** The site's own search address, with "{q}" where the words go: the catalog's first, then the one learned. */
export function searchUrlOf(site: string): string | undefined {
  return catalogFor(site)?.search ?? knownSite(site)?.searchUrl;
}

/** Where signing in to it starts. A directory entry that names a sign-in page of its own is checked, and wins. */
export function signInOf(site: string): string {
  const e = catalogFor(site);
  if (e && e.host === site && e.signIn && new URL(e.signIn).pathname !== "/") return e.signIn;
  return knownSite(site)?.signIn ?? (e && e.host === site ? e.signIn : `https://${site}/`);
}

export function knownSites(): KnownSite[] {
  return [...known.values()].map((k) => ({ ...k }));
}

export function resetKnownForTests(): void {
  known.clear();
}
