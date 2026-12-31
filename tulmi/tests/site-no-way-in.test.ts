/**
 * ANY SITE, LOOKED AT FIRST (docs/sites.md): one with no sign-in, or with no site at the address at all, is said to be so in the search and on the
 * sign-in screen, and nobody is taken to it; and "it has none" is never said of a site that was not seen whole.
 */
import { createRequire } from "node:module";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; process.env.CLOUD_BROWSER = "true"; process.env.CONNECTOR_TOKEN_KEY ||= "a".repeat(64); });

const { nothingIn, speaksOfSignIn, wallIn } = await import("../src/sites/pageSays.js");
const { setSignInFetchForTests, useSiteWalk, wayIn, wayKnown } = await import("../src/sites/signInFind.js");
const { walkToSignIn } = await import("../src/sites/signInWalk.js");
const { leadsNowhere, lookedAt, nowhereNote, nowhereScreen } = await import("../src/sites/noWayIn.js");
const { fromCatalog, typedSites } = await import("../src/sites/find.js");
const { catalogFor } = await import("../src/sites/catalog.js");
const { isSignInPath, resetKnownForTests } = await import("../src/sites/known.js");
const { sitesFor } = await import("../src/sites/offer.js");
import type { SiteHold } from "../src/sites/signInWalk.js";

const site = "chumbak.com";
const page = (body: string, o: { status?: number; url?: string } = {}) => { const r = new Response(body, { status: o.status ?? 200 }); if (o.url) Object.defineProperty(r, "url", { value: o.url }); return r; };
const serve = (pages: Record<string, string>) => async (url: string) => { const at = new URL(url).pathname; return at in pages ? page(pages[at]!, { url }) : page("Not found", { status: 404, url }); };
beforeEach(() => { resetKnownForTests(); setSignInFetchForTests(null); useSiteWalk(null); });
afterEach(() => { setSignInFetchForTests(null); useSiteWalk(null); });

describe("what a front page says of the site", () => {
  const says = (html: string, o: { url?: string; status?: number } = {}) => nothingIn({ site: "thing.in", url: o.url ?? "https://thing.in/", status: o.status ?? 200, html });
  it.each([
    ["sale", `<title>thing.in</title><h1>thing.in is for sale</h1><p>Buy this domain</p>`], ["sale", `<h1>The domain thing.in may be for sale</h1>`], ["sale", `<p>This domain is parked free, courtesy of GoDaddy.com</p>`],
    ["sale", `<script>window.onload=function(){window.location.href="/lander"}</script>`], ["soon", `<title>Thing</title><h1>Coming soon</h1>`], ["soon", `<h1>Our website is under construction</h1>`],
    ["bare", `<title>Welcome to nginx!</title><h1>Welcome to nginx!</h1><p>Further configuration is required.</p>`], ["bare", `<title>Index of /</title><h1>Index of /</h1>`], ["bare", `<title>Apache2 Ubuntu Default Page: It works</title>`],
    ["bare", `<title>Site not found · GitHub Pages</title><p>There isn't a GitHub Pages site here.</p>`],
  ])("%s: %s", (why, html) => expect(says(html, { status: html.includes("GitHub") ? 404 : 200 })).toBe(why));
  it("sent on to where addresses are sold", () => expect(says("<h1>Offers</h1>", { url: "https://www.hugedomains.com/domain_profile.cfm?d=thing" })).toBe("sale"));
  it("a site that says such things of something else is a site", () => {
    const much = "Fresh cotton shirts for every day of the week, made in Jaipur. ".repeat(60);
    for (const h of [`<p>${much}</p><h2>Coming soon: linen</h2>`, `<p>${much}</p><p>This domain is for sale</p>`, `<h1>Flats for sale in Pune</h1><p>2 BHK, ready to move in</p>`, `<div id="root"></div>`, `<p>Access denied</p>`]) expect(says(h), h.slice(-60)).toBeUndefined();
  });
  it("a check for people is not the site", () => {
    expect(wallIn({ title: "Just a moment...", text: "Verify you are human by completing the action below." })).toBe(true);
    expect(wallIn({ title: "Access Denied", text: "You don't have permission to access this server." })).toBe(true);
    expect(wallIn({ title: "Shop", text: "Shirts and shoes" })).toBe(false);
    // Nor is a page that says something broke.
    expect(wallIn({ title: "503 - Service Unavailable Error", text: "We're sorry. An error occurred when we tried to process your request." })).toBe(true);
    expect(wallIn({ title: "Shop", text: "Free delivery. ".repeat(200), url: "https://shop.in/something-went-wrong?from=%2F" })).toBe(true);
    expect(wallIn({ title: "Shop", text: `${"Free delivery. ".repeat(200)} Something went wrong with your order? Call us.`, url: "https://shop.in/" })).toBe(false);
  });
  it("a sign-in spoken of where nobody sees it", () => {
    for (const h of [`{"LOGIN":"Login"}`, `<a href="/account">`, `"loginLinks":[`, `<button>Войти</button>`, `GET_OTP: "Get OTP"`, `signIn: {`]) expect(speaksOfSignIn(h), h).toBe(true);
    for (const h of ["<p>Designing plugins, blogging in Goa</p>", "<h1>Hello</h1>"]) expect(speaksOfSignIn(h), h).toBe(false);
  });
  it("a sign-in's address, and one about signing in", () => {
    for (const p of ["/login", "/users/sign_in", "/account/login", "/customer-login.html", "/Login.action", "/identity/v2/login", "/userlogin.aspx", "/manage-account/login"]) expect(isSignInPath(p), p).toBe(true);
    for (const p of ["/", "/blog/login/", "/2022/07/28/toy-remote-login-server/", "/help/login/reset", "/slides/DesigningTools", "/a-toy-remote-login-server", "/blogging"]) expect(isSignInPath(p), p).toBe(false);
  });
});

