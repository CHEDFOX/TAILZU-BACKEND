import { describe, expect, it } from "vitest";
import Fastify from "fastify";

process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "test-openrouter-key";
process.env.OPENAI_API_KEY = "test-openai-key";
process.env.STT_PROVIDER = "openai";
process.env.NODE_ENV = "test";

// eslint-disable-next-line import/first
import { registerSeoRoutes } from "../src/routes/site/seo.js";
// eslint-disable-next-line import/first
import { PAGED, LANGS, DEFINITION, appLd, examplesFor, faqGroups, plans } from "../src/seo/facts.js";
import { LANDING_PATHS, landings } from "../src/seo/landing.js";
// eslint-disable-next-line import/first
import { llmsFullTxt, llmsTxt, sitePages } from "../src/seo/machine.js";
// eslint-disable-next-line import/first
import { SITE_LAYOUT_REDESIGN, SITE_SHAPE } from "../src/experience/site/shape.js";
import { SITE_UI, siteCopy } from "../src/experience/site/copy.js";
import { titleCase } from "../src/experience/titleCase.js";
import { PAYWALL_CONFIG } from "../src/experience/phone/paywall.js";
// eslint-disable-next-line import/first
import { pricingHtml } from "../src/routes/site/policies/pricing.js";
// eslint-disable-next-line import/first
import { PRIVACY_POLICY_HTML } from "../src/routes/site/policies/privacy.js";
// eslint-disable-next-line import/first
import { TERMS_HTML } from "../src/routes/site/policies/terms.js";
// eslint-disable-next-line import/first
import { DOWNLOAD_PAGE_HTML } from "../src/routes/site/download.js";

// Search and answer engines judge a page on its head and its structured
// data, and quote single answers. These hold every page to one origin, one
// entity and facts that match what the page shows.

const app = Fastify();
registerSeoRoutes(app);
const get = async (url: string) => app.inject({ method: "GET", url });

const graphOf = (html: string) =>
  [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)]
    .flatMap((m) => JSON.parse(m[1])["@graph"] ?? []);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");

describe("every page a search engine can reach", () => {
  it("is in the sitemap, served, and canonical at x0bot.com", async () => {
    const res = await get("/sitemap.xml");
    expect(res.headers["content-type"]).toMatch(/xml/);
    for (const p of sitePages()) expect(res.body).toContain(`<loc>https://x0bot.com${p.path === "/" ? "/" : p.path}</loc>`);
    for (const path of ["/languages", "/faq", ...LANDING_PATHS(), ...PAGED.map((l) => `/languages/${l.slug}`)]) {
      const page = await get(path);
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain(`<link rel="canonical" href="https://x0bot.com${path}">`);
      expect(page.body).toMatch(/<meta name="description" content="[^"]{50,170}">/);
      expect(page.body).toContain('property="og:image" content="https://x0bot.com/og.png"');
      expect(graphOf(page.body).length).toBeGreaterThan(1);   // parses, and says something
    }
  });

  it("the old policy and download pages carry the same head", () => {
    for (const [html, path] of [[PRIVACY_POLICY_HTML, "/privacy"], [TERMS_HTML, "/terms"], [DOWNLOAD_PAGE_HTML, "/download"]] as const) {
      expect(html).toContain(`<link rel="canonical" href="https://x0bot.com${path}">`);
      expect(graphOf(html).some((n: any) => n["@type"] === "BreadcrumbList")).toBe(true);
    }
  });

  it("one footer link in: the FAQ, and every language page two taps from it", async () => {
    // Every language has a page now (74 of them), so the FAQ links the list
    // and the best-known, and the list links every one.
    const faq = (await get("/faq")).body;
    const footer = faq.slice(faq.indexOf("<footer"));
    expect(footer).toContain('href="/faq"');
    expect(footer).not.toContain('href="/languages"');
    expect(faq).toContain('href="/languages"');
    const hub = (await get("/languages")).body;
    for (const l of PAGED) expect(hub).toContain(`href="/languages/${l.slug}"`);
    // And the search pages are a tap from it.
    for (const p of LANDING_PATHS()) expect(faq).toContain(`href="${p}"`);
  });

  it("the search pages answer their search: their words in the title, the heading and the questions", async () => {
    for (const p of landings()) {
      const body = (await get(p.path)).body;
      expect(body).toContain(`<title>${titleCase(p.headTitle).replace(/&/g, "&amp;")}</title>`);
      expect(p.headTitle.length, p.path).toBeLessThanOrEqual(70);
      expect(graphOf(body).some((n: any) => n["@type"] === "FAQPage")).toBe(true);
      // Every example is a sentence the site already shows.
      for (const e of p.examples) {
        const real = SITE_UI.cases.some((c) => c.wrote === e.wrote) || SITE_UI.apps.fields.some((f) => f.text === e.wrote)
          || SITE_UI.llm.prompts.some((x) => x.wrote === e.wrote) || SITE_UI.dev.wrote === e.wrote;
        expect(real, e.wrote).toBe(true);
      }
    }
    expect((await get("/ai-keyboard")).body).toMatch(/AI keyboard/i);
    expect((await get("/voice-typing")).body).toMatch(/speech to text/i);
  });

  it("a language nobody wrote a page for goes to the list, not a 404", async () => {
    const res = await get("/languages/klingon");
    expect(res.statusCode).toBe(301);
    expect(res.headers.location).toBe("/languages");
  });
});

