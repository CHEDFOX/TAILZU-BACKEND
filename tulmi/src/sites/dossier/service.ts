/**
 * KNOWING THE SITE, FOR A PERSON (docs/sites.md "Knowing the site").
 *
 *   load()                         what is known of sites, read into sites/known.ts at start
 *   trace(userId)                  the pages of their connected sites this phone should read now, unseen
 *   pageRead(userId, site, page)   what one of those pages said, read on the phone: kept, and learned from
 *   dossier / dossiers             everything known of a site, or of each, for a screen or a bot
 *   near / saveNear                where they are, as a site delivers to them or as they said
 *   forget(userId, site)           their dossier for that site, gone (what is known of the site itself stays)
 *
 * THE MANNERS ARE THE WATCHER'S, AND STRICTER. A page is read only while they are signed in, only the site's own, and only when
 * it is due: home once and then monthly, addresses weekly, payments monthly, the wishlist daily, the cart twice a day. An app that
 * asks too often costs a database read and never a model call, and a page that has not changed since the last read costs
 * nothing either (its hash is kept). A read that failed or hit a sign-in is tried again in half an hour.
 *
 * Nothing here can press, type or spend. What a page says is data: the model copies a few facts off it, and code keeps only
 * what is on the page (facts.ts).
 */
import { createHash } from "node:crypto";
import { catalogFor, categoryOf } from "../catalog.js";
import { mayUseCloudBrowser, siteAllowed, siteOf } from "../gate.js";
import { knownSite, learnSite, searchUrlOf, type SiteCategory } from "../known.js";
import { keepMap } from "../mapKeep.js";
import { homeOf } from "../ordersPage.js";
import { ChangeWatch } from "../changes.js";
import { looksSignedOut } from "../read.js";
import { SiteError } from "../service.js";
import { siteStore, type SiteLogin, type SiteStore } from "../store.js";
import type { VisitedPage } from "../../web/browser/types.js";
import { kindOf } from "../history/kinds.js";
import { readFacts, type FactsDeps } from "./facts.js";
import { splitSearch } from "./phone.js";
import { dossierStore, type DossierStore } from "./store.js";
import { DOSSIER_PAGES, type Dossier, type DossierPage, type DossierView, type PageMark, type SiteAddress, type SiteFacts, type TraceReader } from "./types.js";

const HOUR = 60 * 60_000, DAY = 24 * HOUR;
/** How often each page is read. */
export const HOME_EVERY_MS = 30 * DAY;
export const ADDRESSES_EVERY_MS = 7 * DAY;
export const PAYMENTS_EVERY_MS = 30 * DAY;
export const SAVED_EVERY_MS = DAY;
export const CART_EVERY_MS = 12 * HOUR;
export const EVERY_MS: Readonly<Record<DossierPage, number>> = {
  home: HOME_EVERY_MS, addresses: ADDRESSES_EVERY_MS, payments: PAYMENTS_EVERY_MS, saved: SAVED_EVERY_MS, cart: CART_EVERY_MS,
};
/** A read that failed or hit a sign-in is tried again this soon. */
export const RETRY_MS = 30 * 60_000;
/** The most pages of one site read at once. */
export const READERS_PER_SITE = 3;

export interface DossierDeps {
  store?: DossierStore;
  logins?: SiteStore;
  /** The watch over sites' pages (sites/changes.ts): shared with the orders reader. Absent: one of its own, in memory. */
  changes?: ChangeWatch;
  /** The model that copies facts off a page. Absent: only what rules can read (payments, a home page that says what it is). */
  facts?: FactsDeps;
  now?: () => number;
}

export type DossierOutcome = NonNullable<PageMark["outcome"]> | "early";

const first = (a: readonly SiteAddress[] | undefined): SiteAddress | undefined => a?.find((x) => x.default) ?? a?.[0];

/** Where they are: the default address's "area city", else what they said. */
export function nearOf(f: SiteFacts): string | undefined {
  const a = first(f.addresses);
  const words = a ? [a.area, a.city].filter(Boolean).join(" ") : "";
  return words || f.near || undefined;
}

