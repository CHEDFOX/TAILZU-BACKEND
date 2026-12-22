/**
 * Who is paying — the server's own answer, not the app's.
 *
 * The client already asks RevenueCat directly and hides the paywall when it
 * finds an entitlement. That is fine for what the user SEES, and useless for
 * what the server ALLOWS: a client is not evidence. Until now the server had
 * no idea who had paid, which had two consequences, one of them expensive:
 *
 *   - A paying user was still metered against the free monthly cap and was
 *     cut off at 2,500 words. They had paid for unlimited and got the free
 *     tier, which is the worst failure this product can have.
 *   - Nothing stopped a modified client from claiming an entitlement it did
 *     not have.
 *
 * RevenueCat's webhook is the source of truth here. It posts every purchase,
 * renewal, cancellation, expiry, refund and billing issue; we keep the current
 * state per user and everything else reads it.
 */
import type { AuthedUser } from "../auth/supabase.js";
import { getConfig } from "../config.js";
import { supabase } from "../auth/supabase.js";
import { razorpayEntitlement } from "./razorpay.js";

export type Entitlement = {
  entitlement: string;
  /** The store product that granted it ("x0_elite_monthly", "TAILZU_MONT"; "elite" or "lite" for Razorpay). Elite's
   *  allowance follows it (you/usage.ts planOf). Absent where it was never recorded. */
  product?: string;
  active: boolean;
  expiresAt?: string;
  store?: string;
  /** False once a subscription has been cancelled and runs only to its end.
   *  Known for Razorpay subscriptions; absent for the stores'. */
  renews?: boolean;
  /**
   * LIVE, BUT NOT PAID FOR: a free trial, or a plan that was given (a promotional grant). It is a plan in every way but one:
   * it cannot be shared (billing/planShare.ts, docs/plan-share.md section 2a). Absent on a plan that was paid for, which is
   * also what a row from before this was recorded reads as.
   */
  free?: FreePlan;
};

/** Why a live plan cost its holder nothing: the store's free trial, or access that was given rather than bought. */
export type FreePlan = "trial" | "gift";

/**
 * Whether a live plan is one nobody paid for, from what the store says of it.
 *
 *   trial   the period is the store's free trial (RevenueCat `period_type` TRIAL, or an introductory period priced at nothing)
 *   gift    it was granted, not bought: a promotional period or the promotional store, or RevenueCat's temporary grant while
 *           a purchase could not yet be checked with the store
 *
 * Anything else is paid, including a paid introductory price, a prepaid period and a sandbox purchase where those are let in
 * (REVENUECAT_ALLOW_SANDBOX is the owner saying test purchases count for now). Pure.
 */
export function freePlanOf(o: { period?: unknown; store?: unknown; lastEvent?: unknown; price?: unknown }): FreePlan | undefined {
  const period = String(o.period ?? "").trim().toUpperCase();
  const store = String(o.store ?? "").trim().toUpperCase();
  if (period === "TRIAL") return "trial";
  if (period === "INTRO" && typeof o.price === "number" && o.price === 0) return "trial";
  if (period === "PROMOTIONAL" || store === "PROMOTIONAL" || String(o.lastEvent ?? "").trim().toUpperCase() === "TEMPORARY_ENTITLEMENT_GRANT") return "gift";
  return undefined;
}

/** Cache, so quota checks on the hot path do not each cost a round trip. */
const cache = new Map<string, { at: number; value: Entitlement | null }>();
const CACHE_MS = 60_000;

/**
 * The user's live entitlement, or null.
 *
 * TWO SOURCES, NEITHER ABLE TO OVERWRITE THE OTHER. RevenueCat's webhook
 * writes public.entitlements (the phones); Razorpay's subscriptions live in
 * their own table (billing/razorpay.ts). Either one live is enough. Razorpay
 * is asked first, because it is the one a subscriber can cancel from inside
 * the app, and the app should be pointing there when both are live.
 *
 * Read through a short cache because this is consulted on every dictation and
 * every refine. Sixty seconds is the most a just-subscribed user waits for
 * their cap to lift, and the purchase path clears the entry anyway.
 */