/** A browser's page with somebody else's answers: `looks` is what ON_PAGE and pageShape say, one a look, the last from then on. */
const fake = (looks: Array<{ signIn?: boolean; url?: string; text?: string; title?: string; n?: number; hint?: boolean; asks?: boolean; ready?: boolean }>) => {
  let i = -1, closed = 0, t = 0; const ran: string[] = [];
  const hold = (async () => ({
    run: async (js: string) => {
      ran.push(js);
      if (js.startsWith("location.href=")) return undefined;
      const shape = js.includes("signIn: signIn"); if (shape) i = Math.min(i + 1, looks.length - 1);
      const l = looks[Math.max(0, i)]!, url = l.url ?? `https://${site}/`;
      if (shape) return { url, title: "", signIn: l.signIn === true, loginLink: false };
      if (js.includes("places")) return { url, title: l.title ?? "Shop", text: l.text ?? "Things we make by hand in Jaipur. ".repeat(20), n: l.n ?? 20, hint: l.hint === true, asks: l.asks === true, ready: l.ready !== false };
      return { clicked: null };
    }, close: async () => { closed++; },
  })) as unknown as SiteHold;
  return { hold, ran, closed: () => closed, walk: (also?: string[]) => walkToSignIn(site, hold, { ...(also ? { also } : {}), now: () => t, sleep: async (ms) => { t += ms; } }) };
};

describe("looked over in a browser", () => {
  it("a sign-in that comes up is where it is", async () => {
    const f = fake([{}, {}, { signIn: true, url: `https://${site}/my-account` }]);
    expect(await f.walk()).toEqual({ is: "signin", url: `https://${site}/my-account` });
    expect(f.closed()).toBe(1);
  });
  it("a page seen whole that never speaks of one has none", async () => expect(await fake([{ ready: false }, {}]).walk()).toEqual({ is: "none" }));
  it.each([
    ["something on it spoke of an account", [{ hint: true }]], ["it did, and then did not", [{ hint: true }, {}]], ["it asks which country they are in", [{ asks: true }]], ["it never showed itself", [{ text: "" }]], ["it is still loading", [{ text: "Loading, one moment while we get things ready for you" }]],
    ["it checks for people", [{ title: "Just a moment...", text: "Verifying you are human. This may take a few seconds and then you will go on.", n: 1 }]], ["it went to somebody else's", [{ url: "https://elsewhere.example/" }]],
  ])("could not tell: %s", async (_, looks) => { const f = fake(looks); expect(await f.walk()).toBeNull(); expect(f.closed()).toBe(1); });
  it("a page its scripts drew that says it is for sale", async () => expect(await fake([{ text: "chumbak.com is for sale. Buy this domain today from us.", n: 2 }]).walk()).toEqual({ is: "nothing", why: "sale" }));
  it("an address that answered without saying what it is, is opened before it is said that there is none", async () => {
    const f = fake([...Array(9).fill({}), { signIn: true, url: `https://${site}/login` }]);
    expect(await f.walk([`https://${site}/login`])).toEqual({ is: "signin", url: `https://${site}/login` });
    expect(f.ran).toContain(`location.href="https://${site}/login"`);
  });
});