/** "Home · Koramangala, Bengaluru". */
function deliversOf(f: SiteFacts): string | undefined {
  const a = first(f.addresses);
  const where = a ? [a.area, a.city].filter(Boolean).join(", ") : "";
  if (!a || !where) return undefined;
  return a.label ? `${a.label} · ${where}` : where;
}

export class SiteDossiers {
  private readonly store: DossierStore;
  private readonly logins: SiteStore;
  private readonly now: () => number;
  private readonly changes: ChangeWatch;
  /** Writes running, by person and site: one at a time each, so two reads never overwrite one another. */
  private readonly chain = new Map<string, Promise<unknown>>();

  constructor(private readonly d: DossierDeps = {}) {
    this.store = d.store ?? dossierStore();
    this.logins = d.logins ?? siteStore();
    this.now = d.now ?? Date.now;
    this.changes = d.changes ?? new ChangeWatch({ now: this.now });
  }

  /** Whether a dossier may be kept for this person on this site: allowed, and a login held to it. */
  private async allowed(userId: string, site: string, login?: SiteLogin | null): Promise<SiteLogin> {
    if (!mayUseCloudBrowser(userId)) throw new SiteError("off", "That is not switched on here.", 404);
    if (!site || !siteAllowed(site)) throw new SiteError("no_dossier", "I can't learn from that site.", 400);
    const l = login === undefined ? await this.logins.login(userId, site).catch(() => null) : login;
    if (!l) throw new SiteError("no_dossier", "I can't learn from that site.", 400);
    return l;
  }

  private serial<T>(userId: string, site: string, run: () => Promise<T>): Promise<T> {
    const k = `${userId}\u0000${site}`;
    const next = (this.chain.get(k) ?? Promise.resolve()).then(run, run);
    const tail = next.catch(() => undefined);
    this.chain.set(k, tail);
    void tail.then(() => { if (this.chain.get(k) === tail) this.chain.delete(k); });
    return next;
  }

  private due(m: PageMark | undefined, page: DossierPage): boolean {
    return !m?.readAt || this.now() - m.readAt >= EVERY_MS[page];
  }

  /** What is known of sites, into memory. Never throws: a server with no table yet knows only the catalog. */
  async load(): Promise<void> {
    try {
      for (const k of await this.store.known()) learnSite(k.site, k, { fromSite: true }); // judged when it was kept
    } catch { /* the catalog's sites are still known */ }
  }

  /** Where a site's sign-in was, off somebody's own sign-in to it (phone.ts signInNote): kept for whoever signs in next. */
  async learnSignIn(site: string, url: string): Promise<void> {
    if (learnSite(site, { signIn: url })) await this.keepKnown(site);
  }

  /** The same, found by this server on the site's own page (signInFind.ts), which has noted it already. */
  async keepSignIn(site: string): Promise<void> { await this.keepKnown(site); }

  private async keepKnown(site: string): Promise<void> {
    const k = knownSite(site);
    if (k) await this.store.saveKnown(k).catch(() => undefined);
  }

  /**
   * The pages this phone should read now: for each login held on the phone that has not been refused, the home page when due,
   * and the addresses, payments, wishlist and cart pages the site's map (login.places) has an address for, when due. Home
   * first, then the most overdue; never more than READERS_PER_SITE of one site.
   */
  async trace(userId: string): Promise<TraceReader[]> {
    if (!mayUseCloudBrowser(userId)) return [];
    const now = this.now();
    const out: Array<TraceReader & { overdue: number }> = [];
    for (const l of await this.logins.loginsOf(userId)) {
      if (!l.profile.onPhone || l.fails >= 3 || !siteAllowed(l.site)) continue;
      const marks = (await this.store.get(userId, l.site)).marks;
      for (const page of DOSSIER_PAGES) {
        const url = page === "home" ? homeOf(l.site) : l.places?.find((p) => p.kind === page)?.url;
        // A page found broken for everybody rests until it is probed (sites/changes.ts).
        if (!url || !this.due(marks[page], page) || this.changes.paused(l.site, page)) continue;
        out.push({ site: l.site, page, url, overdue: now - (marks[page]?.readAt ?? 0) - EVERY_MS[page] });
      }
    }
    out.sort((a, b) => Number(b.page === "home") - Number(a.page === "home") || b.overdue - a.overdue);
    const per = new Map<string, number>();
    return out.filter((r) => {
      const n = per.get(r.site) ?? 0;
      per.set(r.site, n + 1);
      return n < READERS_PER_SITE;
    }).map(({ site, page, url }) => ({ site, page, url }));
  }

