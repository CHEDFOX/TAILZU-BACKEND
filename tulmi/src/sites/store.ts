/**
 * WHAT IS KEPT: the account's session for a site, and the things worth looking at (migration 0098, docs/sites.md).
 *
 * THE SLIP IS NOT A PASSWORD. What a site hands a browser once somebody is signed in is a cookie — "this browser is
 * Rahul" — and that is all that is ever written here, encrypted with CONNECTOR_TOKEN_KEY exactly as a connector's
 * token is. The password and the one-time code go from the person to the SITE and are kept nowhere, by anyone, ever.
 *
 * THE SESSION IS THE ACCOUNT'S, AND EACH DEVICE KEEPS ITS OWN COPY: signed in once on any device, it is used on every device. The
 * login row holds the account's newest copy (the cookies and storage a site view last sent, sites/session.ts), which a device with
 * no copy of its own starts from; from then on that device's copy is its own (site_sessions, 0139), so one device renewing its
 * session never overwrites another's. They go back only to that person's own signed-in app, one site at a time, and never into a
 * list, a log or a card.
 *
 * ONE PROFILE PER SITE, not one per person. A person signed in to four shops has four rows and four separate cookie
 * jars, so one shop's session being read tells you nothing about the other three, and no site can see its neighbour.
 *
 * Supabase with the service key when the server has one, else memory (a restart forgets it, as the other stores here).
 */
import { placesFrom, type Place } from "./map.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { supabase } from "../auth/supabase.js";
import { decrypt, encrypt } from "../connectors/crypto.js";
import type { SiteCard } from "../../../shared/types/api.js";

/** The cookies and storage of ONE site, as the browser handed them over. Never anything else. */
export interface SiteProfile {
  /**
   * THE APP READS THIS SITE. The person signed in inside the app's own site view, and the app reads the site from its own
   * address: the server's own browser never does (the big shops block a data-centre address), so it never opens a site
   * for a login like this — the app does, and sends the words (service.ts phoneRead). Such a row MAY also carry the
   * account's cookies and storage (service.ts keepSession), handed back to the person's own app; it may carry none yet.
   */
  onPhone?: true;
  cookies: unknown[];
  /** localStorage and sessionStorage per origin, as [origin, key, value] rows. Half a session lives here. */
  storage?: Array<[string, string, string]>;
}

export interface SiteLogin {
  site: string;
  profile: SiteProfile;
  who?: string;
  usedAt?: number;
  fails: number;
  /**
   * THEIR ORDERS PAGE ON THIS SITE, found on the site itself (sites/ordersPage.ts) for a site the catalog has no orders page
   * for (0126). An address on the site's own host, never a secret: kept beside the slip, not inside it.
   */
  ordersUrl?: string;
  /**
   * WHERE THINGS ARE ON THIS SITE (sites/map.ts): their cart, their addresses, returns, help… as the site's own links said
   * while they were signed in (0128). Addresses on the site's own host, never a secret: kept beside the slip.
   */
  places?: Place[];
}

export interface SiteWatch {
  id: string;
  ownerId: string;
  site: string;
  url: string;
  label: string;
  state: "open" | "done" | "stopped" | "lost";
  card?: SiteCard;
  readAt?: number;
  nextAt?: number;
}

/** Three refusals in a row and the site has stopped believing the slip: the person is asked to sign in again. */
export const FAILS_BEFORE_SIGN_IN = 3;

/** One device's own copy of a site's session (0139), and when that device last sent it. */
export interface DeviceSession { profile: SiteProfile; at: number }
/** The most devices a person keeps a copy of one site on; past it the copy unused longest goes. */
export const DEVICES_MAX = 8;
/** A device that has not opened the site in this long has its copy dropped (it starts again from the account's newest). */
export const DEVICE_IDLE_MS = 120 * 24 * 3600 * 1000;

const ms = (s: string | null | undefined): number | undefined => (s ? new Date(s).getTime() : undefined);

export class SiteStore {
  private readonly logins = new Map<string, SiteLogin>();
  private readonly watches = new Map<string, SiteWatch>();
  private readonly devices = new Map<string, { blob: string; at: number }>();
  private readonly countries = new Map<string, string>();

