/**
 * WATCHING A THING ON A SITE SOMEBODY IS SIGNED IN TO (CLOUD_BROWSER — off; docs/sites.md).
 *
 *   signIn(userId, site, state)   keep the slip a browser came back with, after they signed in themselves
 *   watch(userId, url, label)     start watching a thing: an order on its way, an application going through
 *   checkOne(watch)               open the page as them, read it, write the card back
 *   dueNow(now)                   the things whose turn it is, for whatever runs the clock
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
 */
import { mergePlaces, placesOf } from "./map.js";
import { hostOf, mayUseCloudBrowser, serverBrowserOn, siteAllowed, siteOf, watchLimits } from "./gate.js";
import { looksSignedOut, readCard, type ReadDeps } from "./read.js";
import { DIRECTORY_COUNTRIES, catalogFor } from "./catalog.js";
import { cleanSession, type SiteSession } from "./session.js";
import { findOrdersPage } from "./ordersPage.js";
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
  store?: SiteStore;
  read?: ReadDeps;
  now?: () => number;
}

/** How long a site whose orders page could not be found is left before it is looked for again. */
export const ORDERS_LOOK_AGAIN_MS = 6 * 60 * 60_000;

/** Their orders page on this site: the catalog's, else the one found on the site itself (ordersPage.ts). */
export function ordersPageOf(site: string, login?: Pick<SiteLogin, "ordersUrl"> | null): string | undefined {
  return catalogFor(site)?.orders ?? login?.ordersUrl;
}

export class Sites {
  private readonly store: SiteStore;
  private readonly now: () => number;
  /** Orders pages being looked for, by person and site: one look at a time. */
  private readonly looking = new Map<string, Promise<string | undefined>>();
  /** When an orders page was looked for and not found, by person and site. */
  private readonly missed = new Map<string, number>();

