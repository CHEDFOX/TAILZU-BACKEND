/**
 * STRAIGHT TO THE SIGN-IN (docs/sites.md): where a site's own is, from our table (signIns.ts), from what was learned (known.ts), or from the site
 * itself (signInFind.ts), and that nobody is ever sent off the name its owner holds.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });

const { catalogFor, EVERY_SITE } = await import("../src/sites/catalog.js");
const { typedSites, fromCatalog } = await import("../src/sites/find.js");
const { isFront, knownSite, learnSite, ownSignIn, resetKnownForTests, signInOf } = await import("../src/sites/known.js");
const { ownName } = await import("../src/sites/ownName.js");
const { SIGN_INS } = await import("../src/sites/signIns.js");
const { onSignInFound, setSignInFetchForTests, signInFrom, wayIn } = await import("../src/sites/signInFind.js");

const page = (body: string, o: { status?: number; url?: string } = {}) => { const r = new Response(body, { status: o.status ?? 200 }); if (o.url) Object.defineProperty(r, "url", { value: o.url }); return r; };

describe("the table", () => {
  it("each is a listed site's, https, on the name its owner holds, and not just its front page", () => {
    const hosts = new Set(EVERY_SITE.map((e) => e.host));
    expect(Object.keys(SIGN_INS).length).toBeGreaterThan(150);
    for (const [site, url] of Object.entries(SIGN_INS)) {
      const u = new URL(url);
      expect(hosts.has(site), site).toBe(true);
      expect(u.protocol, site).toBe("https:");
      expect(ownName(u.hostname) === ownName(site) || u.hostname.endsWith(`.${site}`), site).toBe(true);
      expect(isFront(site, url), site).toBe(false);
      // Nothing of the visit it was found on.
      expect(url, site).not.toMatch(/[?&](?:state|nonce|code|dsh|sid|token)=|[a-f0-9]{24,}/i);
      expect(url.length, site).toBeLessThan(160);
    }
  });
  it("is where the site starts, wherever it is picked: the search, the list, its address typed", () => {
    expect(signInOf("netflix.com")).toBe("https://www.netflix.com/login");
    expect(fromCatalog(catalogFor("netflix.com")!).signIn).toBe("https://www.netflix.com/login");
    expect(typedSites("netflix.com")[0]!.signIn).toBe("https://www.netflix.com/login");
    // The catalog's own word still wins.
    expect(signInOf("swiggy.com")).toBe("https://www.swiggy.com/auth");
  });
  it("a sign-in's address typed whole is the one they mean", () => {
    expect(typedSites("https://www.netflix.com/in/login")[0]).toMatchObject({ host: "netflix.com", signIn: "https://www.netflix.com/in/login" });
    expect(typedSites("https://www.netflix.com/title/81")[0]).toMatchObject({ host: "netflix.com", signIn: "https://www.netflix.com/login" });
  });
});

describe("a sign-in the site itself names", () => {
  it.each([
    ["zoho.com", "https://accounts.zoho.com/signin?servicename=x", "https://accounts.zoho.com/signin"], ["college.example", "https://www.college.example/account/login", "https://www.college.example/account/login"],
    ["upstox.com", "https://login.upstox.com/", "https://login.upstox.com/"],
  ])("%s: %s", (site, url, at) => { expect(ownSignIn(site, url)).toBe(at); });
  it.each([
    ["college.example", "http://college.example/login"], ["college.example", "https://evil.example/login"], ["hdfc.bank.in", "https://icici.bank.in/login"], ["acme.slack.com", "https://other.slack.com/login"],
    ["shop.github.io", "https://evil.github.io/login"], ["college.example", "https://college.example/logout"], ["college.example", "https://college.example/register"], ["college.example", "https://college.example/orders"],
    ["college.example", "https://college.example/login/8842113"], ["college.example", "https://college.example:8443/login"],
  ])("never %s at %s", (site, url) => { expect(ownSignIn(site, url)).toBeUndefined(); });

  it("the link that says so, never a seller's, a partner's, or one that goes to somebody else", () => {
    const base = "https://www.shop.example/", at = (html: string) => signInFrom(html, base, "shop.example");
    expect(at(`<a href="/orders">Orders</a><a class="x" href="/account/login?back=%2F"><span>Login / Register</span></a>`)).toBe("https://www.shop.example/account/login");
    expect(at(`<a href="https://seller.shop.example/login">Seller login</a><a href='https://accounts.shop.example/'>Sign in</a>`)).toBe("https://accounts.shop.example/");
    expect(at(`<a href="https://evil.example/login">Sign in</a><a href="javascript:x()">Sign in</a><a href="/careers/login">Careers</a>`)).toBeUndefined();
    expect(at(`<a href="/konto/anmelden">Anmelden</a>`)).toBe("https://www.shop.example/konto/anmelden");
    // Where its own "Sign in" leads is its sign-in, whatever the address is called.
    expect(at(`<a href="/my-account/">Log in</a><a href="/orders">Orders</a>`)).toBe("https://www.shop.example/my-account/");
    expect(at(`<a href="https://dashboard.shop.example/">Sign in</a>`)).toBe("https://dashboard.shop.example/");
    // Something written about signing in is not, nor is the door of whoever writes the site.
    expect(at(`<a href="/blog/2021/01/07/a-login-bug/">A login bug</a><a href="/slides/DesigningTools">Slides</a><a href="/help/login">How to log in</a>`)).toBeUndefined();
    expect(at(`<a href="/wp-login.php">Log in</a>`)).toBeUndefined();
    // A place for accounts that nobody calls a sign-in is not one.
    expect(at(`<a href="https://secure.shop.example/gift-cards">Gift cards</a>`)).toBeUndefined();
  });
});

const findSignIn = async (site: string, o?: { waitMs: number }) => { const w = await wayIn(site, o); return w?.is === "signin" ? w.url : w; };

describe("asked of the site before anybody is taken there", () => {
  beforeEach(() => { resetKnownForTests(); setSignInFetchForTests(null); onSignInFound(null); });

  it("its front page's own link, kept for everybody after", async () => {
    const asked: string[] = [], kept: string[] = [];
    onSignInFound((site, url) => kept.push(`${site} ${url}`));
    setSignInFetchForTests(async (url) => { asked.push(url); return url.endsWith("/login") ? page("<input type=password>") : page(`<a href="https://accounts.chumbak.com/login">Sign in</a>`, { url: "https://www.chumbak.com/" }); });
    expect(await findSignIn("chumbak.com")).toBe("https://accounts.chumbak.com/login");
    expect(asked).toEqual(["https://chumbak.com/", "https://accounts.chumbak.com/login"]);
    expect(kept).toEqual(["chumbak.com https://accounts.chumbak.com/login"]);
    expect(knownSite("chumbak.com")?.signIn).toBe("https://accounts.chumbak.com/login");
    // Known now: nothing is asked again, and one a phone says of another of its addresses is still not taken.
    await findSignIn("chumbak.com");
    expect(asked).toHaveLength(2);
    expect(learnSite("chumbak.com", { signIn: "https://mine.chumbak.com/login" })).toBe(false);
  });

  it("no link on it: the usual addresses, and only one with somewhere to type", async () => {
    setSignInFetchForTests(async (url) => (url.endsWith("/signin") ? page(`<form><input type="email" name=e></form>`, { url }) : url.endsWith("/login") ? page("<h1>Nothing here</h1>", { url }) : page("<p>Hello</p>", { url })));
    expect(await findSignIn("chumbak.com")).toBe("https://chumbak.com/signin");
  });

  it("a dead link, a site that shuts its door and one that does not answer are nothing, not asked again for a while", async () => {
    let n = 0;
    setSignInFetchForTests(async (url) => { n++; return url.endsWith("/login") ? page("gone", { status: 404 }) : page(`<a href="/login">Login</a>`, { url }); });
    expect(await findSignIn("chumbak.com")).toBeUndefined();
    const was = n;
    expect(await findSignIn("chumbak.com")).toBeUndefined();
    expect(n).toBe(was);
    setSignInFetchForTests(async () => page("Access denied", { status: 403 }));
    expect(await findSignIn("chumbak.com")).toBeUndefined();
    setSignInFetchForTests(async () => { throw new Error("down"); });
    expect(await findSignIn("chumbak.com")).toBeUndefined();
  });

  it("is waited on for no longer than it is given, and never asked of a private address", async () => {
    let open = (_: Response): void => undefined;
    setSignInFetchForTests((url) => (url.endsWith("/login") ? Promise.resolve(page("<input type=password>")) : new Promise((r) => { open = r; })));
    expect(await findSignIn("chumbak.com", { waitMs: 20 })).toBeUndefined();
    // It went on, for the next one.
    open(page(`<a href="/login">Login</a>`, { url: "https://chumbak.com/" }));
    await vi.waitFor(() => expect(signInOf("chumbak.com")).toBe("https://chumbak.com/login"));
    const asked = vi.fn(async () => page(""));
    setSignInFetchForTests(asked);
    for (const h of ["localhost", "10.0.0.1", "router.lan"]) expect(await findSignIn(h)).toBeUndefined();
    expect(asked).not.toHaveBeenCalled();
  });
});
