/**
 * THE SIGN-IN IS THE ACCOUNT'S (sites/session.ts, sites/service.ts keepSession/sessionOf, the routes in routes/bots/botsSites.ts;
 * docs/sites.md "The sign-in is the account's").
 *
 * What is worth holding: only cookies that belong to the site are kept; a session is held encrypted and comes back only to its own
 * person for that one site; "connected" and a phone read never wipe it; no list carries it; a client without the capability gets
 * the node it always got. The cookie values in here are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  // "Bearer <id>" is a person; "Bearer <id>@<device>" is that person on one device (the sign-in its requests carry).
  return { ...real, resolveUser: async (h: string | undefined) => {
    const t = h?.replace(/^Bearer\s+/i, "").trim();
    if (!t) return null;
    const [id, signIn] = t.split("@");
    return signIn ? { id, signIn } : { id };
  } };
});

const { cleanSession, domainBelongs } = await import("../src/sites/session.js");
const { signInOf } = await import("../src/auth/supabase.js");
const { Sites, SiteError } = await import("../src/sites/service.js");
const { SiteStore, DEVICES_MAX, DEVICE_IDLE_MS } = await import("../src/sites/store.js");
const { registerSitesRoutes } = await import("../src/routes/bots/botsSites.js");
const { siteView } = await import("../src/experience/bots/kit.js");
const { resetConfigForTests } = await import("../src/config.js");
const { SITE_VIEW_SESSION, SITE_VIEW_SESSION_2 } = await import("../../shared/types/sdui.js");

const U = "aaaaaaaa-0000-4000-8000-000000000001";
const V = "bbbbbbbb-0000-4000-8000-000000000002";
const KEY = Buffer.alloc(32, 9).toString("base64");
const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const as = (u: string) => ({ authorization: `Bearer ${u}` });
const AT = "/v1/botsapp/bots/sites/session";
const SECRET = "made-up-session-value-123";

const cookie = (domain: string, o: Record<string, unknown> = {}) => ({ name: "sid", value: SECRET, domain, path: "/", httpOnly: true, secure: true, ...o });

beforeEach(() => {
  vi.stubEnv("CLOUD_BROWSER", "true");
  vi.stubEnv("CONNECTOR_TOKEN_KEY", KEY);
  resetConfigForTests();
});
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });

/** A database that only remembers what it was given, so the stored blob can be looked at. */
function fakeDb() {
  const rows = new Map<string, Record<string, unknown>>();
  const k = (o: unknown, s: unknown) => `${o}\u0000${s}`;
  const filtered = (rest: Record<string, unknown>) => [...rows.values()].filter((r) => Object.entries(rest).every(([a, b]) => r[a] === b));
  const chain = (run: (f: Record<string, unknown>) => unknown) => {
    const f: Record<string, unknown> = {};
    const b: Record<string, unknown> = {
      eq: (a: string, v: unknown) => { f[a] = v; return b; },
      order: () => b,
      maybeSingle: async () => ({ data: (run(f) as unknown[])[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: run(f), error: null }).then(ok),
    };
    return b;
  };
  const db = {
    from: () => ({
      upsert: async (row: Record<string, unknown>) => {
        const key = k(row.owner_id, row.site);
        rows.set(key, { fails: 0, ...(rows.get(key) ?? {}), ...row });
        return { error: null };
      },
      select: () => chain((f) => filtered(f)),
      delete: () => chain((f) => { for (const [key, r] of rows) if (Object.entries(f).every(([a, b]) => r[a] === b)) rows.delete(key); return []; }),
      update: (patch: Record<string, unknown>) => chain((f) => { for (const r of filtered(f)) Object.assign(r, patch); return []; }),
    }),
  };
  return { db: db as never, rows };
}

describe("cleanSession: only what belongs to the site", () => {
  it("keeps the site, its subdomains and a real parent; drops a public suffix and other sites", () => {
    const got = cleanSession("www.amazon.in", {
      cookies: [cookie(".amazon.in"), cookie("www.amazon.in"), cookie("smile.amazon.in", { name: "b" }), cookie(".in", { name: "c" }), cookie("accounts.google.com", { name: "d" }), cookie("evilamazon.in", { name: "e" })],
    });
    // A sibling of the page's own host is not under it; the server keeps a session under the site's one name ("amazon.in"), where it is.
    expect(got.cookies.map((c) => c.name + "@" + c.domain)).toEqual(["sid@.amazon.in", "sid@www.amazon.in"]);
    expect(cleanSession("amazon.in", { cookies: [cookie("smile.amazon.in", { name: "b" })] }).cookies).toHaveLength(1);
    expect(domainBelongs("shop.example.co.in", ".co.in")).toBe(false);
    expect(domainBelongs("shop.example.co.in", ".example.co.in")).toBe(true);
    expect(domainBelongs("bbc.co.uk", ".co.uk")).toBe(false);
  });

  it("lowercases the domain, defaults the path, normalises sameSite and expires", () => {
    const [c, d, e] = cleanSession("swiggy.com", { cookies: [
      { name: "a", value: "1", domain: ".SWIGGY.com", path: "", sameSite: "None", expires: 1_900_000_000 },
      { name: "b", value: "2", domain: "swiggy.com", sameSite: "bogus", expires: Infinity },
      { name: "c", value: "3", domain: "swiggy.com", expires: -1 },
    ] }).cookies;
    expect(c).toMatchObject({ domain: ".swiggy.com", path: "/", sameSite: "none", expires: 1_900_000_000 });
    expect(d).toEqual({ name: "b", value: "2", domain: "swiggy.com", path: "/" });
    expect(e).not.toHaveProperty("expires");
  });

  it("drops cookies with bad names, long values or long paths, and things that are not cookies", () => {
    const got = cleanSession("swiggy.com", { cookies: [
      cookie("swiggy.com", { name: "" }), cookie("swiggy.com", { name: "n".repeat(257) }), cookie("swiggy.com", { value: "v".repeat(4097) }),
      cookie("swiggy.com", { path: "/".repeat(513) }), "x", null, 4, cookie("swiggy.com", { name: "ok", value: "v".repeat(4096) }),
    ] }).cookies;
    expect(got.map((c) => c.name)).toEqual(["ok"]);
  });

  it("keeps session cookies (no expiry) and at most 200 cookies and 200 storage rows", () => {
    const many = Array.from({ length: 260 }, (_, i) => ({ name: `c${i}`, value: "v", domain: "swiggy.com", path: "/" }));
    const rows = Array.from({ length: 260 }, (_, i) => ["https://swiggy.com", `k${i}`, "v"]);
    const got = cleanSession("swiggy.com", { cookies: many, storage: rows });
    expect(got.cookies).toHaveLength(200);
    expect(got.storage).toHaveLength(200);
    expect(got.cookies[0]).not.toHaveProperty("expires");
  });

  it("keeps storage only for an https origin on the site, with held sizes", () => {
    const got = cleanSession("www.swiggy.com", { storage: [
      ["https://www.swiggy.com", "token", "v"], ["https://swiggy.com", "k", "v"], ["http://swiggy.com", "k", "v"], ["https://evil.com", "k", "v"],
      ["https://swiggy.com", "k".repeat(257), "v"], ["https://swiggy.com", "k", "v".repeat(8193)], ["https://swiggy.com", "big", "v".repeat(8192)], ["https://swiggy.com", "short"], "x",
    ] }).storage;
    expect(got.map((r) => r[1])).toEqual(["token", "k", "big"]);
  });

  it("refuses a session over 400 000 characters with a 413", () => {
    const big = Array.from({ length: 60 }, (_, i) => ["https://swiggy.com", `k${i}`, "v".repeat(8000)]);
    let err: unknown;
    try { cleanSession("swiggy.com", { storage: big }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(SiteError);
    expect(err).toMatchObject({ code: "too_large", status: 413 });
  });
});

describe("keepSession and sessionOf", () => {
  const S = { cookies: [cookie(".swiggy.com"), cookie("accounts.google.com", { name: "g" })], storage: [["https://www.swiggy.com", "k", "v"]] };

  it("round-trips through the memory store and drops what is not the site's", async () => {
    const sites = new Sites({ store: new SiteStore(null) });
    expect(await sites.sessionOf(U, "swiggy.com")).toBeNull();
    await sites.keepSession(U, "www.swiggy.com", S);
    const got = await sites.sessionOf(U, "swiggy.com");
    expect(got?.cookies).toHaveLength(1);
    expect(got?.cookies[0]).toMatchObject({ name: "sid", value: SECRET, domain: ".swiggy.com", httpOnly: true });
    expect(got?.storage).toEqual([["https://www.swiggy.com", "k", "v"]]);
    expect(await sites.sessionOf(V, "swiggy.com")).toBeNull();
  });

  it("is held encrypted, and keeps who, the orders page and the map on a row that is there", async () => {
    const { db, rows } = fakeDb();
    const store = new SiteStore(db);
    const sites = new Sites({ store });
    await sites.connectedOnPhone(U, "swiggy.com", "Rahul");
    await store.setOrdersUrl(U, "swiggy.com", "https://www.swiggy.com/orders");
    await sites.keepSession(U, "swiggy.com", S);
    const row = [...rows.values()][0]!;
    expect(String(row.blob)).not.toContain(SECRET);
    expect(String(row.blob)).not.toContain("sid");
    expect(row.who).toBe("Rahul");
    expect(row.orders_url).toBe("https://www.swiggy.com/orders");
    expect((await sites.sessionOf(U, "swiggy.com"))?.cookies[0]?.value).toBe(SECRET);
    // The same, one more time: nothing but the session moved.
    await sites.keepSession(U, "swiggy.com", { cookies: [cookie(".swiggy.com", { value: "renewed" })] });
    expect([...rows.values()][0]!.who).toBe("Rahul");
    expect((await sites.sessionOf(U, "swiggy.com"))?.cookies[0]?.value).toBe("renewed");
  });

  it("creates the login when the session arrives before 'connected', and an empty row is an empty session", async () => {
    const sites = new Sites({ store: new SiteStore(null) });
    await sites.keepSession(U, "swiggy.com", S);
    expect((await sites.logins(U)).map((l) => l.site)).toEqual(["swiggy.com"]);
    await sites.connectedOnPhone(V, "swiggy.com");
    expect(await sites.sessionOf(V, "swiggy.com")).toEqual({ cookies: [], storage: [] });
  });

  it("is not handed out for a login the server's own browser holds", async () => {
    const store = new SiteStore(null);
    await store.saveLogin(U, "swiggy.com", { cookies: [cookie(".swiggy.com")] });
    expect(await new Sites({ store }).sessionOf(U, "swiggy.com")).toBeNull();
  });

  it("'connected' after a session does not wipe it, nor lose who", async () => {
    const store = new SiteStore(null);
    const sites = new Sites({ store });
    await sites.connectedOnPhone(U, "swiggy.com", "Rahul");
    await sites.keepSession(U, "swiggy.com", S);
    await sites.connectedOnPhone(U, "swiggy.com");
    expect((await sites.sessionOf(U, "swiggy.com"))?.cookies).toHaveLength(1);
    expect((await store.login(U, "swiggy.com"))?.who).toBe("Rahul");
  });

  it("a read on the phone does not wipe it either", async () => {
    const store = new SiteStore(null);
    const sites = new Sites({ store });
    await sites.connectedOnPhone(U, "swiggy.com", "Rahul");
    await sites.keepSession(U, "swiggy.com", S);
    const w = await sites.watch(U, "https://www.swiggy.com/orders/1", "Order");
    const r = await sites.phoneRead(U, w.id, { finalUrl: "https://www.swiggy.com/orders/1", title: "Your order", text: "Out for delivery", elements: [] });
    expect(r.outcome).not.toBe("signed_out");
    expect((await sites.sessionOf(U, "swiggy.com"))?.cookies[0]?.value).toBe(SECRET);
    expect((await store.login(U, "swiggy.com"))?.who).toBe("Rahul");
  });

  it("the list of logins never carries cookies", async () => {
    for (const store of [new SiteStore(null), new SiteStore(fakeDb().db)]) {
      const sites = new Sites({ store });
      await sites.keepSession(U, "swiggy.com", S);
      const list = await sites.logins(U);
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ site: "swiggy.com", onPhone: true });
      expect(JSON.stringify(list)).not.toContain(SECRET);
      expect(JSON.stringify(await store.loginsOf(U))).not.toContain(SECRET);
    }
  });

  it("sign out removes the session with the row", async () => {
    const sites = new Sites({ store: new SiteStore(null) });
    await sites.keepSession(U, "swiggy.com", S);
    await sites.signOut(U, "www.swiggy.com");
    expect(await sites.sessionOf(U, "swiggy.com")).toBeNull();
  });
});

describe("each device keeps its own copy, synced through the account", () => {
  const jar = (value: string) => ({ cookies: [cookie(".swiggy.com", { value })], storage: [] });
  const valueOf = (got: { cookies: Array<{ value: string }> } | null) => got?.cookies[0]?.value;
  /** A clock that moves only when told, so "newer" is never a tie the machine decided. */
  const clocked = () => { let t = 1_000_000; const store = new SiteStore(null); return { store, sites: new Sites({ store, now: () => t }), tick: (ms = 1000) => { t += ms; return t; } }; };

  it("a device with no copy starts from the account's newest, then keeps its own: one renewing never overwrites another", async () => {
    const { sites, tick } = clocked();
    await sites.keepSession(U, "swiggy.com", jar("phone-1"), "phone");
    // The laptop has none of its own: it opens with what the phone sent.
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "laptop" }))).toBe("phone-1");
    tick();
    await sites.keepSession(U, "swiggy.com", jar("laptop-1"), "laptop");
    // The site renewed the laptop's session; the phone still opens with its own.
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "phone" }))).toBe("phone-1");
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "laptop" }))).toBe("laptop-1");
    tick();
    await sites.keepSession(U, "swiggy.com", jar("phone-2"), "phone");
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "laptop" }))).toBe("laptop-1");
    // A third device, new to the site, starts from the newest anyone sent.
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "tablet" }))).toBe("phone-2");
  });

  it("a sign-in screen opens with the newer of its own copy and the account's, so signing in again first tries the other device's", async () => {
    const { sites, tick } = clocked();
    await sites.keepSession(U, "swiggy.com", jar("phone-1"), "phone");
    tick();
    await sites.keepSession(U, "swiggy.com", jar("laptop-1"), "laptop");
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "phone", signIn: true }))).toBe("laptop-1");
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "laptop", signIn: true }))).toBe("laptop-1");
    // A read on the phone is still its own.
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "phone" }))).toBe("phone-1");
  });

  it("a request that says no device gets and sets the account's newest, as before there were copies", async () => {
    const { sites, tick } = clocked();
    await sites.keepSession(U, "swiggy.com", jar("phone-1"), "phone");
    tick();
    await sites.keepSession(U, "swiggy.com", jar("plain-1"));
    expect(valueOf(await sites.sessionOf(U, "swiggy.com"))).toBe("plain-1");
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "phone" }))).toBe("phone-1");
  });

  it("a copy the site signed out goes, and that device opens with the account's newest again", async () => {
    const { store, sites, tick } = clocked();
    await sites.keepSession(U, "swiggy.com", jar("laptop-1"), "laptop");
    tick();
    await sites.keepSession(U, "swiggy.com", jar("phone-1"), "phone");
    await store.forgetDeviceSession(U, "swiggy.com", "laptop");
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "laptop" }))).toBe("phone-1");
    expect(valueOf(await sites.sessionOf(U, "swiggy.com", { device: "phone" }))).toBe("phone-1");
  });

  it("sign out removes every device's copy, and the next GET is 'signed out everywhere'", async () => {
    const { store, sites } = clocked();
    await sites.keepSession(U, "swiggy.com", jar("phone-1"), "phone");
    await sites.keepSession(U, "swiggy.com", jar("laptop-1"), "laptop");
    expect(await store.deviceCount(U, "swiggy.com")).toBe(2);
    await sites.signOut(U, "swiggy.com");
    expect(await store.deviceCount(U, "swiggy.com")).toBe(0);
    expect(await sites.sessionOf(U, "swiggy.com", { device: "phone" })).toBeNull();
  });

  it("holds a copy only on a login that is there, at most DEVICES_MAX of them, and drops one idle for DEVICE_IDLE_MS", async () => {
    const store = new SiteStore(null);
    await store.saveDeviceSession(U, "swiggy.com", "early", { cookies: [], onPhone: true });
    expect(await store.deviceCount(U, "swiggy.com")).toBe(0);
    const t0 = 5_000_000_000;
    await store.saveSession(U, "swiggy.com", { cookies: [], onPhone: true }, t0);
    await store.saveDeviceSession(U, "swiggy.com", "old", { cookies: [], onPhone: true }, t0);
    for (let i = 0; i < DEVICES_MAX + 2; i++) await store.saveDeviceSession(U, "swiggy.com", `d${i}`, { cookies: [], onPhone: true }, t0 + DEVICE_IDLE_MS + 1 + i);
    expect(await store.deviceCount(U, "swiggy.com")).toBe(DEVICES_MAX);
    expect(await store.deviceSession(U, "swiggy.com", "old")).toBeNull();
    expect(await store.deviceSession(U, "swiggy.com", "d0")).toBeNull();
    expect(await store.deviceSession(U, "swiggy.com", `d${DEVICES_MAX + 1}`)).not.toBeNull();
  });

  it("knows a device by a hash of its sign-in, never the sign-in itself", () => {
    const jwt = (claims: Record<string, unknown>) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
    const a = signInOf(jwt({ session_id: "11111111-aaaa-4bbb-8ccc-000000000001" }));
    expect(a).toMatch(/^s[0-9a-f]{24}$/);
    expect(a).toBe(signInOf(jwt({ session_id: "11111111-aaaa-4bbb-8ccc-000000000001", exp: 9 })));
    expect(a).not.toBe(signInOf(jwt({ session_id: "11111111-aaaa-4bbb-8ccc-000000000002" })));
    expect(a).not.toContain("11111111");
    expect(signInOf(jwt({ sub: "x" }))).toBeUndefined();
    expect(signInOf("not-a-jwt")).toBeUndefined();
  });

  it("through the routes: each device reads its own, a sign-in screen the newest, disconnect clears every device", async () => {
    let t = 1_000_000;
    const app = Fastify();
    registerSitesRoutes(app, RL as never, { sites: new Sites({ store: new SiteStore(null), now: () => (t += 1000) }) });
    await app.ready();
    const put = (who: string, value: string) => app.inject({ method: "PUT", url: `${AT}/swiggy.com`, headers: as(who), payload: jar(value) });
    const get = async (who: string, signIn = false) => {
      const r = await app.inject({ method: "GET", url: `${AT}/swiggy.com${signIn ? "/signin" : ""}`, headers: as(who) });
      return r.statusCode === 200 ? r.json().cookies[0]?.value : r.statusCode;
    };
    expect((await put(`${U}@phone`, "phone-1")).statusCode).toBe(200);
    expect(await get(`${U}@laptop`)).toBe("phone-1");
    expect((await app.inject({ method: "PUT", url: `${AT}/swiggy.com/signin`, headers: as(`${U}@laptop`), payload: jar("laptop-1") })).statusCode).toBe(200);
    expect(await get(`${U}@phone`)).toBe("phone-1");
    expect(await get(`${U}@phone`, true)).toBe("laptop-1");
    expect(await get(`${U}@laptop`)).toBe("laptop-1");
    expect(await get(`${V}@phone`)).toBe(404);
    expect((await app.inject({ method: "DELETE", url: "/v1/botsapp/bots/sites/swiggy.com", headers: as(`${U}@phone`) })).statusCode).toBe(200);
    expect(await get(`${U}@laptop`)).toBe(404);
    expect(await get(`${U}@laptop`, true)).toBe(404);
  });
});

