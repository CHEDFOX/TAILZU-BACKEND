/**
 * WATCHING A THING ON A SITE SOMEBODY IS SIGNED IN TO (CLOUD_BROWSER — off; docs/sites.md).
 *
 *   signIn(userId, site, state)   keep the slip a browser came back with, after they signed in themselves
 *   watch(userId, url, label)     start watching a thing: an order on its way, an application going through
 *   checkOne(watch)               open the page as them, read it, write the card back
 *   dueNow(now)                   the things whose turn it is
 *   dueHere(limit)                the ones among them this server's own browser may read, for whatever runs the clock
 *
 * THREE RULES THAT ARE THE WHOLE OF ITS MANNERS, and the reason this is safe to point at a real shop:
 *
 *   1. It only looks while something is OPEN. A delivery arrives, and the looking stops the same minute. A site
 *      that sees one look while a parcel is out reads as a person; the same site seeing a heartbeat all day reads
 *      as a scraper, and scrapers get their accounts shut.
 *   2. It never looks sooner than CLOUD_BROWSER_EVERY_MIN, whatever asks.
 *   3. It reads and nothing else. Nothing in this path can press, type or spend.
 *
 * A failed read is not a blank card. The watch keeps what it had, because an empty card reads as "nothing is
 * happening", which is a lie about a parcel that is merely on a page we misread.
 *
 * AND A WATCH IS ONE ONLY WHILE ITS PAGE IS READ. However a read fails (the phone that holds the sign-in never opens it, the site is down, the page says nothing),
 * it is not counted and not told apart here: past the time it has (life.ts) the watch is over by itself, in the store, and stands nowhere as being watched.
 */
import { mergePlaces, placesOf } from "./map.js";
import { hostOf, mayUseCloudBrowser, serverBrowserOn, siteAllowed, siteOf, watchLimits } from "./gate.js";
import { looksSignedOut, readCard, type ReadDeps } from "./read.js";
import { catalogFor } from "./catalog.js";
import { cleanSession, type SiteSession } from "./session.js";
import { findOrdersPage } from "./ordersPage.js";
import { ORDERS_LABEL } from "./life.js";
import { Accounts } from "./accounts.js";
import { FAILS_BEFORE_SIGN_IN, siteStore, type SiteLogin, type SiteProfile, type SiteStore, type SiteWatch } from "./store.js";
import type { SiteCard } from "../../../shared/types/api.js";
import type { SiteState, VisitOptions, VisitedPage } from "../web/browser/types.js";

export class SiteError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
    this.name = "SiteError";
  }
}

/** How a page is opened. The engine's `visit` in the server; anything in a test. */
export type Visit = (o: VisitOptions) => Promise<VisitedPage>;

export interface SitesDeps {
  /** The server's own browser. Absent on a server with no Chrome: then only logins held on the phone are read. */
  visit?: Visit;
  /** A page of a site they signed in to in the app, opened here as them (open.ts whole). Null: only their own devices are let in. */
  asThem?: (userId: string, site: string, url: string) => Promise<VisitedPage | null>;
  store?: SiteStore;
  accounts?: Accounts;
  read?: ReadDeps;
  now?: () => number;
}

/** How long a site whose orders page could not be found is left before it is looked for again. */
export const ORDERS_LOOK_AGAIN_MS = 6 * 60 * 60_000;

export { ORDERS_LABEL };

/** A sign-in found to be on somebody's phone is not looked up again for this long: the clock comes round every few seconds. */
const PHONE_KNOWN_MS = 10 * 60_000;
/** The most rows one round of the clock goes past to find what it may read. */
const PAST_MOST = 500;

/** One watched page for their phone to read, unseen: what comes of it goes to POST sites/watch/:id/read. */
export interface PhoneRead { id: string; site: string; url: string }