  constructor(private readonly db: SupabaseClient | null = supabase()) {}

  private key = (ownerId: string, site: string) => `${ownerId}\u0000${site}`;

  // ------------------------------------------------------------------ the slip

  /**
   * The columns a login is read with. `orders_url` came with 0126: until a database has it, the read is asked again without
   * it, so a server that ran ahead of its migration still knows who is signed in (and only forgets their orders page).
   */
  private async profileRows<T>(q: (cols: string) => PromiseLike<{ data: T | null; error: unknown }>): Promise<T | null> {
    const all = await q("site, blob, who, used_at, fails, orders_url, places");
    if (!all.error) return all.data;
    const r = await q("site, blob, who, used_at, fails, orders_url");
    if (!r.error) return r.data;
    return (await q("site, blob, who, used_at, fails")).data;
  }

  async login(ownerId: string, site: string): Promise<SiteLogin | null> {
    if (!this.db) return this.logins.get(this.key(ownerId, site)) ?? null;
    const db = this.db;
    const data = await this.profileRows<Record<string, unknown>>((cols) => db.from("site_profiles")
      .select(cols).eq("owner_id", ownerId).eq("site", site).maybeSingle() as unknown as PromiseLike<{ data: Record<string, unknown> | null; error: unknown }>);
    if (!data?.blob) return null;
    let profile: SiteProfile;
    // A slip we cannot read is a slip we do not have: a changed key must not look like a signed-in person.
    try { profile = JSON.parse(decrypt(String(data.blob))) as SiteProfile; } catch { return null; }
    return {
      site: String(data.site), profile, fails: Number(data.fails ?? 0),
      ...(data.who ? { who: String(data.who) } : {}), ...(ms(data.used_at as string) ? { usedAt: ms(data.used_at as string) } : {}),
      ...(data.orders_url ? { ordersUrl: String(data.orders_url) } : {}),
      ...(placesFrom(data.places, String(data.site)).length ? { places: placesFrom(data.places, String(data.site)) } : {}),
    };
  }

  /** Every site this person is signed in to, newest use first. */
  async loginsOf(ownerId: string): Promise<SiteLogin[]> {
    if (!this.db) {
      // The list never carries cookies, whichever store holds the row: only whether the app reads the site is kept.
      return [...this.logins.entries()].filter(([k]) => k.startsWith(`${ownerId}\u0000`))
        .map(([, v]) => ({ ...v, profile: { cookies: [], ...(v.profile.onPhone ? { onPhone: true as const } : {}) } }))
        .sort((a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0));
    }
    const db = this.db;
    const data = await this.profileRows<Array<Record<string, unknown>>>((cols) => db.from("site_profiles")
      .select(cols).eq("owner_id", ownerId).order("used_at", { ascending: false }) as unknown as PromiseLike<{ data: Array<Record<string, unknown>> | null; error: unknown }>);
    // Only whether it is held on the phone is kept from the slip: the list never carries cookies anywhere.
    const onPhone = (blob: unknown): boolean => {
      try { return (JSON.parse(decrypt(String(blob))) as SiteProfile).onPhone === true; } catch { return false; }
    };
    return (data ?? []).map((r) => ({
      site: String(r.site), profile: { cookies: [], ...(onPhone(r.blob) ? { onPhone: true as const } : {}) }, fails: Number(r.fails ?? 0),
      ...(r.who ? { who: String(r.who) } : {}), ...(ms(r.used_at as string) ? { usedAt: ms(r.used_at as string) } : {}),
      ...(r.orders_url ? { ordersUrl: String(r.orders_url) } : {}),
      ...(placesFrom(r.places, String(r.site)).length ? { places: placesFrom(r.places, String(r.site)) } : {}),
    }));
  }

