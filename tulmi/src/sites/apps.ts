/**
 * A SITE THAT HAS ITS OWN APP (docs/connectors-consumer.md).
 *
 * Where the company behind a site runs its own MCP server (connectors/catalog.ts CONSUMER_APPS), adding the site in the
 * App-environment connects THAT: the person signs in on the company's own page, and what we do there goes through the
 * company's own tools, with a contract it keeps, instead of through its web pages in a browser, which it may change or
 * refuse at any time. The site's own sign-in stays the way in for every site without one.
 *
 * Only while the app is switched on here (CONNECTORS, and its id in CONNECTORS_ENABLED_IDS): an app nobody can connect yet
 * is no way in, so until the company lets us in the site keeps its browser sign-in.
 *
 * Keyed by the site's host as the directory has it. Swiggy's site is its food app: Instamart, Dineout and Scenes are apps
 * of their own in Connected apps. The brokers (Zerodha, Upstox, Dhan) and Coinbase and Robinhood are not sites in the
 * directory at all (sites/directory.ts leaves brokers out), so they are reached only as apps.
 */
import { getConfig } from "../config.js";
import { enabledIds } from "../connectors/catalog.js";

export const SITE_APPS: Readonly<Record<string, string>> = {
  "swiggy.com": "swiggy-food",
  "zomato.com": "zomato",
  "zeptonow.com": "zepto",
  "turkishairlines.com": "turkish-airlines",
  "wise.com": "wise",
};

/** The app ids switched on in this server: none while connectors are off. */
export function switchedOnApps(): ReadonlySet<string> {
  const cfg = getConfig();
  return new Set(cfg.CONNECTORS ? enabledIds(cfg.CONNECTORS_ENABLED_IDS) : []);
}

/** The app a site is added through, when it has one and it is switched on; otherwise undefined (its own sign-in). */
export function appForSite(host: string, on: ReadonlySet<string> = switchedOnApps()): string | undefined {
  const id = SITE_APPS[host.toLowerCase().replace(/^www\./, "")];
  return id && on.has(id) ? id : undefined;
}