/** The watches whose turn it is on the sites the app itself holds the sign-in for (Sites.forPhone; botsBots/activityRead.ts). */
export async function phoneReads(store: SiteStore, userId: string, now: number): Promise<PhoneRead[]> {
  if (!mayUseCloudBrowser(userId)) return [];
  const due = (await store.watchesOf(userId, ["open"])).filter((w) => w.label !== ORDERS_LABEL && (w.nextAt ?? 0) <= now);
  if (!due.length) return [];
  const held = new Set((await store.loginsOf(userId)).filter((l) => l.profile.onPhone && l.fails < FAILS_BEFORE_SIGN_IN).map((l) => l.site));
  return due.filter((w) => held.has(w.site)).map((w) => ({ id: w.id, site: w.site, url: w.url }));
}

/** Their orders page on this site: the catalog's, else the one found on the site itself (ordersPage.ts). */
export function ordersPageOf(site: string, login?: Pick<SiteLogin, "ordersUrl"> | null): string | undefined {
  return catalogFor(site)?.orders ?? login?.ordersUrl;
}

/** A new account's session came this recently, or "connected" is not about it. */
const NEW_ACCOUNT_MS = 10 * 60_000;

export class Sites {
  private readonly store: SiteStore;
  private readonly accounts: Accounts;
  /** When another account's session was last kept, by person and site. */
  private readonly added = new Map<string, number>();
  private readonly now: () => number;
  /** Orders pages being looked for, by person and site: one look at a time. */
  private readonly looking = new Map<string, Promise<string | undefined>>();
  /** When an orders page was looked for and not found, by person and site. */
  private readonly missed = new Map<string, number>();
  /** The due watches found to be for a phone to read, by id, and when that was found. */
  private readonly phones = new Map<string, number>();

  constructor(private readonly d: SitesDeps) {
    this.store = d.store ?? siteStore();
    this.accounts = d.accounts ?? new Accounts(this.store);
    this.now = d.now ?? Date.now;
  }

  // ------------------------------------------------------------------ signing in

  /** Keep the slip. Called once the person has signed in themselves; never with anything they typed. */
  async signIn(userId: string, site: string, state: SiteState, who?: string): Promise<void> {
    this.allowed(userId, site);
    await this.store.saveLogin(userId, site, state as SiteProfile, who);
    // Held HERE: its orders page is watched from the start, so its new activity is seen with the phone off and its
    // orders are learned as they come (the clock, sites/clock.ts; history, onOrdersPage). A site the catalog has no orders
    // page for has it found on the site itself, behind the sign-in (ordersPage.ts): two looks, so not in its way.
    if (catalogFor(site)?.orders) await this.watchOrders(userId, site).catch(() => undefined);
    else void this.watchOrders(userId, site).catch(() => undefined);
  }

  /**
   * THEIR ORDERS PAGE, WATCHED: the catalog's, or the one found on the site (looked for once, kept with the login); a watch
   * on it unless there is one. What the watch reads is their order history too (took, onOrdersPage). Only for a login held
   * here: a login on the phone has its orders page found by the phone's own read (history/phone.ts). Undefined: no orders
   * page known yet.
   */
  async watchOrders(userId: string, rawSite: string): Promise<string | undefined> {
    const site = siteOf(rawSite);
    this.allowed(userId, site);
    if (!serverBrowserOn()) return undefined;
    const login = await this.store.login(userId, site);
    if (!login || login.profile.onPhone) return undefined;
    const url = ordersPageOf(site, login) ?? await this.lookForOrders(userId, site, login);
    if (!url) return undefined;
    const open = await this.store.watchesOf(userId, ["open"]).catch(() => [] as SiteWatch[]);
    if (!open.some((w) => w.url === url)) await this.watch(userId, url, ORDERS_LABEL);
    return url;
  }