  /** Keep the slip. Encrypting is not optional: with no key `encrypt` throws and nothing is written. */
  async saveLogin(ownerId: string, site: string, profile: SiteProfile, who?: string): Promise<void> {
    const blob = encrypt(JSON.stringify(profile));
    const now = Date.now();
    if (!this.db) {
      // The orders page found for this login stays with it: a fresh slip is the same person on the same site.
      const was = this.logins.get(this.key(ownerId, site));
      const had = was?.ordersUrl;
      this.logins.set(this.key(ownerId, site), { site, profile, fails: 0, usedAt: now, ...(who ? { who } : {}), ...(had ? { ordersUrl: had } : {}), ...(was?.places ? { places: was.places } : {}) });
      return;
    }
    await this.db.from("site_profiles").upsert({
      owner_id: ownerId, site, blob, used_at: new Date(now).toISOString(), fails: 0, failed_at: null,
      ...(who ? { who } : {}),
    }, { onConflict: "owner_id,site" });
  }

  /**
   * Keep the account's session on a login, and nothing else about it: who, the orders page, the map and the refusal count stay as
   * they are (saveLogin would clear the count and, in memory, forget who). Creates the login when there is none, which is what a
   * sign-in whose session arrives before "connected" needs.
   */
  async saveSession(ownerId: string, site: string, profile: SiteProfile, now = Date.now()): Promise<void> {
    const blob = encrypt(JSON.stringify(profile));
    if (!this.db) {
      const was = this.logins.get(this.key(ownerId, site));
      if (was) { was.profile = profile; was.usedAt = now; return; }
      this.logins.set(this.key(ownerId, site), { site, profile, fails: 0, usedAt: now });
      return;
    }
    // Only these columns are written: on a row that is there, the others are left as they are.
    await this.db.from("site_profiles").upsert({ owner_id: ownerId, site, blob, used_at: new Date(now).toISOString() }, { onConflict: "owner_id,site" });
  }

  /** The site turned us away. Returns how many times in a row now. */
  async noteRefusal(ownerId: string, site: string): Promise<number> {
    if (!this.db) {
      const got = this.logins.get(this.key(ownerId, site));
      if (!got) return 0;
      got.fails += 1;
      return got.fails;
    }
    const { data } = await this.db.from("site_profiles").select("fails").eq("owner_id", ownerId).eq("site", site).maybeSingle();
    const fails = Number(data?.fails ?? 0) + 1;
    await this.db.from("site_profiles").update({ fails, failed_at: new Date().toISOString() })
      .eq("owner_id", ownerId).eq("site", site);
    return fails;
  }

  /** Where their orders are on this site (sites/ordersPage.ts), once found. Only on a login that is there. */
  async setOrdersUrl(ownerId: string, site: string, url: string): Promise<void> {
    if (!this.db) {
      const got = this.logins.get(this.key(ownerId, site));
      if (got) got.ordersUrl = url;
      return;
    }
    // An empty address forgets it (sites/changes.ts: a site that moved its orders page).
    await this.db.from("site_profiles").update({ orders_url: url || null }).eq("owner_id", ownerId).eq("site", site);
  }

  /** The map of this site (sites/map.ts), as it now stands. Only on a login that is there. */
  async setPlaces(ownerId: string, site: string, places: Place[]): Promise<void> {
    if (!this.db) {
      const got = this.logins.get(this.key(ownerId, site));
      if (got) got.places = places;
      return;
    }
    await this.db.from("site_profiles").update({ places }).eq("owner_id", ownerId).eq("site", site);
  }

  /** Signed out: the login and every device's copy of it (the table cascades too; this says so where the table cannot). */
  async forgetLogin(ownerId: string, site: string): Promise<void> {
    if (!this.db) {
      this.logins.delete(this.key(ownerId, site));
      for (const k of [...this.devices.keys()]) if (k.startsWith(`${this.key(ownerId, site)}\u0000`)) this.devices.delete(k);
      return;
    }
    await this.db.from("site_sessions").delete().eq("owner_id", ownerId).eq("site", site);
    await this.db.from("site_profiles").delete().eq("owner_id", ownerId).eq("site", site);
  }

  // ------------------------------------------------------------------ each device's own copy (0139)