describe("what the pages claim is what the product says", () => {
  it("FAQ data matches the visible answers, word for word", async () => {
    const page = await get("/faq");
    const faq = graphOf(page.body).find((n: any) => n["@type"] === "FAQPage");
    const all = faqGroups().flatMap((g) => g.items);
    expect(faq.mainEntity).toHaveLength(all.length);
    const shown = text(page.body);
    for (const q of faq.mainEntity) {
      expect(shown).toContain(q.name);
      expect(shown).toContain(q.acceptedAnswer.text);
    }
  });

  it("every language page shows the site's own sentences for it, and only real ones", async () => {
    // Every language has a page; the ones the site has sentences for show
    // them, and none shows a sentence the site does not.
    expect(PAGED).toHaveLength(LANGS.length);
    expect(PAGED.filter((l) => examplesFor(l).length > 0).length).toBeGreaterThan(30);
    for (const l of PAGED) {
      const ex = examplesFor(l);
      const body = text((await get(`/languages/${l.slug}`)).body);
      for (const e of ex) {
        expect(body).toContain(e.wrote);
        const real = SITE_UI.cases.some((c) => c.wrote === e.wrote) || SITE_UI.apps.fields.some((f) => f.text === e.wrote);
        expect(real, e.wrote).toBe(true);
      }
    }
    // India's 22 scheduled languages, and Hinglish beside them.
    expect(LANGS.filter((l) => l.india && l.slug !== "hinglish")).toHaveLength(22);
  });

  it("prices come from the paywall and the allowance from the server", async () => {
    const p = plans();
    const llms = (await get("/llms.txt")).body;
    for (const plan of PAYWALL_CONFIG.plans.filter((x) => x.price)) expect(llms).toContain(plan.price!);
    expect(llms).toContain(`${p.freeWords.toLocaleString("en-US")} words a month`);
    const pricing = pricingHtml({ plans: PAYWALL_CONFIG.plans, freeWords: p.freeWords, earnMaxWords: p.earnWords, terms: "t", privacy: "p" });
    const app = graphOf(pricing).find((n: any) => n["@type"] === "SoftwareApplication");
    const want = ["0.00", ...PAYWALL_CONFIG.plans.filter((x) => x.price && !x.free).map((x) => Number(x.price!.replace(/[^0-9.]/g, "")).toFixed(2))];
    expect(app.offers.map((o: any) => Number(o.price).toFixed(2)).sort()).toEqual(want.sort());
    expect(app.aggregateRating).toBeUndefined();   // never a rating nobody gave
  });

  it("the home page has a title a search page has room for", () => {
    expect(SITE_SHAPE.meta.title).toMatch(/^X0 Bot/);
    // A count it states is the count there is.
    const stated = SITE_SHAPE.meta.description.match(/(\d+) languages/)?.[1];
    if (stated) expect(Number(stated)).toBe(LANGS.filter((l) => l.slug !== "hinglish").length);
    expect(SITE_SHAPE.meta.title.length).toBeLessThanOrEqual(70);
  });

  it("Windows is the Microsoft-certified build wherever the downloads are named", async () => {
    // The signed, self-updating copy: its direct download is what a link
    // gives, and the Store listing is what identifies the app.
    const dl = SITE_UI.stores.windowsInstaller, listing = SITE_UI.stores.windows;
    expect(dl).toMatch(/^https:\/\/get\.microsoft\.com\/installer\/download\/9[0-9A-Z]{11}\?/);
    expect(listing).toMatch(/^https:\/\/apps\.microsoft\.com\/detail\/9[0-9a-z]{11}$/);
    expect((await get("/llms.txt")).body).toContain(`[Windows (Microsoft-certified download)](${dl})`);
    expect((await get("/llms-full.txt")).body).toContain(`Windows: ${dl}`);
    const pricing = pricingHtml({ plans: PAYWALL_CONFIG.plans, freeWords: 0, earnMaxWords: 0, terms: "t", privacy: "p" });
    const app = graphOf(pricing).find((n: any) => n["@type"] === "SoftwareApplication");
    expect(app.downloadUrl).toContain(dl);
    for (const k of ["installUrl", "sameAs"]) expect(app[k], k).toContain(listing);
  });

  it("llms-full.txt carries every question and the privacy lines", async () => {
    const full = (await get("/llms-full.txt")).body;
    for (const g of faqGroups()) for (const it of g.items) expect(full).toContain(it.q);
    expect(full).toMatch(/deleted right after/);
  });

  it("the API host never ranks for what it proxies", async () => {
    const r = (await get("/robots.txt")).body;
    expect(r).toMatch(/^Disallow: \/$/m);
    expect(r).toMatch(/^Allow: \/\.well-known\/$/m);
  });
});

