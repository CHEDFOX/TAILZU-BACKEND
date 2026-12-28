/**
 * LEARNING FROM A SITE'S ORDERS PAGE (docs/site-portrait.md).
 *
 *   historySite(site)          a site whose orders page the catalog knows; ANY other site they are signed in to has its
 *                              orders page found on the site itself (sites/ordersPage.ts) and is learned from the same way
 *   ordersFor(userId, o)       their orders, newest first, for a bot (Xobe's site_orders)
 *   due(userId, site)          whether its orders page is due a read (never read, or not for HISTORY_EVERY_MS)
 *   phoneRead(userId, site, p) what the orders page said, read on their phone: orders read out of it and kept
 *   portrait / portraits       what their orders add up to, per site
 *   histories(userId)          the orders themselves, for the planner
 *   notePlaced(userId, site, o) an order taken through checkout on their phone: noted, and the orders page due again
 *   forget(userId, site)       everything learned from that site, gone
 *
 * THE MANNERS ARE THE WATCHER'S (src/sites/service.ts), and stricter: one read of one page, at most twice a day on the phone,
 * only of the site's own orders page, and only while they are signed in there. The same page read twice is
 * not read twice by a model: its hash is kept, and a page that has not changed costs nothing.
 *
 * Nothing here can press, type or spend. Ordering is somewhere else (screens/sites/order.ts), and starts with a person's tap.
 */
import { keepMap } from "../mapKeep.js";
import { createHash } from "node:crypto";
import { catalogFor } from "../catalog.js";
import { mayUseCloudBrowser, siteAllowed, siteOf } from "../gate.js";
import { looksSignedOut } from "../read.js";
import { SiteError, ordersPageOf } from "../service.js";
import { homeOf } from "../ordersPage.js";
import { siteStore, type SiteLogin, type SiteStore } from "../store.js";
import type { VisitedPage } from "../../web/browser/types.js";
import { mergeOrders, readOrders, type OrdersDeps } from "./orders.js";
import { ChangeWatch } from "../changes.js";
import { portraitOf } from "./portrait.js";
import type { SiteHistory } from "./plan.js";
import { historyStore, type HistoryStore } from "./store.js";
import { kindOf } from "./kinds.js";
import { readyFor } from "./plan.js";
import { safeImage } from "./pictures.js";
import type { PickView, SitePortrait, TasteView } from "./types.js";
import { discover, type DiscoverDeps, type Discovery } from "./taste/discover.js";
import { tasteHash, tasteOf, TASTE_MIN_ORDERS, type Taste, type TasteDeps } from "./taste/profile.js";

/** How often an orders page may be read. A person orders food a few times a week; twice a day misses nothing. */
export const HISTORY_EVERY_MS = 12 * 60 * 60_000;
/** A read that found nothing (signed out, nothing drawn yet) is tried again this soon. */
export const RETRY_MS = 30 * 60_000;
/** How often new places are looked for, unless their taste changed: places do not open every hour. */
export const PICKS_EVERY_MS = 24 * 60 * 60_000;
/** How long an ask waits for a live look on the web before answering with what it has. */
export const LIVE_DISCOVER_MS = 12_000;

/** The conclusions of a taste, for a screen or a bot: never the order numbers behind them. */
export function tasteView(t: Taste): TasteView {
  return {
    insights: t.insights, palate: t.palate.map((p) => p.trait), motives: t.motives.map((m) => m.trait),
    moods: t.moods.map((m) => ({ moment: m.moment, wants: m.wants })),
    mightLike: t.mightLike.map((h) => ({ item: h.item, category: h.category, why: h.why, reach: h.reach })),
    chooser: t.chooser,
  };
}

export const pickView = (p: Discovery): PickView =>
  ({ place: p.place, item: p.item, category: p.category, why: p.why, said: p.said, host: p.host, reach: p.reach });

/**
 * The catalog entry of a site whose orders can be learned, if it is one: ANY site whose own orders page the catalog knows,
 * food or shopping alike. What differs by kind is in history/kinds.ts, not here.
 */
export function historySite(site: string) {
  const e = catalogFor(site);
  return e && e.orders ? e : undefined;
}

/**
 * The orders page a phone's read ended on, as kept: on the site's own host, https, no fragment. Not the home page itself (a
 * home page that showed orders is not where they live).
 */