  /**
   * THIS DEVICE'S OWN COPY of the session, or null when it has none. `device` is the hash of the sign-in its requests carry
   * (auth/supabase.ts signInOf). A copy that cannot be read is no copy: the device starts again from the account's newest.
   */
  async deviceSession(ownerId: string, site: string, device: string): Promise<DeviceSession | null> {
    let row: { blob: string; at: number } | null = null;
    if (!this.db) row = this.devices.get(`${this.key(ownerId, site)}\u0000${device}`) ?? null;
    else {
      const { data } = await this.db.from("site_sessions").select("blob, updated_at")
        .eq("owner_id", ownerId).eq("site", site).eq("device", device).maybeSingle();
      if (data?.blob) row = { blob: String(data.blob), at: ms(data.updated_at as string) ?? 0 };
    }
    if (!row) return null;
    try { return { profile: JSON.parse(decrypt(row.blob)) as SiteProfile, at: row.at }; } catch { return null; }
  }

  /**
   * Keep this device's own copy, then tidy: a copy unused for DEVICE_IDLE_MS goes, and past DEVICES_MAX the one unused longest
   * goes. Only on a login that is there (the account's copy is written first, by saveSession).
   */
  async saveDeviceSession(ownerId: string, site: string, device: string, profile: SiteProfile, now = Date.now()): Promise<void> {
    const blob = encrypt(JSON.stringify(profile));
    const stale = now - DEVICE_IDLE_MS;
    if (!this.db) {
      if (!this.logins.has(this.key(ownerId, site))) return;
      const pre = `${this.key(ownerId, site)}\u0000`;
      this.devices.set(`${pre}${device}`, { blob, at: now });
      const mine = [...this.devices.entries()].filter(([k]) => k.startsWith(pre));
      for (const [k, v] of mine) if (v.at < stale) this.devices.delete(k);
      const kept = mine.filter(([k]) => this.devices.has(k)).sort((a, b) => b[1].at - a[1].at);
      for (const [k] of kept.slice(DEVICES_MAX)) this.devices.delete(k);
      return;
    }
    const iso = new Date(now).toISOString();
    await this.db.from("site_sessions").upsert({ owner_id: ownerId, site, device, blob, updated_at: iso }, { onConflict: "owner_id,site,device" });
    await this.db.from("site_sessions").delete().eq("owner_id", ownerId).eq("site", site).lt("updated_at", new Date(stale).toISOString());
    const { data } = await this.db.from("site_sessions").select("device").eq("owner_id", ownerId).eq("site", site)
      .order("updated_at", { ascending: false });
    const extra = (data ?? []).slice(DEVICES_MAX).map((r) => String(r.device));
    if (extra.length) await this.db.from("site_sessions").delete().eq("owner_id", ownerId).eq("site", site).in("device", extra);
  }

  /** This device's copy stopped working (the site signed it out): it goes, and the device starts again from the account's newest. */
  async forgetDeviceSession(ownerId: string, site: string, device: string): Promise<void> {
    if (!this.db) { this.devices.delete(`${this.key(ownerId, site)}\u0000${device}`); return; }
    await this.db.from("site_sessions").delete().eq("owner_id", ownerId).eq("site", site).eq("device", device);
  }

  /** How many devices hold a copy of their own: for the tests and the docs' promise, never shown with anything in it. */
  async deviceCount(ownerId: string, site: string): Promise<number> {
    if (!this.db) return [...this.devices.keys()].filter((k) => k.startsWith(`${this.key(ownerId, site)}\u0000`)).length;
    const { count } = await this.db.from("site_sessions").select("device", { count: "exact", head: true }).eq("owner_id", ownerId).eq("site", site);
    return count ?? 0;
  }

  // ------------------------------------------------------------------ the country they chose (0140)

  /**
   * The country this person chose for their sites ("IN"), or null when they have not. Kept in memory too, so a choice made before
   * migration 0140 is run still holds until the server restarts.
   */
  async country(ownerId: string): Promise<string | null> {
    const held = this.countries.get(ownerId) ?? null;
    if (!this.db) return held;
    const { data, error } = await this.db.from("site_prefs").select("country").eq("owner_id", ownerId).maybeSingle();
    if (error) return held;
    return data?.country && /^[A-Z]{2}$/.test(String(data.country)) ? String(data.country) : null;
  }

  /** Keep the country they chose; null forgets it (back to working it out). */
  async setCountry(ownerId: string, country: string | null): Promise<void> {
    if (country) this.countries.set(ownerId, country); else this.countries.delete(ownerId);
    if (!this.db) return;
    await this.db.from("site_prefs").upsert({ owner_id: ownerId, country, updated_at: new Date().toISOString() }, { onConflict: "owner_id" });
  }