describe("nothing interpolated can break the markup", () => {
  it("keeps every '<' in structured data out of the HTML parser's sight", async () => {
    const { ldScript } = await import("../src/seo/head.js");
    const hostile = "</script><script>alert(1)</script><!--";
    const tag = ldScript([{ "@type": "Thing", name: hostile }]);
    const body = tag.slice(tag.indexOf(">") + 1, tag.lastIndexOf("</script>"));
    expect(body).not.toContain("<");
    expect(JSON.parse(body)["@graph"][0].name).toBe(hostile);
  });

  it("puts only URL-safe slugs and codes where they go unescaped", () => {
    for (const l of LANGS) {
      expect(l.slug, l.name).toMatch(/^[a-z0-9-]+$/);
      expect(l.code, l.name).toMatch(/^[A-Za-z0-9-]+$/);
    }
    for (const p of sitePages()) expect(p.path).toMatch(/^\/[a-z0-9/-]*$/);
  });
});

describe("the platforms", () => {
  it("names Linux wherever the facts name the platforms", async () => {
    expect(DEFINITION).toContain("Windows, Mac and Linux");
    const app = appLd() as { operatingSystem: string; availableOnDevice: string; featureList: string[] };
    expect(app.operatingSystem).toBe("iOS, Android, Windows, macOS, Linux");
    expect(app.availableOnDevice).toContain("Linux");
    expect(app.featureList.some((f) => f.startsWith("Desktop app for Windows, Mac and Linux"))).toBe(true);
    expect(llmsTxt()).toContain("On Windows, Mac and Linux, tap Ctrl twice");
    expect(llmsTxt()).toContain("Windows, Mac and Linux apps");
    expect(llmsTxt()).toContain("- [Linux](https://x0bot.com/download)");
    expect(llmsFullTxt()).toContain("Linux: https://x0bot.com/download");
    expect(llmsFullTxt()).toContain("A desktop app for Windows, Mac and Linux");
  });
});
