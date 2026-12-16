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
const { orderToken } = await import("../src/sites/history/token.js");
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
  vi.stubEnv("CLOUD_BROWSER_SITES", "freshbasket.in"); // a site off the list, added by the owner (sites/gate.ts)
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

  it("forgets them when they sign out of the site", async () => {
    const forgot: string[] = [];
    const logins = new SiteStore(null);
    await logins.saveLogin(U, SHOP, { cookies: [], onPhone: true });
    const app = Fastify();
    registerSitesRoutes(app, RL as never, { sites: new Sites({ store: logins }), forget: async (userId, site) => { forgot.push(`${userId}:${site}`); throw new Error("down"); } });
    await app.ready();
    const r = await app.inject({ method: "DELETE", url: `/v1/botsapp/bots/sites/${SHOP}`, headers: as(U) });
    expect(r.statusCode).toBe(200);
    expect(forgot).toEqual([`${U}:${SHOP}`]);
    expect(await logins.login(U, SHOP)).toBeNull();
  });
});

describe("an order done unseen: its run (history/work.ts)", () => {
  async function runs() {
    const { OrderRuns, orderId } = await import("../src/sites/history/work.js");
    const histories = new SiteHistories({ store: new HistoryStore(null), logins: new SiteStore(null), now: () => NOW });
    const app = Fastify();
    const kept = new OrderRuns();
    registerSiteHistoryRoutes(app, RL as never, { histories, runs: kept, now: () => NOW });
    await app.ready();
    return { app, kept, orderId };
  }
  const FOOD = { site: "swiggy.com", place: "Behrouz Biryani", items: [{ name: "Chicken Dum Biryani", qty: 1 }], total: 458, why: "Your usual", url: "https://www.swiggy.com/restaurants/behrouz" };
  const post = (app: any, url: string, payload?: unknown, u = U) => app.inject({ method: "POST", url: `${AT}${url}`, headers: as(u), ...(payload !== undefined ? { payload } : {}) });

  it("starts once, at the order's own page, with the items the cart filler is given; the same order again is the same run", async () => {
    const h = await runs();
    const token = orderToken([FOOD]);
    const a = await post(h.app, "/order/run", { o: token, pay: "cod" });
    expect(a.statusCode).toBe(200);
    expect(a.json().run).toMatchObject({ id: h.orderId(token, NOW), site: "swiggy.com", pay: "cod", state: "running", url: FOOD.url, items: ["Chicken Dum Biryani"] });
    const b = await post(h.app, "/order/run", { o: token, pay: "cod" });
    expect(b.json().run.id).toBe(a.json().run.id);
    // Another person's run of the same order is not theirs to see or move.
    expect((await post(h.app, `/order/run/${a.json().run.id}/stop`, undefined, V)).statusCode).toBe(404);
  });

  it("an order already going that this server no longer has is never started again", async () => {
    const h = await runs();
    const token = orderToken([FOOD]);
    expect((await post(h.app, "/order/run", { o: token, pay: "cod", resume: true })).json()).toEqual({ lost: true });
    expect(h.kept.get(U, h.orderId(token, NOW))).toBeUndefined();
    const a = (await post(h.app, "/order/run", { o: token, pay: "cod" })).json().run;
    expect((await post(h.app, "/order/run", { o: token, pay: "cod", resume: true })).json().run.id).toBe(a.id);
  });

  it("refuses what is no order: a search, no way to pay, a site off the list, a broken token", async () => {
    const h = await runs();
    expect((await post(h.app, "/order/run", { o: orderToken([{ ...FOOD, search: true, items: [] }]), pay: "cod" })).statusCode).toBe(400);
    expect((await post(h.app, "/order/run", { o: orderToken([FOOD]), pay: "card" })).statusCode).toBe(400);
    expect((await post(h.app, "/order/run", { o: orderToken([{ ...FOOD, site: "evil.example", url: "https://evil.example/r" }]), pay: "cod" })).statusCode).toBe(400);
    expect((await post(h.app, "/order/run", { o: "{nonsense", pay: "cod" })).statusCode).toBe(400);
  });

  it("takes a stretch's report held to the site, and a report off the site, or none, stops it", async () => {
    const h = await runs();
    const id = (await post(h.app, "/order/run", { o: orderToken([FOOD]), pay: "cod" })).json().run.id;
    const ok = await post(h.app, `/order/run/${id}/stretch`, { url: "https://www.swiggy.com/checkout", out: "", phase: "addr", placed: false, added: ["Chicken Dum Biryani"], missed: [], order: "{}", co: "{}" });
    expect(ok.json().run).toMatchObject({ state: "running", phase: "addr", url: "https://www.swiggy.com/checkout", stretches: 1 });
    // A report off the site is no report: as if the stretch had failed, it is tried again.
    const off = await post(h.app, `/order/run/${id}/stretch`, { url: "https://evil.example/pay", out: "placed" });
    expect(off.json().run).toMatchObject({ state: "running", tries: 1 });
    expect((await post(h.app, `/order/run/${id}/stretch`, { url: "https://www.swiggy.com/done", out: "placed", placed: true })).json().run.state).toBe("placed");
    // Over is over: a late report changes nothing.
    expect((await post(h.app, `/order/run/${id}/stretch`, { url: "https://www.swiggy.com/x", out: "lost" })).json().run.state).toBe("placed");
  });

  it("a stretch that failed is tried again, then stuck; signed in again carries on from the start; stopped is stopped", async () => {
    const h = await runs();
    const id = (await post(h.app, "/order/run", { o: orderToken([FOOD]), pay: "cod" })).json().run.id;
    expect((await post(h.app, `/order/run/${id}/failed`)).json().run).toMatchObject({ state: "running", tries: 1 });
    await post(h.app, `/order/run/${id}/failed`);
    expect((await post(h.app, `/order/run/${id}/failed`)).json().run).toMatchObject({ state: "stuck", why: "error" });
    // Only a sign-in is carried on from.
    expect((await post(h.app, `/order/run/${id}/again`)).json().run.state).toBe("stuck");
    const two = (await post(h.app, "/order/run", { o: orderToken([{ ...FOOD, place: "Meghana Foods" }]), pay: "cod" })).json().run.id;
    await post(h.app, `/order/run/${two}/stretch`, { url: "https://www.swiggy.com/login", out: "signin", phase: "fill", added: [], missed: [], order: "", co: "" });
    expect((await post(h.app, `/order/run/${two}/again`)).json().run).toMatchObject({ state: "running", url: FOOD.url });
    expect((await post(h.app, `/order/run/${two}/stop`)).json().run.state).toBe("stopped");
    expect((await post(h.app, "/order/run/0000000000000000/stop")).statusCode).toBe(404);
  });
});