  // ------------------------------------------------------------------ the things watched

  async watch(id: string): Promise<SiteWatch | null> {
    if (!this.db) return this.watches.get(id) ?? null;
    const { data } = await this.db.from("site_watches").select("*").eq("id", id).maybeSingle();
    return data ? this.rowToWatch(data) : null;
  }

  async watchesOf(ownerId: string, states: SiteWatch["state"][] = ["open", "done"]): Promise<SiteWatch[]> {
    if (!this.db) {
      return [...this.watches.values()].filter((w) => w.ownerId === ownerId && states.includes(w.state))
        .sort((a, b) => (b.readAt ?? 0) - (a.readAt ?? 0));
    }
    const { data } = await this.db.from("site_watches").select("*").eq("owner_id", ownerId)
      .in("state", states).order("read_at", { ascending: false, nullsFirst: false }).limit(50);
    return (data ?? []).map((r) => this.rowToWatch(r));
  }

  async openCount(ownerId: string): Promise<number> {
    if (!this.db) return [...this.watches.values()].filter((w) => w.ownerId === ownerId && w.state === "open").length;
    const { count } = await this.db.from("site_watches").select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId).eq("state", "open");
    return count ?? 0;
  }

  async addWatch(w: Omit<SiteWatch, "id">): Promise<SiteWatch> {
    const id = randomUUID();
    const made: SiteWatch = { ...w, id };
    if (!this.db) { this.watches.set(id, made); return made; }
    await this.db.from("site_watches").insert({
      id, owner_id: w.ownerId, site: w.site, url: w.url, label: w.label, state: w.state,
      ...(w.nextAt ? { next_at: new Date(w.nextAt).toISOString() } : {}),
    });
    return made;
  }

  async saveRead(id: string, card: SiteCard | undefined, state: SiteWatch["state"], nextAt?: number): Promise<void> {
    const now = Date.now();
    if (!this.db) {
      const got = this.watches.get(id);
      if (got) {
        // A failed read keeps the card it had: a blank card would read as "nothing is happening", which is a lie.
        if (card) got.card = card;
        got.state = state; got.readAt = now;
        if (nextAt) got.nextAt = nextAt; else delete got.nextAt;
      }
      return;
    }
    await this.db.from("site_watches").update({
      ...(card ? { card } : {}), state, read_at: new Date(now).toISOString(),
      next_at: nextAt ? new Date(nextAt).toISOString() : null,
      ...(state === "done" ? { done_at: new Date(now).toISOString() } : {}),
    }).eq("id", id);
  }

  async setWatchState(id: string, state: SiteWatch["state"]): Promise<void> {
    if (!this.db) { const got = this.watches.get(id); if (got) { got.state = state; delete got.nextAt; } return; }
    await this.db.from("site_watches").update({ state, next_at: null }).eq("id", id);
  }

  /** The open things whose turn it is, oldest first. */
  async due(now: number, limit = 20): Promise<SiteWatch[]> {
    if (!this.db) {
      return [...this.watches.values()].filter((w) => w.state === "open" && (w.nextAt ?? 0) <= now)
        .sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0)).slice(0, limit);
    }
    const { data } = await this.db.from("site_watches").select("*").eq("state", "open")
      .lte("next_at", new Date(now).toISOString()).order("next_at", { ascending: true }).limit(limit);
    return (data ?? []).map((r) => this.rowToWatch(r));
  }

  private rowToWatch(r: Record<string, unknown>): SiteWatch {
    return {
      id: String(r.id), ownerId: String(r.owner_id), site: String(r.site), url: String(r.url),
      label: String(r.label ?? ""), state: (r.state as SiteWatch["state"]) ?? "open",
      ...(r.card ? { card: r.card as SiteCard } : {}),
      ...(ms(r.read_at as string) ? { readAt: ms(r.read_at as string) } : {}),
      ...(ms(r.next_at as string) ? { nextAt: ms(r.next_at as string) } : {}),
    };
  }
}

let shared: SiteStore | null = null;
export const siteStore = (): SiteStore => (shared ??= new SiteStore());
