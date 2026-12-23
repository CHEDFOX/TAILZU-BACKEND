/**
 * WHICH SITES TO OFFER FOR WHAT SOMEBODY ASKED (docs/sites.md "Offered inside an ask").
 *
 *   sitesFor({ names?, kind?, cc?, signedIn })   the ones of theirs that do it, or the best few of the directory to connect
 *
 * Only the reviewed directory is ever offered (catalog.ts): a model says which sites it has in mind by name, or what the ask is for, and
 * never an address, so nothing a page or a person wrote can send somebody to sign in at a host nobody checked. A site only another country
 * uses is offered only when nothing nearer was named.
 */
import { editDistance, searchSites, type SiteEntry } from "./catalog.js";
import { needButton, type Need } from "../botsBots/needs.js";

/** As many as an answer's buttons show (screens/bots/parts.ts turnActions). */
export const OFFER_MOST = 3;

export interface SiteOffer {
  /** Sites of theirs that already do it: nothing to connect. */
  have: SiteEntry[];
  offer: SiteEntry[];
}

const letters = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const near = (e: SiteEntry, cc?: string): boolean => (!!e.regions?.includes("*") && !(cc && e.notIn?.includes(cc))) || (!!cc && !!e.regions?.includes(cc));

/** The site a name is, or nothing: one that only sells what the name's words say is not it. */
function named(name: string, cc?: string): SiteEntry | undefined {
  const want = letters(name);
  if (want.length < 2) return undefined;
  return searchSites(name, { limit: 5, ...(cc ? { country: cc } : {}) }).find((e) =>
    [e.name, e.host.split(".")[0]!, ...(e.aliases ?? [])].map(letters).some((n) => n === want || (want.length >= 5 && editDistance(n, want, 1) <= 1)));
}

export function sitesFor(o: { names?: readonly string[]; kind?: string; cc?: string; signedIn: readonly string[] }): SiteOffer {
  const said = [...new Set((o.names ?? []).slice(0, 5).flatMap((n) => named(n, o.cc) ?? []))];
  const here = said.filter((e) => near(e, o.cc));
  const sold = o.kind?.trim() ? searchSites(o.kind, { limit: 12, ...(o.cc ? { country: o.cc } : {}) }).filter((e) => near(e, o.cc)) : [];
  // Theirs first, whichever way it was found: what they already use beats anything to sign up to.
  const have = [...new Set([...said, ...sold])].filter((e) => o.signedIn.includes(e.host)).slice(0, OFFER_MOST);
  if (have.length) return { have, offer: [] };
  return { have: [], offer: (here.length ? here : said.length ? said : sold).slice(0, OFFER_MOST) };
}

export const siteNeed = (e: Pick<SiteEntry, "host">): Need => ({ kind: "site", ref: e.host });
export const siteButton = (e: Pick<SiteEntry, "host" | "name">): { label: string; url: string } => needButton(siteNeed(e), `Connect ${e.name}`);