describe("what is made of a site", () => {
  const quiet = `<h1>Chumbak</h1><p>Things we make by hand.</p>`;
  it("for sale: said at once, no browser", async () => {
    setSignInFetchForTests(serve({ "/": "<h1>chumbak.com is for sale</h1>" })); const hold = vi.fn(); useSiteWalk(hold as unknown as SiteHold);
    expect(await wayIn(site)).toEqual({ is: "nothing", why: "sale" });
    expect(hold).not.toHaveBeenCalled(); expect(wayKnown(site)).toEqual({ is: "nothing", why: "sale" });
  });
  it("no sign-in in the page: the browser's word, and nothing said without one", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      setSignInFetchForTests(serve({ "/": quiet })); expect(await wayIn(site)).toBeUndefined();
      setSignInFetchForTests(serve({ "/": quiet })); useSiteWalk(fake([{}]).hold);
      const got = wayIn(site); await vi.advanceTimersByTimeAsync(20_000);
      expect(await got).toEqual({ is: "none" });
    } finally { vi.useRealTimers(); }
  });
  it("never of a site that speaks of one, nor of one of our own list", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      for (const [s, html] of [[site, `${quiet}<script>{"LOGIN":"Login"}</script>`], ["okhai.org", quiet], ["lenskart.com", quiet]] as const) {
        setSignInFetchForTests(serve({ "/": html })); useSiteWalk(fake([{ url: `https://${s}/` }]).hold);
        const got = wayIn(s); await vi.advanceTimersByTimeAsync(20_000);
        expect(await got, s).toEqual(s === "okhai.org" ? { is: "none" } : undefined);
      }
    } finally { vi.useRealTimers(); }
  });
  it("WordPress's own door is not a sign-in of theirs", async () => {
    setSignInFetchForTests(async (url) => (url.endsWith("/login") ? page("<input type=password>", { url: `https://${site}/wp-login.php` }) : new URL(url).pathname === "/" ? page(quiet, { url }) : page("", { status: 404 })));
    expect(await wayIn(site)).toBeUndefined();
  });
  it("moved to another name; the same name in another country is only where this server is", async () => {
    setSignInFetchForTests(async () => page(quiet, { url: "https://www.vahdam.com/" }));
    expect(await wayIn("vahdamteas.com")).toEqual({ is: "moved", to: "vahdam.com" });
    setSignInFetchForTests(async () => page(quiet, { url: "https://www.okhai.de/" }));
    expect(await wayIn("okhai.org")).toBeUndefined();
  });
  it("one that is only an app is known without a look", () => { expect(wayKnown("phonepe.com")).toEqual({ is: "none", app: true }); expect(wayKnown("swiggy.com")?.is).toBe("signin"); });
});

describe("the search's rows", () => {
  const row = (q: string) => typedSites(q)[0]!;
  it("nothing to add, and why, where there is no sign-in; the sign-in itself where there is", async () => {
    setSignInFetchForTests(async (url) => (url.includes("okhai") ? page(`<a href="/account/login">Log in</a>`, { url: "https://okhai.org/" }) : page("<h1>chumbak.com is for sale</h1>", { url })));
    const [sale, shop, app] = await lookedAt([row(site), row("okhai.org"), fromCatalog(catalogFor("phonepe.com")!)], { look: true });
    expect(sale).toMatchObject({ host: site, signIn: "", note: "This address is for sale. There's no site here." });
    expect(shop).toMatchObject({ signIn: "https://okhai.org/account/login" }); expect(shop!.note).toBeUndefined();
    expect(app).toMatchObject({ signIn: "", note: expect.stringContaining("own app") });
  });
  it("one that moved is the site it is now", async () => {
    setSignInFetchForTests(async (url) => page(url.includes("vahdamteas") ? "" : `<a href="/account/login">Log in</a>`, { url: "https://www.vahdam.com/" }));
    expect(await lookedAt([row("vahdamteas.com")], { look: true })).toEqual([expect.objectContaining({ host: "vahdam.com", signIn: "https://www.vahdam.com/account/login", note: "vahdamteas.com is vahdam.com now." })]);
  });
  it("as it is typed nothing is asked, and an address typed whole is the one they mean", async () => {
    const asked = vi.fn(async () => page("")); setSignInFetchForTests(asked);
    expect((await lookedAt([row(site)], { look: false }))[0]!.signIn).toBe(`https://${site}/`);
    expect((await lookedAt([row(`https://${site}/members/enter`)], { look: true }))[0]!.signIn).toBe(`https://${site}/members/enter`);
    expect(asked).not.toHaveBeenCalled();
  });
  it("a line and a screen for each", () => {
    for (const w of [{ is: "none" }, { is: "none", app: true }, { is: "nothing", why: "sale" }, { is: "nothing", why: "soon" }, { is: "nothing", why: "bare" }] as const) {
      expect(leadsNowhere(w)).toBe(true); expect(nowhereNote(w).length).toBeLessThan(80);
      const s = nowhereScreen(w, "Chumbak", site); expect(s.title.length).toBeLessThan(40); expect(`${s.title} ${s.body}`).toMatch(/chumbak/i);
    }
    expect(leadsNowhere(undefined)).toBe(false); expect(leadsNowhere({ is: "signin", url: "https://x.com/" })).toBe(false);
  });
  it("a bot never offers one there is no signing in to", () => {
    const o = sitesFor({ names: ["PhonePe"], kind: "upi", cc: "IN", signedIn: [] });
    expect(o.shut?.map((e) => e.host)).toEqual(["phonepe.com"]); expect(o.offer.map((e) => e.host)).not.toContain("phonepe.com");
    expect(sitesFor({ names: ["PhonePe", "Paytm"], cc: "IN", signedIn: [] }).offer.map((e) => e.host)).toEqual(["paytm.com"]);
  });
});

