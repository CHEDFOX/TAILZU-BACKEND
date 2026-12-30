/**
 * MORE THAN ONE ACCOUNT ON A SITE (migration 0155, docs/sites.md "More than one account").
 *
 *   AccountStore   the ones put away: list, one of them, put one away, forget one
 *   Accounts       of a person on a site: all(…), use(…) one instead of the one in use, keepNew(…) one just signed in to, forget(…) one
 *
 * ONE IS IN USE AT A TIME, and it is the row it always was (store.ts site_profiles): every reader, every bot and every task goes on asking for "their
 * sign-in on this site" and is given that one. The others wait here, each with its own cookies, storage, orders page and map, and never mix: to use
 * another is for the two to change places. So a site's two sessions are never open at once, and none is ever lost by looking at the other.
 *
 * WHOSE IS WHOSE is what the site's own page greeted them by ("Hi, Rahul": phone.ts signInNote), else "Account 2". Nothing they typed is ever read for it.
 *
 * Supabase with the service key when the server has one, else memory, as the other stores here.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import { decrypt, encrypt } from "../connectors/crypto.js";
import { placesFrom } from "./map.js";
import { FAILS_BEFORE_SIGN_IN, type SiteLogin, type SiteStore } from "./store.js";

/** One put away. Its `profile` is empty in a list: cookies go nowhere they are not needed. */
export interface AwayAccount extends SiteLogin { id: string }

/** One of their accounts on a site, as the screens and the bots are told it. */
export interface SiteAccountView { id: string; who: string; using: boolean; needsSignIn?: true }

/** At most this many on one site: a person, not a farm. */
export const ACCOUNTS_MAX = 6;
/** The one in use, where it was never one of several: it has no id of its own. */
export const FIRST = "first";

export class AccountStore {
  private readonly rows = new Map<string, { owner: string; a: AwayAccount }>();

  constructor(private readonly db: SupabaseClient | null = supabase()) {}

  private from(r: Record<string, unknown>, whole: boolean): AwayAccount | null {
    let profile: SiteLogin["profile"] = { cookies: [] };
    if (whole) try { profile = JSON.parse(decrypt(String(r.blob))) as SiteLogin["profile"]; } catch { return null; }
    const site = String(r.site), places = placesFrom(r.places, site);
    return { id: String(r.id), site, profile, who: String(r.who ?? ""), fails: Number(r.fails ?? 0), ...(r.orders_url ? { ordersUrl: String(r.orders_url) } : {}), ...(places.length ? { places } : {}) };
  }

  /** The ones put away, oldest first. None on a database that has no such table yet. */
  async list(owner: string, site?: string): Promise<AwayAccount[]> {
    if (!this.db) return [...this.rows.values()].filter((x) => x.owner === owner && (!site || x.a.site === site)).map((x) => ({ ...x.a, profile: { cookies: [] } }));
    let q = this.db.from("site_accounts").select("id, site, who, fails, orders_url, places").eq("owner_id", owner);
    if (site) q = q.eq("site", site);
    const { data } = await q.order("created_at", { ascending: true }).limit(200);
    return (data ?? []).flatMap((r) => this.from(r as Record<string, unknown>, false) ?? []);
  }

  async get(owner: string, id: string): Promise<AwayAccount | null> {
    if (!this.db) { const x = this.rows.get(id); return x && x.owner === owner ? structuredClone(x.a) : null; }
    const { data } = await this.db.from("site_accounts").select("*").eq("owner_id", owner).eq("id", id).maybeSingle();
    return data ? this.from(data as Record<string, unknown>, true) : null;
  }

