/**
 * WHAT X0 KNOWS OF A SITE, ON THE SCREENS (experience/bots/screens/sites/dossier.ts, forYou.ts, sites.ts; docs/site-portrait.md).
 *
 * The things worth holding here: what a site wrote is cleaned before it is drawn (a name, a price, an address), the card
 * is facts and nothing else, a screen never draws more than two unseen reads however many are due, and a phone that cannot
 * draw a site, or a server that cannot say what a site is, gets the screens as they were.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps } = await import("../src/experience/bots/fixtures.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { resetConfigForTests } = await import("../src/config.js");
const { cleanDossier, cleanReaders, cleanGroups, onCard, payWords, checkedWords, traceReaders, loadDossiers, loadTrace } = await import("../src/experience/bots/screens/sites/dossier.js");
const { unseenReaders } = await import("../src/experience/bots/screens/sites/forYou.js");
const { connectedSite, connectedGroups, groupedSites } = await import("../src/experience/bots/screens/sites.js");
const { dossierRead } = await import("../src/sites/dossier/phone.js");
import type { DossierView } from "../src/sites/dossier/types.js";
import type { Node } from "../../shared/types/sdui.js";

const IST = 330;
const U = "aaaaaaaa-0000-4000-8000-000000000001";
const KEY = Buffer.alloc(32, 9).toString("base64");
const API = "/v1/botsapp/bots/sites";
const PHONE = ["BotsKit", "BotsMotion", "BotMoments", "BotStage", "LiveWords", "VoiceLive", "DoubleTap", "KitExtras", "ActionParams", "AskStream", "BotCall", "PersonBot", "PushButton", "SiteView", "SiteViewWait"];
const DAY = 86_400_000;

beforeEach(() => {
  vi.stubEnv("CLOUD_BROWSER", "true");
  vi.stubEnv("CONNECTOR_TOKEN_KEY", KEY);
  resetConfigForTests();
});
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });

const AMAZON: DossierView = {
  site: "amazon.in", name: "Amazon", category: "shopping", kind: "shopping", signedIn: true, canSearch: true, readAt: Date.now() - 3_600_000,
  deliversTo: "Home · Koramangala, Bengaluru", pays: ["cod", "upi", "card"],
  saved: [{ name: "Headphones" }, { name: "Kindle" }, { name: "Bulb" }, { name: "Pot" }], cart: [{ name: "Charger", price: 1299 }],
  places: [{ kind: "orders", label: "Orders", url: "https://www.amazon.in/orders" }, { kind: "help", label: "Help", url: "https://www.amazon.in/help" }],
};
const texts = (root: Node): string[] => walk(root).filter((n) => n.type === "Text").map((n) => String(n.props?.content ?? ""));
const siteViews = (root: Node): Node[] => walk(root).filter((n) => n.type === "SiteView");

async function draw(screenId: string, o: { params?: Record<string, string>; api: Record<string, unknown>; can?: string[]; client?: "phone" | "desktop" }) {
  const s = await buildBotsScreen({
    screenId, client: o.client ?? "phone", params: o.params ?? {}, tzOffsetMinutes: IST, user: { id: U, name: "Rahul" },
    can: new Set(o.can ?? PHONE), desk: { pages: o.client === "desktop", notes: false },
  }, fakeDeps({ api: o.api }));
  expect(lintTree(s.root!)).toEqual([]);
  return { s, texts: texts(s.root!), views: siteViews(s.root!) };
}

describe("a site's dossier, cleaned", () => {
  it("keeps what is true of it and drops what a site could make hostile", () => {
    const d = cleanDossier({
      site: "Amazon.in", name: "x".repeat(5000), category: "shopping", kind: "shopping", signedIn: true, canSearch: true, readAt: "yesterday",
      deliversTo: "y".repeat(5000), pays: ["cod", "upi", "bitcoin", "upi"],
      saved: [{ name: "n".repeat(5000), price: "free" }, { name: "", price: 5 }, { name: "Kindle", price: 13999 }, 7],
      places: [
        { kind: "cart", label: "Cart", url: "javascript:alert(1)" }, { kind: "orders", label: "Orders", url: "http://www.amazon.in/orders" },
        { kind: "help", label: "Help", url: "https://evil.example/help" }, { kind: "returns", label: "Returns", url: "https://www.amazon.in/returns" },
      ],
    })!;
    expect(d.site).toBe("amazon.in");
    expect(d.name.length).toBe(60);
    expect(d.deliversTo!.length).toBe(120);
    expect(d.pays).toEqual(["cod", "upi"]);
    expect(d.saved!.map((s) => s.name.length)).toEqual([80, 6]);
    expect(d.saved![0]).not.toHaveProperty("price");
    expect(d.saved![1]).toMatchObject({ price: 13999 });
    expect(d.places).toEqual([{ kind: "returns", label: "Returns", url: "https://www.amazon.in/returns" }]);
    expect(d).not.toHaveProperty("readAt");
  });

  it("is nothing when it names no site, and an unknown category is drawn as unknown", () => {
    expect(cleanDossier(null)).toBeUndefined();
    expect(cleanDossier({ name: "x" })).toBeUndefined();
    expect(cleanDossier({ site: "a.com", category: "<b>", kind: "nope" })).toMatchObject({ category: "unknown", kind: "other" });
  });

  it("reads a page due only at an address on the site, for a page there is", () => {
    expect(cleanReaders([
      { site: "amazon.in", page: "cart", url: "https://www.amazon.in/cart" },
      { site: "amazon.in", page: "cart", url: "javascript:alert(1)" },
      { site: "amazon.in", page: "wishes", url: "https://www.amazon.in/x" },
      { site: "amazon.in", page: "home", url: "https://evil.example/" },
      "x", null,
    ])).toEqual([{ site: "amazon.in", page: "cart", url: "https://www.amazon.in/cart" }]);
    expect(cleanReaders({})).toEqual([]);
  });

  it("groups as the server did, with a heading of its own when the server's is not a title", () => {
    const g = cleanGroups([{ category: "food", title: "", sites: [{ site: "swiggy.com" }] }, { category: "shopping", title: "Shops", sites: [{ nope: 1 }] }, 4]);
    expect(g).toEqual([{ category: "food", title: "Food", sites: [expect.objectContaining({ site: "swiggy.com" })] }]);
  });
});

describe("the loads", () => {
  it("read nothing with sites off, and fall back to nothing when the route fails", async () => {
    const calls: Array<{ method: string; path: string }> = [];
    vi.stubEnv("CLOUD_BROWSER", "false");
    resetConfigForTests();
    expect(await loadTrace(fakeDeps({ calls }), U)).toEqual([]);
    expect(await loadDossiers(fakeDeps({ calls }), U)).toBeUndefined();
    expect(calls).toEqual([]);
    vi.stubEnv("CLOUD_BROWSER", "true");
    resetConfigForTests();
    expect(await loadTrace(fakeDeps({ api: {} }), U)).toEqual([]);
    expect(await loadDossiers(fakeDeps({ api: {} }), U)).toBeUndefined();
    expect(await loadDossiers(fakeDeps({ api: { [`GET ${API}/dossiers`]: { groups: [], readers: [] } } }), U)).toBeUndefined();
  });
});

describe("On {Site}", () => {
  it("says what is known and nothing else, a fact to a row", () => {
    const t = texts(col(onCard(AMAZON, false)));
    expect(t).toContain("On Amazon");
    expect(t).toEqual(expect.arrayContaining(["Delivers to", "Home · Koramangala, Bengaluru", "Ways to pay", "Cash on delivery, UPI, card", "Saved", "4 · Headphones, Kindle, Bulb", "In your cart", "Charger"]));
    // The card was checked minutes ago: "today", or "yesterday" in the first minutes after midnight UTC.
    expect(t.some((x) => x === "Checked today" || x === "Checked yesterday")).toBe(true);
    expect(t).toContain("I know where your orders and help are");
    expect(t.join(" ")).not.toMatch(/taste|likes|favourite/i);
  });

  it("has no row for a fact it does not have", () => {
    const t = texts(col(onCard({ ...AMAZON, saved: [], cart: [], pays: [], places: [], deliversTo: "Home" } as DossierView & { saved: never[] }, false)));
    expect(t).toContain("Delivers to");
    expect(t).not.toContain("Saved");
    expect(t).not.toContain("In your cart");
    expect(t).not.toContain("Ways to pay");
    expect(t).not.toContain("Mapped");
  });

  it("with nothing known, one grey line while pages are due, and no card once none are", () => {
    const empty: DossierView = { site: "myntra.com", name: "Myntra", category: "fashion", kind: "shopping", signedIn: true, canSearch: false };
    expect(texts(col(onCard(empty, true)))).toEqual(["On Myntra", "Learning this site…"]);
    expect(onCard(empty, false)).toEqual([]);
    expect(onCard(undefined, true)).toEqual([]);
  });

  it("names the ways to pay in plain words, and the day it was looked at", () => {
    expect(payWords(["cod", "upi", "card", "netbanking", "giftcard"])).toBe("Cash on delivery, UPI, card, net banking, gift card");
    const now = Date.UTC(2026, 11, 8, 12);
    expect(checkedWords(now - 1000, now)).toBe("Checked today");
    expect(checkedWords(now - DAY, now)).toBe("Checked yesterday");
    expect(checkedWords(now - 3 * DAY, now)).toBe("Checked 3 days ago");
  });

  it("draws long names held to a line's worth", () => {
    const t = texts(col(onCard({ ...AMAZON, cart: [{ name: "c".repeat(5000) }] }, false)));
    expect(t.some((x) => x.length === 40 && x.endsWith("…"))).toBe(true);
  });
});

const col = (children: Node[]): Node => ({ type: "Stack", children });

describe("the unseen reads", () => {
  const trace = (n: number) => Array.from({ length: n }, (_, i) => ({ site: `shop${i}.com`, page: "home" as const, url: `https://www.shop${i}.com/` }));
  const hist = (n: number) => Array.from({ length: n }, (_, i) => ({ site: `food${i}.com`, url: `https://www.food${i}.com/orders` }));
  const ctx = (can = PHONE) => ({ client: "phone", can: new Set(can) }) as never;

  it("are never more than two on a screen, the orders pages first", () => {
    const nodes = unseenReaders(ctx(), { history: hist(1), trace: trace(5) });
    expect(nodes.map((n) => n.props?.site)).toEqual(["food0.com", "shop0.com"]);
    expect(unseenReaders(ctx(), { history: hist(5), trace: trace(5) })).toHaveLength(2);
    expect(unseenReaders(ctx(), { history: [], trace: trace(5) })).toHaveLength(2);
  });

  it("leave room for what the screen has already drawn", () => {
    expect(unseenReaders(ctx(), { history: hist(2), trace: trace(2), used: 1 }).map((n) => n.props?.site)).toEqual(["food0.com"]);
    expect(unseenReaders(ctx(), { history: hist(2), trace: trace(2), used: 2 })).toEqual([]);
  });

  it("post what a page said to the page's own route, and read the screen again unless it is quiet", () => {
    const [loud] = traceReaders(ctx(), trace(1));
    expect(loud!.on).toMatchObject({ onResult: { method: "POST", path: `${API}/dossier/shop0.com/read/home`, body: "$event", onSuccess: { kind: "refresh" } } });
    const [quiet] = traceReaders(ctx(), trace(1), { quiet: true });
    expect((quiet!.on as { onResult: Record<string, unknown> }).onResult).not.toHaveProperty("onSuccess");
    expect(loud!.props).toMatchObject({ mode: "read", url: "https://www.shop0.com/", site: "shop0.com", hosts: ["shop0.com"] });
    expect(loud!.props!.scripts).toMatchObject({ read: dossierRead("shop0.com", "home", { wait: true }) });
  });

  it("draw nothing on a build that cannot draw a site", () => {
    expect(traceReaders(ctx(["BotsKit"]), trace(2))).toEqual([]);
  });
});

describe("the site's page (bots.site.portrait)", () => {
  const dossier = (d: DossierView, readers: unknown[] = []) => ({ [`GET ${API}/dossier/${d.site}`]: { dossier: d, readers } });

  it("carries the On card and reads the pages due, two at a time, reading the page again as each lands", async () => {
    const due = [1, 2, 3].map((i) => ({ site: "amazon.in", page: "home", url: `https://www.amazon.in/p${i}` }));
    const r = await draw("bots.site.portrait", { params: { site: "amazon.in" }, api: dossier(AMAZON, due) });
    expect(r.texts).toContain("On Amazon");
    expect(r.views).toHaveLength(2);
    for (const v of r.views) expect(v.on).toMatchObject({ onResult: { onSuccess: { kind: "refresh" } } });
  });

  it("says it is learning the site when nothing is known and a page is due", async () => {
    const empty: DossierView = { site: "myntra.com", name: "Myntra", category: "fashion", kind: "shopping", signedIn: true, canSearch: false };
    const r = await draw("bots.site.portrait", { params: { site: "myntra.com" }, api: dossier(empty, [{ site: "myntra.com", page: "home", url: "https://www.myntra.com/" }]) });
    expect(r.texts).toEqual(expect.arrayContaining(["On Myntra", "Learning this site…"]));
    expect(r.views).toHaveLength(1);
  });

  it("on a window or an older phone draws the card and reads nothing", async () => {
    const r = await draw("bots.site.portrait", { params: { site: "amazon.in" }, client: "desktop", can: ["BotsKit"], api: dossier(AMAZON, [{ site: "amazon.in", page: "home", url: "https://www.amazon.in/" }]) });
    expect(r.texts).toContain("On Amazon");
    expect(r.views).toEqual([]);
  });

  it("is the old page, 'Nothing to show', when neither a portrait nor a dossier came back", async () => {
    const r = await draw("bots.site.portrait", { params: { site: "amazon.in" }, api: {} });
    expect(r.texts).toContain("Nothing to show");
  });
});

describe("connected sites by what they are", () => {
  const logins = [{ site: "swiggy.com", onPhone: true }, { site: "amazon.in" }, { site: "bescom.co.in", who: "9845" }];
  const groups = cleanGroups([
    { category: "food", title: "Food", sites: [{ site: "swiggy.com", category: "food" }] },
    { category: "shopping", title: "Shopping", sites: [{ site: "amazon.in", category: "shopping" }] },
  ]);

  it("lists them under the groups' titles, a site the groups miss under Other", () => {
    expect(groupedSites(logins, groups).map((g) => [g.title, g.rows.map((r) => r.login.site)])).toEqual([
      ["Food", ["swiggy.com"]], ["Shopping", ["amazon.in"]], ["Other", ["bescom.co.in"]],
    ]);
  });

  it("falls back to today's one flat list when the groups are not there", () => {
    expect(groupedSites(logins, undefined)).toEqual([{ rows: logins.map((login) => ({ login })) }]);
    expect(groupedSites([], groups)).toEqual([]);
    const flat = connectedGroups(logins, undefined, () => ({ type: "Text" }));
    expect(flat).toHaveLength(1);
  });

  it("says on each row what the site is, and nothing new without it", () => {
    const c = { client: "phone", can: new Set(PHONE) } as never;
    expect(connectedSite(c, logins[0]!, groups[0]!.sites[0]).sub).toBe("Food delivery");
    expect(connectedSite(c, logins[2]!, undefined).sub).toBe("9845");
    expect(connectedSite(c, logins[0]!).sub).toBe("Signed in on all your devices");
  });

  it("draws a section to each group", () => {
    const nodes = connectedGroups(logins, groups, (l) => ({ type: "Text", props: { content: l.site } }));
    expect(nodes).toHaveLength(3);
  });
});
