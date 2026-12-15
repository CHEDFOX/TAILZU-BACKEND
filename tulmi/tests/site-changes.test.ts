/**
 * WHEN A SITE CHANGES ITS PAGES (src/sites/changes.ts, docs/sites.md "When a site changes").
 *
 * What these hold: a page's shape is its furniture (short control words, hashed) and never its content; the usual shape is
 * what two reads agree on, so one person's items fall away; a redesign seen by two people is called changed, and the reader
 * keeping up with it settles it on the new shape; a changed page that reads nothing is broken, rested for everybody, then
 * probed; a passing change settles back; a sign-in or an early read says nothing; a kept address that now lands on the front
 * page is taken off that person's map (dossier) or forgotten as their orders page (orders), at once; what is kept is read back
 * only in its own shape.
 *
 * No model, no network.
 */
import { describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.CLOUD_BROWSER = "true";
// Sites the server's owner added (CLOUD_BROWSER_SITES): only a site on the list or here is signed in to (sites/gate.ts).
process.env.CLOUD_BROWSER_SITES = "freshbasket.in";
process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");

const {
  ChangeStore, ChangeWatch, CHANGED_AT, PROBE_MS, SHAPE_MIN, coverage, landedElsewhere, landmark, pathPattern, shapeOf, watchFrom,
} = await import("../src/sites/changes.js");
const { SiteDossiers } = await import("../src/sites/dossier/service.js");
const { DossierStore } = await import("../src/sites/dossier/store.js");
const { SiteHistories } = await import("../src/sites/history/service.js");
const { HistoryStore } = await import("../src/sites/history/store.js");
const { SiteStore } = await import("../src/sites/store.js");
const { SITE_FACTS_PAISE } = await import("../src/sites/dossier/facts.js");

const U = "11111111-1111-4111-8111-111111111111";
const V = "22222222-2222-4222-8222-222222222222";
const W = "33333333-3333-4333-8333-333333333333";
const SHOP = "freshbasket.in";
const NOW = Date.UTC(2026, 11, 11, 10, 0);

/** The furniture of FreshBasket's orders page before and after a redesign, and what one person bought. */
const OLD = ["Home", "Your orders", "Track order", "Return items", "Help", "Account", "Cart", "Buy again", "Filter orders", "Search", "Offers", "Sign out"];
const NEW = ["Shop", "Orders & returns", "Where is my parcel", "Start a return", "Support centre", "Profile", "Basket", "Reorder", "Sort by", "Find", "Deals", "Log out"];

function page(labels: readonly string[], o: { path?: string; title?: string; items?: string[] } = {}) {
  const els = [...labels, ...(o.items ?? [])].map((label, i) => ({ id: `e${i}`, role: i % 3 ? "link" : "button", label, href: `https://www.${SHOP}/x${i}` }));
  return { finalUrl: `https://www.${SHOP}${o.path ?? "/my/orders"}`, title: o.title ?? "Your orders", text: "…", elements: els };
}

function rig() {
  let at = NOW;
  const said: Array<{ level: string; msg: string }> = [];
  const store = new ChangeStore(null);
  const watch = new ChangeWatch({ store, now: () => at, log: (level, _f, msg) => { said.push({ level, msg }); } });
  const note = (userId: string, p: ReturnType<typeof page>, outcome = "learned", asked?: string) =>
    watch.note({ userId, site: SHOP, page: "orders", read: p, outcome, ...(asked ? { asked } : {}) });
  return { watch, store, note, said, tick: (ms: number) => { at += ms; } };
}

describe("a page's shape", () => {
  it("is its controls' short words, numbers as #, and never anything long enough to be content", () => {
    expect(landmark("Track order")).toBe("track order");
    expect(landmark("Orders (3)")).toBe("orders #");
    expect(landmark("Amul Taaza Toned Fresh Milk 1 L pouch")).toBeUndefined();
    expect(landmark("₹ 599")).toBeUndefined();
    expect(landmark("")).toBeUndefined();
    expect(pathPattern("https://www.freshbasket.in/orders/40719921?x=1")).toBe("/orders/:");
    expect(pathPattern("https://www.freshbasket.in/")).toBe("/");
    expect(pathPattern("not an address")).toBe("");
  });

  it("is hashes only, the same for the same furniture, and plain words on the page are not furniture", () => {
    const a = shapeOf(page(OLD));
    expect(a.every((h) => /^[0-9a-f]{8}$/.test(h))).toBe(true);
    expect(shapeOf(page(OLD))).toEqual(a);
    expect(JSON.stringify(a)).not.toMatch(/track|order/i);
    const words = { ...page(OLD), elements: [...page(OLD).elements, { id: "t", role: "text", label: "Delivered to Rahul Sharma" }] };
    expect(shapeOf(words)).toEqual(a);
    expect(coverage(a, shapeOf(page(NEW)))).toBeLessThan(0.2);
  });

  it("says a kept address landed elsewhere only for the front page or a page that says it is not there", () => {
    const asked = `https://www.${SHOP}/account/addresses`;
    expect(landedElsewhere(asked, { finalUrl: `https://www.${SHOP}/`, title: "FreshBasket" })).toBe(true);
    expect(landedElsewhere(asked, { finalUrl: `https://www.${SHOP}/oops`, title: "404 — Page not found" })).toBe(true);
    expect(landedElsewhere(asked, { finalUrl: `https://www.${SHOP}/account/addresses/`, title: "Addresses" })).toBe(false);
    expect(landedElsewhere(asked, { finalUrl: `https://www.${SHOP}/profile/addresses`, title: "Saved addresses" })).toBe(false);
    expect(landedElsewhere(`https://www.${SHOP}/`, { finalUrl: `https://www.${SHOP}/`, title: "FreshBasket" })).toBe(false);
    expect(landedElsewhere(undefined, { finalUrl: `https://www.${SHOP}/`, title: "FreshBasket" })).toBe(false);
  });
});

describe("the watch over a site's page", () => {
  it("learns the usual shape from two reads, keeping the furniture and dropping one person's items", async () => {
    const r = rig();
    await r.note(U, page(OLD, { items: ["Amul Milk", "Brown Bread"] }));
    expect(r.watch.watch(SHOP, "orders")?.usual).toBeUndefined();
    await r.note(V, page(OLD, { items: ["Basmati Rice", "Toor Dal"] }));
    const w = r.watch.watch(SHOP, "orders")!;
    expect(w.state).toBe("steady");
    expect(w.usual).toEqual(shapeOf(page(OLD)));
  });

  it("calls a redesign changed once two people see it, then settles on the new shape when the reader keeps up", async () => {
    const r = rig();
    await r.note(U, page(OLD));
    await r.note(V, page(OLD));
    await r.note(U, page(NEW));
    await r.note(U, page(NEW, { items: ["Paneer"] }));
    // One person's reads alone, where two people read the site, are not enough.
    expect(r.watch.watch(SHOP, "orders")?.state).toBe("steady");
    expect(CHANGED_AT).toBe(3);
    await r.note(V, page(NEW));
    expect(r.watch.watch(SHOP, "orders")?.state).toBe("changed");
    expect(r.said.map((s) => s.msg)).toContain("freshbasket.in: its orders page changed");
    // The reader still yields on the new layout: two reads of it agree, and that is the site now.
    await r.note(W, page(NEW, { items: ["Curd"] }));
    await r.note(U, page(NEW, { items: ["Ghee"] }));
    const w = r.watch.watch(SHOP, "orders")!;
    expect(w.state).toBe("steady");
    expect(w.usual).toEqual(shapeOf(page(NEW)));
    expect(r.said.at(-1)?.msg).toBe("freshbasket.in: its orders page kept up with it");
    expect(r.watch.watches()).toEqual([]);
  });

  it("calls a changed page that reads nothing broken, rests it for everybody, and a probe that yields settles it", async () => {
    const r = rig();
    await r.note(U, page(OLD));
    await r.note(U, page(OLD));
    for (let i = 0; i < 3; i++) await r.note(U, page(NEW), "failed");
    expect(r.watch.watch(SHOP, "orders")?.state).toBe("changed");
    await r.note(U, page(NEW), "failed");
    expect(r.watch.watch(SHOP, "orders")?.state).toBe("broken");
    expect(r.said.at(-1)).toMatchObject({ level: "warn" });
    expect(r.watch.paused(SHOP, "orders")).toBe(true);
    expect(r.watch.paused(SHOP, "cart")).toBe(false);
    expect(r.watch.watches().map((w) => `${w.site} ${w.page} ${w.state}`)).toEqual(["freshbasket.in orders broken"]);
    r.tick(PROBE_MS);
    expect(r.watch.paused(SHOP, "orders")).toBe(false);
    // A probe that reads nothing rests it again; one that yields makes it steady, on the shape it has now.
    await r.note(U, page(NEW), "failed");
    expect(r.watch.paused(SHOP, "orders")).toBe(true);
    r.tick(PROBE_MS);
    await r.note(U, page(NEW), "learned");
    const w = r.watch.watch(SHOP, "orders")!;
    expect(w.state).toBe("steady");
    expect(w.usual).toEqual(shapeOf(page(NEW)));
    expect(r.said.at(-1)?.msg).toBe("freshbasket.in: its orders page reads again");
  });

  it("settles a passing change (a sale banner, an outage page) back once the usual shape returns", async () => {
    const r = rig();
    await r.note(U, page(OLD));
    await r.note(U, page(OLD));
    for (let i = 0; i < 3; i++) await r.note(U, page(NEW));
    expect(r.watch.watch(SHOP, "orders")?.state).toBe("changed");
    for (let i = 0; i < 3; i++) await r.note(U, page(OLD));
    const w = r.watch.watch(SHOP, "orders")!;
    expect(w.state).toBe("steady");
    expect(w.usual).toEqual(shapeOf(page(OLD)));
  });

  it("learns nothing from a sign-in or an early read, or from a page with too little on it", async () => {
    const r = rig();
    await r.note(U, page(OLD), "signed_out");
    await r.note(U, page(OLD), "early");
    expect(r.watch.watch(SHOP, "orders")).toBeUndefined();
    await r.note(U, page(OLD.slice(0, SHAPE_MIN - 2)));
    await r.note(U, page(OLD.slice(0, SHAPE_MIN - 2)));
    expect(r.watch.watch(SHOP, "orders")?.usual).toBeUndefined();
  });

  it("counts a kept address landing on the front page as a move, and three of them change the page", async () => {
    const r = rig();
    const asked = `https://www.${SHOP}/my/orders`;
    expect((await r.note(U, page(OLD, { path: "/" }), "failed", asked)).moved).toBe(true);
    await r.note(U, page(OLD, { path: "/" }), "failed", asked);
    expect((await r.note(U, page(OLD, { path: "/" }), "failed", asked)).state).toBe("changed");
  });

  it("keeps what it saw and reads back only what is still the shape of one", async () => {
    const r = rig();
    await r.note(U, page(OLD));
    await r.note(V, page(OLD));
    const again = new ChangeWatch({ store: r.store });
    await again.load();
    expect(again.watch(SHOP, "orders")?.usual).toEqual(shapeOf(page(OLD)));
    expect(watchFrom({ site: SHOP, page: "cookies", reads: [] })).toBeNull();
    expect(watchFrom({ site: "", page: "orders" })).toBeNull();
    expect(watchFrom({ site: SHOP, page: "cart", state: "weird", usual: ["zz", "0123abcd"], reads: [{ at: NOW, who: "abcdef12", ok: true }, { nope: 1 }] }))
      .toEqual({ site: SHOP, page: "cart", state: "steady", usual: ["0123abcd"], reads: [{ at: NOW, who: "abcdef12", ok: true }] });
    const broken = { all: async () => { throw new Error("no table"); } } as never;
    await expect(new ChangeWatch({ store: broken }).load()).resolves.toBeUndefined();
  });
});

describe("keeping up, for the person whose page moved", () => {
  it("a mapped page that now lands on the front page is taken off their map, and their home page is read again soon", async () => {
    const logins = new SiteStore(null);
    const store = new DossierStore(null);
    const call = (async () => ({ json: { addresses: [], items: [] }, paise: 1, model: "m" })) as never;
    const d = new SiteDossiers({ store, logins, facts: { call, maxPaise: SITE_FACTS_PAISE }, now: () => NOW });
    await logins.saveLogin(U, SHOP, { cookies: [], onPhone: true });
    await logins.setPlaces(U, SHOP, [
      { kind: "addresses", label: "Addresses", url: `https://www.${SHOP}/account/addresses` },
      { kind: "cart", label: "Cart", url: `https://www.${SHOP}/cart` },
    ]);
    await store.save(U, SHOP, { site: SHOP, facts: {}, marks: { home: { readAt: NOW, outcome: "learned" } }, updatedAt: NOW });
    expect((await d.trace(U)).map((t) => t.page)).not.toContain("home");
    await d.pageRead(U, SHOP, "addresses", { finalUrl: `https://www.${SHOP}/`, title: "FreshBasket", text: "Fresh groceries delivered in minutes.", elements: [] });
    expect((await logins.login(U, SHOP))?.places?.map((p) => p.kind)).toEqual(["cart"]);
    expect((await d.trace(U)).map((t) => t.page)).toContain("home");
  });

  it("an orders page kept for them that now lands on the front page is forgotten, and the next read finds it from home", async () => {
    const SITE = "myntra.com";
    const logins = new SiteStore(null);
    const none = (async () => ({ json: { orders: [] }, paise: 1, model: "m" })) as never;
    const h = new SiteHistories({ store: new HistoryStore(null), logins, read: { call: none, maxPaise: 60 }, now: () => NOW });
    await logins.saveLogin(U, SITE, { cookies: [], onPhone: true });
    await logins.setOrdersUrl(U, SITE, "https://www.myntra.com/my/orders");
    expect((await h.readers(U))[0]).toEqual({ site: SITE, url: "https://www.myntra.com/my/orders" });
    await h.phoneRead(U, SITE, { finalUrl: "https://www.myntra.com/", title: "Myntra", text: "New arrivals. Shop men, women, kids.", elements: [] });
    expect((await logins.login(U, SITE))?.ordersUrl || undefined).toBeUndefined();
  });

  it("a broken orders page is not handed to any phone until it is probed", async () => {
    const SITE = "myntra.com";
    let at = NOW;
    const changes = new ChangeWatch({ now: () => at, log: () => undefined });
    const logins = new SiteStore(null);
    const h = new SiteHistories({ store: new HistoryStore(null), logins, changes, now: () => at });
    await logins.saveLogin(U, SITE, { cookies: [], onPhone: true });
    const p = (labels: readonly string[]) => ({ finalUrl: "https://www.myntra.com/my/orders", title: "Orders", elements: labels.map((label, i) => ({ id: `e${i}`, role: "link", label })) });
    await changes.note({ userId: U, site: SITE, page: "orders", read: p(OLD), outcome: "learned" });
    await changes.note({ userId: U, site: SITE, page: "orders", read: p(OLD), outcome: "learned" });
    for (let i = 0; i < 4; i++) await changes.note({ userId: U, site: SITE, page: "orders", read: p(NEW), outcome: "failed" });
    expect(changes.paused(SITE, "orders")).toBe(true);
    expect(await h.readers(U)).toEqual([]);
    at += PROBE_MS;
    expect((await h.readers(U)).map((x) => x.site)).toEqual([SITE]);
  });
});
