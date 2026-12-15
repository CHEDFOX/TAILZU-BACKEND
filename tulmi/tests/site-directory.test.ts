/**
 * THE DIRECTORY (src/sites/directory.ts, catalog.ts, region.ts; docs/sites.md "The directory"): the high-demand sites ready
 * before anybody types, by country, and the search that finds them by name, by a slip, by what they sell or what kind of site
 * they are. No network: the addresses themselves are checked by scripts/verify-site-directory.ts.
 */
import { describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.CLOUD_BROWSER = "true";

const { SITE_CATALOG, DIRECTORY_COUNTRIES, categoryOf, editDistance, queryWords, searchSites, suggestedSites, catalogFor } = await import("../src/sites/catalog.js");
const { typedSites, rowLine } = await import("../src/sites/find.js");
const { countryOf, countryOfLocale, countryParam } = await import("../src/sites/region.js");
const { kindOf } = await import("../src/sites/history/kinds.js");
const { SITE_CATEGORIES } = await import("../src/sites/known.js");
const { DIRECTORY_CATEGORIES } = await import("../src/sites/directory/entry.js");
const { DIRECTORY } = await import("../src/sites/directory.js");
const { catalogHosts, siteName } = await import("../src/sites/catalog.js");

const ids = (xs: ReadonlyArray<{ id: string }>): string[] => xs.map((x) => x.id);

describe("the directory's entries", () => {
  it("one entry a host and an id, every sign-in https on its own host, every category one a screen can name", () => {
    const hosts = SITE_CATALOG.map((e) => e.host);
    expect(new Set(hosts).size).toBe(hosts.length);
    expect(new Set(ids(SITE_CATALOG)).size).toBe(SITE_CATALOG.length);
    // A short list on purpose: a few a country, and the valued global ones (docs/sites.md "The directory").
    expect(SITE_CATALOG.length).toBeLessThanOrEqual(300);
    const LABELS = new Set<string>(DIRECTORY_CATEGORIES);
    for (const e of SITE_CATALOG) {
      const u = new URL(e.signIn);
      expect(u.protocol, e.id).toBe("https:");
      expect(u.hostname === e.host || u.hostname.endsWith(`.${e.host}`), e.id).toBe(true);
      expect(e.host, e.id).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
      expect(LABELS.has(e.category), `${e.id} ${e.category}`).toBe(true);
      expect(SITE_CATEGORIES).toContain(categoryOf(e));
      expect(e.aliases, e.id).toContain(e.name.toLowerCase());
      for (const a of e.aliases) expect(a, e.id).toBe(a.toLowerCase());
      // Where it is in demand, and how much: every entry says both.
      expect(e.regions?.length, e.id).toBeGreaterThan(0);
      for (const r of e.regions ?? []) expect(r, e.id).toMatch(/^(\*|[A-Z]{2})$/);
      expect(e.rank, e.id).toBeGreaterThanOrEqual(1);
      expect(e.rank, e.id).toBeLessThanOrEqual(100);
      // A search address is the site's own, with the words in it once, like a learned one (known.ts).
      if (e.search) {
        expect(new URL(e.search.replace("{q}", "x")).hostname.endsWith(e.host), e.id).toBe(true);
        expect(e.search.split("{q}").length, e.id).toBe(2);
      }
    }
  });

  it("leaves out banks, brokers, email and social networks", () => {
    for (const host of ["hdfcbank.com", "icicibank.com", "sbi.co.in", "chase.com", "zerodha.com", "gmail.com", "google.com", "facebook.com", "instagram.com", "x.com"]) {
      expect(catalogFor(host), host).toBeUndefined();
    }
  });

  it("a streaming service is 'other' to the rest of sites, a pharmacy is ordered from as a shop", () => {
    expect(categoryOf(catalogFor("netflix.com")!)).toBe("other");
    expect(kindOf("netflix.com").kind).toBe("other");
    expect(kindOf("pharmeasy.in").kind).toBe("shopping");
    expect(kindOf("doordash.com").kind).toBe("food");
    expect(kindOf("booking.com").kind).toBe("travel");
    // The six known in full keep the kind they had.
    expect(kindOf("swiggy.com").kind).toBe("food");
    expect(kindOf("amazon.in").kind).toBe("shopping");
    expect(kindOf("irctc.co.in").kind).toBe("travel");
    expect(kindOf("bluedart.com").kind).toBe("parcels");
  });
});

describe("the list before anybody types (suggestedSites)", () => {
  it("India is offered India's sites and everybody's, best first, never another country's Amazon", () => {
    const s = suggestedSites("IN", 12);
    expect(s).toHaveLength(12);
    expect(ids(s).slice(0, 3)).toEqual(expect.arrayContaining(["amazon-in"]));
    expect(ids(s)).toEqual(expect.arrayContaining(["flipkart", "swiggy"]));
    for (const e of s) expect(e.regions!.includes("IN") || e.regions!.includes("*"), e.id).toBe(true);
    expect(ids(s)).not.toContain("amazon-us");
    // Not open in India: never offered there.
    expect(ids(suggestedSites("IN", 60))).not.toContain("temu");
    // One entry a name, and no more than three of a kind in the first screenful.
    expect(new Set(s.map((e) => e.name)).size).toBe(s.length);
    const kinds = new Map<string, number>();
    for (const e of s) kinds.set(e.category, (kinds.get(e.category) ?? 0) + 1);
    for (const [k, n] of kinds) expect(n, k).toBeLessThanOrEqual(3);
  });

  it("each country gets its own food, quick commerce, stays and fashion: the US DoorDash, the UK Tesco, Germany Zalando, India Blinkit", () => {
    expect(ids(suggestedSites("US", 16))).toEqual(expect.arrayContaining(["amazon-us", "doordash"]));
    expect(ids(suggestedSites("GB", 16))).toEqual(expect.arrayContaining(["amazon-uk", "deliveroo-uk", "tesco"]));
    expect(ids(suggestedSites("IN", 16))).toEqual(expect.arrayContaining(["blinkit", "zepto"]));
    expect(ids(suggestedSites("DE", 16))).toEqual(expect.arrayContaining(["amazon-de", "zalando", "lieferando", "airbnb-de"]));
    expect(ids(suggestedSites("AE", 16))).toEqual(expect.arrayContaining(["talabat", "namshi"]));
  });

  /** Sites asked for by name, past the rule (15 Dec 2026: Meesho). */
  const PICKED = ["meesho"];

  it("a country's own sites are only its food, quick commerce and groceries, stays and fashion (and its own Amazon and Airbnb, and the few picked by name), at most three of each", () => {
    for (const cc of DIRECTORY_COUNTRIES) {
      const own = DIRECTORY.filter((e) => e.regions?.includes(cc));
      for (const e of own) {
        const kept = ["Food", "Grocery", "Stays", "Fashion"].includes(e.category) || e.name === "Amazon" || e.name === "Airbnb" || PICKED.includes(e.id);
        expect(kept, `${cc} ${e.id} ${e.category}`).toBe(true);
      }
      for (const k of ["Food", "Grocery", "Stays", "Fashion"]) {
        const byKind = own.filter((e) => e.category === k && e.name !== "Airbnb");
        // Three a country; a site listed in many countries (Wolt, Glovo) is among another country's three as well.
        expect(byKind.filter((e) => e.regions!.length === 1).length, `${cc} ${k}`).toBeLessThanOrEqual(3);
      }
    }
  });

  it("Meesho is India's, found by name and offered in India alone", () => {
    expect(ids(searchSites("meesho", { country: "IN" }))[0]).toBe("meesho");
    expect(ids(suggestedSites("IN", 40))).toContain("meesho");
    expect(ids(suggestedSites("US", 40))).not.toContain("meesho");
    expect(catalogHosts()).toContain("meesho.com");
    expect(siteName("meesho.com")).toBe("Meesho");
    expect(siteName("www.meesho.com")).toBe("Meesho");
    // A host an operator added is named from its first word, never shown as an address.
    expect(siteName("freshbasket.in")).toBe("Freshbasket");
    expect(siteName("www.freshbasket.in")).toBe("Freshbasket");
  });

  it("an everywhere site is not offered where it does not work", () => {
    expect(ids(suggestedSites("GR", 12))[0]).toBe("efood");
    expect(ids(suggestedSites("VN", 16))).not.toContain("uber");
    expect(ids(suggestedSites("DZ", 16))).not.toContain("ubereats");
  });

  it("a country the directory does not list, or none, is offered what everybody uses", () => {
    for (const cc of [undefined, "ZZ", "IS"]) {
      const s = suggestedSites(cc, 12);
      expect(s.length).toBe(12);
      for (const e of s) expect(e.regions, `${cc} ${e.id}`).toContain("*");
    }
    expect(DIRECTORY_COUNTRIES.has("IN")).toBe(true);
    expect(DIRECTORY_COUNTRIES.has("*")).toBe(false);
  });
});

describe("the smart search (searchSites)", () => {
  it("finds a site by its name first, and its own country's first when two countries share it", () => {
    expect(searchSites("swiggy")[0]!.id).toBe("swiggy");
    expect(searchSites("amazon", { country: "IN" })[0]!.id).toBe("amazon-in");
    expect(searchSites("amazon", { country: "GB" })[0]!.id).toBe("amazon-uk");
    expect(searchSites("amazon", { country: "DE" })[0]!.id).toBe("amazon-de");
    // The same name shows twice at most.
    expect(searchSites("amazon", { country: "IN" }).filter((e) => e.name === "Amazon").length).toBeLessThanOrEqual(2);
  });

  it("forgives a slip of the keyboard", () => {
    expect(searchSites("flipcart", { country: "IN" })[0]!.id).toBe("flipkart");
    expect(searchSites("zomatto", { country: "IN" })[0]!.id).toBe("zomato");
    expect(searchSites("amzon", { country: "IN" })[0]!.id).toBe("amazon-in");
    expect(searchSites("netflx")[0]!.id).toBe("netflix");
    expect(searchSites("myntr", { country: "IN" })[0]!.id).toBe("myntra");
    expect(editDistance("flipcart", "flipkart")).toBe(1);
    expect(editDistance("teh", "the")).toBe(1);
    expect(editDistance("abc", "xyzabc", 2)).toBe(3);
  });

  it("finds sites by what they sell or what kind they are, where the person is", () => {
    const pizza = ids(searchSites("pizza", { country: "IN" }));
    expect(pizza).toContain("dominos-in");
    const food = ids(searchSites("order food", { country: "IN" }));
    expect(food.slice(0, 3)).toEqual(expect.arrayContaining(["swiggy", "zomato"]));
    expect(food).not.toContain("deliveroo-uk");
    expect(ids(searchSites("food", { country: "GB" })).slice(0, 4)).toEqual(expect.arrayContaining(["deliveroo-uk", "justeat-uk"]));
    expect(ids(searchSites("train", { country: "IN" }))[0]).toBe("irctc");
    expect(ids(searchSites("groceries", { country: "IN" }))).toEqual(expect.arrayContaining(["blinkit", "zepto", "bigbasket"]));
    expect(ids(searchSites("cab", { country: "IN" }))).toContain("uber");
    expect(ids(searchSites("hotel", { country: "IN" }))).toEqual(expect.arrayContaining(["oyo", "booking"]));
    expect(ids(searchSites("fashion", { country: "IN" })).slice(0, 3)).toEqual(expect.arrayContaining(["myntra", "nykaa"]));
    expect(ids(searchSites("movies", { country: "IN" }))).toContain("netflix");
  });

  it("finds another country's site by its name, but never by what it sells", () => {
    expect(searchSites("doordash", { country: "IN" })[0]!.id).toBe("doordash");
    expect(ids(searchSites("food", { country: "IN" }))).not.toContain("doordash");
  });

  it("an address finds only the entry whose host it is; one letter finds nothing", () => {
    expect(ids(searchSites("booking.com"))).toEqual(["booking"]);
    expect(ids(searchSites("https://www.myntra.com/login"))).toEqual(["myntra"]);
    expect(searchSites("evil.net")).toEqual([]);
    expect(searchSites("netflix.com.evil.net")).toEqual([]);
    // An address with a name and password in it, another protocol or an odd port is no address of anybody's.
    expect(searchSites("user:pw@myntra.com")).toEqual([]);
    expect(searchSites("ftp://myntra.com")).toEqual([]);
    expect(searchSites("myntra.com:8443")).toEqual([]);
    expect(searchSites("s")).toEqual([]);
    expect(searchSites("   ")).toEqual([]);
  });

  it("drops the words that say what to do, not where", () => {
    expect(queryWords("open my Swiggy app")).toEqual(["swiggy"]);
    expect(queryWords("order")).toEqual(["order"]);
    expect(queryWords("H&M")).toEqual(["h&m"]);
  });

  it("typedSites carries the country, and every row says what the site is for, never its address", () => {
    const rows = typedSites("food", "IN");
    expect(rows[0]!.checked).toBe(true);
    for (const r of rows) {
      expect(r.line).not.toContain(r.host);
      expect(r.line).not.toMatch(/\.(com|in|co)\b/);
    }
    expect(rowLine("Food")).toBe("Food delivery");
    expect(rowLine("Grocery")).toBe("Groceries, delivered fast");
    expect(rowLine("Website")).toBe("");
    // An address that is not on the list finds nothing (15 Dec 2026: the list only).
    expect(typedSites("example.co.in")).toEqual([]);
  });
});

describe("which country's sites come first (region.ts)", () => {
  it("reads the country in the device's language tag", () => {
    expect(countryOfLocale("en-IN")).toBe("IN");
    expect(countryOfLocale("hi_IN")).toBe("IN");
    expect(countryOfLocale("zh-Hant-TW")).toBe("TW");
    expect(countryOfLocale("en")).toBeUndefined();
    expect(countryOfLocale(undefined)).toBeUndefined();
  });

  it("believes the tag, unless it is a stock en-US on a clock plainly elsewhere", () => {
    expect(countryOf({ locale: "en-GB", tzOffsetMinutes: 0 })).toBe("GB");
    expect(countryOf({ locale: "en-US", tzOffsetMinutes: -300 })).toBe("US");
    expect(countryOf({ locale: "en-US", tzOffsetMinutes: 330 })).toBe("IN");
    expect(countryOf({ locale: "en-US", tzOffsetMinutes: 60 })).toBeUndefined();
    expect(countryOf({ locale: "en", tzOffsetMinutes: 330 })).toBe("IN");
    expect(countryOf({ tzOffsetMinutes: 60 })).toBeUndefined();
    expect(countryOf({})).toBeUndefined();
  });

  it("takes a country from a request only as two letters", () => {
    expect(countryParam("in")).toBe("IN");
    expect(countryParam("")).toBeUndefined();
    expect(countryParam("IND")).toBeUndefined();
    expect(countryParam(["IN"])).toBeUndefined();
  });
});
