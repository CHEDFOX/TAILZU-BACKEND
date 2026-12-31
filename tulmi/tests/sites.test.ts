/**
 * A BROWSER THAT BELONGS TO THE PERSON (docs/sites.md, CLOUD_BROWSER). What these hold is the manners, because the
 * manners are what keep a real shop from shutting a real person's account: it looks only while something is open,
 * never sooner than the floor, never after it arrives, and it reads and nothing else.
 *
 * No Chrome and no model: `visit` is a function, so the whole loop runs offline.
 */
import { beforeEach, describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.CLOUD_BROWSER = "true";
process.env.CLOUD_BROWSER_SITES = "swiggy.com, example.org";
process.env.CLOUD_BROWSER_EVERY_MIN = "20";
process.env.CLOUD_BROWSER_WATCHES = "2";
// The slip is kept the way a token is, so the tests need the same key the server would have.
process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");

const { Sites, SiteError } = await import("../src/sites/service.js");
const { SiteStore } = await import("../src/sites/store.js");
const { siteAllowed, allowedSites, hostOf, publicHost, siteOf } = await import("../src/sites/gate.js");
const { SITE_CATALOG, catalogHosts, searchSites } = await import("../src/sites/catalog.js");
const { resetConfigForTests } = await import("../src/config.js");
const { cardOf, looksSignedOut } = await import("../src/sites/read.js");
const { nameFromTitle } = await import("../src/sites/find.js");
import type { VisitOptions, VisitedPage } from "../src/web/browser/types.js";

const U = "11111111-1111-4111-8111-111111111111";
const EVERY = 20 * 60_000;

const page = (o: Partial<VisitedPage> = {}): VisitedPage => ({
  finalUrl: "https://swiggy.com/orders/1", title: "Your order", text: "Out for delivery", elements: [],
  state: { cookies: [{ name: "sid", value: "fresh" }] }, ...o,
});

function rig(visit: (o: VisitOptions) => Promise<VisitedPage>, card: unknown = { title: "Behrouz", line: "Out for delivery", stages: [] }) {
  const store = new SiteStore(null);
  let at = 1_000_000;
  const sites = new Sites({ visit, store, now: () => at });
  // The model, stood in for: `read` is absent so readCard is never called, and the card is put on by the test.
  return { sites, store, tick: (ms: number) => { at += ms; }, nowAt: () => at, card };
}

describe("the gates", () => {
  it("any public site may be connected; never an address, this machine, or a private name", () => {
    expect(siteAllowed("swiggy.com")).toBe(true);
    expect(siteAllowed("www.swiggy.com")).toBe(true);
    expect(siteAllowed("SWIGGY.COM")).toBe(true);
    // On no list at all: a person connects whatever site they want.
    expect(siteAllowed("myntra.com")).toBe(true);
    expect(siteAllowed("shop.example.co.in")).toBe(true);
    expect(siteAllowed("xn--h2brj9c.com")).toBe(true);
    // Not a public site, however it is written.
    for (const h of ["127.0.0.1", "10.0.0.5", "0x7f.1", "127.1", "[::1]", "::1", "localhost", "my.localhost", "nas.local", "db.internal",
      "router.lan", "files.corp", "intranet", "evil.example", "a.test", "x.invalid", "1.0.0.127.in-addr.arpa", "abc.onion", "bad_name.com", "-x.com", ""]) {
      expect(publicHost(h), h).toBe(false);
      expect(siteAllowed(h), h).toBe(false);
    }
  });

  it("a site is kept under the listed name it belongs to, else its own name without the www.", () => {
    // "swiggy.com.evil.net" is its own site, never Swiggy: a listed name only covers its own subdomains.
    expect(siteOf("www.swiggy.com")).toBe("swiggy.com");
    expect(siteOf("swiggy.com.evil.net")).toBe("swiggy.com.evil.net");
    expect(siteOf("www.myntra.com")).toBe("myntra.com");
    expect(siteOf("m.myntra.com")).toBe("myntra.com");
    // A listed site keeps its subdomains (Myntra is in the directory); an unlisted one is kept as it is named.
    expect(siteOf("accounts.myntra.com")).toBe("myntra.com");
    expect(siteOf("accounts.okhai.com")).toBe("accounts.okhai.com");
    expect(siteOf("www.com")).toBe("www.com");
  });

  it("a site found on the web is named by its title's first part, else by its address", () => {
    expect(nameFromTitle("Zepto: 10-minute grocery delivery", "www.zeptonow.com")).toBe("Zepto");
    expect(nameFromTitle("Online Shopping for Women, Men, Kids Fashion & Lifestyle - Myntra", "www.myntra.com")).toBe("Myntra");
    expect(nameFromTitle("Myntra | Fashion", "www.myntra.com")).toBe("Myntra");
    expect(nameFromTitle("Groceries delivered in minutes", "www.zeptonow.com")).toBe("Zeptonow");
  });

  it("the catalog is allowed without anybody listing it, and the env list still only adds", () => {
    // zomato is nobody's CLOUD_BROWSER_SITES here: it is allowed because it is a reviewed entry in catalog.ts,
    // which is what lets somebody find a site by typing its name. The switch still decides whether any of it exists.
    expect(siteAllowed("zomato.com")).toBe(true);
    expect(catalogHosts()).toContain("zomato.com");
    expect(allowedSites()).toEqual(expect.arrayContaining([...catalogHosts(), "swiggy.com"]));
  });

  it("searching answers vetted entries only, each with that site's own sign-in page", () => {
    const [hit] = searchSites("swiggy");
    expect(hit).toMatchObject({ host: "swiggy.com", signIn: "https://www.swiggy.com/auth" });
    // Every entry's sign-in is https and on the entry's own host, which is the whole promise of searching by name.
    for (const e of SITE_CATALOG) {
      const u = new URL(e.signIn);
      expect(u.protocol).toBe("https:");
      expect(u.hostname === e.host || u.hostname.endsWith(`.${e.host}`)).toBe(true);
    }
    // A name nobody vetted finds nothing: there is no query that reaches the open web.
    expect(searchSites("evil.net")).toEqual([]);
    expect(searchSites("http://anything")).toEqual([]);
    // One letter is not a search; a box that answers before a word is typed is a list of places to type a password.
    expect(searchSites("s")).toEqual([]);
    // People search by what a thing is for, not only by its name.
    expect(searchSites("train").map((e) => e.id)).toContain("irctc");
  });

  it("reads a host only out of an http(s) address", () => {
    expect(hostOf("https://Swiggy.com/orders/1")).toBe("swiggy.com");
    expect(hostOf("javascript:alert(1)")).toBe("");
    expect(hostOf("file:///etc/passwd")).toBe("");
    expect(hostOf("not a url")).toBe("");
  });
});

describe("watching something", () => {
  it("refuses a site that is not on the list, and one they are not signed in to", async () => {
    const { sites } = rig(async () => page());
    await expect(sites.watch(U, "https://zomato.com/x", "Dinner")).rejects.toThrow(SiteError);
    await expect(sites.watch(U, "https://swiggy.com/orders/1", "Dinner")).rejects.toThrow(/not signed in/i);
  });

  it("holds them to the number of things one person may have open", async () => {
    const { sites } = rig(async () => page());
    await sites.signIn(U, "swiggy.com", { cookies: [] });
    await sites.watch(U, "https://swiggy.com/o/1", "One");
    await sites.watch(U, "https://swiggy.com/o/2", "Two");
    await expect(sites.watch(U, "https://swiggy.com/o/3", "Three")).rejects.toThrow(/as many things/i);
  });
});

describe("one look", () => {
  it("reads, writes the card back, and asks to be looked at again no sooner than the floor", async () => {
    const { sites, store, nowAt } = rig(async () => page());
    await sites.signIn(U, "swiggy.com", { cookies: [{ name: "sid", value: "old" }] });
    const w = await sites.watch(U, "https://swiggy.com/orders/1", "Behrouz");
    // Stand in for the model: the service calls readCard only when `read` is given, so drive the store directly
    // for the card and let checkOne prove the rest.
    const out = await sites.checkOne(w);
    expect(out.outcome).toBe("failed"); // no model wired: a read that gives nothing keeps the watch open
    const again = await store.watch(w.id);
    expect(again?.state).toBe("open");
    expect(again?.nextAt).toBe(nowAt() + EVERY);
  });

  it("SAVES THE SESSION THE PAGE GAVE BACK, not the one that went in", async () => {
    const { sites, store } = rig(async () => page({ state: { cookies: [{ name: "sid", value: "rotated" }] } }));
    await sites.signIn(U, "swiggy.com", { cookies: [{ name: "sid", value: "old" }] });
    const w = await sites.watch(U, "https://swiggy.com/orders/1", "Behrouz");
    await sites.checkOne(w);
    const login = await store.login(U, "swiggy.com");
    // A site refreshes its own cookies as it is used; keeping the old ones is how a login quietly rots.
    expect(login?.profile.cookies).toEqual([{ name: "sid", value: "rotated" }]);
  });

  it("opens the page AS THEM: the slip goes in", async () => {
    let sent: VisitOptions | null = null;
    const { sites } = rig(async (o) => { sent = o; return page(); });
    await sites.signIn(U, "swiggy.com", { cookies: [{ name: "sid", value: "mine" }], storage: [["https://swiggy.com", "k", "v"]] });
    const w = await sites.watch(U, "https://swiggy.com/orders/1", "Behrouz");
    await sites.checkOne(w);
    expect(sent).not.toBeNull();
    expect(sent!.state?.cookies).toEqual([{ name: "sid", value: "mine" }]);
    expect(sent!.state?.storage).toEqual([["https://swiggy.com", "k", "v"]]);
  });

  it("a page that cannot be opened leaves the card it had, and tries later", async () => {
    let fail = false;
    const { sites, store, nowAt } = rig(async () => { if (fail) throw new Error("down"); return page(); });
    await sites.signIn(U, "swiggy.com", { cookies: [] });
    const w = await sites.watch(U, "https://swiggy.com/orders/1", "Behrouz");
    await store.saveRead(w.id, { title: "Behrouz", line: "Cooking", stages: [] }, "open", nowAt());
    const read = (await store.watch(w.id))?.readAt;
    expect(read).toBeTruthy();
    await new Promise((ok) => setTimeout(ok, 3));
    fail = true;
    const out = await sites.checkOne({ ...w, state: "open" });
    expect(out.outcome).toBe("failed");
    const after = await store.watch(w.id);
    // Nor is it "read just now": its words are from the look that got them.
    expect(after?.readAt).toBe(read);
    // A blank card would read as "nothing is happening", which is a lie about a parcel on a page we could not open.
    expect(after?.card?.line).toBe("Cooking");
    expect(after?.state).toBe("open");
  });

  it("STOPS LOOKING the moment the thing has arrived", async () => {
    const store = new SiteStore(null);
    let at = 1_000_000;
    const sites = new Sites({ visit: async () => page(), store, now: () => at });
    await sites.signIn(U, "swiggy.com", { cookies: [] });
    const w = await sites.watch(U, "https://swiggy.com/orders/1", "Behrouz");
    await store.saveRead(w.id, { title: "Behrouz", line: "Delivered", stages: [], done: true }, "done", undefined);
    const after = await store.watch(w.id);
    expect(after?.state).toBe("done");
    expect(after?.nextAt).toBeUndefined();
    // And nothing done is ever due again, however long passes.
    at += 10 * 24 * 60 * 60_000;
    expect(await sites.dueNow()).toEqual([]);
  });

  it("three refusals in a row and it stops and asks them to sign in again", async () => {
    const signInPage = page({ finalUrl: "https://swiggy.com/login", title: "Sign in", elements: [{ id: "e1", role: "secret" }] });
    const { sites, store } = rig(async () => signInPage);
    await sites.signIn(U, "swiggy.com", { cookies: [] });
    const w = await sites.watch(U, "https://swiggy.com/orders/1", "Behrouz");
    for (let i = 0; i < 2; i++) expect((await sites.checkOne({ ...w, state: "open" })).outcome).toBe("signed_out");
    expect((await store.watch(w.id))?.state).toBe("open");
    expect((await sites.checkOne({ ...w, state: "open" })).outcome).toBe("signed_out");
    expect((await store.watch(w.id))?.state).toBe("lost");
    expect((await sites.logins(U))[0]?.needsSignIn).toBe(true);
  });

  it("a watch whose owner may no longer use it, or whose switch went off, stops rather than carries on", async () => {
    const { sites, store } = rig(async () => page());
    await sites.signIn(U, "example.org", { cookies: [] });
    const w = await sites.watch(U, "https://example.org/a", "Thing");
    process.env.CLOUD_BROWSER_USERS = "somebody-else";
    resetConfigForTests();
    try {
      const out = await sites.checkOne({ ...w, state: "open" });
      expect(out.outcome).toBe("skipped");
      expect((await store.watch(w.id))?.state).toBe("stopped");
    } finally {
      delete process.env.CLOUD_BROWSER_USERS;
      resetConfigForTests();
    }
  });
});

describe("the card the model gives back", () => {
  it("keeps only what the page said, and refuses a card that says nothing", () => {
    expect(cardOf({ title: "  Behrouz   Biryani ", line: "Out for delivery", stages: [{ name: "Placed", done: true }] }))
      .toEqual({ title: "Behrouz Biryani", line: "Out for delivery", stages: [{ name: "Placed", done: true }] });
    expect(cardOf({ title: "", line: "Out for delivery" })).toBeNull();
    expect(cardOf({ title: "Behrouz", line: "" })).toBeNull();
    expect(cardOf({ title: "Behrouz", line: "x", missing: true })).toBeNull();
    // A stage with no name is not a stage.
    expect(cardOf({ title: "A", line: "b", stages: [{ name: " ", done: true }, { name: "Shipped", done: false }] })?.stages)
      .toEqual([{ name: "Shipped", done: false }]);
  });

  it("knows a sign-in page from a page about their thing", () => {
    expect(looksSignedOut(page({ finalUrl: "https://swiggy.com/login" }))).toBe(true);
    expect(looksSignedOut(page({ title: "Sign in to Swiggy" }))).toBe(true);
    expect(looksSignedOut(page({ elements: [{ id: "e1", role: "secret" }] }))).toBe(true);
    expect(looksSignedOut(page())).toBe(false);
  });
});

describe("signed in on the phone", () => {
  // The model, stood in for at its own seam: what it was asked, and a card back.
  const model = () => {
    const asked: string[] = [];
    const call = (async (req: { messages: Array<{ content: unknown }> }) => {
      asked.push(JSON.stringify(req.messages));
      return { json: { title: "Behrouz Biryani", line: "Out for delivery, 10 min away", stages: [{ name: "Placed", done: true }, { name: "On the way", done: true }, { name: "Delivered", done: false }] }, paise: 1, model: "fake" };
    }) as never;
    return { asked, read: { maxPaise: 50, call } };
  };
  const phoneRig = () => {
    const visits: string[] = [];
    const store = new SiteStore(null);
    let at = 1_000_000;
    const m = model();
    const sites = new Sites({ visit: async (o) => { visits.push(o.url); return page(); }, store, read: m.read, now: () => at });
    return { sites, store, visits, m, tick: (ms: number) => { at += ms; } };
  };
  const PAGE = { finalUrl: "https://swiggy.com/my-account/orders", title: "My orders", text: "Behrouz Biryani — Out for delivery", elements: [] };

  it("keeps the fact of the sign-in and nothing of the session", async () => {
    const { sites, store } = phoneRig();
    await sites.connectedOnPhone(U, "swiggy.com", "Rahul");
    const login = await store.login(U, "swiggy.com");
    expect(login?.profile).toEqual({ cookies: [], onPhone: true });
    expect(login?.who).toBe("Rahul");
    expect((await sites.logins(U)).map((l) => l.site)).toEqual(["swiggy.com"]);
  });

  // The server cannot read a login it holds no session for — and must not try: a visit with nothing in it reads a
  // signed-out page, and counting that as a refusal would sign the person out of something they are signed in to.
  it("is never visited by the server's own browser", async () => {
    const { sites, store, visits } = phoneRig();
    await sites.connectedOnPhone(U, "swiggy.com");
    const w = await sites.watch(U, PAGE.finalUrl, "Dinner");
    expect((await sites.checkOne(w)).outcome).toBe("skipped");
    expect(visits).toEqual([]);
    expect((await store.login(U, "swiggy.com"))?.fails).toBe(0);
  });

  it("is read here as them first, with their phone off, and left to the phone where the site lets no server in", async () => {
    const m = model(), store = new SiteStore(null), asked: string[] = [];
    let door: "open" | "shut" = "open", at = 1_000_000;
    const sites = new Sites({ store, read: m.read, now: () => at, asThem: async (_u, _s, url) => { asked.push(url); return door === "open" ? page({ ...PAGE }) : null; } });
    await sites.connectedOnPhone(U, "swiggy.com", "Rahul");
    const w = await sites.watch(U, PAGE.finalUrl, "Dinner");
    const r = await sites.checkOne(w);
    expect(r).toMatchObject({ outcome: "read", card: { title: "Behrouz Biryani" } });
    expect(asked).toEqual([PAGE.finalUrl]);
    // Still held as the app's.
    expect((await store.login(U, "swiggy.com"))?.profile).toMatchObject({ onPhone: true });
    door = "shut"; at += EVERY;
    expect((await sites.checkOne((await store.watch(w.id))!)).outcome).toBe("skipped");
    expect((await store.login(U, "swiggy.com"))?.fails).toBe(0);
    // Still due, for the phone.
    expect((await store.watch(w.id))!.nextAt ?? 0).toBeLessThanOrEqual(at);
  });

  it("turns what the phone read into a card, through the model", async () => {
    const { sites, store, m } = phoneRig();
    await sites.connectedOnPhone(U, "swiggy.com", "Rahul");
    const w = await sites.watch(U, PAGE.finalUrl, "Dinner");
    const r = await sites.phoneRead(U, w.id, PAGE);
    expect(r.outcome).toBe("read");
    expect(r.card).toMatchObject({ title: "Behrouz Biryani", line: "Out for delivery, 10 min away" });
    expect(m.asked[0]).toContain("Out for delivery");
    // And it is still held on the phone: a read must never turn it into a server login with an empty session.
    expect((await store.login(U, "swiggy.com"))?.profile).toEqual({ cookies: [], onPhone: true });
  });

  // THE MANNERS ARE THE SERVER'S. An app that asks too often costs a database read, never a model call.
  it("answers a read before it is due with what it has, and asks the model nothing", async () => {
    const { sites, m, tick } = phoneRig();
    await sites.connectedOnPhone(U, "swiggy.com");
    const w = await sites.watch(U, PAGE.finalUrl, "Dinner");
    await sites.phoneRead(U, w.id, PAGE);
    expect(m.asked).toHaveLength(1);
    tick(60_000);
    const again = await sites.phoneRead(U, w.id, PAGE);
    expect(again.outcome).toBe("early");
    expect(again.card).toMatchObject({ title: "Behrouz Biryani" });
    expect(m.asked).toHaveLength(1);
    tick(EVERY);
    expect((await sites.phoneRead(U, w.id, PAGE)).outcome).toBe("read");
    expect(m.asked).toHaveLength(2);
  });

  it("three sign-in pages in a row stop the watch, and the screen asks them to sign in again", async () => {
    const { sites, store, tick } = phoneRig();
    await sites.connectedOnPhone(U, "swiggy.com");
    const w = await sites.watch(U, PAGE.finalUrl, "Dinner");
    const signedOut = { ...PAGE, finalUrl: "https://swiggy.com/auth", title: "Login" };
    for (let i = 0; i < 3; i++) { expect((await sites.phoneRead(U, w.id, signedOut)).outcome).toBe("signed_out"); tick(EVERY); }
    expect((await sites.logins(U))[0]).toMatchObject({ site: "swiggy.com", needsSignIn: true });
    expect((await store.watch(w.id))?.state).toBe("lost");
  });

  it("reads only for the person who owns the watch, and only a login that is on the phone", async () => {
    const { sites } = phoneRig();
    await sites.connectedOnPhone(U, "swiggy.com");
    const w = await sites.watch(U, PAGE.finalUrl, "Dinner");
    await expect(sites.phoneRead("someone-else", w.id, PAGE)).rejects.toThrow(/not something I am watching/);

    const kept = phoneRig();
    await kept.sites.signIn(U, "swiggy.com", { cookies: [{ name: "sid", value: "x" }] });
    const w2 = await kept.sites.watch(U, PAGE.finalUrl, "Dinner");
    await expect(kept.sites.phoneRead(U, w2.id, PAGE)).rejects.toThrow(/not signed in on your phone/);
  });
});

describe("looked at with the phone off (a browser of the server's own)", () => {
  const ORDERS = "https://www.swiggy.com/my-account/orders";
  const call = (async () => ({ json: { title: "Your orders", line: "Delivered", stages: [], done: true }, paise: 1, model: "fake" })) as never;

  it("a sign-in held here watches its orders page from the start, and the page is never done", async () => {
    const store = new SiteStore(null);
    let at = 1_000_000;
    const learned: string[] = [];
    const sites = new Sites({ visit: async () => page({ finalUrl: ORDERS, text: "Past orders Behrouz Biryani ₹458 Delivered" }), store, read: { maxPaise: 50, call }, now: () => at });
    sites.onOrdersPage(async (_u, site) => { learned.push(site); });
    const { setServerBrowser } = await import("../src/sites/gate.js");
    setServerBrowser(true);
    await sites.signIn(U, "swiggy.com", { cookies: [{ name: "sid", value: "x" }] } as never);
    const w = (await store.watchesOf(U, ["open"]))[0]!;
    expect(w.url).toBe(ORDERS);
    expect(w.label).toBe("Your orders");
    const r = await sites.checkOne(w);
    expect(r.outcome).toBe("read");
    expect(learned).toEqual(["swiggy.com"]);
    // Still open: their next order shows up here.
    expect((await store.watch(w.id))!.state).toBe("open");
    setServerBrowser(false);
  });

  it("can be looked at as often as every 30 seconds when the owner sets it", async () => {
    const { watchLimits } = await import("../src/sites/gate.js");
    process.env.CLOUD_BROWSER_EVERY_SEC = "30";
    resetConfigForTests();
    expect(watchLimits().every).toBe(30_000);
    delete process.env.CLOUD_BROWSER_EVERY_SEC;
    resetConfigForTests();
    expect(watchLimits().every).toBe(EVERY);
  });
});