  /** The server's browser, as them, finds their orders page on a site the catalog does not know. One look at a time. */
  private lookForOrders(userId: string, site: string, login: SiteLogin): Promise<string | undefined> {
    const k = `${userId}\u0000${site}`;
    const running = this.looking.get(k);
    if (running) return running;
    const at = this.missed.get(k);
    if (!this.d.visit || (at && this.now() - at < ORDERS_LOOK_AGAIN_MS)) return Promise.resolve(undefined);
    const visit = this.d.visit;
    const run = (async () => {
      try {
        const found = await findOrdersPage(visit, login.profile as SiteState, site);
        // The map of the site, off the same two looks (sites/map.ts): their cart, addresses, returns, help…
        const places = mergePlaces(login.places ?? [], placesOf(found.links, site));
        if (places.length && JSON.stringify(places) !== JSON.stringify(login.places ?? [])) await this.store.setPlaces(userId, site, places).catch(() => undefined);
        if (!found.url) { this.missed.set(k, this.now()); return undefined; }
        await this.store.setOrdersUrl(userId, site, found.url);
        this.missed.delete(k);
        return found.url;
      } catch {
        this.missed.set(k, this.now());
        return undefined;
      } finally {
        this.looking.delete(k);
      }
    })();
    this.looking.set(k, run);
    return run;
  }

  /**
   * READ THEIR ORDERS NOW, because somebody asked about them (Xobe, bots/tools.ts site_orders). Held here: the orders page is
   * watched (found first if it has to be) and, when its turn has come, read now rather than at the clock's next round.
   * `phone`: held on their phone, which reads it the next time the app is open. `none`: no orders page found on the site.
   */
  async readOrdersNow(userId: string, rawSite: string): Promise<"reading" | "phone" | "none" | "signed_out"> {
    const site = siteOf(rawSite);
    this.allowed(userId, site);
    const login = await this.store.login(userId, site);
    if (!login) return "signed_out";
    if (login.fails >= FAILS_BEFORE_SIGN_IN) return "signed_out";
    if (login.profile.onPhone) return "phone";
    // Watching as much as it can keep up with already (too_many) is the same answer as no orders page: nothing to read now.
    const url = await this.watchOrders(userId, site).catch(() => undefined);
    const w = url ? (await this.store.watchesOf(userId, ["open"]).catch(() => [] as SiteWatch[])).find((x) => x.url === url) : undefined;
    if (!w) return "none";
    // The floor still holds (rule 2): a page read seconds ago is not read again for asking.
    if ((w.nextAt ?? 0) <= this.now()) void this.checkOne(w).catch(() => undefined);
    return "reading";
  }

  /** What a read of a site's own orders page is also given to: the person's order history (server.ts, sites/history). */
  private ordersHook: ((userId: string, site: string, page: VisitedPage) => Promise<unknown>) | null = null;
  onOrdersPage(fn: (userId: string, site: string, page: VisitedPage) => Promise<unknown>): void { this.ordersHook = fn; }

  /**
   * SIGNED IN ON THE PHONE. The app's site view saw the site's sign-in give way to a signed-in page, and says so with a host
   * name. The fact is what is set here: the session itself comes by keepSession, and whatever the row already holds of it
   * (cookies, storage) is kept, so a read or a second "connected" never wipes the account's session.
   */
  async connectedOnPhone(userId: string, host: string, who?: string, o: { newAccount?: boolean } = {}): Promise<void> {
    const site = siteOf(host);
    this.allowed(userId, site);
    // Another account is only one once its own session is here: without it this would call the first one by the second one's name.
    if (o.newAccount && this.now() - (this.added.get(`${userId}\u0000${site}`) ?? 0) > NEW_ACCOUNT_MS) throw new SiteError("not_kept", "Couldn't keep that account just now. Try again.", 409);
    await this.markOnPhone(userId, site, who);
    if (who) await this.accounts.named(userId, site, who).catch(() => undefined);
    if (o.newAccount) await this.changedAccount?.(userId, site).catch(() => undefined);
    // A fresh sign-in: a site that turned the server away over the old one is tried again (open.ts).
    await this.store.setAway(userId, site, 0).catch(() => undefined);
  }

  /** They signed in to it in the middle of something else (a task on the site): it believes them again, so nobody is asked to sign in for what it refused before. */
  async believedAgain(userId: string, host: string): Promise<void> {
    const site = siteOf(host);
    await Promise.all([this.store.clearRefusals(userId, site), this.store.setAway(userId, site, 0)]);
  }

  // ------------------------------------------------------------------ more than one account (accounts.ts)

