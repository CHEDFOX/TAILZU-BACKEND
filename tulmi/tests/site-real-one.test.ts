/**
 * FINDING A SITE AND KNOWING IT IS THAT ONE, before anybody types a password there (docs/sites.md "Is it the real one", "Finding a site",
 * "Where a sign-in goes on"): ownName.ts, handoffs.ts, standing.ts, yours.ts, known.ts signInOf.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });

const { ownName } = await import("../src/sites/ownName.js");
const { signInHosts, COMPANY_HANDOFFS } = await import("../src/sites/handoffs.js");
const { answers, looksLike, resetAnswersForTests, standingOf } = await import("../src/sites/standing.js");
const { teamSite, yoursFirst } = await import("../src/sites/yours.js");
const { fromCatalog, typedSites } = await import("../src/sites/find.js");
const { catalogFor, SITE_CATALOG } = await import("../src/sites/catalog.js");
const { cleanSignIn, learnSite, resetKnownForTests, signInOf } = await import("../src/sites/known.js");

const typed = (host: string) => ({ id: `site:${host}`, name: host, host, signIn: `https://${host}/`, category: "", checked: false, line: host });

describe("where a sign-in may go", () => {
  it.each([
    ["portal.college.edu", "college.edu"], ["www.shop.co.in", "shop.co.in"], ["swiggy.com", "swiggy.com"], ["a.b.gov.uk", "b.gov.uk"],
    ["acme.github.io", "acme.github.io"], ["acme.slack.com", "acme.slack.com"], ["x.y.myshopify.com", "x.y.myshopify.com"],
  ])("%s is held by the owner of %s", (h, own) => { expect(ownName(h)).toBe(own); });

  it("only what the app says it can open is named to it", () => {
    expect(signInHosts("portal.college.edu", {})).toEqual(["portal.college.edu", "college.edu", "accounts.google.com", "appleid.apple.com"]);
    expect(signInHosts("swiggy.com", { social: true })).toContain("www.facebook.com");
    expect(signInHosts("swiggy.com", { social: true })).not.toContain("okta.com");
    expect(signInHosts("swiggy.com", { company: true })).toEqual(expect.arrayContaining(["login.microsoftonline.com", "okta.com", "github.com"]));
    // Every one is a plain host name, and none is the web at large.
    for (const h of COMPANY_HANDOFFS) expect(h).toMatch(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/);
  });
});

describe("is it the real one", () => {
  it.each([
    ["amaz0n.in", "Amazon"], ["swiggy-login.com", "Swiggy"], ["netfiix.com", "Netflix"], ["flipkrt.com", "Flipkart"], ["xn--pple-43d.com", "Apple"], ["login-myntra.net", "Myntra"], ["swiggy.xyz", "Swiggy"],
  ])("%s reads as %s and is not", (h, name) => { expect(looksLike(h)?.name).toContain(name); });
  it("a whole address worn in front of somebody else's", () => { expect(looksLike("flipkart.com.offers-sale.xyz")?.host).toBe("flipkart.com"); });
  it.each(["target-practice.com", "indigo-dye.in", "blueapron.com", "mycollege.edu", "news.ycombinator.com", "smile.amazon.in"])("%s is nobody else's", (h) => { expect(looksLike(h)).toBeNull(); });
  it("none of our own list is taken for another of it", () => { expect(SITE_CATALOG.filter((e) => looksLike(e.host)).map((e) => e.host)).toEqual([]); });

  it("the real one is put above it, and it says which it is not; it can still be added", async () => {
    const rows = await standingOf([typed("swiggy-login.com")], fromCatalog);
    expect(rows.map((r) => r.host)).toEqual(["swiggy.com", "swiggy-login.com"]);
    expect(rows[1]).toMatchObject({ note: "Not Swiggy, which is swiggy.com.", signIn: "https://swiggy-login.com/" });
    expect(rows[0]).not.toHaveProperty("note");
  });

  it("an address with nothing at it says so and opens nothing; one not known either way is left as it was", async () => {
    const [none] = await standingOf([typed("nosuchplace.example")], fromCatalog, { there: async () => false });
    expect(none).toMatchObject({ signIn: "", note: expect.stringContaining("Nothing is at this address") });
    expect((await standingOf([typed("slow.example")], fromCatalog, { there: async () => undefined }))[0]).not.toHaveProperty("note");
  });

  describe("whether anything is there", () => {
    beforeEach(() => resetAnswersForTests());
    const gone = Object.assign(new Error("x"), { code: "ENOTFOUND" }), busy = Object.assign(new Error("x"), { code: "EAI_AGAIN" });
    it("public is yes, nothing is no, somebody's own network is no, and our own trouble is neither", async () => {
      expect(await answers("a.example", { look: async () => [{ address: "93.184.216.34" }] })).toBe(true);
      expect(await answers("b.example", { look: async () => { throw gone; } })).toBe(false);
      expect(await answers("c.example", { look: async () => [{ address: "192.168.1.4" }] })).toBe(false);
      expect(await answers("d.example", { look: async () => { throw busy; } })).toBeUndefined();
      expect(await answers("e.example", { look: async (h) => { if (h.startsWith("www.")) return [{ address: "93.184.216.34" }]; throw gone; } })).toBe(true);
    });
    it("is asked once for a while, and never holds the search up", async () => {
      const look = vi.fn(async () => [{ address: "93.184.216.34" }]);
      await answers("f.example", { look }); await answers("f.example", { look });
      expect(look).toHaveBeenCalledTimes(1);
      const t = Date.now();
      expect(await answers("g.example", { look: () => new Promise(() => undefined) })).toBeUndefined();
      expect(Date.now() - t).toBeLessThan(2500);
    });
  });
});

describe("finding a site", () => {
  it("a team's own corner is offered by its name and the service's, and opened as typed", () => {
    expect(teamSite("acme slack")).toMatchObject({ host: "acme.slack.com" });
    expect(teamSite("jira for acme")).toMatchObject({ host: "acme.atlassian.net" });
    expect(teamSite("slack")).toBeNull();
    expect(typedSites("acme.slack.com").map((r) => r.host)).toContain("acme.slack.com");
  });

  it("their work's site comes from the address they are confirmed at, never from a mail company's", () => {
    expect(yoursFirst("acme", [], { sites: [], email: "asha@acme.com" })[0]).toMatchObject({ host: "acme.com", category: "Your work" });
    expect(yoursFirst("gmail", [], { sites: [], email: "asha@gmail.com" })).toEqual([]);
    expect(yoursFirst("zebra", [], { sites: [], email: "asha@acme.com" })).toEqual([]);
    expect(yoursFirst("asha@acme.com", [], { sites: [] })[0]?.host).toBe("acme.com");
    // An address with a name and a password in it is not somebody's mail.
    expect(yoursFirst("user:pw@acme.com", [], { sites: [] })).toEqual([]);
  });

  it("what they have already comes first", () => {
    const e = (h: string) => fromCatalog(catalogFor(h)!);
    expect(yoursFirst("food", [e("zomato.com"), e("swiggy.com")], { sites: [{ site: "swiggy.com" }] }).map((r) => r.host)).toEqual(["swiggy.com", "zomato.com"]);
    expect(yoursFirst("college", [], { sites: [{ site: "mycollege.edu", who: "Asha" }] })[0]).toMatchObject({ host: "mycollege.edu" });
  });
});

describe("where its sign-in is, learned once for everybody", () => {
  beforeEach(() => resetKnownForTests());
  it("a sign-in's own address on the site is kept, and the next one starts there", () => {
    expect(signInOf("college.example")).toBe("https://college.example/");
    expect(learnSite("college.example", { signIn: "https://www.college.example/account/login" })).toBe(true);
    expect(signInOf("college.example")).toBe("https://www.college.example/account/login");
    expect(learnSite("college.example", { signIn: "https://www.college.example/account/login" })).toBe(false);
  });
  it.each([
    "http://college.example/login", "https://evil.example/login", "https://college.example//evil.example/login", "https://college.example/login?next=x", "https://college.example/orders",
    "https://college.example/login/8842113", "https://college.example/logout", "https://sso.college.example/login",
  ])("%s is never what everybody is started at", (u) => { expect(cleanSignIn("college.example", u)).toBeUndefined(); });
});