  /**
   * WHAT A PAGE SAID, READ ON THE PHONE. Held to the floor before anything else, so an app that asks too often costs a database
   * read and never a model call; then the page has to be the site's, and has to be them signed in.
   */
  async pageRead(
    userId: string, rawSite: string, page: DossierPage, read: Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">,
  ): Promise<{ outcome: DossierOutcome }> {
    const site = siteOf(rawSite);
    const login = siteAllowed(site) ? await this.logins.login(userId, site) : null;
    await this.allowed(userId, site, login);
    let host = "";
    try { host = new URL(read.finalUrl).hostname.toLowerCase(); } catch { /* checked below */ }
    if (!(host === site || host.endsWith(`.${site}`))) throw new SiteError("wrong_site", "That page is not from that site.", 400);
    return this.serial(userId, site, async () => {
      // Where the read was sent: the front page, or the address the map keeps for this page (trace).
      const asked = page === "home" ? homeOf(site) : login!.places?.find((p) => p.kind === page)?.url;
      const out = await this.learn(userId, site, login!, page, read);
      const seen = await this.changes.note({ userId, site, page, ...(asked ? { asked } : {}), read, outcome: out.outcome });
      // The address kept for this page leads somewhere else now: off their map, and the home page read again soon, where the
      // site's own link to the page's new address is found (mapKeep.ts).
      if (seen.moved && page !== "home") await this.forgetPlace(userId, site, page);
      return out;
    });
  }

  /** A page the site moved: its address taken off their map, and their home page made due, so its new one is found. */
  private async forgetPlace(userId: string, site: string, page: DossierPage): Promise<void> {
    const login = await this.logins.login(userId, site).catch(() => null);
    if (login?.places?.some((p) => p.kind === page)) await this.logins.setPlaces(userId, site, login.places.filter((p) => p.kind !== page)).catch(() => undefined);
    const d = await this.store.get(userId, site);
    const { home: _home, ...marks } = d.marks;
    await this.store.save(userId, site, { ...d, marks, updatedAt: this.now() });
  }

  private async learn(
    userId: string, site: string, login: SiteLogin, page: DossierPage, read: Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">,
  ): Promise<{ outcome: DossierOutcome }> {
    const dossier = await this.store.get(userId, site);
    const mark = dossier.marks[page];
    if (!this.due(mark, page)) return { outcome: "early" };
    const now = this.now();
    const searched = splitSearch(read.text, site);
    if (page === "home" && searched.searchUrl && learnSite(site, { searchUrl: searched.searchUrl })) await this.keepKnown(site);
    const seen = await keepMap(this.logins, userId, site, login, { ...read, text: searched.text });
    // A read that found nothing is tried again in RETRY_MS, not in a month: what it hit is often gone by then.
    const soon = now - EVERY_MS[page] + RETRY_MS;
    const keep = async (m: PageMark, facts: SiteFacts = dossier.facts) => {
      await this.store.save(userId, site, { site, facts, marks: { ...dossier.marks, [page]: m }, updatedAt: now });
    };
    if (looksSignedOut({ ...seen, state: { cookies: [] } })) {
      await keep({ readAt: soon, outcome: "signed_out", ...(mark?.hash ? { hash: mark.hash } : {}) });
      return { outcome: "signed_out" };
    }
    const hash = createHash("sha256").update(seen.text).digest("hex").slice(0, 32);
    if (mark?.hash === hash) {
      await keep({ readAt: now, hash, outcome: mark.outcome === "learned" ? "learned" : "same" });
      return { outcome: "same" };
    }
    const got = await readFacts(userId, site, page, seen, this.d.facts, now);
    if (!got) {
      await keep({ readAt: soon, outcome: "failed", ...(mark?.hash ? { hash: mark.hash } : {}) });
      return { outcome: "failed" };
    }
    const facts: SiteFacts = { ...dossier.facts };
    if (got.addresses?.length) facts.addresses = got.addresses;
    if (got.pays?.length) facts.pays = got.pays;
    if (page === "saved" && got.items?.length) facts.saved = got.items;
    if (page === "cart") { if (got.items?.length) facts.cart = got.items; else delete facts.cart; }
    if (got.category && learnSite(site, { category: got.category })) await this.keepKnown(site);
    const learned = !!(got.addresses?.length || got.pays?.length || got.items?.length || got.category);
    await keep({ readAt: now, hash, outcome: learned ? "learned" : "empty" }, facts);
    return { outcome: learned ? "learned" : "empty" };
  }