describe("the session routes", () => {
  async function server() {
    const app = Fastify();
    registerSitesRoutes(app, RL as never, { sites: new Sites({ store: new SiteStore(null) }) });
    await app.ready();
    return app;
  }

  it("GET is 404 when nothing is kept, PUT then GET returns it with no-store, another person gets 404", async () => {
    const app = await server();
    const none = await app.inject({ method: "GET", url: `${AT}/www.swiggy.com`, headers: as(U) });
    expect(none.statusCode).toBe(404);
    expect(none.json()).toMatchObject({ code: "not_found" });
    const put = await app.inject({ method: "PUT", url: `${AT}/www.swiggy.com`, headers: as(U), payload: { cookies: [cookie(".swiggy.com"), cookie("other.com", { name: "x" })], storage: [["https://swiggy.com", "k", "v"]] } });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toEqual({ ok: true });
    expect(put.headers["cache-control"]).toBe("no-store");
    const got = await app.inject({ method: "GET", url: `${AT}/swiggy.com`, headers: as(U) });
    expect(got.statusCode).toBe(200);
    expect(got.headers["cache-control"]).toBe("no-store");
    expect(got.json().cookies).toHaveLength(1);
    expect(got.json().cookies[0].value).toBe(SECRET);
    expect(got.json().storage).toEqual([["https://swiggy.com", "k", "v"]]);
    expect((await app.inject({ method: "GET", url: `${AT}/swiggy.com`, headers: as(V) })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `${AT}/swiggy.com` })).statusCode).toBe(401);
    // The connected-sites list says it is there and carries none of it.
    const list = await app.inject({ method: "GET", url: "/v1/botsapp/bots/sites", headers: as(U) });
    expect(list.body).not.toContain(SECRET);
    // Disconnect takes the session with it.
    expect((await app.inject({ method: "DELETE", url: "/v1/botsapp/bots/sites/www.swiggy.com", headers: as(U) })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `${AT}/swiggy.com`, headers: as(U) })).statusCode).toBe(404);
  });

  it("holds the body to 512 KB and the session to 400 000 characters", async () => {
    const app = await server();
    const huge = await app.inject({ method: "PUT", url: `${AT}/swiggy.com`, headers: as(U), payload: { cookies: [], pad: "x".repeat(520 * 1024) } });
    expect(huge.statusCode).toBe(413);
    const big = Array.from({ length: 60 }, (_, i) => ["https://swiggy.com", `k${i}`, "v".repeat(8000)]);
    const over = await app.inject({ method: "PUT", url: `${AT}/swiggy.com`, headers: as(U), payload: { cookies: [], storage: big } });
    expect(over.statusCode).toBe(413);
    expect(over.json()).toMatchObject({ code: "too_large" });
  });

  it("is 404 while the switch is off, like the other site routes", async () => {
    vi.stubEnv("CLOUD_BROWSER", "false");
    resetConfigForTests();
    const app = await server();
    expect((await app.inject({ method: "GET", url: `${AT}/swiggy.com`, headers: as(U) })).statusCode).toBe(404);
  });
});