export async function getEntitlement(user: AuthedUser): Promise<Entitlement | null> {
  const hit = cache.get(user.id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  // Only a Supabase account can hold a row (user_id is a uuid referencing
  // auth.users). A static-token or dev user's id is not one, and asking made
  // the database refuse the query and log an error on every quota check.
  const sb = supabase();
  if (!sb || !UUID.test(user.id)) return null;

  const rz = await razorpayEntitlement(user.id).catch((err) => {
    console.error(`[entitlements] razorpay read failed for ${user.id}:`, (err as Error).message);
    return null;
  });
  if (rz) {
    cache.set(user.id, { at: Date.now(), value: rz });
    return rz;
  }

  // Every column, so a database without `product` yet (migration 0056) still answers.
  const { data, error } = await sb
    .from("entitlements")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    // Do NOT cache a failure. A read error must not lock someone out of what
    // they paid for for a minute at a time; the caller decides what an unknown
    // entitlement means, and it retries immediately.
    console.error(`[entitlements] read failed for ${user.id}:`, error.message);
    return null;
  }
  if (!data || !data.active) {
    // No row, or an inactive one. Before believing that, ASK RevenueCat.
    //
    // A webhook can be missed — a delivery fails, the server is mid-restart,
    // an event is dropped — and the cost of believing a missing row is that a
    // paying customer is metered as free with nothing anywhere to notice it.
    // The webhook stays the fast path; this is the one that heals.
    const live = await askRevenueCat(user.id);
    cache.set(user.id, { at: Date.now(), value: live });
    return live;
  }
  // Expiry is belt and braces. `active` should already be false by the time a
  // subscription lapses, but a missed webhook must not grant free months.
  // A missed RENEWAL looks exactly like this too, though: the row still carries
  // last period's date. So RevenueCat is asked before a payer is capped, as for
  // a missing row; without a key that answer is null, which is what it was.
  if (data.expires_at && Date.parse(String(data.expires_at)) < Date.now()) {
    const live = await askRevenueCat(user.id);
    cache.set(user.id, { at: Date.now(), value: live });
    return live;
  }
  // A trial or a given plan (the `period` column, migration 0144; the store and the last event say a gift without it).
  const free = freePlanOf({ period: data.period, store: data.store, lastEvent: data.last_event });
  const value: Entitlement = {
    entitlement: String(data.entitlement),
    ...(data.product ? { product: String(data.product) } : {}),
    active: true,
    expiresAt: data.expires_at ? String(data.expires_at) : undefined,
    store: data.store ? String(data.store) : undefined,
    ...(free ? { free } : {}),
  };
  cache.set(user.id, { at: Date.now(), value });
  return value;
}

/** True when this user should not be metered or shown a paywall. */
export async function isEntitled(user: AuthedUser): Promise<boolean> {
  return (await getEntitlement(user)) !== null;
}

/**
 * Ask RevenueCat about a user, when a REST key is configured.
 *
 * Returns null for "not entitled" AND for "could not tell" — the caller treats
 * both as unentitled, which is the safe direction for a check that gates
 * spending. A thrown request must never grant access, and it must never cost
 * the user their dictation either, so it is bounded by a short timeout.
 */
