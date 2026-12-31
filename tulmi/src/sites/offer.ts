/**
 * WHICH SITES TO OFFER FOR WHAT SOMEBODY ASKED (docs/sites.md "Offered inside an ask").
 *
 *   sitesFor({ names?, kind?, cc?, signedIn })   the ones of theirs that do it, or the best few of the directory to connect, and the names
 *                                                  nobody here knows
 *
 * Only a site of the reviewed lists is ever offered: by what it is for, one of the directory (catalog.ts SITE_CATALOG); by its name, any we
 * know the real address of, a bank or LinkedIn too (EVERY_SITE). A model says which sites it has in mind by name, or what the ask is for, and
 * never an address, so nothing a page or a person wrote can send somebody to sign in at a host nobody checked. A site only another country
 * uses is offered only when nothing nearer was named, and one there is no signing in to on the web (signInFind.ts wayKnown) never is.
 */
import { isNamed, searchSites, SITE_CATALOG, usedIn, type SiteEntry } from "./catalog.js";
import { needButton, type Need } from "../botsBots/needs.js";
import { leadsNowhere } from "./noWayIn.js";
import { wayKnown } from "./signInFind.js";

/** As many as an answer's buttons show (screens/bots/parts.ts turnActions). */
export const OFFER_MOST = 3;

export interface SiteOffer {
  /** Sites of theirs that already do it: nothing to connect. */
  have: SiteEntry[];
  offer: SiteEntry[];
  /** Names said that are no site we know the address of. */
  unknown?: string[];
  /** Named, and there is no signing in to it on the web (its accounts are in its own app): never offered. */
  shut?: SiteEntry[];
}

const letters = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The site a name is, or nothing: one that only sells what the name's words say is not it. */
const named = (name: string, cc?: string): SiteEntry | undefined =>
  letters(name).length < 2 ? undefined : searchSites(name, { limit: 5, ...(cc ? { country: cc } : {}) }).find((e) => isNamed(e, name));

export function sitesFor(o: { names?: readonly string[]; kind?: string; cc?: string; signedIn: readonly string[] }): SiteOffer {
  const names = (o.names ?? []).slice(0, 5), unknown = names.filter((n) => letters(n).length >= 2 && !named(n, o.cc));
  const said = [...new Set(names.flatMap((n) => named(n, o.cc) ?? []))];
  const opens = (e: SiteEntry): boolean => !leadsNowhere(wayKnown(e.host)), shut = said.filter((e) => !opens(e));
  const here = said.filter((e) => usedIn(e, o.cc) && opens(e));
  const sold = o.kind?.trim() ? searchSites(o.kind, { limit: 12, ...(o.cc ? { country: o.cc } : {}) }).filter((e) => usedIn(e, o.cc) && SITE_CATALOG.includes(e) && opens(e)) : [];
  // Theirs first, whichever way it was found: what they already use beats anything to sign up to.
  const have = [...new Set([...said, ...sold])].filter((e) => o.signedIn.includes(e.host)).slice(0, OFFER_MOST);
  if (have.length) return { have, offer: [] };
  return { have: [], offer: (here.length ? here : said.some(opens) ? said.filter(opens) : sold).slice(0, OFFER_MOST), ...(unknown.length ? { unknown } : {}), ...(shut.length ? { shut } : {}) };
}

export const siteNeed = (e: Pick<SiteEntry, "host">): Need => ({ kind: "site", ref: e.host });
export const siteButton = (e: Pick<SiteEntry, "host" | "name">): { label: string; url: string } => needButton(siteNeed(e), `Connect ${e.name}`);