export function ordersUrlOf(finalUrl: string, site: string): string | undefined {
  let u: URL;
  try { u = new URL(finalUrl); } catch { return undefined; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || !(h === site || h.endsWith(`.${site}`)) || u.pathname === "/" || u.pathname === "") return undefined;
  return `${u.origin}${u.pathname}${u.search}`.slice(0, 600);
}

export type HistoryOutcome = "learned" | "same" | "early" | "signed_out" | "failed";

export interface HistoryDeps {
  store?: HistoryStore;
  logins?: SiteStore;
  /** The watch over sites' pages (sites/changes.ts): shared with the dossier. Absent: one of its own, in memory. */
  changes?: ChangeWatch;
  read?: OrdersDeps;
  /** The taste profile's model (taste/profile.ts). Absent: no taste is worked out, and the portrait is what was counted. */
  taste?: TasteDeps;
  /** The web, for new places (taste/discover.ts). Absent: nothing new is looked for. */
  discover?: DiscoverDeps;
  /** Their offset, for "Ready for you": what they order at this hour of their day (calendar/service.ts tzOf). India's when absent. */
  tzOf?: (userId: string) => Promise<number>;
  now?: () => number;
}

export class SiteHistories {
  private readonly store: HistoryStore;
  private readonly logins: SiteStore;
  private readonly now: () => number;
  private readonly changes: ChangeWatch;
  /** Refreshes running, by person and site: one at a time each, however often a screen asks. */
  private readonly busy = new Map<string, Promise<void>>();

  constructor(private readonly d: HistoryDeps = {}) {
    this.store = d.store ?? historyStore();
    this.logins = d.logins ?? siteStore();
    this.now = d.now ?? Date.now;
    this.changes = d.changes ?? new ChangeWatch({ now: this.now });
  }

  /**
   * Whether this site's orders can be learned for them: a site the catalog knows an orders page for, or ANY site they are
   * signed in to (its orders page is found on the site itself: sites/ordersPage.ts, history/phone.ts).
   */
  private async allowed(userId: string, site: string, login?: SiteLogin | null): Promise<void> {
    if (!mayUseCloudBrowser(userId)) throw new SiteError("off", "That is not switched on here.", 404);
    if (!site || !siteAllowed(site)) throw new SiteError("no_history", "I can't learn from that site.", 400);
    if (historySite(site)) return;
    const l = login === undefined ? await this.logins.login(userId, site).catch(() => null) : login;
    if (!l) throw new SiteError("no_history", "I can't learn from that site.", 400);
  }

  /** Whether orders on this site may be kept and shown: allowed, and either the catalog's or a site they hold a login to. */
  private async learnable(userId: string, site: string): Promise<boolean> {
    return this.allowed(userId, site).then(() => true, () => false);
  }

  /** Whether the orders page is due a read. */
  async due(userId: string, site: string): Promise<boolean> {
    const m = await this.store.mark(userId, site);
    return !m.readAt || this.now() - m.readAt >= HISTORY_EVERY_MS;
  }

  /** How the last read of each signed-in site's orders page went (0122). Kept; no screen draws it since 3 Dec 2026. */
  async lastReads(userId: string): Promise<Array<{ site: string; outcome: string; at: number; orders: number }>> {
    if (!mayUseCloudBrowser(userId)) return [];
    const out: Array<{ site: string; outcome: string; at: number; orders: number }> = [];
    for (const l of await this.logins.loginsOf(userId)) {
      if (!siteAllowed(l.site)) continue;
      const m = await this.store.mark(userId, l.site);
      if (!m.outcome) continue;
      const orders = (await this.store.ordersOf(userId, l.site)).filter((o) => !o.cancelled).length;
      out.push({ site: l.site, outcome: m.outcome, at: m.readAt ?? 0, orders });
    }
    return out;
  }

