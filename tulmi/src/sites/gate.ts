/**
 * WHO MAY USE THE BROWSER, AND ON WHAT (CLOUD_BROWSER — off; docs/sites.md).
 *
 * A browser that holds somebody's signed-in session is the most sensitive thing this server keeps, so three gates
 * stand in front of it and all three must say yes:
 *
 *   on()            CLOUD_BROWSER. Off by default. Off means no screen, no row, nothing kept
 *   mayUse(userId)  CLOUD_BROWSER_USERS, when it names anyone. Empty means the switch alone decides
 *   siteAllowed()   ANY PUBLIC SITE (publicHost): a person connects whatever site they want, by its name or its address.
 *                   What is refused is anything that is not a public name: an IP address, this machine, the network
 *                   behind it (".local", ".internal", ".lan"…) and the names set aside for tests and examples. The
 *                   server's own browser is held to public addresses again where it dials (web/browser/guard.ts), so a
 *                   public name that answers a private address is refused there too. The catalog (catalog.ts) and
 *                   CLOUD_BROWSER_SITES still say what a site is KEPT UNDER (siteOf) and which sites are found by name
 *                   alone (the search); they no longer say which sites exist
 *
 * The key matters too: the session is kept the way a connector's token is (connectors/crypto.ts) or it is not kept
 * at all, so with no CONNECTOR_TOKEN_KEY this is off however the switches are set.
 */
import net from "node:net";
import { catalogHosts, under } from "./catalog.js";
import { getConfig } from "../config.js";

function conf(): { on: boolean; users: string; sites: string; key: string | undefined } {
  try {
    const c = getConfig();
    return { on: c.CLOUD_BROWSER, users: c.CLOUD_BROWSER_USERS, sites: c.CLOUD_BROWSER_SITES, key: c.CONNECTOR_TOKEN_KEY };
  } catch {
    return {
      on: (process.env.CLOUD_BROWSER ?? "").toLowerCase() === "true",
      users: process.env.CLOUD_BROWSER_USERS ?? "",
      sites: process.env.CLOUD_BROWSER_SITES ?? "",
      key: process.env.CONNECTOR_TOKEN_KEY,
    };
  }
}

const listOf = (s: string): string[] => s.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

/** The switch and the key alone: what a route checks before it knows who is asking. */
export function cloudBrowserOn(): boolean {
  const c = conf();
  return c.on && !!c.key;
}

/** This person may use it. */
export function mayUseCloudBrowser(userId: string): boolean {
  if (!cloudBrowserOn() || !userId) return false;
  const only = listOf(conf().users);
  return only.length === 0 || only.includes(userId.toLowerCase());
}

/**
 * THIS PERSON'S CASH ON DELIVERY ORDER MAY BE PLACED FOR THEM (SITE_COD_PLACE, off; sites/history/checkout.ts): the browser
 * gates above, and the switch. Off, the checkout stops with the order ready and the last press is theirs.
 */
export function mayPlaceCod(userId: string): boolean {
  if (!mayUseCloudBrowser(userId)) return false;
  try { return getConfig().SITE_COD_PLACE; } catch { return false; }
}

/** The most an order placed for them may total, in rupees (SITE_COD_MAX_RUPEES). */
export function codMaxRupees(): number {
  try { return getConfig().SITE_COD_MAX_RUPEES; } catch { return 3000; }
}

/** Names that are never a public site: this machine, the network behind it, and the names set aside for tests and examples. */
const NOT_PUBLIC = /(^|\.)(localhost|localdomain|local|internal|intranet|lan|home|corp|private|test|example|invalid|onion|arpa)$/;

/**
 * A NAME ON THE PUBLIC WEB: letters, digits and hyphens in dotted labels, ending in a real top-level name ("com", "in",
 * "co.in", an "xn--" one). Never an IP address, in any of its spellings, and never a name that only means something on
 * a private network. What it resolves to is checked where something dials it (web/browser/guard.ts): this is the name.
 */
export function publicHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/\.$/, "");
  if (!h || h.length > 253 || !h.includes(".") || net.isIP(h) || /[^a-z0-9.-]/.test(h)) return false;
  const labels = h.split(".");
  if (labels.some((l) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return false;
  // The last label is a name, never a number: "127.1" and "0x7f.1" are addresses however they are written.
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(labels[labels.length - 1]!)) return false;
  return !NOT_PUBLIC.test(h);
}

/**
 * A HOST A PERSON MAY CONNECT: any public site (publicHost), with the switch on. The allowed lists still matter for what
 * a host is kept under ("www.swiggy.com" is "swiggy.com", never "swiggy.com.example.net": siteOf), not for whether it is.
 */
export function siteAllowed(host: string): boolean {
  if (!cloudBrowserOn()) return false;
  const h = host.trim().toLowerCase().replace(/\.$/, "");
  if (!h || h.includes("/") || h.includes(" ")) return false;
  return allowedSites().some((a) => h === a || h.endsWith(`.${a}`)) || publicHost(h);
}

/**
 * Every site this server allows at all: the ones a person can find by typing (catalog.ts, a reviewed list in
 * code) and the ones an operator added on purpose (CLOUD_BROWSER_SITES). The switch still decides whether any of
 * it exists, so CLOUD_BROWSER off is still nothing at all — what the catalog changes is that turning the switch
 * on no longer needs a second list typed out before anybody can sign in to anything.
 *
 * The env list keeps its inverted meaning for what it covers: it adds hosts, and empty adds none.
 */
export function allowedSites(): string[] {
  if (!cloudBrowserOn()) return [];
  return [...new Set([...catalogHosts(), ...listOf(conf().sites)])];
}

/**
 * THE ONE NAME A SITE IS KEPT UNDER: the allowed entry a host belongs to ("www.swiggy.com" is "swiggy.com"), or the host
 * itself when none covers it. A sign-in on www. and a watch on m. are the same person on the same site, and keeping
 * them under one name is what lets a watch find the sign-in.
 */
export function siteOf(host: string): string {
  const h = host.trim().toLowerCase().replace(/\.$/, "");
  const hit = allowedSites().filter((a) => under(h, a)).sort((a, b) => b.length - a.length)[0];
  // A site nobody listed is kept under its name without the "www." or "m." in front, so a sign-in at www.myntra.com
  // and a watch on m.myntra.com are the same site. Only with a name left behind it: "www.com" stays as it is.
  return hit ?? h.replace(/^(?:www\d?|m|mobile)\.(?=[^.]+\.[^.]+)/, "");
}

/** The host of a URL, lowercased and without a trailing dot; "" when it is not an http(s) address. */
export function hostOf(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}

/** How often the same thing may be looked at, and how many may be watched at once. */
/**
 * WHETHER THIS SERVER HAS A BROWSER OF ITS OWN for people's sites (server.ts sets it once its Chrome and panels are up): it learns where
 * a site's orders are as it reads (service.ts onOrdersPage). Where somebody signs in has nothing to do with it: on their phone, wherever the
 * phone can (screens/sites.ts signsInOnPhone).
 */
let serverBrowser = false;
export function setServerBrowser(on: boolean): void { serverBrowser = on; }
export function serverBrowserOn(): boolean { return serverBrowser && cloudBrowserOn(); }

export function watchLimits(): { every: number; most: number } {
  try {
    const c = getConfig();
    return { every: c.CLOUD_BROWSER_EVERY_SEC ? c.CLOUD_BROWSER_EVERY_SEC * 1000 : c.CLOUD_BROWSER_EVERY_MIN * 60_000, most: c.CLOUD_BROWSER_WATCHES };
  } catch {
    return { every: 20 * 60_000, most: 6 };
  }
}
