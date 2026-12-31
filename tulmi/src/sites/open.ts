/**
 * ONE PAGE OF A SITE THEY ARE SIGNED IN TO, OPENED AS THEM, FOR A BOT THEY MADE (docs/made-bots.md "Sites").
 *
 *   open(userId, site, url?)   what the page says now: the address given, else their orders page there, else the site's front page
 *   whole(userId, site, url)   the page itself, for a watch of theirs on a site signed in to in the app (service.ts checkOne); null where
 *                              only their own devices are let in
 *
 * The manners are the watch's (service.ts), and all of them hold here too: it reads and nothing else; the same page is not opened
 * again before CLOUD_BROWSER_EVERY_MIN, whatever asks (what it said is given again); one page of a site at a time, since each visit
 * brings back a newer session; and three refusals in a row ask the person to sign in again.
 *
 * THE SIGN-IN IS THE ACCOUNT'S (docs/sites.md), so it is used here whichever device it was made on: with no phone and no computer open, a
 * bot still reads the site. Some sites let no server in, the big shops most of all. For a sign-in made in the app that is no fault of
 * the sign-in: nothing is counted against it, nothing is saved over it, and the site is left to their own devices for AWAY_MS
 * (store.ts awayUntil) before it is tried again. Then the answer is "phone", and whoever asked uses what those devices have read. What a
 * visit brings back is kept for every device only if none of them has kept a newer one meanwhile.
 *
 * AN ADDRESS THAT DOES SOMETHING IS NOT OPENED. On some sites a link alone signs out, cancels or deletes; `does` holds those back.
 */
import { hostOf, mayUseCloudBrowser, siteAllowed, siteOf, watchLimits } from "./gate.js";
import { looksSignedOut } from "./read.js";
import { ordersPageOf, type Visit } from "./service.js";
import { cleanSession } from "./session.js";
import { FAILS_BEFORE_SIGN_IN, siteStore, type SiteProfile, type SiteStore } from "./store.js";
import type { SiteState, VisitedPage } from "../web/browser/types.js";

export type SitePage =
  /** `links`: the ones on the same site, by what they say, so the way on is the site's own address and never a guess. */
  | { kind: "page"; url: string; title: string; text: string; links: Array<{ label: string; url: string }>; at: number }
  /** Only their own devices are let in, not signed in (or asked to sign in again), an address that is not a page to read there, or it didn't open. */
  | { kind: "phone" | "signed_out" | "not_there" | "failed" };

/** Pages remembered at once, for the ones asked for again too soon. */
const HELD_MAX = 200;
const LINKS_MAX = 60;
/** How long a site that turned the server away is left to their devices; and one that only failed to open. */
export const AWAY_MS = { refused: 3 * 86_400_000, failed: 60 * 60_000 } as const;

/** Whether opening this address may do something by itself, going by its path and its query. */
export function does(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return true; }
  const said = decodeURIComponent(`${u.pathname} ${u.search}`.replace(/%(?![0-9a-f]{2})/gi, " ")).toLowerCase();
  return /(?:^|[^a-z])(?:log-?_?out|sign-?_?out|log-?_?off|delete|remove|cancel|unsubscribe|deactivate|revoke|confirm|approve|accept|reject|pay|buy(?:-?_?now)?|place-?_?order|add-?_?to-?_?(?:cart|bag)|empty)(?:[^a-z]|$)/.test(said);
}

/**
 * THE ACCOUNT'S SESSION AS THE BROWSER TAKES IT. The app keeps `sameSite` in small letters and the browser refuses those, with every other
 * cookie in the same breath; a "__Host-" cookie belongs to one host and may name no domain.
 */
export function asBrowser(p: SiteProfile): SiteState {
  const cookies = (p.cookies as Array<Record<string, unknown>>).map(({ sameSite, domain, ...c }) => {
    const name = String(c.name ?? ""), host = String(domain ?? "").replace(/^\./, ""), same = typeof sameSite === "string" ? sameSite.toLowerCase() : "";
    const secure = c.secure === true || name.startsWith("__Host-") || name.startsWith("__Secure-");
    return {
      ...c, ...(secure ? { secure } : {}), ...(name.startsWith("__Host-") ? { url: `https://${host}/`, path: "/" } : { domain }),
      ...(same === "lax" ? { sameSite: "Lax" } : same === "strict" ? { sameSite: "Strict" } : same === "none" && secure ? { sameSite: "None" } : {}),
    };
  });
  return { cookies, ...(p.storage?.length ? { storage: p.storage } : {}) };
}