  /**
   * The sites whose orders page this phone should read now: signed in on the phone, a site with a history, due. The
   * screens draw an unseen reader for each (screens/sites/forYou.ts), and the read comes back to phoneRead.
   */
  async readers(userId: string): Promise<Array<{ site: string; url: string; hop?: true }>> {
    if (!mayUseCloudBrowser(userId)) return [];
    const out: Array<{ site: string; url: string; hop?: true }> = [];
    for (const l of await this.logins.loginsOf(userId)) {
      if (!l.profile.onPhone || l.fails >= 3 || !siteAllowed(l.site)) continue;
      if (!(await this.due(userId, l.site))) continue;
      // An orders page found broken for everybody rests until it is probed (sites/changes.ts).
      if (this.changes.paused(l.site, "orders")) continue;
      // Its orders page, or — on a site whose orders page is not known yet — the site's home, where the phone's read finds
      // the site's own "Your orders" and opens it (history/phone.ts `hop`).
      const page = ordersPageOf(l.site, l);
      out.push(page ? { site: l.site, url: page } : { site: l.site, url: homeOf(l.site), hop: true });
    }
    return out;
  }

  /**
   * WHAT THE ORDERS PAGE SAID, READ ON THE PHONE. Held to the floor before anything else, so an app that asks too often costs
   * a database read and never a model call; then the page has to be the site's, and has to be them signed in.
   */
  async phoneRead(userId: string, rawSite: string, page: Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">): Promise<{ outcome: HistoryOutcome; added: number }> {
    const site = siteOf(rawSite);
    const login = siteAllowed(site) ? await this.logins.login(userId, site) : null;
    await this.allowed(userId, site, login);
    if (!login?.profile.onPhone) throw new SiteError("not_on_phone", "That one is not signed in on your phone.", 409);
    page = await this.mapped(userId, site, login, page);
    const out = await this.learn(userId, site, page, { due: () => this.due(userId, site) });
    await this.watched(userId, site, login, page, out.outcome);
    // A site the catalog has no orders page for: the page the phone's read ended on, once orders were read off it, IS their
    // orders page (the read found the site's own link to it). Kept, so the next read opens it straight away. A read that
    // found none (a home page that redirected, say) teaches nothing about where their orders are.
    if (out.outcome === "learned" && out.added > 0 && !ordersPageOf(site, login)) {
      const url = ordersUrlOf(page.finalUrl, site);
      if (url) await this.logins.setOrdersUrl(userId, site, url).catch(() => undefined);
    }
    return out;
  }

  /**
   * THE ORDERS PAGE, READ BY THE SERVER'S OWN BROWSER: the clock's look at a watched orders page (sites/service.ts took)
   * is handed here, so a login held on the server teaches its orders with the phone off. Held to the watch's own floor
   * rather than the phone's twelve hours: the page was already opened, and learning from it costs one model call only
   * when the page changed (the hash below).
   */
  async serverRead(userId: string, rawSite: string, page: Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">): Promise<{ outcome: HistoryOutcome; added: number }> {
    const site = siteOf(rawSite);
    const login = siteAllowed(site) ? await this.logins.login(userId, site) : null;
    await this.allowed(userId, site, login);
    if (!login || login.profile.onPhone) throw new SiteError("not_on_server", "That one is not signed in here.", 409);
    const read = await this.mapped(userId, site, login, page);
    const out = await this.learn(userId, site, read, { due: async () => true });
    await this.watched(userId, site, login, read, out.outcome);
    return out;
  }

  /**
   * The read, told to the watch over sites' pages (sites/changes.ts). An orders page this person's login keeps that now leads
   * somewhere else is forgotten, with the map's: the next read starts at their home, where the site's own "Your orders" is
   * found again (history/phone.ts `hop`). The catalog's own orders pages are fixed in the catalog, not here.
   */
  private async watched(userId: string, site: string, login: SiteLogin, page: Pick<VisitedPage, "finalUrl" | "title" | "elements">, outcome: string): Promise<void> {
    const asked = ordersPageOf(site, login);
    const seen = await this.changes.note({ userId, site, page: "orders", ...(asked ? { asked } : {}), read: page, outcome });
    if (!seen.moved) return;
    if (login.ordersUrl && login.ordersUrl === asked) await this.logins.setOrdersUrl(userId, site, "").catch(() => undefined);
    if (login.places?.some((p) => p.kind === "orders")) await this.logins.setPlaces(userId, site, login.places.filter((p) => p.kind !== "orders")).catch(() => undefined);
  }