  /** Kept, or it throws: the one in use is only ever given up for another once it is safe here. */
  async put(owner: string, a: AwayAccount): Promise<void> {
    const blob = encrypt(JSON.stringify(a.profile));
    if (!this.db) { this.rows.set(a.id, { owner, a: structuredClone(a) }); return; }
    const { error } = await this.db.from("site_accounts").upsert({
      id: a.id, owner_id: owner, site: a.site, blob, who: (a.who ?? "").slice(0, 80), fails: a.fails, orders_url: a.ordersUrl ?? null, places: a.places ?? null, used_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (error) throw new Error(`site_accounts: ${error.message}`);
  }

  async drop(owner: string, id: string): Promise<void> {
    if (!this.db) { if (this.rows.get(id)?.owner === owner) this.rows.delete(id); return; }
    await this.db.from("site_accounts").delete().eq("owner_id", owner).eq("id", id);
  }

  async dropSite(owner: string, site: string): Promise<void> {
    if (!this.db) { for (const [id, x] of this.rows) if (x.owner === owner && x.a.site === site) this.rows.delete(id); return; }
    await this.db.from("site_accounts").delete().eq("owner_id", owner).eq("site", site);
  }
}

const same = (a?: string, b?: string): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export class Accounts {
  /** One change of places at a time, by person and site. */
  private readonly line = new Map<string, Promise<unknown>>();

  constructor(private readonly store: SiteStore, private readonly away: AccountStore = new AccountStore()) {}

  private inTurn<T>(owner: string, site: string, fn: () => Promise<T>): Promise<T> {
    const k = `${owner}\u0000${site}`, run = (this.line.get(k) ?? Promise.resolve()).then(fn, fn), end = run.catch(() => undefined);
    this.line.set(k, end);
    void end.then(() => { if (this.line.get(k) === end) this.line.delete(k); });
    return run;
  }

  /** Every account they have on their sites, by site: only a site with more than one is here. */
  async bySite(owner: string, using: ReadonlyArray<Pick<SiteLogin, "site" | "who" | "fails">>): Promise<Map<string, SiteAccountView[]>> {
    const out = new Map<string, SiteAccountView[]>();
    for (const a of await this.away.list(owner).catch(() => [] as AwayAccount[])) {
      const now = using.find((l) => l.site === a.site);
      if (!now) continue;
      const list = out.get(a.site) ?? [{ id: FIRST, who: now.who ?? "In use", using: true, ...(now.fails >= FAILS_BEFORE_SIGN_IN ? { needsSignIn: true as const } : {}) }];
      out.set(a.site, [...list, { id: a.id, who: a.who || "Another account", using: false, ...(a.fails >= FAILS_BEFORE_SIGN_IN ? { needsSignIn: true as const } : {}) }]);
    }
    return out;
  }

  /** The one in use goes here, under a name to know it by. False when there is none to put. */
  private async putAway(owner: string, site: string, name: string): Promise<boolean> {
    const now = await this.store.login(owner, site);
    if (!now) return false;
    await this.away.put(owner, { ...now, id: now.profile.account ?? randomUUID(), who: now.who || name });
    return true;
  }

  /**
   * USE THIS ONE. The one in use is put away first, then this one takes its place, and only then does it leave here: whatever goes wrong half way, both
   * are still kept. "none": they have no such account.
   */
  use(owner: string, site: string, id: string): Promise<"changed" | "already" | "none"> {
    return this.inTurn(owner, site, async () => {
      if ((await this.store.login(owner, site))?.profile.account === id) return "already";
      const a = await this.away.get(owner, id);
      if (!a || a.site !== site) return "none";
      await this.putAway(owner, site, "Account 1");
      await this.store.replaceLogin(owner, { ...a, profile: { ...a.profile, account: id } });
      await this.away.drop(owner, id);
      return "changed";
    });
  }

  /** ONE JUST SIGNED IN TO, beside the ones they have: the one in use is put away, and this takes its place. */
  keepNew(owner: string, site: string, session: Pick<SiteLogin["profile"], "cookies" | "storage">): Promise<"kept" | "full"> {
    return this.inTurn(owner, site, async () => {
      const n = (await this.away.list(owner, site)).length;
      if (n + 1 >= ACCOUNTS_MAX) return "full";
      const had = await this.putAway(owner, site, "Account 1");
      await this.store.replaceLogin(owner, { site, who: had ? `Account ${n + 2}` : "", fails: 0, profile: { ...session, onPhone: true, account: randomUUID() } });
      return "kept";
    });
  }

  /** What the page called the one in use. The same account signed in to twice is one account: the older of the two goes. */
  async named(owner: string, site: string, who: string): Promise<void> {
    for (const a of await this.away.list(owner, site)) if (same(a.who, who)) await this.away.drop(owner, a.id);
  }

  /** Forget one put away. */
  forget(owner: string, id: string): Promise<void> { return this.away.drop(owner, id); }
  forgetSite(owner: string, site: string): Promise<void> { return this.away.dropSite(owner, site); }
}