  /** Use another of their accounts on this site from now on. */
  async useAccount(userId: string, host: string, id: string): Promise<void> {
    const site = siteOf(host);
    this.allowed(userId, site);
    const did = await this.accounts.use(userId, site, id);
    if (did === "none") throw new SiteError("not_found", "That account isn't here any more.", 404);
    if (did === "changed") await this.changedAccount?.(userId, site).catch(() => undefined);
  }

  /** What was learned of them on a site was of the account they used there: told when it is another from now on (server.ts forgets it). */
  onAccountChange(fn: (userId: string, site: string) => Promise<unknown>): void { this.changedAccount = fn; }
  private changedAccount: ((userId: string, site: string) => Promise<unknown>) | null = null;

  /** Forget one that is not in use. */
  async forgetAccount(userId: string, id: string): Promise<void> { await this.accounts.forget(userId, id); }

  /**
   * The app reads this site from now on: the watch X0 kept on its orders page here has nobody to read it (the phone reads the orders its own way, history/phone.ts),
   * so it goes, and with it the place it took among the things they may have watched.
   */
  private async ordersToPhone(userId: string, site: string): Promise<void> {
    const open = await this.store.watchesOf(userId, ["open"]).catch(() => [] as SiteWatch[]);
    for (const w of open) if (w.site === site && w.label === ORDERS_LABEL) await this.store.setWatchState(w.id, "stopped");
  }

  /** The row says the app reads this site, with its cookies, storage and who as they were (or none yet). */
  private async markOnPhone(userId: string, site: string, who?: string): Promise<void> {
    const was = await this.store.login(userId, site);
    if (!was?.profile.onPhone) await this.ordersToPhone(userId, site);
    const profile: SiteProfile = { ...(was?.profile ?? { cookies: [] }), onPhone: true }; // `account` stays with it
    await this.store.saveLogin(userId, site, profile, who ?? was?.who);
  }

  /**
   * THE ACCOUNT'S SESSION FOR A SITE, for the person's own app (routes/bots/botsSites.ts GET). Null when there is no login for
   * the site (the app clears the site: signed out everywhere), and also for a login the server's own browser holds (the panel's):
   * that one is the server's browser's state, read by the server, and handing it to a device is not trivially safe. A login with
   * no cookies yet is an empty session, not a missing one. `account`: that one of theirs, which is the one in use from here on; "new" is
   * one they are about to sign in to, and has none: the app clears the site and starts clean.
   */
  async sessionOf(userId: string, host: string, account?: string): Promise<SiteSession | null> {
    const site = siteOf(host);
    this.allowed(userId, site);
    if (account === "new") return null;
    if (account) await this.useAccount(userId, site, account);
    const login = await this.store.login(userId, site);
    if (!login?.profile.onPhone) return null;
    return {
      cookies: cleanSession(site, { cookies: login.profile.cookies }).cookies,
      storage: cleanSession(site, { storage: login.profile.storage }).storage,
    };
  }

  /**
   * KEEP THE ACCOUNT'S SESSION (PUT): judged by cleanSession, saved with the fact that the app reads this site, on the row that is
   * there (who, the orders page and the map stay) or a new one. A server-held (panel) login that gets one becomes the app's.
   */
  async keepSession(userId: string, host: string, raw: unknown, account?: string): Promise<void> {
    const site = siteOf(host);
    this.allowed(userId, site);
    const { cookies, storage } = cleanSession(site, raw);
    if (account === "new") {
      if (!cookies.length) throw new SiteError("empty", "There is no sign-in in that.", 400);
      if ((await this.accounts.keepNew(userId, site, { cookies, storage })) === "full") throw new SiteError("too_many", "That's as many accounts as I can keep on one site.", 409);
      this.added.set(`${userId}\u0000${site}`, this.now());
      while (this.added.size > PAST_MOST) this.added.delete(this.added.keys().next().value!);
      return this.ordersToPhone(userId, site);
    }
    const was = (await this.store.login(userId, site))?.profile;
    // It is the session of one account, and another is in use by now: never written over that one.
    if (account && was?.account !== account) throw new SiteError("not_found", "That account isn't in use.", 404);
    if (!was?.onPhone) await this.ordersToPhone(userId, site);
    await this.store.saveSession(userId, site, { cookies, storage, onPhone: true, ...(was?.account ? { account: was.account } : {}) });
  }

