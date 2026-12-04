/**
 * ORDERS ON ANY SITE, AND XOBE ANSWERING FROM THEM (docs/sites.md "Orders on any site", src/sites/ordersPage.ts).
 *
 * What these hold: a site's own "Your orders" link is told from "Order now", help and the rules; the server's browser finds it
 * behind the sign-in in two looks at most and keeps it with the login; the page is then watched and read into their history
 * like a catalog site's; a site held on the phone has its orders link followed there and the page it landed on kept; and
 * Xobe is told their latest orders, can search them with site_orders, and on a site with nothing read yet starts a read and
 * says so rather than "I can't see your history".
 *
 * No Chrome and no model: `visit` and the model are functions here.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.CLOUD_BROWSER = "true";
  process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
});

const { ordersLinkScore, bestOrdersLink, accountLink, findOrdersPage, FIND_ORDERS } = await import("../src/sites/ordersPage.js");
const { Sites, ordersPageOf } = await import("../src/sites/service.js");
const { SiteStore } = await import("../src/sites/store.js");
const { setServerBrowser } = await import("../src/sites/gate.js");
const { SiteHistories, ordersUrlOf } = await import("../src/sites/history/service.js");
const { HistoryStore } = await import("../src/sites/history/store.js");
const { historyRead } = await import("../src/sites/history/phone.js");
const { orderLine, whenWords } = await import("../src/sites/history/portrait.js");
const { ALICE, brain, toolCall } = await import("./bots-rig.js");
const { runBot } = await import("../src/bots/run.js");
const { builtinBot } = await import("../src/bots/builtin.js");
const { MemoryBotStore } = await import("../src/bots/store.js");
import type { VisitOptions, VisitedPage } from "../src/web/browser/types.js";
import type { BotSites, SiteOrders } from "../src/bots/ports.js";

const U = "11111111-1111-4111-8111-111111111111";
const SITE = "myntra.com";

const page = (url: string, links: Array<[string, string]>, o: Partial<VisitedPage> = {}): VisitedPage => ({
  finalUrl: url, title: "Myntra", text: "Welcome back, Asha", state: { cookies: [{ name: "sid", value: "fresh" }] },
  elements: links.map(([label, href], i) => ({ id: `e${i + 1}`, role: "link", label, href })), ...o,
});

describe("their orders link, told from everything else", () => {
  it("scores the site's own orders, bookings and purchases, on its own host", () => {
    expect(ordersLinkScore("Orders", "https://www.myntra.com/my/orders", SITE)).toBeGreaterThanOrEqual(7);
    expect(ordersLinkScore("My bookings", "https://www.myntra.com/account", SITE)).toBeGreaterThanOrEqual(7);
    expect(ordersLinkScore("Purchase history", "https://myntra.com/p", SITE)).toBeGreaterThanOrEqual(7);
    // An icon link with no words still counts when its path is plainly the orders page.
    expect(ordersLinkScore("", "https://www.myntra.com/my-orders", SITE)).toBeGreaterThanOrEqual(7);
  });

  it("never ordering something new, help, the rules, another site, or http", () => {
    expect(ordersLinkScore("Order now", "https://www.myntra.com/orders", SITE)).toBe(0);
    expect(ordersLinkScore("Orders help", "https://www.myntra.com/help/orders", SITE)).toBe(0);
    expect(ordersLinkScore("Return policy", "https://www.myntra.com/returns", SITE)).toBe(0);
    expect(ordersLinkScore("Your orders", "https://myntra.com.evil.net/orders", SITE)).toBe(0);
    expect(ordersLinkScore("Your orders", "http://www.myntra.com/orders", SITE)).toBe(0);
    expect(ordersLinkScore("Your orders", "javascript:alert(1)", SITE)).toBe(0);
    // A word alone that is not plainly theirs ("Track order") is not enough.
    expect(bestOrdersLink([{ label: "Track order", href: "https://www.myntra.com/track" }], SITE)).toBeUndefined();
  });

  it("picks the best of them, and where their account is when the home page shows none", () => {
    const links = [
      { label: "Men", href: "https://www.myntra.com/men" },
      { label: "Track order", href: "https://www.myntra.com/track" },
      { label: "Orders", href: "https://www.myntra.com/my/orders?src=nav#top" },
    ];
    expect(bestOrdersLink(links, SITE)).toBe("https://www.myntra.com/my/orders?src=nav");
    expect(accountLink([{ label: "Profile", href: "https://www.myntra.com/my/profile" }], SITE)).toBe("https://www.myntra.com/my/profile");
    expect(accountLink([{ label: "Help", href: "https://www.myntra.com/help" }], SITE)).toBeUndefined();
  });

  it("the phone runs the very same choice in its own WebView", () => {
    const a = (text: string, href: string) => ({ href, innerText: text, getAttribute: () => null });
    const doc = { querySelectorAll: () => [a("Order now", "https://www.myntra.com/orders"), a("Men", "https://www.myntra.com/men"), a("Orders", "https://www.myntra.com/my/orders")] };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const find = new Function("document", `return (${FIND_ORDERS});`)(doc) as (site: string) => string;
    expect(find(SITE)).toBe("https://www.myntra.com/my/orders");
    const none = new Function("document", `return (${FIND_ORDERS});`)({ querySelectorAll: () => [a("Help", "https://www.myntra.com/help")] }) as (site: string) => string;
    expect(none(SITE)).toBe("");
  });
});

describe("found by the server's browser, as them", () => {
  it("on the home page, else on the account page it links to; never a guessed address", async () => {
    const seen: string[] = [];
    const visit = async (o: VisitOptions) => {
      seen.push(o.url);
      return o.url === "https://myntra.com/"
        ? page(o.url, [["Profile", "https://www.myntra.com/my/profile"]])
        : page(o.url, [["Orders", "https://www.myntra.com/my/orders"]]);
    };
    const r = await findOrdersPage(visit, { cookies: [] } as never, SITE);
    expect(r.url).toBe("https://www.myntra.com/my/orders");
    expect(seen).toEqual(["https://myntra.com/", "https://www.myntra.com/my/profile"]);
    const nothing = await findOrdersPage(async (o) => page(o.url, []), { cookies: [] } as never, SITE);
    expect(nothing.url).toBeUndefined();
  });

  it("at sign-in: kept with the login, watched as \"Your orders\", and what its read says goes to their history", async () => {
    setServerBrowser(true);
    try {
      const store = new SiteStore(null);
      const learned: string[] = [];
      const visits: string[] = [];
      const visit = async (o: VisitOptions) => {
        visits.push(o.url);
        return o.url === "https://myntra.com/" ? page(o.url, [["Orders", "https://www.myntra.com/my/orders"]]) : page(o.url, [], { text: "Your orders · Delivered · Roadster T-shirt · ₹599" });
      };
      const call = (async () => ({ json: { title: "Your orders", line: "Delivered", stages: [] }, paise: 1, model: "m" })) as never;
      let at = 1_000_000;
      const sites = new Sites({ visit, store, read: { maxPaise: 50, call }, now: () => at });
      sites.onOrdersPage(async (_u, site) => { learned.push(site); });
      await sites.signIn(U, SITE, { cookies: [{ name: "sid", value: "x" }] } as never);
      await vi.waitFor(async () => expect((await store.watchesOf(U, ["open"])).length).toBe(1));
      const login = await store.login(U, SITE);
      expect(login?.ordersUrl).toBe("https://www.myntra.com/my/orders");
      expect(ordersPageOf(SITE, login)).toBe("https://www.myntra.com/my/orders");
      const w = (await store.watchesOf(U, ["open"]))[0]!;
      expect(w).toMatchObject({ url: "https://www.myntra.com/my/orders", label: "Your orders" });
      await sites.checkOne(w);
      expect(learned).toEqual([SITE]);
      // A fresh slip keeps the page found for it.
      await store.saveLogin(U, SITE, { cookies: [{ name: "sid", value: "y" }] });
      expect((await store.login(U, SITE))?.ordersUrl).toBe("https://www.myntra.com/my/orders");
      // Asked again at once: the floor holds (a page read seconds ago is not read again for asking).
      visits.length = 0;
      expect(await sites.readOrdersNow(U, SITE)).toBe("reading");
      await new Promise((r) => setTimeout(r, 20));
      expect(visits).toEqual([]);
      // Its turn come: read now, the watched page and not the home page again (looked for once).
      at += 60 * 60_000;
      expect(await sites.readOrdersNow(U, SITE)).toBe("reading");
      await vi.waitFor(() => expect(visits).toEqual(["https://www.myntra.com/my/orders"]));
    } finally { setServerBrowser(false); }
  });

  it("read now says what it can: on the phone, nothing found, or signed out", async () => {
    setServerBrowser(true);
    try {
      const store = new SiteStore(null);
      const sites = new Sites({ visit: async (o) => page(o.url, []), store });
      expect(await sites.readOrdersNow(U, SITE)).toBe("signed_out");
      await store.saveLogin(U, "ajio.com", { cookies: [], onPhone: true });
      expect(await sites.readOrdersNow(U, "ajio.com")).toBe("phone");
      await store.saveLogin(U, SITE, { cookies: [{ name: "sid", value: "x" }] });
      expect(await sites.readOrdersNow(U, SITE)).toBe("none");
    } finally { setServerBrowser(false); }
  });
});

describe("held on the phone: the orders link followed there, and the page it landed on kept", () => {
  const call = (async () => ({ json: { orders: [{ no: "A10001", place: "Roadster", items: [{ name: "Cotton T-shirt", qty: 1 }], total: "599", at: "2026-11-28T18:10" }] }, paise: 1, model: "m" })) as never;
  async function rig() {
    const logins = new SiteStore(null);
    const store = new HistoryStore(null);
    const h = new SiteHistories({ store, logins, read: { call, maxPaise: 60 } });
    await logins.saveLogin(U, SITE, { cookies: [], onPhone: true });
    return { h, logins, store };
  }

  it("is read from its home page with a hop, and the page the read ended on becomes its orders page", async () => {
    const r = await rig();
    expect(await r.h.readers(U)).toEqual([{ site: SITE, url: "https://myntra.com/", hop: true }]);
    const out = await r.h.phoneRead(U, SITE, { finalUrl: "https://www.myntra.com/my/orders?src=nav", title: "Orders", text: "Your orders Roadster Cotton T-shirt ₹599 Delivered on 28 Nov", elements: [] });
    expect(out).toEqual({ outcome: "learned", added: 1 });
    expect((await r.logins.login(U, SITE))?.ordersUrl).toBe("https://www.myntra.com/my/orders?src=nav");
    expect((await r.h.portraits(U)).map((p) => p.site)).toEqual([SITE]);
  });

  it("a read that found no orders keeps no orders page, wherever it ended", async () => {
    const none = (async () => ({ json: { orders: [] }, paise: 1, model: "m" })) as never;
    const logins = new SiteStore(null);
    const h = new SiteHistories({ store: new HistoryStore(null), logins, read: { call: none, maxPaise: 60 } });
    await logins.saveLogin(U, SITE, { cookies: [], onPhone: true });
    await h.phoneRead(U, SITE, { finalUrl: "https://www.myntra.com/in/en", title: "Myntra", text: "New arrivals. Shop men, women, kids. Up to 50% off.", elements: [] });
    expect((await logins.login(U, SITE))?.ordersUrl).toBeUndefined();
  });

  it("a page off the site, or the home page itself, is never kept as the orders page", () => {
    expect(ordersUrlOf("https://www.myntra.com/", SITE)).toBeUndefined();
    expect(ordersUrlOf("https://evil.example/my/orders", SITE)).toBeUndefined();
    expect(ordersUrlOf("http://www.myntra.com/my/orders", SITE)).toBeUndefined();
    expect(ordersUrlOf("https://www.myntra.com/my/orders#x", SITE)).toBe("https://www.myntra.com/my/orders");
  });

  it("the script hops only on a build that can wait, once a read, and only to the site's own link", () => {
    const hop = historyRead(SITE, { wait: true, hop: true });
    expect(hop).toContain("location.href = go");
    expect(hop).toContain("x0-orders-hop");
    expect(hop).toContain(JSON.stringify(SITE));
    expect(historyRead(SITE, { hop: true })).toContain("if (false) {\n    var go");
    expect(historyRead(SITE, { wait: true })).toContain("if (false) {\n    var go");
  });

  it("a site they never signed in to is still refused, and what was learned can be forgotten after signing out", async () => {
    const r = await rig();
    await expect(r.h.phoneRead(U, "ajio.com", { finalUrl: "https://www.ajio.com/orders", title: "", text: "x".repeat(40), elements: [] })).rejects.toMatchObject({ code: "no_history" });
    await r.h.phoneRead(U, SITE, { finalUrl: "https://www.myntra.com/my/orders", title: "Orders", text: "Your orders Roadster Cotton T-shirt ₹599 Delivered", elements: [] });
    await r.logins.forgetLogin(U, SITE);
    await r.h.forget(U, SITE);
    expect(await r.store.ordersOf(U, SITE)).toEqual([]);
  });

  it("their orders, for a bot: newest first, searchable", async () => {
    const r = await rig();
    await r.store.saveOrders(U, SITE, [
      { key: "no:1", site: SITE, place: "Roadster", items: [{ name: "Cotton T-shirt", qty: 2 }], total: 1198, local: "2026-11-28T18:10", seenAt: 1 },
      { key: "no:2", site: SITE, place: "HRX", items: [{ name: "Running Shoes", qty: 1 }], total: 2499, local: "2026-10-02T09:05", seenAt: 1 },
    ]);
    await r.store.setMark(U, SITE, { readAt: 5, outcome: "learned" });
    const all = await r.h.ordersFor(U);
    expect(all).toHaveLength(1);
    expect(all[0]!.total).toBe(2);
    expect(all[0]!.orders.map((o) => o.place)).toEqual(["Roadster", "HRX"]);
    expect((await r.h.ordersFor(U, { search: "shoes" }))[0]!.orders.map((o) => o.place)).toEqual(["HRX"]);
    expect(orderLine(all[0]!.orders[0]!, true)).toBe("28 Nov 2026, 6:10 pm · Roadster: 2 × Cotton T-shirt · ₹1,198");
    expect(whenWords("2026-10-02T00:05")).toBe("2 Oct 2026, 12:05 am");
  });
});

/** What the tool answered, as the model was handed it on its next turn. */
const toolSaid = (model: ReturnType<typeof brain>): string =>
  JSON.stringify(model.of("bot.run")[1]!.messages.filter((m) => (m as { role: string }).role === "tool"));

