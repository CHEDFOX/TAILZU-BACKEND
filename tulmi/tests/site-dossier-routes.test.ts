/**
 * WHAT IS KNOWN OF A PERSON ON THEIR SITES, OVER HTTP (routes/bots/botsSiteDossier.ts, and `placed` and forgetting in
 * routes/bots/botsSiteHistory.ts and routes/bots/botsSites.ts).
 *
 * What these hold: the routes stand behind the same gate as the history routes (404 while off or not for this person, 401
 * with no sign-in); the sites come back grouped in the catalog's order with the unknown last; a page read on the phone is
 * learned from, and a page name that is not one of the dossier's is refused; a body past a read's own size is refused, not
 * clipped; one person never reads another's dossier; an order placed on the phone is noted once per `ref` and makes the site's
 * orders page due, so the next read confirms it; and forgetting a site's history, or signing out of it, forgets its dossier
 * and its research too, while a failure there never fails the request.
 *
 * No model: the home page and the payments page are read by rules.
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
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id } : null; } };
});

const { registerSiteDossierRoutes, groupsOf } = await import("../src/routes/bots/botsSiteDossier.js");
const { registerSiteHistoryRoutes } = await import("../src/routes/bots/botsSiteHistory.js");
const { registerSitesRoutes } = await import("../src/routes/bots/botsSites.js");
const { SiteDossiers } = await import("../src/sites/dossier/service.js");
const { DossierStore } = await import("../src/sites/dossier/store.js");
const { SiteHistories, HISTORY_EVERY_MS } = await import("../src/sites/history/service.js");
const { HistoryStore } = await import("../src/sites/history/store.js");
const { Sites } = await import("../src/sites/service.js");
const { SiteStore } = await import("../src/sites/store.js");
const { resetKnownForTests } = await import("../src/sites/known.js");
const { resetConfigForTests } = await import("../src/config.js");
import type { DossierView } from "../src/sites/dossier/types.js";

const U = "aaaaaaaa-0000-4000-8000-000000000001";
const V = "bbbbbbbb-0000-4000-8000-000000000002";
const KEY = Buffer.alloc(32, 9).toString("base64");
const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const as = (u: string) => ({ authorization: `Bearer ${u}` });
const AT = "/v1/botsapp/bots/sites";
const SHOP = "freshbasket.in";
const NOW = Date.UTC(2026, 11, 8, 10, 0);
const HOME = "Groceries, fruits, vegetables, dairy and daily essentials from your neighbourhood supermarket, delivered to your door in minutes.";

beforeEach(() => {
  vi.stubEnv("CLOUD_BROWSER", "true");
  vi.stubEnv("CONNECTOR_TOKEN_KEY", KEY);
  resetConfigForTests();
  resetKnownForTests();
});
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); resetKnownForTests(); });

async function rig() {
  const logins = new SiteStore(null);
  const dossiers = new SiteDossiers({ store: new DossierStore(null), logins, now: () => NOW });
  await logins.saveLogin(U, SHOP, { cookies: [], onPhone: true });
  await logins.saveLogin(U, "swiggy.com", { cookies: [], onPhone: true });
  const app = Fastify();
  registerSiteDossierRoutes(app, RL as never, { dossiers });
  await app.ready();
  return { app, logins, dossiers };
}

const homeRead = (x: Record<string, unknown> = {}) => ({
  url: `https://www.${SHOP}/`, title: "FreshBasket: online grocery store", text: HOME, elements: [], ...x,
});

describe("the dossier routes", () => {
  it("groups their sites in the catalog's order, the unknown last, with the pages due", async () => {
    const { app } = await rig();
    const r = await app.inject({ method: "GET", url: `${AT}/dossiers`, headers: as(U) });
    expect(r.statusCode).toBe(200);
    const j = r.json() as { groups: Array<{ category: string; title: string; sites: DossierView[] }>; readers: Array<{ site: string; page: string }> };
    expect(j.groups.map((g) => [g.category, g.title, g.sites.map((s) => s.site)])).toEqual([["food", "Food", ["swiggy.com"]], ["unknown", "Other", [SHOP]]]);
    expect(j.readers).toContainEqual({ site: SHOP, page: "home", url: `https://${SHOP}/` });
  });

  it("learns from a home page read on the phone, and the site moves to its group", async () => {
    const { app } = await rig();
    const r = await app.inject({ method: "POST", url: `${AT}/dossier/${SHOP}/read/home`, headers: as(U), payload: homeRead() });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ outcome: "learned" });
    const again = await app.inject({ method: "POST", url: `${AT}/dossier/${SHOP}/read/home`, headers: as(U), payload: homeRead() });
    expect(again.json()).toEqual({ outcome: "early" });
    const one = (await app.inject({ method: "GET", url: `${AT}/dossier/${SHOP}`, headers: as(U) })).json() as { dossier: DossierView; readers: Array<{ site: string }> };
    expect(one.dossier).toMatchObject({ site: SHOP, category: "grocery", signedIn: true });
    expect(one.readers.every((x) => x.site === SHOP)).toBe(true);
    const all = (await app.inject({ method: "GET", url: `${AT}/dossiers`, headers: as(U) })).json() as { groups: Array<{ category: string; title: string }> };
    expect(all.groups.map((g) => g.title)).toEqual(["Food", "Groceries"]);
    const trace = (await app.inject({ method: "GET", url: `${AT}/trace`, headers: as(U) })).json() as { readers: Array<{ site: string; page: string }> };
    expect(trace.readers.some((x) => x.site === SHOP && x.page === "home")).toBe(false);
  });

  it("refuses a page that is not one of the dossier's, a page from another site, and a body bigger than a read", async () => {
    const { app } = await rig();
    expect((await app.inject({ method: "POST", url: `${AT}/dossier/${SHOP}/read/orders`, headers: as(U), payload: homeRead() })).statusCode).toBe(400);
    const elsewhere = await app.inject({ method: "POST", url: `${AT}/dossier/${SHOP}/read/home`, headers: as(U), payload: homeRead({ url: "https://evil.example.net/" }) });
    expect(elsewhere.statusCode).toBe(400);
    expect(elsewhere.json()).toMatchObject({ code: "wrong_site" });
    const big = await app.inject({ method: "POST", url: `${AT}/dossier/${SHOP}/read/home`, headers: as(U), payload: homeRead({ text: "x".repeat(20_001) }) });
    expect(big.statusCode).toBe(413);
    expect((await app.inject({ method: "POST", url: `${AT}/dossier/${SHOP}/read/home`, headers: as(U), payload: { url: 5 } })).statusCode).toBe(400);
  });

  it("never shows one person's dossier to another", async () => {
    const { app } = await rig();
    await app.inject({ method: "POST", url: `${AT}/dossier/${SHOP}/read/home`, headers: as(U), payload: homeRead() });
    const theirs = await app.inject({ method: "GET", url: `${AT}/dossiers`, headers: as(V) });
    expect(theirs.json()).toEqual({ groups: [], readers: [] });
    const one = await app.inject({ method: "GET", url: `${AT}/dossier/${SHOP}`, headers: as(V) });
    expect((one.json() as { dossier: DossierView }).dossier).toMatchObject({ signedIn: false });
    expect((one.json() as { dossier: DossierView }).dossier.readAt).toBeUndefined();
    const read = await app.inject({ method: "POST", url: `${AT}/dossier/${SHOP}/read/home`, headers: as(V), payload: homeRead() });
    expect(read.statusCode).toBe(400);
    expect(read.json()).toMatchObject({ code: "no_dossier" });
  });

  it("answers 404 while off or not for this person, and 401 with no sign-in", async () => {
    const { app } = await rig();
    expect((await app.inject({ method: "GET", url: `${AT}/dossiers` })).statusCode).toBe(401);
    vi.stubEnv("CLOUD_BROWSER_USERS", "someone-else");
    resetConfigForTests();
    expect((await app.inject({ method: "GET", url: `${AT}/dossiers`, headers: as(U) })).statusCode).toBe(404);
    vi.stubEnv("CLOUD_BROWSER", "false");
    resetConfigForTests();
    for (const url of [`${AT}/dossiers`, `${AT}/trace`, `${AT}/dossier/${SHOP}`]) {
      expect((await app.inject({ method: "GET", url, headers: as(U) })).statusCode).toBe(404);
    }
    expect((await app.inject({ method: "POST", url: `${AT}/dossier/${SHOP}/read/home`, headers: as(U), payload: homeRead() })).statusCode).toBe(404);
  });

  it("keeps the order of categories in groupsOf whatever order the sites come in", () => {
    const v = (site: string, category: DossierView["category"]) => ({ site, name: site, category, kind: "shopping", signedIn: true, canSearch: false }) as DossierView;
    expect(groupsOf([v("a.in", "unknown"), v("b.in", "fashion"), v("c.in", "food"), v("d.in", "fashion")]).map((g) => [g.title, g.sites.length]))
      .toEqual([["Food", 1], ["Fashion", 2], ["Other", 1]]);
  });
});

describe("an order placed on the phone", () => {
  async function history() {
    let at = NOW;
    const store = new HistoryStore(null);
    const histories = new SiteHistories({ store, logins: new SiteStore(null), now: () => at });
    const app = Fastify();
    registerSiteHistoryRoutes(app, RL as never, { histories });
    await app.ready();
    return { app, store, histories, tick: (ms: number) => { at += ms; } };
  }
  const placed = (x: Record<string, unknown> = {}) => ({ site: "swiggy.com", ref: "ord-1", title: "Chicken Dum Biryani from Behrouz", pay: "cod", ...x });

  it("is noted once per ref, and makes the orders page due so the next read confirms it", async () => {
    const h = await history();
    await h.store.setMark(U, "swiggy.com", { readAt: NOW - 60_000, hash: "h", outcome: "learned" });
    expect(await h.histories.due(U, "swiggy.com")).toBe(false);

    const r = await h.app.inject({ method: "POST", url: `${AT}/placed`, headers: as(U), payload: placed() });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true });
    expect(await h.histories.due(U, "swiggy.com")).toBe(true);
    expect((await h.store.mark(U, "swiggy.com")).hash).toBe("h");
    const did = await h.store.didOf(U, "swiggy.com");
    expect(did).toHaveLength(1);
    expect(did[0]).toMatchObject({ ref: "placed:ord-1", kind: "placed", title: "Chicken Dum Biryani from Behrouz", line: "Cash on delivery" });

    // The read ran and was recorded; the same order told again neither notes it twice nor makes the page due again.
    await h.store.setMark(U, "swiggy.com", { readAt: NOW, hash: "h2", outcome: "learned" });
    const again = await h.app.inject({ method: "POST", url: `${AT}/placed`, headers: as(U), payload: placed({ title: "Something else" }) });
    expect(again.statusCode).toBe(200);
    expect(await h.store.didOf(U, "swiggy.com")).toHaveLength(1);
    expect(await h.histories.due(U, "swiggy.com")).toBe(false);
  });

  it("cleans and caps what it keeps, and refuses what is not an order", async () => {
    const h = await history();
    await h.app.inject({ method: "POST", url: `${AT}/placed`, headers: as(U), payload: placed({ ref: "ord<2>!", title: `A\u0000 kettle\n\n${"x".repeat(300)}`, line: "Paid\tonline", pay: "online" }) });
    const d = (await h.store.didOf(U, "swiggy.com"))[0]!;
    expect(d.ref).toBe("placed:ord2");
    expect(d.title.startsWith("A kettle x")).toBe(true);
    expect(d.title.length).toBeLessThanOrEqual(120);
    expect(d.line).toBe("Paid online");
    expect((await h.app.inject({ method: "POST", url: `${AT}/placed`, headers: as(U), payload: placed({ pay: "card" }) })).statusCode).toBe(400);
    expect((await h.app.inject({ method: "POST", url: `${AT}/placed`, headers: as(U), payload: placed({ ref: "!!!" }) })).statusCode).toBe(400);
    expect((await h.app.inject({ method: "POST", url: `${AT}/placed`, headers: as(U), payload: placed({ title: "x".repeat(1001) }) })).statusCode).toBe(400);
    vi.stubEnv("CLOUD_BROWSER", "false");
    resetConfigForTests();
    expect((await h.app.inject({ method: "POST", url: `${AT}/placed`, headers: as(U), payload: placed() })).statusCode).toBe(404);
  });
});

describe("forgetting a site", () => {
  it("forgets its dossier and research with its history, and a failure there never fails the request", async () => {
    const forgot: string[] = [];
    const histories = new SiteHistories({ store: new HistoryStore(null), logins: new SiteStore(null) });
    const app = Fastify();
    registerSiteHistoryRoutes(app, RL as never, { histories, forget: async (userId, site) => { forgot.push(`${userId}:${site}`); throw new Error("down"); } });
    await app.ready();
    const r = await app.inject({ method: "DELETE", url: `${AT}/history/swiggy.com`, headers: as(U) });
    expect(r.statusCode).toBe(200);
    expect(forgot).toEqual([`${U}:swiggy.com`]);
  });

  it("forgets them, and the orders learned there, when they sign out of the site, and nobody else's", async () => {
    const forgot: string[] = [];
    const logins = new SiteStore(null), kept = new HistoryStore(null);
    await logins.saveLogin(U, SHOP, { cookies: [], onPhone: true });
    for (const who of [U, V]) await kept.addDid(who, SHOP, { ref: "done:1", kind: "done", title: "Milk added", at: NOW });
    await kept.addDid(U, "swiggy.com", { ref: "done:2", kind: "done", title: "Dal ordered", at: NOW });
    const histories = new SiteHistories({ store: kept, logins });
    const app = Fastify();
    registerSitesRoutes(app, RL as never, { sites: new Sites({ store: logins }), histories, forget: async (userId, site) => { forgot.push(`${userId}:${site}`); throw new Error("down"); } });
    await app.ready();
    const r = await app.inject({ method: "DELETE", url: `/v1/botsapp/bots/sites/${SHOP}`, headers: as(U) });
    expect(r.statusCode).toBe(200);
    expect(forgot).toEqual([`${U}:${SHOP}`]);
    expect(await logins.login(U, SHOP)).toBeNull();
    expect(await kept.didOf(U, SHOP, 5)).toEqual([]);
    expect(await kept.didOf(V, SHOP, 5)).toHaveLength(1);
    expect(await kept.didOf(U, "swiggy.com", 5)).toHaveLength(1);
  });
});