function playwright(): { chromium: { launch(o?: unknown): Promise<any> } } | null { try { return createRequire(import.meta.url)("playwright"); } catch { return null; } }

describe.skipIf(!playwright())("on real pages", () => {
  let browser: any;
  beforeAll(async () => { browser = await playwright()!.chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  const over = async (pages: Record<string, string>) => {
    const hold = (async (o: { url: string }) => {
      const cx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true }), p = await cx.newPage();
      await p.route("**/*", (r: any) => { const at = new URL(r.request().url()).pathname; return r.fulfill({ status: at in pages ? 200 : 404, contentType: "text/html; charset=utf-8", body: `<!doctype html><title>Chumbak</title><body>${pages[at] ?? "Not found"}</body>` }); });
      void p.goto(o.url).catch(() => undefined);
      return { run: (js: string) => p.evaluate(js).catch(() => undefined), close: () => cx.close() };
    }) as unknown as SiteHold;
    return walkToSignIn(site, hold);
  };
  const story = `<header><a href="/">Chumbak</a> <a href="/story">Our story</a> <a href="/makers">Makers</a> <a href="/visit">Visit us</a></header><p>${"We have made things by hand in Jaipur since 1998. ".repeat(12)}</p>`;
  it("a brochure has none; one with a link, a wordless person or a menu kept shut has a way in", async () => {
    const [icon, member] = await Promise.all([
      over({ "/": `<p>Fresh food, brought to your door from the shop that is nearest to you, every single day of the week and on every holiday too.</p><a href="/a">Fruit</a><a href="/b">Milk</a><a href="/c">Bread</a><img id="profile-icon-button" alt="" src="/media/icon/x.svg">` }),
      over({ "/": `<p>Music for every hour of the day, played as it was recorded, on the phone and in the car, with friends and on your own at home.</p><a href="/a">Songs</a><a href="/b">Charts</a><a href="/c">會員中心</a>` }),
    ]);
    // A person drawn as a bare picture, and "member centre" in Chinese: there is something to be signed in to, so "none" is not ours to say.
    expect([icon, member]).toEqual([null, null]);
    const [none, link, person, seller, first] = await Promise.all([
      over({ "/": story }),
      over({ "/": `${story}<a href="/enter">Sign in</a>`, "/enter": `<h1>Welcome back</h1><input type="email" placeholder="Email"><input type="password"><button>Sign in</button>` }),
      over({ "/": `${story}<button aria-label="User menu" onclick="void 0"><img alt="User" src="/Account-Icon.svg" width="24" height="24"></button>` }),
      over({ "/": `${story}<a href="/seller/login">Seller login</a><a href="/blog/a-login-bug/">A login bug</a>` }),
      over({ "/": `<p>Click the button below to go on shopping with us today.</p><form><button>Continue shopping</button></form><a href="/terms">Terms</a>` }),
    ]);
    expect(none).toEqual({ is: "none" });
    expect(link).toEqual({ is: "signin", url: `https://${site}/enter` });
    expect(person).toBeNull();
    expect(seller).toEqual({ is: "none" });
    expect(first).toBeNull();
  }, 40_000);
});
