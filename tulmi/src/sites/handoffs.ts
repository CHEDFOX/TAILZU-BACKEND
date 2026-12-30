/**
 * WHERE A SIGN-IN MAY GO, besides the site (docs/sites.md "Where a sign-in goes on").
 *
 *   signInHosts(site, can)   the site, the name its owner holds (ownName.ts), and the sign-ins of other companies this app can open
 *
 * Many sites have nobody sign in on their own page: a college sends its portal to sso.college.edu, a company its apps to Microsoft or Okta,
 * Prime Video to Amazon. What the app holds itself to is this list. A phone keeps a list of its own as well and draws nothing at all for a name
 * that is not on it, so it is sent only what it says it knows: Google and Apple; Facebook with SiteViewSocial; the rest with SiteViewSso, which
 * also asks the person before going on at an address on no list. The window holds no list of its own.
 */
import { ownName } from "./ownName.js";

/** Google's and Apple's: every app that draws a site can go there. */
export const SIGN_IN_HANDOFFS: readonly string[] = ["accounts.google.com", "appleid.apple.com"];
/** Facebook's, for an app that can go there (kit.ts canSiteSocial): the page it opens on a phone is the second. */
export const FACEBOOK_HANDOFFS: readonly string[] = ["www.facebook.com", "m.facebook.com"];
/**
 * Work, school and other companies' (kit.ts canSiteSso). The same list is in the phone (TAILZU-FRONTEND siteViewCore.ts COMPANY_HANDOFFS), and a
 * name goes there first: one the phone does not have makes it draw nothing.
 */
export const COMPANY_HANDOFFS: readonly string[] = [
  "login.microsoftonline.com", "login.microsoft.com", "login.live.com", "b2clogin.com", "okta.com", "oktapreview.com", "okta-emea.com", "auth0.com", "onelogin.com", "pingone.com", "pingidentity.com",
  "duosecurity.com", "amazoncognito.com", "jumpcloud.com", "github.com", "gitlab.com", "www.linkedin.com", "login.yahoo.com", "id.atlassian.com", "accounts.zoho.com", "accounts.zoho.in", "login.salesforce.com",
  "www.amazon.com", "www.amazon.in", "www.amazon.co.uk", "www.amazon.de", "auth.uber.com", "www.hotstar.com",
];

export function signInHosts(site: string, can: { social?: boolean; company?: boolean }): string[] {
  const own = ownName(site);
  return [...new Set([site, own, ...SIGN_IN_HANDOFFS, ...(can.social ? FACEBOOK_HANDOFFS : []), ...(can.company ? COMPANY_HANDOFFS : [])])];
}