  constructor(private readonly d: SitesDeps) {
    this.store = d.store ?? siteStore();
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
    if (!open.some((w) => w.url === url)) await this.watch(userId, url, "Your orders");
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
  async connectedOnPhone(userId: string, host: string, who?: string): Promise<void> {
    const site = siteOf(host);
    this.allowed(userId, site);
    await this.markOnPhone(userId, site, who);
  }

  /** The row says the app reads this site, with its cookies, storage and who as they were (or none yet). */
  private async markOnPhone(userId: string, site: string, who?: string): Promise<void> {
    const was = await this.store.login(userId, site);
    const profile: SiteProfile = { ...(was?.profile ?? { cookies: [] }), onPhone: true };
    await this.store.saveLogin(userId, site, profile, who ?? was?.who);
  }

  /**
   * THE SESSION FOR A SITE, for the person's own app (routes/bots/botsSites.ts GET). Null when there is no login for the site (the
   * app clears the site: signed out everywhere), and also for a login the server's own browser holds (the panel's): that one is the
   * server's browser's state, read by the server, and handing it to a device is not trivially safe. A login with no cookies yet is
   * an empty session, not a missing one.
   *
   * WHICH COPY (docs/sites.md "The sign-in is the account's"). `device` is the sign-in the request carries (auth/supabase.ts
   * signInOf), one per phone or computer:
   *   - a device with a copy of its own gets its own, so one device renewing the session never knocks another out;
   *   - a device with none gets the account's newest copy, so signing in once is enough everywhere;
   *   - on a sign-in screen (`signIn`), whichever of the two is newer, so "sign in again" first tries what another device holds;
   *   - a request with no device (a token with no sign-in in it) gets the account's newest, as before there were copies.
   */
  async sessionOf(userId: string, host: string, o: { device?: string; signIn?: boolean } = {}): Promise<SiteSession | null> {
    const site = siteOf(host);
    this.allowed(userId, site);
    const login = await this.store.login(userId, site);
    if (!login?.profile.onPhone) return null;
    const own = o.device ? await this.store.deviceSession(userId, site, o.device) : null;
    const useOwn = !!own && (!o.signIn || own.at >= (login.usedAt ?? 0));
    const profile = useOwn ? own!.profile : login.profile;
    return {
      cookies: cleanSession(site, { cookies: profile.cookies }).cookies,
      storage: cleanSession(site, { storage: profile.storage }).storage,
    };
  }

  /**
   * KEEP THE SESSION (PUT): judged by cleanSession, saved as the account's newest copy with the fact that the app reads this site,
   * on the row that is there (who, the orders page and the map stay) or a new one, and as this device's own copy when the request
   * says which device it is. A server-held (panel) login that gets one becomes the app's.
   */
  async keepSession(userId: string, host: string, raw: unknown, device?: string): Promise<void> {
    const site = siteOf(host);
    this.allowed(userId, site);
    const { cookies, storage } = cleanSession(site, raw);
    const profile: SiteProfile = { cookies, storage, onPhone: true };
    const at = this.now();
    await this.store.saveSession(userId, site, profile, at);
    if (device) await this.store.saveDeviceSession(userId, site, device, profile, at);
  }

  /**
   * WHAT A PAGE SAID, READ ON THE PHONE. The phone opened the watched page in its own signed-in WebView, read it by
   * the same walk the server's reader does (phone.ts READ_PAGE), and sent the words. From here it is the server's
   * read exactly — signed out or not, three strikes, a card from the model — through the same took().
   *
   * The manners are the server's, not the phone's: a read before the watch is due is answered with what it already
   * has and goes no further, so an app that asks too often costs a database read and never a model call.
   */
  async phoneRead(userId: string, watchId: string, page: Pick<VisitedPage, "finalUrl" | "title" | "text" | "elements">, device?: string) {
    const w = await this.store.watch(watchId);
    if (!w || w.ownerId !== userId) throw new SiteError("not_found", "That is not something I am watching.", 404);
    if (w.state !== "open") return { card: w.card ?? null, outcome: "skipped" as const };
    this.allowed(userId, w.site);
    const login = await this.store.login(userId, w.site);
    if (!login?.profile.onPhone) throw new SiteError("not_on_phone", "That one is not signed in on your phone.", 409);
    if (w.nextAt && w.nextAt > this.now()) return { card: w.card ?? null, outcome: "early" as const };
    const read = await this.took(w, { ...page, state: { cookies: [] } }, { fromPhone: true, who: login.who, ordersUrl: ordersPageOf(w.site, login) });
    // Signed out on THIS device: its own copy is dead, so it goes, and the device opens with the account's newest next time.
    if (read.outcome === "signed_out" && device) await this.store.forgetDeviceSession(userId, w.site, device).catch(() => undefined);
    return read;
  }

  /** The country they chose for their sites, or null (sites/region.ts countryOf puts it first). */
  async country(userId: string): Promise<string | null> {
    return this.store.country(userId).catch(() => null);
  }

  /** Choose the country their sites are offered and opened for: a known two-letter code, or null to go back to working it out. */
  async setCountry(userId: string, raw: unknown): Promise<string | null> {
    // A missing or empty code is "work it out again"; anything else must be a country the directory lists.
    if (raw !== undefined && raw !== null && typeof raw !== "string") throw new SiteError("bad_country", "That isn't a country I have sites for.", 400);
    const cc = (raw ?? "").trim().toUpperCase();
    if (cc && !DIRECTORY_COUNTRIES.has(cc)) throw new SiteError("bad_country", "That isn't a country I have sites for.", 400);
    await this.store.setCountry(userId, cc || null);
    return cc || null;
  }

  async signOut(userId: string, site: string): Promise<void> {
    await this.store.forgetLogin(userId, siteOf(site));
  }

  async logins(userId: string) {
    if (!mayUseCloudBrowser(userId)) return [];
    const rows = await this.store.loginsOf(userId);
    return rows.map((r) => ({
      site: r.site, ...(r.who ? { who: r.who } : {}), ...(r.usedAt ? { usedAt: r.usedAt } : {}),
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
    if (await this.store.openCount(userId) >= most) {
      throw new SiteError("too_many", "You are already watching as many things as I can keep up with.", 409);
    }
    return this.store.addWatch({
      ownerId: userId, site, url, label: label.trim().slice(0, 80) || site,
      state: "open", nextAt: this.now(),
    });
  }

  async stop(userId: string, id: string): Promise<void> {
    const w = await this.store.watch(id);
    if (!w || w.ownerId !== userId) throw new SiteError("not_found", "That is not something I am watching.", 404);
    await this.store.setWatchState(id, "stopped");
  }

  async list(userId: string) {
    if (!mayUseCloudBrowser(userId)) return [];
    const rows = await this.store.watchesOf(userId);
    return rows.map((w) => ({
      id: w.id, site: w.site, label: w.label, state: w.state,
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

    // The app reads this one: the server's browser must not try, even with the account's cookies in the row — the big
    // shops block its address, and a refused visit would count as a sign-out. The app reads these (phoneRead), so the
    // watch is left as it is, still due for the app.
    if (login.profile.onPhone || !this.d.visit) return { card: null, outcome: "skipped" };

    let page: VisitedPage;
    try {
      page = await this.d.visit({ url: w.url, state: login.profile as SiteState });
    } catch {
      await this.store.saveRead(w.id, undefined, "open", this.now() + every);
      return { card: null, outcome: "failed" };
    }
    return this.took(w, page, { fromPhone: false, who: login.who, ordersUrl: ordersPageOf(w.site, login) });
  }

  /**
   * ONE PAGE, AS READ — by the server's browser or the phone's, the same from here on. Whether we are still them is
   * asked before anything is written; three refusals stop the watch; otherwise the model makes the card.
   */
  private async took(w: SiteWatch, page: VisitedPage, o: { fromPhone: boolean; who?: string; ordersUrl?: string | undefined }): Promise<{ card: SiteCard | null; outcome: "read" | "done" | "signed_out" | "failed" | "skipped" }> {
    const { every } = watchLimits();

    // WHETHER WE ARE STILL THEM DECIDES EVERYTHING ELSE, so it is asked before anything is written.
    //
    // Saving the session first looked tidy and was wrong twice over: a sign-in page's cookies are a SIGNED-OUT
    // session, so writing them back destroys the good slip and signs them out for real; and saveLogin clears the
    // refusal count, so three strikes could never add up and nobody was ever asked to sign in again.
    if (looksSignedOut(page)) {
      const fails = await this.store.noteRefusal(w.ownerId, w.site);
      // Three in a row and the slip is dead: stop looking, and the screen asks them to sign in again.
      if (fails >= FAILS_BEFORE_SIGN_IN) await this.store.setWatchState(w.id, "stopped");
      else await this.store.saveRead(w.id, undefined, "open", this.now() + every);
      return { card: null, outcome: "signed_out" };
    }

    // Still them: keep the session as it stands now, which is not the one that went in. A site refreshes its own
    // cookies as it is used, and throwing the new ones away is how a login quietly rots. Not the phone's:
    // its session goes by keepSession after the read, and what is held is kept as it is (markOnPhone), so a read never
    // wipes the account's session. A read that went through still clears the refusal count, though.
    if (o.fromPhone) await this.markOnPhone(w.ownerId, w.site, o.who).catch(() => undefined);
    else await this.store.saveLogin(w.ownerId, w.site, page.state as SiteProfile, o.who).catch(() => undefined);

    // THEIR ORDERS PAGE: what it shows is also their order history, learned from the same read (no second visit).
    const ordersPage = !!o.ordersUrl && o.ordersUrl === w.url;
    if (ordersPage && this.ordersHook) await this.ordersHook(w.ownerId, w.site, page).catch(() => undefined);
    const card = this.d.read ? await readCard(w.ownerId, w.label, page, this.d.read) : null;
    if (!card) {
      await this.store.saveRead(w.id, undefined, "open", this.now() + every);
      return { card: null, outcome: "failed" };
    }
    // An orders page is never "done": it is where their next order shows up, so it is looked at for as long as they are signed in.
    const done = card.done === true && !ordersPage;
    await this.store.saveRead(w.id, card, done ? "done" : "open", done ? undefined : this.now() + every);
    return { card, outcome: done ? "done" : "read" };
  }

  private allowed(userId: string, site: string): void {
    if (!mayUseCloudBrowser(userId)) throw new SiteError("off", "That is not switched on here.", 404);
    if (!site) throw new SiteError("bad_site", "That is not a web address I can open.", 400);
    if (!siteAllowed(site)) throw new SiteError("site_not_allowed", "I cannot sign in to that one.", 400);
  }
}