  /**
   * WHAT A PAGE SAID, READ ON THE PHONE. The phone opened the watched page in its own signed-in WebView, read it by
   * the same walk the server's reader does (phone.ts READ_PAGE), and sent the words. From here it is the server's
   * read exactly — signed out or not, three strikes, a card from the model — through the same took().
   *
   * The manners are the server's, not the phone's: a read before the watch is due is answered with what it already
   * has and goes no further, so an app that asks too often costs a database read and never a model call.
   */
  async phoneRead(userId: string, watchId: string, page: Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">) {
    const w = await this.store.watch(watchId);
    if (!w || w.ownerId !== userId) throw new SiteError("not_found", "That is not something I am watching.", 404);
    if (w.state !== "open") return { card: w.card ?? null, outcome: "skipped" as const };
    this.allowed(userId, w.site);
    const login = await this.store.login(userId, w.site);
    if (!login?.profile.onPhone) throw new SiteError("not_on_phone", "That one is not signed in on your phone.", 409);
    if (w.nextAt && w.nextAt > this.now()) return { card: w.card ?? null, outcome: "early" as const };
    return this.took(w, { ...page, state: { cookies: [] } }, { fromPhone: true, who: login.who, ordersUrl: ordersPageOf(w.site, login) });
  }

  /** Signed out: nothing on that site can be read as them any more, so nothing on it is being watched. */
  async signOut(userId: string, rawSite: string): Promise<void> {
    const site = siteOf(rawSite);
    await Promise.all([this.store.forgetLogin(userId, site), this.accounts.forgetSite(userId, site).catch(() => undefined)]);
    const open = await this.store.watchesOf(userId, ["open"]).catch(() => [] as SiteWatch[]);
    for (const w of open) if (w.site === site) await this.store.setWatchState(w.id, "stopped");
  }

  async logins(userId: string) {
    if (!mayUseCloudBrowser(userId)) return [];
    const rows = await this.store.loginsOf(userId), more = rows.length ? await this.accounts.bySite(userId, rows) : new Map<string, never>();
    return rows.map((r) => ({
      site: r.site, ...(more.has(r.site) ? { accounts: more.get(r.site)! } : {}), ...(r.who ? { who: r.who } : {}), ...(r.usedAt ? { usedAt: r.usedAt } : {}),
      ...(r.fails >= FAILS_BEFORE_SIGN_IN ? { needsSignIn: true } : {}),
      // Held on their phone: the phone reads it, and the screen gives it a reader there.
      ...(r.profile.onPhone ? { onPhone: true } : {}),
      // Where things are on it, as its own links said (sites/map.ts).
      ...(r.places?.length ? { places: r.places } : {}),
    }));
  }

  // ------------------------------------------------------------------ watching

  async watch(userId: string, url: string, label: string): Promise<SiteWatch> {
    const site = siteOf(hostOf(url));
    this.allowed(userId, site);
    const login = await this.store.login(userId, site);
    if (!login) throw new SiteError("not_signed_in", "You are not signed in to that one yet.", 409);
    const { most } = watchLimits();
    if (await this.store.openCount(userId) >= most && !(await this.makeRoom(userId, most))) {
      throw new SiteError("too_many", "You are already watching as many things as I can keep up with.", 409);
    }
    return this.store.addWatch({
      ownerId: userId, site, url, label: label.trim().slice(0, 80) || site,
      state: "open", nextAt: this.now(),
    });
  }

  /** They have as many as they may: the orders pages nobody here reads any more (the sign-in went to their phone, or is gone) give up their places. */
  private async makeRoom(userId: string, most: number): Promise<boolean> {
    const here = new Set((await this.store.loginsOf(userId)).filter((l) => !l.profile.onPhone).map((l) => l.site));
    for (const w of await this.store.watchesOf(userId, ["open"])) if (w.label === ORDERS_LABEL && !here.has(w.site)) await this.store.setWatchState(w.id, "stopped");
    return await this.store.openCount(userId) < most;
  }