async function askRevenueCat(userId: string): Promise<Entitlement | null> {
  const key = getConfig().REVENUECAT_API_KEY;
  if (!key) return null;
  const want = idSet(getConfig().REVENUECAT_ENTITLEMENT);
  try {
    const res = await fetch(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
      { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(4000) },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as {
      subscriber?: {
        entitlements?: Record<
          string,
          { expires_date?: string | null; store?: string; product_identifier?: string }
        >;
        subscriptions?: Record<string, { is_sandbox?: boolean; store?: string; period_type?: string }>;
      };
    };
    const ents = body.subscriber?.entitlements ?? {};
    const subs = body.subscriber?.subscriptions ?? {};
    const allowSandbox = getConfig().REVENUECAT_ALLOW_SANDBOX;
    // Only OUR entitlement counts. A RevenueCat project can carry several
    // products and several entitlements — a second app, a credit pack, a tier
    // that is not this one — and every one of them shows up on this subscriber.
    // Returning the first live entitlement found would hand Tailzu unlimited to
    // anyone who bought anything at all in the project.
    const live: string[] = [];
    for (const [id, e] of Object.entries(ents)) {
      // A null expiry is a lifetime grant, not an expired one.
      if (e.expires_date && Date.parse(e.expires_date) <= Date.now()) continue;
      live.push(id);
      if (!want.has(norm(id))) continue;
      // The webhook path refuses sandbox grants when the flag is off; this one
      // has to agree, or a purchase blocked at the door walks in through the
      // window on the next cache miss. Sandbox lives on the subscription, not
      // the entitlement, so it is looked up by the product that granted it.
      if (!allowSandbox && subs[String(e.product_identifier ?? "")]?.is_sandbox) continue;
      // Whether it was paid for: the subscription that granted it says its period (a trial, a promotional grant).
      const free = freePlanOf({ period: subs[String(e.product_identifier ?? "")]?.period_type, store: e.store });
      return { entitlement: id, ...(e.product_identifier ? { product: e.product_identifier } : {}), active: true, expiresAt: e.expires_date ?? undefined, store: e.store, ...(free ? { free } : {}) };
    }
    if (live.length) {
      // The likeliest cause is a misconfigured REVENUECAT_ENTITLEMENT, and it
      // is invisible from the app: the customer is paying and still capped.
      // Name both sides so the fix is a one-line env change.
      console.warn(
        `[entitlements] ${userId} is live on ${live.join(", ")} but none match ${idList(getConfig().REVENUECAT_ENTITLEMENT).join(", ")} — check REVENUECAT_ENTITLEMENT`,
      );
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * WHO ELSE CARES THAT THIS ACCOUNT'S ENTITLEMENT MOVED.
 *
 * Shared plans (billing/planShare.ts) key the usage meter on "whose plan is this person on", which is wrong the moment an
 * entitlement starts or ends — for the account itself, and for everyone on its plan — and a grant is also what turns a `promised`
 * ask into a real share. Watchers are registered rather than called by name so that nothing in this file has to know about them:
 * forgetEntitlement is already the one place every grant and every revoke, from both stores, passes through.
 *
 * A watcher never stops a purchase: one that throws is ignored.
 */
export type EntitlementChange = (userId: string, o: { granted: boolean }) => void;
const watchers: EntitlementChange[] = [];
export function onEntitlementChange(fn: EntitlementChange): void { watchers.push(fn); }

/**
 * The cache is what quota reads; this clears it. `granted` says which way it moved where the caller knows (a purchase or a
 * renewal: true; an expiry, a refund or a cancel: false); left out, nothing is treated as a grant.
 */
export function forgetEntitlement(userId: string, o: { granted?: boolean } = {}): void {
  cache.delete(userId);
  for (const w of watchers) { try { w(userId, { granted: o.granted === true }); } catch { /* a watcher never fails a purchase */ } }
}

/**
 * Event types that GRANT access, and those that end it.
 *
 * Listed explicitly rather than inferred: an unknown event type must not be
 * able to silently revoke a paying customer, and treating "anything not in the
 * grant list" as a revoke would do exactly that the first time RevenueCat adds
 * an event name.
 */
const GRANTS = new Set([
  "INITIAL_PURCHASE", "RENEWAL", "PRODUCT_CHANGE", "UNCANCELLATION",
  "NON_RENEWING_PURCHASE", "SUBSCRIPTION_EXTENDED", "TEMPORARY_ENTITLEMENT_GRANT",
]);
const REVOKES = new Set(["EXPIRATION", "REFUND", "SUBSCRIPTION_PAUSED"]);

/**
 * Which entitlement ids mean "Tailzu paid".
 *
 * Comma-separated, so a project with several paid tiers can name them all
 * ("pro,unlimited") without a code change. Several PRODUCTS mapped to one
 * entitlement — monthly, annual, lifetime — need nothing here; they arrive as
 * the same entitlement id and always did.
 */
function idSet(spec: string): Set<string> {
  return new Set(idList(spec).map(norm));
}

/** The entitlement id a grant is stored under: the first configured one. */
export function primaryEntitlement(): string {
  return idList(getConfig().REVENUECAT_ENTITLEMENT)[0] ?? "pro";
}

/** The configured ids as written, for display and for the stored row. */
function idList(spec: string): string[] {
  return String(spec ?? "")
    .split(",")
    .map((s) => s.trim().replace(/^["']|["']$/g, "").trim())
    .filter(Boolean);
}

/**
 * One shape for comparing two entitlement ids.
 *
 * Real ids are not always tidy tokens — "TAILZU AIR" is a live one — so this
 * has to survive a space, a case difference, and the quotes a .env or a
 * compose env_file can leave attached to a value with a space in it. Both
 * sides of every comparison go through here, so they can never disagree.
 */
function norm(s: string): string {
  return String(s ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** Every entitlement id an event names, in either of the two shapes RC uses. */
function eventEntitlements(ev: RcEvent): string[] {
  const many = Array.isArray(ev.entitlement_ids) ? ev.entitlement_ids : [];
  const one = ev.entitlement_id ? [ev.entitlement_id] : [];
  const seen = new Set<string>();
  for (const raw of [...many, ...one]) {
    const v = String(raw ?? "").trim();
    if (v) seen.add(v);
  }
  return [...seen];
}

/**
 * Which of the ids on an event is OUR user.
 *
 * RevenueCat identifies a device before it knows who is using it, so the same
 * person can carry an anonymous id ($RCAnonymousID:…) alongside the id the app
 * later logged them in with. An event can arrive naming either, and writing an
 * entitlement row keyed by an anonymous id stores a subscription for nobody —
 * silently, with a 200 and a cheerful log line.
 *
 * Our ids are Supabase UUIDs, so the right one is recognisable on sight.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pickUserId(ev: RcEvent): string | null {
  const candidates = [
    ev.app_user_id,
    ev.original_app_user_id,
    ...(Array.isArray(ev.aliases) ? ev.aliases : []),
  ];
  for (const c of candidates) {
    const v = String(c ?? "").trim();
    if (UUID.test(v)) return v;
  }
  return null;
}

export type RcEvent = {
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  entitlement_id?: string | null;
  entitlement_ids?: string[] | null;
  expiration_at_ms?: number | null;
  /** The store product bought ("x0_elite_monthly"; on Google "x0_elite_monthly:monthly"). */
  product_id?: string | null;
  /** On a PRODUCT_CHANGE, the product switched to. */
  new_product_id?: string | null;
  store?: string | null;
  /** "SANDBOX" | "PRODUCTION". A sandbox purchase cost nobody anything. */
  environment?: string | null;
  /** "TRIAL" | "INTRO" | "NORMAL" | "PROMOTIONAL" | "PREPAID": what kind of period this is. A trial was not paid for. */
  period_type?: string | null;
  /** What was charged, in USD; 0 for a free trial or a free introductory period. */
  price?: number | null;
  /** Which RevenueCat app the event came from. Recorded, never enforced. */
  app_id?: string | null;
  /** On a TRANSFER, the ids the purchases were taken from, and the ids they went to. A TRANSFER names no app_user_id. */
  transferred_from?: string[] | null;
  transferred_to?: string[] | null;
};

/**
 * A TRANSFER: RevenueCat moved a store account's purchases from one app user
 * to another (the same Apple ID signed in to a second account of ours). It
 * names no app_user_id and no entitlement, only `transferred_from` and
 * `transferred_to`, so it is handled here rather than as a revoke.
 *
 * Each account of ours it was taken from loses its row's access. Each one it
 * went to has its cache cleared: its next read finds no live row and asks
 * RevenueCat (askRevenueCat), which knows what it now holds. Nothing is
 * granted from the event itself, since it does not say what was moved.
 */
async function applyTransfer(ev: RcEvent): Promise<{ ok: boolean; reason: string; userId?: string }> {
  const uuids = (ids: unknown) => (Array.isArray(ids) ? ids : []).map((v) => String(v ?? "").trim()).filter((v) => UUID.test(v));
  const from = uuids(ev.transferred_from);
  const to = uuids(ev.transferred_to);
  if (!from.length && !to.length) {
    return { ok: false, reason: `no Supabase user id on the transfer (saw: ${[...(ev.transferred_from ?? []), ...(ev.transferred_to ?? [])].join(", ") || "nothing"})` };
  }
  const userId = to[0] ?? from[0];
  if (from.length) {
    const sb = supabase();
    if (!sb) return { ok: false, reason: "no service client", userId };
    for (const id of from) {
      const { error } = await sb.from("entitlements").update({ active: false, last_event: "TRANSFER", updated_at: new Date().toISOString() }).eq("user_id", id);
      if (error) return { ok: false, reason: error.message, userId };
    }
  }
  for (const id of from) forgetEntitlement(id, { granted: false });
  for (const id of to) forgetEntitlement(id);
  return { ok: true, reason: `transferred from ${from.join(", ") || "nobody of ours"} to ${to.join(", ") || "nobody of ours"}`, userId };
}

/**
 * Apply one RevenueCat event.
 *
 * Returns what happened so the route can log it — a webhook that silently does
 * nothing is indistinguishable from one that worked, and this is the path a
 * missing subscription gets debugged through.
 */
export async function applyRevenueCatEvent(
  ev: RcEvent,
  defaultEntitlement: string,
): Promise<{ ok: boolean; reason: string; userId?: string }> {
  const type = String(ev.type ?? "").toUpperCase();
  if (type === "TRANSFER") return applyTransfer(ev);
  const userId = pickUserId(ev);
  if (!userId) {
    // Named explicitly, because this is the failure that looks like success:
    // the webhook answers 200, the log says "granted", and the subscription
    // is attached to an id no account will ever match.
    return {
      ok: false,
      reason: `no Supabase user id on the event (saw: ${[ev.app_user_id, ev.original_app_user_id].filter(Boolean).join(", ") || "nothing"})`,
    };
  }

  // CANCELLATION is not a revoke: the user keeps what they paid for until the
  // period ends, and RevenueCat sends EXPIRATION when it actually lapses.
  // Treating it as a revoke takes access away from someone still paid up.
  if (type === "CANCELLATION") return { ok: true, reason: "cancellation noted, access runs to expiry", userId };

  const grants = GRANTS.has(type);
  const revokes = REVOKES.has(type);
  if (!grants && !revokes) return { ok: true, reason: `ignored event ${type}`, userId };

  // IS THIS EVENT EVEN ABOUT US?
  //
  // One RevenueCat project can hold several apps, several products and several
  // entitlements, and the webhook is configured per PROJECT — so every purchase
  // anywhere in it arrives at this URL. Taking any of them as proof of a Tailzu
  // subscription would give unlimited dictation to someone who bought something
  // else entirely.
  const want = idSet(defaultEntitlement);
  const named = eventEntitlements(ev);
  const ours = named.filter((n) => want.has(norm(n)));
  if (named.length > 0 && ours.length === 0) {
    return {
      ok: true,
      reason: `event is for ${named.join(", ")}, not ${idList(defaultEntitlement).join(", ")}`,
      userId,
    };
  }
  if (named.length === 0 && grants) {
    // A grant that names no entitlement cannot be shown to be ours, and the
    // asymmetry is deliberate: a wrong grant is trusted until it expires, while
    // a wrong revoke is repaired on the next read by askRevenueCat. Guess in
    // the direction that heals.
    return { ok: true, reason: `grant ${type} names no entitlement; ignored`, userId };
  }

  // SANDBOX PURCHASES ARE FREE PURCHASES.
  //
  // TestFlight, Xcode and Play's internal track all transact against the
  // stores' sandboxes, where nobody is charged. That is what makes the paid
  // path testable before launch, and what makes it a giveaway after: anyone
  // on a test build could subscribe for nothing. One flag, checked on grants
  // only — a sandbox flag must never be able to KEEP access alive, so revokes
  // are applied whatever the environment says.
  const sandbox = String(ev.environment ?? "").toUpperCase() === "SANDBOX";
  if (sandbox && grants && !getConfig().REVENUECAT_ALLOW_SANDBOX) {
    return { ok: true, reason: "sandbox purchase ignored (REVENUECAT_ALLOW_SANDBOX=false)", userId };
  }
  if (sandbox && grants) {
    // The reminder has to live where it will be seen. A flag that must be
    // remembered at launch is a flag nobody remembers at launch.
    console.warn(
      `[entitlements] SANDBOX grant for ${userId} — free access from a test build. Set REVENUECAT_ALLOW_SANDBOX=false once you are live.`,
    );
  }

  const sb = supabase();
  if (!sb) return { ok: false, reason: "no service client", userId };

  const entitlement = ours[0] ?? idList(defaultEntitlement)[0] ?? "pro";

  // TWO STORES BILLING ONE ACCOUNT, and the row can only name one of them.
  //
  // Nothing here can stop it happening. Apple, Google and Paddle each own
  // their own recurring billing, and no message from this server or from
  // RevenueCat can tell one of them to stop because another started — only
  // the person, at that store. So every other defence is prevention, and this
  // is what is left when prevention was not in the build the user is running.
  //
  // What must NOT happen is this row quietly forgetting the first store. It
  // upserts on user_id, so a purchase on a second store overwrites `store` —
  // and from that moment the app tells them to cancel at the newer one while
  // the older one goes on charging, unnamed and unmentioned anywhere. A silent
  // double charge is bad; one the product actively points away from is worse.
  //
  // It cannot be shown without somewhere to put it, so for now it is named in
  // the log, loudly, with both stores and the user: enough to answer "why am I
  // being charged twice" from the server rather than from two support queues.
  const { data: before } = await sb
    .from("entitlements")
    .select("store, active, expires_at")
    .eq("user_id", userId)
    .maybeSingle();
  const beforeExpiry = before?.expires_at ? Date.parse(String(before.expires_at)) : NaN;

  // AN EXPIRATION FOR A PERIOD THAT WAS ALREADY RENEWED IS NOT NEWS.
  //
  // RevenueCat does not promise order, and it retries. An EXPIRATION for last
  // month arriving after this month's RENEWAL would otherwise revoke someone
  // who has just paid — and with no REVENUECAT_API_KEY nothing heals it until
  // the next renewal. The row already runs past the expiry the event names, so
  // the event describes a period that is over and replaced. At worst this
  // keeps access to the end of a period the row says was paid for; the expiry
  // check in getEntitlement still ends it there.
  if (
    type === "EXPIRATION" && before?.active === true && ev.expiration_at_ms &&
    beforeExpiry > ev.expiration_at_ms
  ) {
    return { ok: true, reason: `stale EXPIRATION ignored: access already runs to ${new Date(beforeExpiry).toISOString()}`, userId };
  }

  if (grants) {
    const had = String(before?.store ?? "").trim().toLowerCase();
    const now = String(ev.store ?? "").trim().toLowerCase();
    const stillLive =
      before?.active === true &&
      (!before?.expires_at || beforeExpiry > Date.now());
    if (had && now && had !== now && stillLive) {
      console.error(
        `[entitlements] DOUBLE BILLING: ${userId} just bought on ${now} while ${had} is still live. ` +
        `Two stores are charging one account for one entitlement, and only the user can cancel ${had}.`,
      );
    }
  }

  const row: Record<string, unknown> = {
      user_id: userId,
      entitlement: String(entitlement),
      // The product, so Elite gets Elite's allowance (a change of plan names the new one).
      product: String(ev.new_product_id ?? ev.product_id ?? "") || null,
      active: grants,
      expires_at: ev.expiration_at_ms ? new Date(ev.expiration_at_ms).toISOString() : null,
      store: ev.store ? String(ev.store) : null,
      environment: ev.environment ? String(ev.environment).toUpperCase() : null,
      app_id: ev.app_id ? String(ev.app_id) : null,
      last_event: type,
      updated_at: new Date().toISOString(),
  };
  // WHAT KIND OF PERIOD IT IS, so a free trial is known for one (it cannot be shared: billing/planShare.ts). Written only when
  // the event says: an event that names no period leaves what the row already holds. An introductory period priced at nothing
  // is a trial by another name.
  const period = String(ev.period_type ?? "").trim().toUpperCase();
  if (period) row.period = freePlanOf({ period, price: ev.price }) === "trial" ? "TRIAL" : period;
  let { error } = await sb.from("entitlements").upsert(row, { onConflict: "user_id" });
  // A database without the `period` column yet (migration 0144), or without `product` (0056), still records the purchase.
  if (error && /\bperiod\b/i.test(error.message)) {
    delete row.period;
    ({ error } = await sb.from("entitlements").upsert(row, { onConflict: "user_id" }));
  }
  if (error && /product/i.test(error.message)) {
    delete row.product;
    ({ error } = await sb.from("entitlements").upsert(row, { onConflict: "user_id" }));
  }
  if (error) return { ok: false, reason: error.message, userId };

  // The cache is what quota reads. Leaving it would keep a new subscriber
  // capped, or an expired one unlimited, for up to a minute. A grant also
  // turns every `promised` ask by this account into a real share: that is the
  // whole of "they have to buy and then can share" (billing/planShare.ts).
  forgetEntitlement(userId, { granted: grants });
  return { ok: true, reason: grants ? "granted" : "revoked", userId };
}