describe("the SiteView node", () => {
  const P = { mode: "signin" as const, url: "https://www.swiggy.com/", site: "www.swiggy.com", hosts: ["swiggy.com"], scripts: { shape: "s", findLogin: "f", read: "r" } };
  const ctx = (platform: "ios" | "android" | undefined, ...can: string[]) => ({ can: new Set(can), ...(platform ? { platform } : {}) }) as never;
  const sessionAt = { session: { at: `${AT}/www.swiggy.com/signin` } };

  it("gives a sign-in screen the address ending in /signin, and a read the plain one", () => {
    const can = ctx("android", "SiteView", SITE_VIEW_SESSION);
    expect(siteView(P, { ctx: can }).props).toMatchObject({ session: { at: `${AT}/www.swiggy.com/signin` } });
    expect(siteView({ ...P, mode: "read" }, { ctx: can }).props).toMatchObject({ session: { at: `${AT}/www.swiggy.com` } });
  });

  it("gives an Android build that says SiteViewSession the session", () => {
    expect(siteView(P, { ctx: ctx("android", "SiteView", SITE_VIEW_SESSION) }).props).toMatchObject(sessionAt);
  });

  it("gives an iPhone build that says only SiteViewSession no session", () => {
    expect(siteView(P, { ctx: ctx("ios", "SiteView", SITE_VIEW_SESSION) }).props).toEqual(P);
  });

  it("treats a client that does not say its platform as an iPhone", () => {
    expect(siteView(P, { ctx: ctx(undefined, "SiteView", SITE_VIEW_SESSION) }).props).toEqual(P);
  });

  it("gives an iPhone build that says SiteViewSession2 the session, with or without the first name", () => {
    expect(siteView(P, { ctx: ctx("ios", "SiteView", SITE_VIEW_SESSION_2) }).props).toMatchObject(sessionAt);
    expect(siteView(P, { ctx: ctx("ios", "SiteView", SITE_VIEW_SESSION, SITE_VIEW_SESSION_2) }).props).toMatchObject(sessionAt);
    expect(siteView(P, { ctx: ctx(undefined, "SiteView", SITE_VIEW_SESSION_2) }).props).toMatchObject(sessionAt);
  });

  it("gives the window that says SiteViewSession the session: its site view never had the fault", () => {
    const window = { can: new Set(["SiteView", SITE_VIEW_SESSION]), client: "desktop" } as never;
    expect(siteView(P, { ctx: window }).props).toMatchObject(sessionAt);
  });

  it("gives a build that says neither name no session, and a call with no client none either", () => {
    for (const platform of ["ios", "android"] as const) {
      const without = siteView(P, { ctx: ctx(platform, "SiteView") });
      expect(without.props).toEqual(P);
      expect(without).toEqual(siteView(P));
    }
    expect(siteView(P).props).toEqual(P);
  });
});