describe("Xobe answers from their orders", () => {
  const talk = builtinBot("talk")!;
  const ask = (sites: () => BotSites, model: ReturnType<typeof brain>, message: string) =>
    runBot({ store: new MemoryBotStore(), ports: { sites }, call: model.call }, { bot: talk, userId: ALICE, message, surface: "test", capPaise: talk.budgets.perRequestPaise, everyApp: true });

  function port(o: { orders?: SiteOrders[] } = {}) {
    const reads: string[] = [];
    const asked: Array<{ site?: string; search?: string; limit?: number }> = [];
    const sites: BotSites = {
      snapshot: async () => ({ logins: [{ site: "swiggy.com" }, { site: SITE }], watches: [] }),
      watch: async () => ({ id: "w", site: SITE, label: "x" }),
      orders: async (_u, q) => {
        asked.push(q);
        return (o.orders ?? []).filter((h) => !q.site || h.site === q.site)
          .map((h) => ({ ...h, lines: h.lines.filter((l) => !q.search || l.toLowerCase().includes(q.search.toLowerCase())).slice(0, q.limit ?? 15) }));
      },
      readNow: async (_u, site) => { reads.push(site); return "reading"; },
    };
    return { port: () => sites, reads, asked };
  }
  const SWIGGY: SiteOrders = {
    site: "swiggy.com", name: "Swiggy", count: 2, readAt: Date.now() - 5 * 60_000, outcome: "learned",
    lines: ["21 Nov 2026, 8:40 pm · Behrouz Biryani: Chicken Dum Biryani · ₹458", "19 Nov 2026, 1:15 pm · Truffles: Cheese Burger, Fries · ₹386"],
  };

  it("is told their latest orders on each site, and never to say it cannot see them", async () => {
    const model = brain(() => "Behrouz on the 21st.");
    await ask(port({ orders: [SWIGGY] }).port, model, "what did I order last on swiggy?");
    const user = model.of("bot.run")[0]!.user;
    expect(user).toContain("Behrouz Biryani: Chicken Dum Biryani · ₹458");
    expect(user).toContain("Swiggy (swiggy.com): 2 orders kept");
    expect(user).toContain(`${SITE}: no orders read yet`);
    expect(user).toContain("never say you cannot see their sites or their order history");
    expect(model.of("bot.run")[0]!.tools.map((t) => t.name)).toContain("site_orders");
  });

  it("searches them with site_orders", async () => {
    const p = port({ orders: [SWIGGY] });
    const model = brain((_x, n) => (n === 0 ? { toolCalls: [toolCall("site_orders", { site: "https://www.swiggy.com/", search: "burger" })] } : "Truffles, on the 19th."));
    await ask(p.port, model, "when did I last get a burger?");
    expect(p.asked.at(-1)).toMatchObject({ site: "swiggy.com", search: "burger" });
    const result = toolSaid(model);
    expect(result).toContain("Truffles: Cheese Burger, Fries");
    expect(result).not.toContain("Behrouz");
  });

  it("on a site with nothing read yet, starts a read and says so", async () => {
    const p = port({ orders: [SWIGGY] });
    const model = brain((_x, n) => (n === 0 ? { toolCalls: [toolCall("site_orders", { site: SITE })] } : "Reading your Myntra orders now."));
    await ask(p.port, model, "what have I bought on myntra?");
    expect(p.reads).toEqual([SITE]);
    expect(toolSaid(model)).toContain("reading their orders page on it now");
  });

  it("a site they are not signed in to is said plainly", async () => {
    const p = port();
    const model = brain((_x, n) => (n === 0 ? { toolCalls: [toolCall("site_orders", { site: "ajio.com" })] } : "You haven't connected Ajio."));
    await ask(p.port, model, "my ajio orders?");
    expect(p.reads).toEqual([]);
    expect(toolSaid(model)).toContain("not signed in to ajio.com");
  });
});