  async stop(userId: string, id: string): Promise<void> {
    const w = await this.store.watch(id);
    if (!w || w.ownerId !== userId) throw new SiteError("not_found", "That is not something I am watching.", 404);
    await this.store.setWatchState(id, "stopped");
  }

  async list(userId: string) {
    if (!mayUseCloudBrowser(userId)) return [];
    // What is over by itself is not among them: the screens and the bots are told only what is being watched, or came to something.
    const rows = await this.store.watchesOf(userId, ["open", "done"]).catch(() => [] as SiteWatch[]);
    return rows.map((w) => ({
      id: w.id, site: w.site, label: w.label, state: w.state as "open" | "done",
      ...(w.card ? { card: w.card } : {}), ...(w.readAt ? { readAt: w.readAt } : {}),
      // For the phone's reader: the page to open, and whether it is its turn. `due` is the same floor checkOne and
      // phoneRead keep, so a screen opened twice a minute does not read a site twice a minute.
      ...(w.state === "open" ? { url: w.url, due: (w.nextAt ?? 0) <= this.now() } : {}),
    }));
  }

  /** The things whose turn it is. */
  dueNow(limit?: number) {
    return this.store.due(this.now(), limit);
  }

  /**
   * The things whose turn it is, without the ones that wait for somebody's phone. Those stay due until the phone reads them, and the oldest come first: five of
   * them, anybody's, and no other page would ever be read again.
   */
  async dueHere(limit: number): Promise<SiteWatch[]> {
    const now = this.now();
    for (const [id, at] of this.phones) if (now - at >= PHONE_KNOWN_MS) this.phones.delete(id);
    const due = await this.store.due(now, Math.min(PAST_MOST, limit + this.phones.size));
    return due.filter((w) => !this.phones.has(w.id)).slice(0, limit);
  }

  /**
   * The unseen reads a screen on their phone may do now: the watches whose turn it is, on the sites the app itself holds the sign-in for. Each is a page to
   * open there and send back (phoneRead).
   */
  forPhone(userId: string): Promise<PhoneRead[]> { return phoneReads(this.store, userId, this.now()); }

  // ------------------------------------------------------------------ one look

  /**
   * Open it as them, read it, write the card back. Never throws: whatever goes wrong, the watch is left in a state
   * the next run can pick up.
   */
  async checkOne(w: SiteWatch): Promise<{ card: SiteCard | null; outcome: "read" | "done" | "signed_out" | "failed" | "skipped" }> {
    if (w.state !== "open") return { card: null, outcome: "skipped" };
    if (!mayUseCloudBrowser(w.ownerId) || !siteAllowed(w.site)) {
      // The switch went off, or the site was taken off the list, under a watch that was already running.
      await this.store.setWatchState(w.id, "stopped");
      return { card: null, outcome: "skipped" };
    }
    const { every } = watchLimits();
    const login = await this.store.login(w.ownerId, w.site);
    if (!login) {
      await this.store.saveRead(w.id, undefined, "open", this.now() + every);
      return { card: null, outcome: "signed_out" };
    }

    // Signed in to in the app. This server looks first, with the account's session and none of their devices on, wherever the site lets a
    // server in; the big shops do not, and a door shut on it counts as nothing against the sign-in and leaves the site alone for days (open.ts).
    // Then the app reads it (phoneRead): the watch is left as it is, still due for the app, until it does or its time is over (life.ts).
    if (login.profile.onPhone) {
      const seen = w.label === ORDERS_LABEL ? null : await this.d.asThem?.(w.ownerId, w.site, w.url).catch(() => null);
      if (seen) return this.took(w, seen, { fromPhone: true, who: login.who, ordersUrl: ordersPageOf(w.site, login) });
      if (w.label === ORDERS_LABEL) await this.store.setWatchState(w.id, "stopped"); // the phone reads their orders its own way
      else this.phones.set(w.id, this.now());
      return { card: null, outcome: "skipped" };
    }
    if (!this.d.visit) return { card: null, outcome: "skipped" };

    let page: VisitedPage;
    try {
      page = await this.d.visit({ url: w.url, state: login.profile as SiteState });
    } catch {
      await this.store.saveRead(w.id, undefined, "open", this.now() + every);
      return { card: null, outcome: "failed" };
    }
    return this.took(w, page, { fromPhone: false, who: login.who, ...(login.profile.account ? { account: login.profile.account } : {}), ordersUrl: ordersPageOf(w.site, login) });
  }