/** A page that is the site keeping a server out, or offering a sign-in where they would be signed in already. */
export function turnedAway(page: VisitedPage): boolean {
  const said = `${page.title}\n${page.text}`.trim();
  if (said.length < 1500 && /access denied|forbidden|captcha|(?:not|are you) a (?:human|robot)|unusual traffic|verify (?:that )?you are|(?:request|you have been) blocked|security check|checking your browser|just a moment|enable javascript/i.test(said)) return true;
  return page.text.trim().length < 20 || page.elements.some((e) => (e.role === "link" || e.role === "button") && /^(?:sign ?in|log ?in|login|sign ?in ?\/ ?(?:sign ?up|register)|log ?in ?\/ ?(?:sign ?up|register)|(?:sign|log) ?in or .{2,20})$/i.test((e.label ?? "").trim()));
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
    // Signed in in the app: the account's session is opened here too, unless there is none yet or the site lets no server in.
    if (login.profile.onPhone && (!this.d.visit || !login.profile.cookies?.length || await this.store.awayUntil(userId, site).catch(() => 0) > this.now())) return { kind: "phone" };
    if (!this.d.visit) return { kind: "failed" };
    const at = url ?? ordersPageOf(site, login) ?? `https://${site}/`;
    if (!at.startsWith("https://") || siteOf(hostOf(at)) !== site || does(at)) return { kind: "not_there" };

    const k = `${userId}\u0000${site}`;
    const before = this.going.get(k) ?? Promise.resolve();
    const run = before.catch(() => undefined).then(() => this.visited(userId, site, at));
    this.going.set(k, run);
    try { return await run; } finally { if (this.going.get(k) === run) this.going.delete(k); }
  }

  /** A watched page of a site they signed in to in the app, by this server with the account's session. Never more often than the watch asks. */
  async whole(userId: string, rawSite: string, url: string): Promise<VisitedPage | null> {
    const site = siteOf(rawSite), login = await this.store.login(userId, site);
    if (!this.d.visit || !login?.profile.onPhone || !login.profile.cookies?.length || !url.startsWith("https://") || siteOf(hostOf(url)) !== site || does(url)) return null;
    const got: VisitedPage[] = [];
    const k = `${userId}\u0000${site}`, before = this.going.get(k) ?? Promise.resolve();
    const run = before.catch(() => undefined).then(() => this.visited(userId, site, url, (p) => { got.push(p); }));
    this.going.set(k, run);
    try { await run; } catch { return null; } finally { if (this.going.get(k) === run) this.going.delete(k); }
    return got[0] ?? null;
  }

  private async visited(userId: string, site: string, url: string, whole?: (page: VisitedPage) => void): Promise<SitePage> {
    const k = `${userId}\u0000${url}`;
    const had = this.held.get(k);
    if (had && !whole && this.now() - had.at < watchLimits().every) return had;
    // Read again here: the visit before this one may have brought back a newer session, or found it signed out.
    const login = await this.store.login(userId, site);
    if (!login || login.fails >= FAILS_BEFORE_SIGN_IN) return { kind: "signed_out" };
    // As it was before the visit: a device may keep a newer one while the page is open (keepForAll).
    const used = login.profile, account = used.onPhone === true;
    const left = async (ms: number): Promise<SitePage> => { await this.store.setAway(userId, site, this.now() + ms).catch(() => undefined); return { kind: "phone" }; };
    // The page before this one may have found the door closed.
    if (account && await this.store.awayUntil(userId, site).catch(() => 0) > this.now()) return { kind: "phone" };
    let page: VisitedPage;
    try { page = await this.d.visit!({ url, state: account ? asBrowser(used) : used as SiteState }); } catch { return account ? left(AWAY_MS.failed) : { kind: "failed" }; }
    if (account && (looksSignedOut(page) || turnedAway(page))) return left(AWAY_MS.refused);
    if (looksSignedOut(page)) {
      await this.store.noteRefusal(userId, site);
      return { kind: "signed_out" };
    }
    if (account) await this.keepForAll(userId, site, used, page.state).catch(() => undefined);
    else await this.store.saveLogin(userId, site, { ...(page.state as SiteProfile), ...(used.account ? { account: used.account } : {}) }, login.who).catch(() => undefined);
    whole?.(page);
    const out = { kind: "page" as const, url: page.finalUrl || url, title: page.title, text: page.text, links: linksOn(page, site), at: this.now() };
    this.held.delete(k);
    this.held.set(k, out);
    if (this.held.size > HELD_MAX) this.held.delete(this.held.keys().next().value as string);
    return out;
  }

  /** The session as the site left it, for every device of theirs; a newer one a device kept during the visit stays. */
  private async keepForAll(userId: string, site: string, used: SiteProfile, after: SiteState): Promise<void> {
    const { cookies, storage } = cleanSession(site, { cookies: after.cookies, storage: after.storage ?? [] });
    if (!cookies.length) return;
    const now = await this.store.login(userId, site);
    if (!now || JSON.stringify(now.profile) !== JSON.stringify(used)) return;
    // The visit was to one address of the site; what is stored for its others is as it was.
    const seen = new Set(storage.map((r) => r[0]));
    await this.store.saveSession(userId, site, { cookies, storage: [...storage, ...(used.storage ?? []).filter((r) => !seen.has(r[0]))], onPhone: true, ...(used.account ? { account: used.account } : {}) });
  }

  /** They signed out: what was read as them is not given to anybody again. */
  forget(userId: string, rawSite: string): void {
    const site = siteOf(rawSite);
    for (const k of this.held.keys()) { const [u, url] = k.split("\u0000"); if (u === userId && siteOf(hostOf(url!)) === site) this.held.delete(k); }
  }
}