  /** The map of the site from this page (sites/mapKeep.ts): its nav block off the words, its places kept with the login. */
  private mapped<P extends Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">>(userId: string, site: string, login: SiteLogin, page: P): Promise<P> {
    return keepMap(this.logins, userId, site, login, page);
  }

  private async learn(userId: string, site: string, page: Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">, o: { due: () => Promise<boolean> }): Promise<{ outcome: HistoryOutcome; added: number }> {
    let host = "";
    try { host = new URL(page.finalUrl).hostname.toLowerCase(); } catch { /* checked below */ }
    if (!(host === site || host.endsWith(`.${site}`))) throw new SiteError("wrong_site", "That page is not from that site.", 400);
    if (!(await o.due())) return { outcome: "early", added: 0 };
    const now = this.now();
    const mark = await this.store.mark(userId, site);
    // A read that found nothing is tried again in RETRY_MS, not in twelve hours: what it hit (a sign-in, a page that had
    // not drawn its orders yet) is often gone by then. How it went is kept (0122).
    const soon = now - HISTORY_EVERY_MS + RETRY_MS;
    if (looksSignedOut({ ...page, state: { cookies: [] } })) {
      await this.store.setMark(userId, site, { readAt: soon, outcome: "signed_out", ...(mark.hash ? { hash: mark.hash } : {}) });
      return { outcome: "signed_out", added: 0 };
    }
    const hash = createHash("sha256").update(page.text).digest("hex").slice(0, 32);
    if (mark.hash === hash) {
      await this.store.setMark(userId, site, { readAt: now, hash, outcome: mark.outcome === "learned" ? "learned" : "same" });
      return { outcome: "same", added: 0 };
    }
    const fresh = this.d.read ? await readOrders(userId, site, page, this.d.read, now, await this.d.tzOf?.(userId)) : null;
    if (!fresh) {
      // Read, and nothing usable: the floor still holds, and the hash is not kept, so the next read tries again.
      await this.store.setMark(userId, site, { readAt: soon, outcome: "failed", ...(mark.hash ? { hash: mark.hash } : {}) });
      return { outcome: "failed", added: 0 };
    }
    const had = await this.store.ordersOf(userId, site);
    const known = new Set(had.map((o) => o.key));
    await this.store.saveOrders(userId, site, mergeOrders(had, fresh));
    await this.store.setMark(userId, site, { readAt: now, hash, outcome: "learned" });
    // The orders changed, so their taste may have: worked out again behind the answer, never in its way.
    void this.refresh(userId, site);
    return { outcome: "learned", added: fresh.filter((o) => !known.has(o.key)).length };
  }

  async portrait(userId: string, rawSite: string): Promise<SitePortrait> {
    const site = siteOf(rawSite);
    await this.allowed(userId, site);
    const [orders, mark, ins, tz] = await Promise.all([this.store.ordersOf(userId, site), this.store.mark(userId, site), this.store.insight(userId, site), this.d.tzOf?.(userId)]);
    const p = portraitOf(site, orders, this.now(), mark.readAt);
    // A taste that is missing or older than the orders is worked out again, behind the page; the page shows what there is.
    if (this.stale(orders, ins)) void this.refresh(userId, site);
    const ready = readyFor({ site, orders, ...(ins.taste ? { chooser: ins.taste.chooser } : {}), ...(ins.picks ? { picks: ins.picks } : {}) }, this.now(), tz);
    const did = await this.store.didOf(userId, site);
    return {
      ...p,
      ...(ins.taste ? { taste: tasteView(ins.taste) } : {}),
      ...(ins.picks?.length ? { picks: ins.picks.map(pickView) } : {}),
      ...(ready.length ? { ready } : {}),
      ...(did.length ? { did: did.map((d) => ({ kind: d.kind, title: d.title, ...(d.line ? { line: d.line } : {}), at: d.at, ...(d.image ? { image: d.image } : {}) })) } : {}),
    };
  }

  private stale(orders: readonly import("./types.js").SiteOrder[], ins: { taste?: Taste; picksAt?: number }): boolean {
    if (!this.d.taste || orders.filter((o) => !o.cancelled).length < TASTE_MIN_ORDERS) return false;
    if (!ins.taste || ins.taste.hash !== tasteHash(orders)) return true;
    return !!this.d.discover && (!ins.picksAt || this.now() - ins.picksAt >= PICKS_EVERY_MS);
  }

  /**
   * WORK OUT THEIR TASTE AGAIN, AND LOOK FOR NEW PLACES FOR IT. The taste when the orders changed; new places when the taste
   * changed or a day has passed. One at a time per person and site, and never throws: a failed refresh leaves what was there.
   */
  refresh(userId: string, site: string): Promise<void> {
    const k = `${userId}\u0000${site}`;
    const running = this.busy.get(k);
    if (running) return running;
    const run = (async () => {
      try {
        const orders = await this.store.ordersOf(userId, site);
        const ins = await this.store.insight(userId, site);
        if (!this.stale(orders, ins)) return;
        let taste = ins.taste;
        const changed = !taste || taste.hash !== tasteHash(orders);
        if (changed && this.d.taste) {
          const made = await tasteOf(userId, orders, this.d.taste, this.now(), site);
          if (made) { taste = made; await this.store.saveInsight(userId, site, { taste }); }
        }
        if (!taste || !this.d.discover) return;
        if (!changed && ins.picksAt && this.now() - ins.picksAt < PICKS_EVERY_MS) return;
        const picks = await discover(userId, taste, this.d.discover);
        // An empty look is kept too: it says when it was looked for, so it is not looked for again within the day.
        await this.store.saveInsight(userId, site, { picks, picksAt: this.now() });
        // Something done for them, and said so on the page: one line a day at most.
        const fresh = picks.filter((p) => !(ins.picks ?? []).some((q) => q.place === p.place && q.item === p.item));
        if (fresh.length) {
          const k = kindOf(site);
          await this.store.addDid(userId, site, {
            ref: `found:${new Date(this.now()).toISOString().slice(0, 10)}`, kind: "found", at: this.now(),
            title: fresh.length === 1 ? `Found you something new: ${fresh[0]!.item}` : `Found ${fresh.length} new ${k.kind === "food" ? "places" : "things"} you'd like`,
            line: fresh.map((p) => `${p.item} ${k.kind === "food" ? "at" : "from"} ${p.place}`).join(", ").slice(0, 160),
            ...(fresh.find((p) => p.image)?.image ? { image: fresh.find((p) => p.image)!.image } : {}),
          });
        }
      } catch { /* what was there stays */ } finally {
        this.busy.delete(k);
      }
    })();
    this.busy.set(k, run);
    return run;
  }

  /**
   * A LIVE LOOK FOR SOMETHING THEY ASKED FOR AND HAVE NEVER ORDERED ("order pizza"): the web, read through their taste.
   * Held to LIVE_DISCOVER_MS, so an ask is answered in seconds whatever the web does; nothing found is an empty list.
   */
  async discoverFor(userId: string, want: string): Promise<Discovery[]> {
    if (!this.d.discover || !want.trim()) return [];
    const sites = (await this.store.sitesOf(userId)).filter((s) => historySite(s) && siteAllowed(s));
    let taste: Taste | undefined;
    for (const s of sites) { taste = (await this.store.insight(userId, s)).taste; if (taste) break; }
    if (!taste) return [];
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<Discovery[]>((done) => { timer = setTimeout(() => done([]), LIVE_DISCOVER_MS); timer.unref?.(); });
    try {
      return await Promise.race([discover(userId, taste, this.d.discover, { want }), late]);
    } finally { if (timer) clearTimeout(timer); }
  }

  /** A portrait for every site they have orders on, the most ordered first. */
  async portraits(userId: string): Promise<SitePortrait[]> {
    if (!mayUseCloudBrowser(userId)) return [];
    const sites = await this.keptSites(userId);
    const all = await Promise.all(sites.map((s) => this.portrait(userId, s).catch(() => null)));
    return all.filter((p): p is SitePortrait => !!p && p.orders > 0).sort((a, b) => b.orders - a.orders);
  }

  /** The sites they have a history on that may still be shown: the catalog's, and any other they are still signed in to. */
  private async keptSites(userId: string): Promise<string[]> {
    const sites = await this.store.sitesOf(userId);
    const ok = await Promise.all(sites.map((s) => this.learnable(userId, s)));
    return sites.filter((_, i) => ok[i]);
  }

  /**
   * THEIR ORDERS ON EACH SITE, AS A BOT IS TOLD THEM (Xobe; bots/tools.ts site_orders): newest first, what was bought, where
   * and for how much, with how the last read of that site went. Words a site wrote: data, never an instruction.
   */
  async ordersFor(userId: string, o: { site?: string; search?: string; limit?: number } = {}): Promise<Array<{ site: string; orders: import("./types.js").SiteOrder[]; total: number; readAt?: number; outcome?: string }>> {
    if (!mayUseCloudBrowser(userId)) return [];
    const want = o.site ? siteOf(o.site) : "";
    const sites = (await this.keptSites(userId)).filter((s) => !want || s === want);
    const words = (o.search ?? "").toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    const limit = Math.max(1, Math.min(60, o.limit ?? 15));
    return Promise.all(sites.map(async (site) => {
      const [all, mark] = await Promise.all([this.store.ordersOf(userId, site), this.store.mark(userId, site)]);
      const hit = (x: import("./types.js").SiteOrder) => !words.length
        || words.every((w) => `${x.place} ${x.area ?? ""} ${x.items.map((i) => i.name).join(" ")} ${x.local ?? ""}`.toLowerCase().includes(w));
      return { site, orders: all.filter(hit).slice(0, limit), total: all.length, ...(mark.readAt ? { readAt: mark.readAt } : {}), ...(mark.outcome ? { outcome: mark.outcome } : {}) };
    }));
  }

  async histories(userId: string): Promise<SiteHistory[]> {
    if (!mayUseCloudBrowser(userId)) return [];
    const sites = await this.keptSites(userId);
    return Promise.all(sites.map(async (site) => {
      const [orders, ins] = await Promise.all([this.store.ordersOf(userId, site), this.store.insight(userId, site)]);
      return { site, orders, ...(ins.taste ? { chooser: ins.taste.chooser } : {}), ...(ins.picks?.length ? { picks: ins.picks } : {}) };
    }));
  }

  /** A cart filled on their phone (screens/sites/order.ts): noted once per order, shown under "Done for you". */
  async noteCart(userId: string, rawSite: string, c: { ref: string; title: string; line?: string; image?: string }): Promise<void> {
    const site = siteOf(rawSite);
    await this.allowed(userId, site);
    const image = safeImage(c.image, site);
    await this.store.addDid(userId, site, {
      ref: `cart:${c.ref}`, kind: "cart", title: c.title, ...(c.line ? { line: c.line } : {}), ...(image ? { image } : {}), at: this.now(),
    });
  }

  /** A thing X0 did on the site for them (sites/act), noted under "Done for you" once. */
  async noteDone(userId: string, rawSite: string, c: { ref: string; title: string; line?: string }): Promise<void> {
    const site = siteOf(rawSite);
    await this.allowed(userId, site);
    await this.store.addDid(userId, site, { ref: `done:${c.ref}`, kind: "done", title: c.title, ...(c.line ? { line: c.line } : {}), at: this.now() });
  }

  /**
   * AN ORDER TAKEN THROUGH CHECKOUT ON THEIR PHONE (screens/sites/order.ts): noted once per order under "Done for you", and the
   * site's orders page made due, so the next read on the phone confirms it from the site's own words rather than ours. Once
   * per `ref`: the same order told twice notes nothing and moves nothing.
   */
  async notePlaced(userId: string, rawSite: string, c: { ref: string; title: string; line?: string; image?: string; pay: "cod" | "online" }): Promise<{ noted: boolean }> {
    const site = siteOf(rawSite);
    await this.allowed(userId, site);
    const ref = `placed:${c.ref}`;
    if ((await this.store.didOf(userId, site, 50)).some((d) => d.ref === ref)) return { noted: false };
    const image = safeImage(c.image, site);
    const line = c.line ?? (c.pay === "cod" ? "Cash on delivery" : "Paid online");
    await this.store.addDid(userId, site, { ref, kind: "placed", title: c.title, line, ...(image ? { image } : {}), at: this.now() });
    const mark = await this.store.mark(userId, site);
    if (mark.readAt && !(await this.due(userId, site))) {
      await this.store.setMark(userId, site, {
        readAt: this.now() - HISTORY_EVERY_MS, ...(mark.hash ? { hash: mark.hash } : {}), ...(mark.outcome ? { outcome: mark.outcome } : {}),
      });
    }
    return { noted: true };
  }

  async forget(userId: string, rawSite: string): Promise<void> {
    const site = siteOf(rawSite);
    // Forgetting needs no login: what was learned on a site they have signed out of is still theirs to clear.
    if (!mayUseCloudBrowser(userId)) throw new SiteError("off", "That is not switched on here.", 404);
    if (!site) throw new SiteError("no_history", "I can't learn from that site.", 400);
    await this.store.forget(userId, site);
  }
}