  /**
   * ONE PAGE, AS READ — by the server's browser or the phone's, the same from here on. Whether we are still them is
   * asked before anything is written; three refusals stop the watch; otherwise the model makes the card.
   */
  private async took(w: SiteWatch, page: VisitedPage, o: { fromPhone: boolean; who?: string; account?: string; ordersUrl?: string | undefined }): Promise<{ card: SiteCard | null; outcome: "read" | "done" | "signed_out" | "failed" | "skipped" }> {
    const { every } = watchLimits();

    // WHETHER WE ARE STILL THEM DECIDES EVERYTHING ELSE, so it is asked before anything is written.
    //
    // Saving the session first looked tidy and was wrong twice over: a sign-in page's cookies are a SIGNED-OUT
    // session, so writing them back destroys the good slip and signs them out for real; and saveLogin clears the
    // refusal count, so three strikes could never add up and nobody was ever asked to sign in again.
    if (looksSignedOut(page)) {
      const fails = await this.store.noteRefusal(w.ownerId, w.site);
      // Three in a row and the slip is dead: stop looking, and the screen asks them to sign in again. "lost", not "stopped": they did not ask for it.
      if (fails >= FAILS_BEFORE_SIGN_IN) await this.store.setWatchState(w.id, "lost");
      else await this.store.saveRead(w.id, undefined, "open", this.now() + every);
      return { card: null, outcome: "signed_out" };
    }

    // Still them: keep the session as it stands now, which is not the one that went in. A site refreshes its own
    // cookies as it is used, and throwing the new ones away is how a login quietly rots. Not the phone's:
    // its session goes by keepSession after the read, and what is held is kept as it is (markOnPhone), so a read never
    // wipes the account's session. A read that went through still clears the refusal count, though.
    if (o.fromPhone) await this.markOnPhone(w.ownerId, w.site, o.who).catch(() => undefined);
    else await this.store.saveLogin(w.ownerId, w.site, { ...(page.state as SiteProfile), ...(o.account ? { account: o.account } : {}) }, o.who).catch(() => undefined);

    // THEIR ORDERS PAGE: what it shows is also their order history, learned from the same read (no second visit).
    const ordersPage = !!o.ordersUrl && o.ordersUrl === w.url;
    if (ordersPage && this.ordersHook) await this.ordersHook(w.ownerId, w.site, page).catch(() => undefined);
    const card = this.d.read ? await readCard(w.ownerId, w.label, page, this.d.read) : null;
    if (!card) {
      await this.store.saveRead(w.id, undefined, "open", this.now() + every);
      return { card: null, outcome: "failed" };
    }
    // The watch X0 keeps on their orders page is never "done": it is where their next order shows up, so it is looked at for as long as they are signed in. One
    // THEY asked for is about one order, though it is read on that same page, and ends when that order has come.
    const done = card.done === true && w.label !== ORDERS_LABEL;
    await this.store.saveRead(w.id, card, done ? "done" : "open", done ? undefined : this.now() + every);
    return { card, outcome: done ? "done" : "read" };
  }

  private allowed(userId: string, site: string): void {
    if (!mayUseCloudBrowser(userId)) throw new SiteError("off", "That is not switched on here.", 404);
    if (!site) throw new SiteError("bad_site", "That is not a web address I can open.", 400);
    if (!siteAllowed(site)) throw new SiteError("site_not_allowed", "I cannot sign in to that one.", 400);
  }
}