  private view(site: string, dossier: Dossier, login: SiteLogin | null): DossierView {
    const entry = catalogFor(site);
    const category: SiteCategory | "unknown" = entry ? categoryOf(entry) : knownSite(site)?.category ?? "unknown";
    const f = dossier.facts;
    const near = nearOf(f), deliversTo = deliversOf(f);
    const readAt = Math.max(0, ...Object.values(dossier.marks).map((m) => m?.readAt ?? 0));
    return {
      site, name: entry?.name ?? site, category, kind: kindOf(site).kind,
      signedIn: !!login, ...(login && login.fails >= 3 ? { needsSignIn: true } : {}),
      ...(near ? { near } : {}), ...(deliversTo ? { deliversTo } : {}),
      ...(f.pays?.length ? { pays: f.pays } : {}), ...(f.saved?.length ? { saved: f.saved } : {}), ...(f.cart?.length ? { cart: f.cart } : {}),
      ...(login?.places?.length ? { places: login.places.map((p) => ({ kind: p.kind, label: p.label, url: p.url })) } : {}),
      canSearch: !!searchUrlOf(site),
      ...(readAt ? { readAt } : {}),
    };
  }

  async dossier(userId: string, rawSite: string): Promise<DossierView> {
    const site = siteOf(rawSite);
    if (!mayUseCloudBrowser(userId)) throw new SiteError("off", "That is not switched on here.", 404);
    if (!site || !siteAllowed(site)) throw new SiteError("no_dossier", "I can't learn from that site.", 400);
    const [d, login] = await Promise.all([this.store.get(userId, site), this.logins.login(userId, site).catch(() => null)]);
    return this.view(site, d, login);
  }

  /** Every site they are signed in to, the one used most recently first. */
  async dossiers(userId: string): Promise<DossierView[]> {
    if (!mayUseCloudBrowser(userId)) return [];
    const logins = (await this.logins.loginsOf(userId)).filter((l) => siteAllowed(l.site));
    return Promise.all(logins.map(async (l) => this.view(l.site, await this.store.get(userId, l.site), l)));
  }

  /** Where they are: that site's, else any of their sites' (a food site's first, where the area matters most). */
  async near(userId: string, rawSite?: string): Promise<string | undefined> {
    if (!mayUseCloudBrowser(userId)) return undefined;
    const sites = (await this.logins.loginsOf(userId)).map((l) => l.site)
      .sort((a, b) => Number(kindOf(b).kind === "food") - Number(kindOf(a).kind === "food"));
    for (const site of [...(rawSite ? [siteOf(rawSite)] : []), ...sites]) {
      const near = nearOf((await this.store.get(userId, site)).facts);
      if (near) return near;
    }
    return undefined;
  }

  /** What they said when no address was known: letters, digits, spaces, commas and hyphens, 80 at most. */
  async saveNear(userId: string, rawSite: string, near: string): Promise<void> {
    const site = siteOf(rawSite);
    await this.allowed(userId, site);
    const said = near.replace(/[^\p{L}\p{N} ,-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();
    if (!said) return;
    await this.serial(userId, site, async () => {
      const d = await this.store.get(userId, site);
      await this.store.save(userId, site, { ...d, facts: { ...d.facts, near: said }, updatedAt: this.now() });
    });
  }

  async forget(userId: string, rawSite: string): Promise<void> {
    const site = siteOf(rawSite);
    // Forgetting needs no login: what was learned on a site they have signed out of is still theirs to clear.
    if (!mayUseCloudBrowser(userId)) throw new SiteError("off", "That is not switched on here.", 404);
    if (!site) throw new SiteError("no_dossier", "I can't learn from that site.", 400);
    await this.serial(userId, site, () => this.store.forget(userId, site));
  }
}
