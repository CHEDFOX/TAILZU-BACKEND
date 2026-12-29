/**
 * ONE PAGE OF A SITE THEY ARE SIGNED IN TO, OPENED AS THEM, FOR A BOT THEY MADE (docs/made-bots.md "Sites").
 *
 *   open(userId, site, url?)   what the page says now: the address given, else their orders page there, else the site's front page
 *
 * The manners are the watch's (service.ts), and all of them hold here too: it reads and nothing else; the same page is not opened
 * again before CLOUD_BROWSER_EVERY_MIN, whatever asks (what it said is given again); one page of a site at a time, since each visit
 * brings back a newer session; and three refusals in a row ask the person to sign in again.
 *
 * Only a sign-in held HERE is opened. One held on their phone is the phone's to read, always: the big shops refuse this server's
 * address, and a refused visit would count against the sign-in. Then the answer is "phone", and whoever asked uses what the phone
 * has read already.
 *
 * AN ADDRESS THAT DOES SOMETHING IS NOT OPENED. On some sites a link alone signs out, cancels or deletes; `does` holds those back.
 */
import { hostOf, mayUseCloudBrowser, siteAllowed, siteOf, watchLimits } from "./gate.js";
import { looksSignedOut } from "./read.js";
import { ordersPageOf, type Visit } from "./service.js";
import { FAILS_BEFORE_SIGN_IN, siteStore, type SiteProfile, type SiteStore } from "./store.js";
import type { SiteState, VisitedPage } from "../web/browser/types.js";

export type SitePage =
  /** `links`: the ones on the same site, by what they say, so the way on is the site's own address and never a guess. */
  | { kind: "page"; url: string; title: string; text: string; links: Array<{ label: string; url: string }>; at: number }
  /** Held on their phone, not signed in (or asked to sign in again), an address that is not a page to read there, or it didn't open. */
  | { kind: "phone" | "signed_out" | "not_there" | "failed" };

/** Pages remembered at once, for the ones asked for again too soon. */
const HELD_MAX = 200;
const LINKS_MAX = 40;

/** Whether opening this address may do something by itself, going by its path and its query. */
export function does(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return true; }
  const said = decodeURIComponent(`${u.pathname} ${u.search}`.replace(/%(?![0-9a-f]{2})/gi, " ")).toLowerCase();
  return /(?:^|[^a-z])(?:log-?_?out|sign-?_?out|log-?_?off|delete|remove|cancel|unsubscribe|deactivate|revoke|confirm|approve|accept|reject|pay|buy(?:-?_?now)?|place-?_?order|add-?_?to-?_?(?:cart|bag)|empty)(?:[^a-z]|$)/.test(said);
}

function linksOn(page: VisitedPage, site: string): Array<{ label: string; url: string }> {
  const out = new Map<string, string>();
  for (const e of page.elements) {
    const label = (e.label ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (label && e.href?.startsWith("https://") && siteOf(hostOf(e.href)) === site && !does(e.href) && !out.has(e.href)) out.set(e.href, label);
    if (out.size >= LINKS_MAX) break;
  }
  return [...out].map(([url, label]) => ({ label, url }));
}

export class SitePages {
  private readonly store: SiteStore;
  private readonly now: () => number;
  private readonly held = new Map<string, Extract<SitePage, { kind: "page" }>>();
  /** The visit going on, by person and site. */
  private readonly going = new Map<string, Promise<unknown>>();

  constructor(private readonly d: { visit?: Visit; store?: SiteStore; now?: () => number }) {
    this.store = d.store ?? siteStore();
    this.now = d.now ?? Date.now;
  }

  async open(userId: string, rawSite: string, url?: string): Promise<SitePage> {
    const site = siteOf(rawSite);
    if (!mayUseCloudBrowser(userId) || !siteAllowed(site)) return { kind: "signed_out" };
    const login = await this.store.login(userId, site);
    if (!login || login.fails >= FAILS_BEFORE_SIGN_IN) return { kind: "signed_out" };
    if (login.profile.onPhone) return { kind: "phone" };
    if (!this.d.visit) return { kind: "failed" };
    const at = url ?? ordersPageOf(site, login) ?? `https://${site}/`;
    if (!at.startsWith("https://") || siteOf(hostOf(at)) !== site || does(at)) return { kind: "not_there" };

    const k = `${userId}\u0000${site}`;
    const before = this.going.get(k) ?? Promise.resolve();
    const run = before.catch(() => undefined).then(() => this.visited(userId, site, at));
    this.going.set(k, run);
    try { return await run; } finally { if (this.going.get(k) === run) this.going.delete(k); }
  }

  private async visited(userId: string, site: string, url: string): Promise<SitePage> {
    const k = `${userId}\u0000${url}`;
    const had = this.held.get(k);
    if (had && this.now() - had.at < watchLimits().every) return had;
    // Read again here: the visit before this one may have brought back a newer session, or found it signed out.
    const login = await this.store.login(userId, site);
    if (!login || login.fails >= FAILS_BEFORE_SIGN_IN) return { kind: "signed_out" };
    let page: VisitedPage;
    try { page = await this.d.visit!({ url, state: login.profile as SiteState }); } catch { return { kind: "failed" }; }
    if (looksSignedOut(page)) {
      await this.store.noteRefusal(userId, site);
      return { kind: "signed_out" };
    }
    await this.store.saveLogin(userId, site, page.state as SiteProfile, login.who).catch(() => undefined);
    const out = { kind: "page" as const, url: page.finalUrl || url, title: page.title, text: page.text, links: linksOn(page, site), at: this.now() };
    this.held.delete(k);
    this.held.set(k, out);
    if (this.held.size > HELD_MAX) this.held.delete(this.held.keys().next().value as string);
    return out;
  }

  /** They signed out: what was read as them is not given to anybody again. */
  forget(userId: string, rawSite: string): void {
    const site = siteOf(rawSite);
    for (const k of this.held.keys()) { const [u, url] = k.split("\u0000"); if (u === userId && siteOf(hostOf(url!)) === site) this.held.delete(k); }
  }
}
