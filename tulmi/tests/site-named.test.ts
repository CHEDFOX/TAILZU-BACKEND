/**
 * A NAME TYPED IS THE SITE ITSELF (docs/sites.md "Finding a site", "Found by name only"): directory/named.ts, catalog.ts searchSites and isNamed,
 * offer.ts, and the web lookup's choice of the official site (find.ts webSites). Every wrong pair here was really given by the old search.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });

const { catalogFor, EVERY_SITE, isNamed, searchSites, SITE_CATALOG, suggestedSites } = await import("../src/sites/catalog.js");
const { NAMED_SITES } = await import("../src/sites/directory/named.js");
const { answered, carriesName, typedSites, webSites } = await import("../src/sites/find.js");
const { sitesFor } = await import("../src/sites/offer.js");
const { looksLike } = await import("../src/sites/standing.js");
const { siteOf } = await import("../src/sites/gate.js");
const { ownName } = await import("../src/sites/ownName.js");
const { resetKnownForTests } = await import("../src/sites/known.js");

const first = (q: string, country = "IN"): string | undefined => searchSites(q, { country })[0]?.host;

describe("the sites found by their name only", () => {
  it("one entry a host and an id across both lists, every start https on the company's own name, none of them blocked from being reached", () => {
    const hosts = EVERY_SITE.map((e) => e.host), ids = EVERY_SITE.map((e) => e.id);
    expect(new Set(hosts).size).toBe(hosts.length);
    expect(new Set(ids).size).toBe(ids.length);
    // None is an ending many share ("gov.uk"): the app draws no page for one, since anybody's under it would be the same site.
    for (const e of EVERY_SITE) expect(e.host).not.toMatch(/^(gov|gob|gouv|co|com|net|org|ac|bank|fin)\.[a-z]{2}$/);
    for (const e of NAMED_SITES) {
      const u = new URL(e.signIn);
      expect(u.protocol, e.id).toBe("https:");
      expect(ownName(u.hostname) === ownName(e.host) || u.hostname.endsWith(`.${e.host}`), e.id).toBe(true);
      expect(e.category.length, e.id).toBeGreaterThan(1);
      expect(e.aliases, e.id).toContain(e.name.toLowerCase());
    }
  });

  it.each([
    ["hdfc bank", "hdfc.bank.in"], ["HDFC", "hdfc.bank.in"], ["sbi", "sbi.bank.in"], ["state bank of india", "sbi.bank.in"], ["icici bank", "icici.bank.in"], ["gmail", "google.com"], ["linkedin", "linkedin.com"],
    ["jio", "jio.com"], ["zerodha", "zerodha.com"], ["facebook", "facebook.com"], ["notion", "notion.com"], ["github", "github.com"], ["netflix", "netflix.com"], ["amazon", "amazon.in"], ["book my show", "bookmyshow.com"],
  ])("%s is %s", (q, host) => { expect(first(q)).toBe(host); });

  // From a list written without looking at ours: each of these gave nothing, or the other one named here.
  it.each([
    ["ndtv", "ndtv.com", "IN"], ["star health", "starhealth.in", "IN"], ["bata", "bata.com", "IN"], ["navi", "navi.com", "IN"], ["tira", "tirabeauty.com", "IN"], ["yulu", "yulu.bike", "IN"],
    ["hotstar", "hotstar.com", "IN"], ["union bank", "unionbankofindia.bank.in", "IN"], ["us bank", "usbank.com", "US"], ["chime", "chime.com", "US"], ["canvas", "instructure.com", "US"], ["turbotax", "intuit.com", "US"],
    ["sky", "sky.com", "GB"], ["virgin media", "virginmedia.com", "GB"], ["depop", "depop.com", "GB"], ["vue", "myvue.com", "GB"],
  ])("%s is %s in %s", (q, host, cc) => { expect(first(q, cc)).toBe(host); });

  it("a short word we do not know is nobody's: one letter off is not a slip where the first letter is another", () => {
    for (const q of ["tata", "jira", "hulu"]) expect(first(q), q).toBeTruthy();
    for (const q of ["bira", "zata", "wira", "nulu"]) expect(searchSites(q, { country: "IN" }).map((e) => e.host).filter((h) => /tata|atlassian|hulu/.test(h)), q).toEqual([]);
    // A slip in a long name still finds it, and in a short one after its first letter.
    expect(first("flipcart")).toBe("flipkart.com");
    expect(first("amzon")).toBe("amazon.in");
  });

  it("are never suggested, and never come up for what they are for", () => {
    const named = new Set(NAMED_SITES.map((e) => e.host));
    for (const cc of ["IN", "US", "GB", undefined]) expect(suggestedSites(cc, 24).filter((e) => named.has(e.host))).toEqual([]);
    for (const q of ["food", "groceries", "movies", "flights", "shopping"]) expect(searchSites(q, { country: "IN" }).filter((e) => named.has(e.host)).map((e) => e.host), q).toEqual([]);
  });

  it("the same name somewhere else is that country's own", () => {
    expect(first("amazon", "GB")).toBe("amazon.co.uk");
    expect(first("amazon", "US")).toBe("amazon.com");
    expect(first("ebay", "GB")).toBe("ebay.co.uk");
  });
});

describe("whether a site is the one that was named", () => {
  const e = (h: string) => catalogFor(h)!;
  it("its name, a way people write it, its address, or a slip of the fingers", () => {
    expect(isNamed(e("netflix.com"), "Netflix")).toBe(true);
    expect(isNamed(e("netflix.com"), "netflix.com")).toBe(true);
    expect(isNamed(e("netflix.com"), "netfilx")).toBe(true);
    expect(isNamed(e("hdfc.bank.in"), "hdfc bank")).toBe(true);
  });
  it.each([["paypal.com", "hdfc bank"], ["royalmail.com", "gmail"], ["jiomart.com", "jio"], ["swiggy.com", "food"], ["netflix.com", "x"]])("%s is not %s", (h, q) => { expect(isNamed(e(h), q)).toBe(false); });
});

describe("a corner of somebody's own is not the company that lets it", () => {
  it("a team's slack is not slack, a college's own site is not the ending it stands under", () => {
    expect(siteOf("acme.slack.com")).toBe("acme.slack.com");
    expect(siteOf("app.slack.com")).not.toBe("");
    expect(catalogFor("acme.slack.com")?.host).toBeUndefined();
    expect(catalogFor("www.linkedin.com")?.host).toBe("linkedin.com");
  });
  it("every Indian bank is at bank.in, and none is another's", () => {
    expect(ownName("netbanking.hdfc.bank.in")).toBe("hdfc.bank.in");
    expect(ownName("icici.bank.in")).toBe("icici.bank.in");
    expect(catalogFor("newbank.bank.in")).toBeUndefined();
  });
  it("a false bank is known for one, and a real word is left alone", () => {
    expect(looksLike("hdfc-kyc.in")?.host).toBe("hdfc.bank.in");
    expect(looksLike("hdfcbank-login.com")?.host).toBe("hdfc.bank.in");
    expect(looksLike("linkedln.com")?.host).toBe("linkedin.com");
    for (const h of ["motion.com", "hdfcbank.com", "facebook.net", "purchase.com", "treads.com"]) expect(looksLike(h), h).toBeNull();
    expect(EVERY_SITE.filter((e) => looksLike(e.host)).map((e) => e.host)).toEqual([]);
  });
});

describe("what a bot offers for a name said to it", () => {
  const none = { signedIn: [] as string[] };
  it("the very one, a bank or LinkedIn too", () => {
    expect(sitesFor({ names: ["LinkedIn"], cc: "IN", ...none }).offer.map((e) => e.host)).toEqual(["linkedin.com"]);
    expect(sitesFor({ names: ["hdfc bank"], cc: "IN", ...none }).offer.map((e) => e.host)).toEqual(["hdfc.bank.in"]);
  });
  it("a name nobody here knows is said to be that, and nothing is offered as if it were it", () => {
    expect(sitesFor({ names: ["Zorblatt Stores"], cc: "IN", ...none })).toMatchObject({ offer: [], unknown: ["Zorblatt Stores"] });
  });
  it("what a site is for still gives only the directory's", () => {
    const got = sitesFor({ kind: "bank", cc: "IN", ...none }).offer;
    expect(got.every((e) => SITE_CATALOG.includes(e))).toBe(true);
  });
});

describe("a name looked up on the web", () => {
  beforeEach(() => resetKnownForTests());
  type R = { title: string; url: string };
  const asked: Array<{ q: string; queries: string[] }> = [];
  const web = (results: R[]) => (async (q: string, o: { plan: { queries: string[] } }) => { asked.push({ q, queries: o.plan.queries }); return { plan: {}, results, via: [], cached: false }; }) as never;

  it("is asked for in their country, and its own country's address comes before another's", async () => {
    asked.length = 0;
    const rows = await webSites("decor house", web([{ title: "Decor House US", url: "https://www.decorhouse.com/" }, { title: "Decor House India", url: "https://www.decorhouse.in/" }]), { country: "IN" });
    expect(asked[0]!.queries).toEqual(["decor house official website India", "decor house login"]);
    expect(rows.map((r) => r.host)).toEqual(["decorhouse.in", "decorhouse.com"]);
  });

  it("starts at the site's own sign-in where the web has it, never at anybody else's", async () => {
    const rows = await webSites("decor house", web([
      { title: "Decor House", url: "https://www.decorhouse.in/" }, { title: "Log in | Decor House", url: "https://www.decorhouse.in/account/login?next=/cart" }, { title: "Decor House login help", url: "https://help.techtips.in/decorhouse/login" },
    ]));
    expect(rows).toEqual([expect.objectContaining({ host: "decorhouse.in", signIn: "https://www.decorhouse.in/account/login" })]);
  });

  it("a company known by its first letters, and one only its own page names, which then says to read the address", async () => {
    expect((await webSites("Verma Institute Technology INST", web([{ title: "VITI", url: "https://viti.org.in/" }])))[0]).toMatchObject({ host: "viti.org.in" });
    const [r] = await webSites("green basket", web([{ title: "Green Basket: fresh every day", url: "https://gbfresh.in/" }]));
    expect(r).toMatchObject({ host: "gbfresh.in", note: expect.stringContaining("Read the address") });
    // Further down, or a page inside somebody's site, is only a page about it.
    expect(await webSites("green basket", web([{ title: "Green Basket reviewed", url: "https://blog.homecook.in/2026/03/green-basket" }]))).toEqual([]);
  });

  it("never an imitation, nor a site about sites, unless that is the one asked for", async () => {
    expect(await webSites("swiggy", web([{ title: "Swiggy login", url: "https://swiggy-login.com/" }, { title: "Swiggy - Wikipedia", url: "https://en.wikipedia.org/wiki/Swiggy" }]))).toEqual([]);
    expect((await webSites("trustpilot", web([{ title: "Trustpilot", url: "https://www.trustpilot.com/" }])))[0]?.host).toBe("trustpilot.com");
  });

  it("is asked only where nothing found is what they typed: a row that is only near it is no answer", () => {
    expect(answered("netflix", typedSites("netflix", "IN"), "IN")).toBe(true);
    expect(answered("okhai.com", typedSites("okhai.com", "IN"), "IN")).toBe(true);
    expect(answered("hdfc bank", [typedSites("paypal", "IN")[0]!], "IN")).toBe(false);
    // A kind of site is no name to look up.
    expect(answered("food", typedSites("food", "IN"), "IN")).toBe(true);
    // Known, but not where they are: theirs may be at an address of its own.
    expect(answered("sbi", typedSites("sbi", "US"), "US")).toBe(false);
    expect(carriesName("zeptonow.com", "zepto")).toBe(true);
  });
});