describe("a bot's steps on a site, done unseen: their run (bots/blueprint/actRun.ts)", () => {
  async function acts() {
    const { ActRuns } = await import("../src/bots/blueprint/actRun.js");
    const { sealSiteAct } = await import("../src/bots/blueprint/siteAct.js");
    const histories = new SiteHistories({ store: new HistoryStore(null), logins: new SiteStore(null), now: () => NOW });
    const app = Fastify();
    registerSiteHistoryRoutes(app, RL as never, { histories, acts: new ActRuns(), now: () => NOW });
    await app.ready();
    const seal = (site = "freshbasket.in", user = U) => {
      const s = sealSiteAct({ userId: user, botId: "b", bot: "Shop keeper", site, steps: [{ do: "open", target: `https://www.${site}/stock` }, { do: "click", target: "Save" }], why: "stock", now: NOW });
      return s.ok ? s.token : "";
    };
    return { app, seal };
  }
  const post = (app: any, url: string, payload?: unknown, u = U) => app.inject({ method: "POST", url: `${AT}${url}`, headers: as(u), ...(payload !== undefined ? { payload } : {}) });

  it("starts at the steps' first page, once; only for its owner, within its hour, on a site this server allows", async () => {
    const h = await acts();
    const t = h.seal();
    const a = (await post(h.app, "/act/run", { t })).json().run;
    expect(a).toMatchObject({ state: "running", n: 0, total: 2, url: "https://www.freshbasket.in/stock" });
    expect((await post(h.app, "/act/run", { t })).json().run.id).toBe(a.id);
    expect((await post(h.app, "/act/run", { t }, V)).statusCode).toBe(410);
    expect((await post(h.app, "/act/run", { t: "nonsense" })).statusCode).toBe(410);
    expect((await post(h.app, "/act/run", { t: h.seal("notlisted.in") })).statusCode).toBe(410);
    expect((await post(h.app, `/act/run/${a.id}/stop`, undefined, V)).statusCode).toBe(404);
  });

  it("goes on with each report, is done at the last step, a failure is tried again, and stopped is stopped", async () => {
    const h = await acts();
    const id = (await post(h.app, "/act/run", { t: h.seal() })).json().run.id;
    expect((await post(h.app, `/act/run/${id}/stretch`, { url: "https://www.freshbasket.in/stock", n: 1 })).json().run).toMatchObject({ state: "running", n: 1 });
    expect((await post(h.app, `/act/run/${id}/failed`)).json().run).toMatchObject({ state: "running", tries: 1 });
    expect((await post(h.app, `/act/run/${id}/stretch`, { url: "https://www.freshbasket.in/stock", n: 2, out: "done" })).json().run.state).toBe("done");
    expect((await post(h.app, `/act/run/${id}/stop`)).json().run.state).toBe("done");
    const two = (await post(h.app, "/act/run", { t: h.seal() })).json().run.id;
    expect((await post(h.app, `/act/run/${two}/stop`)).json().run.state).toBe("stopped");
  });

  it("signed out: carries on from the page it was on", async () => {
    const h = await acts();
    const id = (await post(h.app, "/act/run", { t: h.seal() })).json().run.id;
    await post(h.app, `/act/run/${id}/stretch`, { url: "https://www.freshbasket.in/login", n: 1, out: "signin" });
    expect((await post(h.app, `/act/run/${id}/again`)).json().run).toMatchObject({ state: "running", url: "https://www.freshbasket.in/stock", n: 1 });
  });
});
