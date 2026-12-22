/**
 * WHAT THE WEB SAYS OF A BUSINESS (mail/companyWeb.ts), for the mail bot's first read of it: two quick searches by its name and
 * its domain; only results plainly about it, never its own site, each once and short; a daily number per person on the general
 * web search; and a search that fails is no results, never an error.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { companyWebFor, companyQueries, aboutThis, FINDS_MAX } = await import("../src/mail/companyWeb.js");

const LEAF = { name: "Leaf & Co", domain: "leafandco.in" };
const result = (url: string, title: string, snippet: string) => ({ url, title, snippet, source: "ddg", score: 1, reasons: [] });
type Asked = { q: string; opts: { depth?: string; limit?: number; allowDiscovery?: () => boolean } };
const fake = (by: (q: string) => unknown[] | Error) => {
  const asked: Asked[] = [];
  const searchFn = (async (q: string, opts: Asked["opts"]) => {
    asked.push({ q, opts });
    const out = by(q);
    if (out instanceof Error) throw out;
    return { plan: {}, results: out, via: [], cached: false };
  }) as never;
  return { asked, searchFn };
};

describe("what the web says of a business", () => {
  it("is searched by its name with its domain, and by its name as a company; quickly", async () => {
    expect(companyQueries(LEAF)).toEqual(["Leaf & Co leafandco.in", '"Leaf & Co" company']);
    expect(companyQueries({ name: "  ", domain: "www.x.test" })).toEqual(["x.test"]);
    const f = fake(() => []);
    expect(await companyWebFor({ searchFn: f.searchFn })("u1", LEAF)).toEqual([]);
    expect(f.asked.map((a) => a.q)).toEqual(["Leaf & Co leafandco.in", '"Leaf & Co" company']);
    expect(f.asked.every((a) => a.opts.depth === "quick" && a.opts.limit === 6)).toBe(true);
  });

  it("keeps only results plainly about it, never its own site, each once, cut short", async () => {
    const f = fake((q) => (q.includes("leafandco.in") ? [
      result("https://www.leafandco.in/about", "About Leaf & Co", "Our story."),
      result("https://shop.leafandco.in/bags", "Bags", "Leaf & Co bags, leafandco.in"),
      result("https://craftweekly.test/leaf-and-co?utm=x#top", "Leaf & Co on Craft Weekly", `A studio in Pune (leafandco.in) known for hand-cut bags. ${"More. ".repeat(100)}`),
      result("https://other.test/blue", "Blue Sky Co", "A company that sells kites."),
      result("javascript:alert(1)", "Leaf & Co", "leafandco.in"),
      result("https://nosnippet.test/a", "leafandco.in", ""),
    ] : [
      result("https://craftweekly.test/leaf-and-co/", "Leaf & Co on Craft Weekly", "The same page again, leafandco.in."),
      result("https://directory.test/leafandco", "Leafandco", "Leather goods maker, Pune."),
    ]));
    const found = await companyWebFor({ searchFn: f.searchFn })("u1", LEAF);
    expect(found.map((x) => x.url)).toEqual(["https://craftweekly.test/leaf-and-co", "https://directory.test/leafandco"]);
    expect(found[0]!.title).toBe("Leaf & Co on Craft Weekly");
    expect(found[0]!.snippet.length).toBeLessThanOrEqual(320);
    // Never more than a few.
    const many = fake(() => Array.from({ length: 30 }, (_, i) => result(`https://d${i}.test/leafandco`, "x", "leafandco.in is listed here.")));
    expect(await companyWebFor({ searchFn: many.searchFn })("u1", LEAF)).toHaveLength(FINDS_MAX);
  });

  it("a result is about it when it names its domain, the domain's own word, or every telling word of its name", () => {
    expect(aboutThis("A leaf fell on the company car", LEAF)).toBe(false);
    expect(aboutThis("Leaf studio opens in Pune", LEAF)).toBe(false);
    // The domain's own word, however it is spaced ("Leaf and Co" is leafandco).
    expect(aboutThis("Leaf and Co, a studio", LEAF)).toBe(true);
    expect(aboutThis("Read about leafandco.in", LEAF)).toBe(true);
    expect(aboutThis("https://directory.test/leafandco", LEAF)).toBe(true);
    const two = { name: "Kaveri Weavers", domain: "kw.in" };
    expect(aboutThis("Kaveri Weavers make saris in Mysuru.", two)).toBe(true);
    expect(aboutThis("Weavers of the Kaveri delta", two)).toBe(true);
    expect(aboutThis("Kaveri river facts", two)).toBe(false);
    // A domain's short first label says nothing by itself.
    expect(aboutThis("kw is a unit of power", two)).toBe(false);
  });

  it("counts each general web search against the person's day, and a search that fails is no results", async () => {
    const f = fake(() => []);
    await companyWebFor({ searchFn: f.searchFn })("u-day", LEAF);
    // Asked only when the engine reaches the general web: the engine calls it, and it answers for this person.
    expect(typeof f.asked[0]!.opts.allowDiscovery).toBe("function");
    expect(f.asked[0]!.opts.allowDiscovery!()).toBe(true);
    const broken = fake(() => new Error("down"));
    expect(await companyWebFor({ searchFn: broken.searchFn })("u1", LEAF)).toEqual([]);
    // One search down, the other still counts.
    const half = fake((q) => (q.includes("company") ? new Error("down") : [result("https://directory.test/leafandco", "Leafandco", "Leather goods maker.")]));
    expect(await companyWebFor({ searchFn: half.searchFn })("u1", LEAF)).toHaveLength(1);
  });
});
