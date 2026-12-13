/**
 * THE COUNTRY A PERSON'S SITES ARE FOR (sites/region.ts, sites/directory/local.ts, the sites page's country line and the
 * bots.sites.country picker, PUT /sites/country), AND THE SIGN-IN AS A FULL PAGE (kit.ts browserPage).
 *
 * What is held: the country they chose wins over everything; then their phone number's; India's clock is India whatever the
 * phone's language; a global site opens at their country's own address when it keeps one on its own host, and nowhere else.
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

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps } = await import("../src/experience/bots/fixtures.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { resetConfigForTests } = await import("../src/config.js");
const { registerSitesRoutes } = await import("../src/routes/bots/botsSites.js");
const { Sites } = await import("../src/sites/service.js");
const { SiteStore } = await import("../src/sites/store.js");
const { countryOf, countryOfPhone } = await import("../src/sites/region.js");
const { catalogSite, signInFor, DIRECTORY_COUNTRIES } = await import("../src/sites/catalog.js");
const { LOCAL_STARTS } = await import("../src/sites/directory/local.js");
const { ICONS } = await import("../src/experience/bots/glyphs.js");

const U = "aaaaaaaa-0000-4000-8000-000000000001";
const PHONE = ["BotsKit", "BotsMotion", "BotMoments", "BotStage", "LiveWords", "VoiceLive", "DoubleTap", "KitExtras", "ActionParams", "AskStream", "BotCall", "PersonBot", "PushButton", "LiveView", "SiteView"];
const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
const as = (u: string) => ({ authorization: `Bearer ${u}` });
const VIEW = { most: 6, canAdd: [], logins: [], watches: [] };

beforeEach(() => {
  vi.stubEnv("CLOUD_BROWSER", "true");
  vi.stubEnv("CLOUD_BROWSER_SITES", "swiggy.com");
  vi.stubEnv("CONNECTOR_TOKEN_KEY", Buffer.alloc(32, 9).toString("base64"));
  resetConfigForTests();
});
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });

async function draw(o: { screenId?: string; params?: Record<string, unknown>; locale?: string; tz?: number; phoneCountry?: string; api?: Record<string, unknown>; client?: "phone" | "desktop" }) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const s = await buildBotsScreen({
    screenId: o.screenId ?? "bots.sites", client: o.client ?? "phone", params: o.params ?? {}, tzOffsetMinutes: o.tz ?? 0,
    user: { id: U, name: "Asha" }, can: new Set(PHONE), desk: { pages: o.client === "desktop", notes: false },
    ...(o.locale ? { locale: o.locale } : {}), ...(o.phoneCountry ? { phoneCountry: o.phoneCountry } : {}),
  }, fakeDeps({ api: o.api ?? { "GET /v1/botsapp/bots/sites": VIEW }, calls }));
  const nodes = walk(s.root!);
  return { s, nodes, calls, texts: nodes.filter((n) => n.type === "Text").map((n) => String(n.props?.content ?? "")) };
}

describe("which country (sites/region.ts)", () => {
  it("a phone number says its country by its calling code, and a shared code says nothing", () => {
    expect(countryOfPhone("+91 98765 43210")).toBe("IN");
    expect(countryOfPhone("919876543210")).toBe("IN");
    expect(countryOfPhone("0044 7700 900123")).toBe("GB");
    expect(countryOfPhone("+971 50 123 4567")).toBe("AE");
    expect(countryOfPhone("+977 980 1234567")).toBe("NP");
    // +1 is the US, Canada and the Caribbean; +7 Russia and Kazakhstan: the device decides those.
    expect(countryOfPhone("+1 415 555 0100")).toBeUndefined();
    expect(countryOfPhone("+7 701 123 4567")).toBeUndefined();
    expect(countryOfPhone("12345")).toBeUndefined();
    expect(countryOfPhone(undefined)).toBeUndefined();
  });

  it("chosen first, then the phone number, then India's clock over an English (UK) phone", () => {
    expect(countryOf({ locale: "en-GB", tzOffsetMinutes: 330 })).toBe("IN");
    expect(countryOf({ locale: "en-GB", tzOffsetMinutes: 345 })).toBe("NP");
    expect(countryOf({ locale: "en-GB", tzOffsetMinutes: 330, phoneCountry: "AE" })).toBe("AE");
    expect(countryOf({ locale: "en-GB", tzOffsetMinutes: 330, phoneCountry: "AE", chosen: "de" })).toBe("DE");
    // Anything that is not two letters is not a choice.
    expect(countryOf({ locale: "en-GB", tzOffsetMinutes: 0, chosen: "Germany" })).toBe("GB");
  });
});

describe("a global site opens at the person's country (directory/local.ts)", () => {
  it("IKEA, Apple and HP at their country's own address; elsewhere their own sign-in page", () => {
    const ikea = catalogSite("ikea.com")!, apple = catalogSite("apple.com")!, hp = catalogSite("hp.com")!;
    expect(signInFor(ikea, "IN")).toBe("https://www.ikea.com/in/en/");
    expect(signInFor(ikea, "de")).toBe("https://www.ikea.com/de/de/");
    expect(signInFor(apple, "GB")).toBe("https://www.apple.com/uk/");
    expect(signInFor(apple, "US")).toBe("https://www.apple.com/");
    expect(signInFor(hp, "GB")).toBe("https://www.hp.com/gb-en/home.html");
    // No IKEA in Brazil; HP's German site is not under English: the entry's own page, never a 404.
    expect(signInFor(ikea, "BR")).toBe(ikea.signIn);
    expect(signInFor(hp, "DE")).toBe(hp.signIn);
    expect(signInFor(ikea)).toBe(ikea.signIn);
    // A site the table does not know is its own page in any country.
    const amazon = catalogSite("amazon.in")!;
    expect(signInFor(amazon, "GB")).toBe(amazon.signIn);
  });

  it("every address is https on the site's own host, for a directory site and a country the directory lists", () => {
    expect(LOCAL_STARTS.length).toBeGreaterThan(50);
    for (const [id, cc, at] of LOCAL_STARTS) {
      const entry = [...["ikea.com", "apple.com", "samsung.com", "fedex.com", "ups.com", "dell.com", "hp.com", "lenovo.com", "nike.com"]]
        .map((h) => catalogSite(h)).find((e) => e?.id === id);
      expect(entry, id).toBeDefined();
      const u = new URL(at);
      expect(u.protocol, at).toBe("https:");
      expect(u.hostname === entry!.host || u.hostname.endsWith(`.${entry!.host}`), at).toBe(true);
      expect(DIRECTORY_COUNTRIES.has(cc), `${id} ${cc}`).toBe(true);
    }
  });
});

describe("the sites page says whose sites they are, and one tap changes it", () => {
  it("an English (UK) phone in India is offered India's sites", async () => {
    const d = await draw({ locale: "en-GB", tz: 330 });
    expect(lintTree(d.s.root!)).toEqual([]);
    expect(d.texts).toContain("🇮🇳  Sites for India");
    expect(d.texts).toContain("Change");
  });

  it("the country they chose wins over the phone's, and the line opens the picker at it", async () => {
    const d = await draw({ locale: "en-GB", tz: 330, phoneCountry: "IN", api: { "GET /v1/botsapp/bots/sites": { ...VIEW, country: "DE" } } });
    expect(d.texts.some((t) => t.endsWith("Sites for Germany"))).toBe(true);
    const go = d.nodes.find((n) => JSON.stringify(n.on ?? {}).includes("bots.sites.country"));
    expect(JSON.stringify(go!.on)).toContain('"cc":"DE"');
  });

  it("the phone number's country, when they chose none", async () => {
    const d = await draw({ locale: "en-US", tz: -300, phoneCountry: "AE" });
    expect(d.texts.some((t) => /Sites for (the )?United Arab Emirates/.test(t))).toBe(true);
  });
});

describe("bots.sites.country", () => {
  it("lists every country, ticks the one in use, and a tap keeps it on the account", async () => {
    const d = await draw({ screenId: "bots.sites.country", params: { cc: "IN" } });
    expect(lintTree(d.s.root!)).toEqual([]);
    expect(d.texts).toContain("Your country");
    expect(d.texts).toContain("Work it out for me");
    expect(d.texts).toContain("🇮🇳  India");
    const puts = JSON.stringify(d.s.root).match(/"PUT"/g) ?? [];
    // One a country, the "Now" row, and "Work it out".
    expect(puts.length).toBe(DIRECTORY_COUNTRIES.size + 2);
    expect(JSON.stringify(d.s.root)).toContain("/v1/botsapp/bots/sites/country");
    // Ticked twice: under "Now" and in the list.
    expect(d.nodes.filter((n) => n.type === "SVG" && n.props?.d === ICONS.check)).toHaveLength(2);
  });

  it("the window draws it too, with names and no flags, lint clean", async () => {
    const d = await draw({ screenId: "bots.sites.country", params: { cc: "GB" }, client: "desktop" });
    expect(lintTree(d.s.root!)).toEqual([]);
    expect(d.texts).toContain("United Kingdom");
    expect(d.texts.some((t) => /\p{Regional_Indicator}/u.test(t))).toBe(false);
  });
});

describe("PUT /sites/country", () => {
  async function server() {
    const app = Fastify();
    const store = new SiteStore(null);
    registerSitesRoutes(app, RL as never, { sites: new Sites({ store }) });
    await app.ready();
    return app;
  }

  it("keeps a country the directory lists, comes back in the view, and \"\" works it out again", async () => {
    const app = await server();
    const r = await app.inject({ method: "PUT", url: "/v1/botsapp/bots/sites/country", headers: as(U), payload: { cc: "de" } });
    expect(r.statusCode).toBe(200);
    expect(r.json().view.country).toBe("DE");
    expect((await app.inject({ method: "GET", url: "/v1/botsapp/bots/sites", headers: as(U) })).json().country).toBe("DE");
    const off = await app.inject({ method: "PUT", url: "/v1/botsapp/bots/sites/country", headers: as(U), payload: { cc: "" } });
    expect(off.statusCode).toBe(200);
    expect(off.json().view.country).toBeUndefined();
    await app.close();
  });

  it("refuses anything else, and one person's country is not another's", async () => {
    const app = await server();
    for (const cc of ["XX", "Germany", "D", 42]) {
      const bad = await app.inject({ method: "PUT", url: "/v1/botsapp/bots/sites/country", headers: as(U), payload: { cc } });
      expect(bad.statusCode, String(cc)).toBe(400);
    }
    await app.inject({ method: "PUT", url: "/v1/botsapp/bots/sites/country", headers: as(U), payload: { cc: "IN" } });
    const other = await app.inject({ method: "GET", url: "/v1/botsapp/bots/sites", headers: as("bbbbbbbb-0000-4000-8000-000000000002") });
    expect(other.json().country).toBeUndefined();
    await app.close();
  });

  it("the search opens a global site at the country asked for", async () => {
    const app = await server();
    const r = await app.inject({ method: "GET", url: "/v1/botsapp/bots/sites/search?q=ikea&cc=DE", headers: as(U) });
    const ikea = (r.json().results as Array<{ host: string; signIn: string }>).find((x) => x.host === "ikea.com");
    expect(ikea?.signIn).toBe("https://www.ikea.com/de/de/");
    await app.close();
  });
});

describe("the sign-in is a full page (kit.ts browserPage)", () => {
  it("a bar with the site's name and address, the promise about the password, and the site under it at full height", async () => {
    const d = await draw({ screenId: "bots.site.signin", params: { url: "https://www.swiggy.com/auth" }, tz: 330 });
    expect(lintTree(d.s.root!)).toEqual([]);
    expect(d.texts).toContain("swiggy.com");
    expect(d.texts.some((t) => t.includes("never to X0 Bot"))).toBe(true);
    const sv = d.nodes.find((n) => n.type === "SiteView")!;
    expect(sv.style?.flexGrow).toBe(1);
    // Not a small card: no fixed height on the page itself.
    expect(sv.style?.minHeight ?? 0).toBe(0);
    expect(sv.style?.height).toBeUndefined();
  });
});
