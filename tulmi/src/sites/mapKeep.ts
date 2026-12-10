/**
 * THE MAP OF THE SITE, KEPT FROM A PAGE READ AS THEM (sites/map.ts; docs/sites.md "The map of a site").
 *
 *   keepMap(logins, userId, site, login, page)   the page with the phone's nav block taken off its words, its places kept
 *
 * The page's own links to their cart, addresses, returns, help and the rest join what is kept with the login. The phone's read
 * carries them as a block above the words, which is taken off here, so the model that reads the page never sees an address;
 * the server's own read has them on its elements. Written only when the map changed. A page that is not the site's, or is a
 * sign-in, teaches nothing: its links are the sign-in's. Every page read as them (orders, home, addresses) feeds the map.
 */
import { mergePlaces, placesOf, splitNav } from "./map.js";
import { linksOf } from "./ordersPage.js";
import { looksSignedOut } from "./read.js";
import type { SiteLogin, SiteStore } from "./store.js";
import type { VisitedPage } from "../web/browser/types.js";

export async function keepMap<P extends Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">>(
  logins: SiteStore, userId: string, site: string, login: SiteLogin, page: P,
): Promise<P> {
  const nav = splitNav(page.text, site);
  const clean = nav.text === page.text ? page : { ...page, text: nav.text };
  let host = "";
  try { host = new URL(page.finalUrl).hostname.toLowerCase(); } catch { return clean; }
  if (!(host === site || host.endsWith(`.${site}`)) || looksSignedOut({ ...clean, state: { cookies: [] } })) return clean;
  const found = mergePlaces(nav.places, placesOf(linksOf(page), site));
  if (!found.length) return clean;
  const had = login.places ?? [];
  const now = mergePlaces(had, found);
  if (JSON.stringify(now) !== JSON.stringify(had)) await logins.setPlaces(userId, site, now).catch(() => undefined);
  return clean;
}
