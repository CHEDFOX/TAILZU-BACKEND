/** The owner's two rules for every page of the site (routes/site/capitals.ts, policies/shell.ts), and the other spellings of its name. */
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "test-openrouter-key";
process.env.OPENAI_API_KEY = "test-openai-key";
process.env.STT_PROVIDER = "openai";
process.env.NODE_ENV = "test";

import { describe, expect, it } from "vitest";
import { asWritten } from "../src/routes/site/capitals.js";
import { siteShell } from "../src/routes/site/policies/shell.js";
import { NAME_SPELLINGS, appLd, faqGroups } from "../src/seo/facts.js";
import { llmsTxt } from "../src/seo/machine.js";

describe("the names that keep letters of their own", () => {
  it("are marked, so the style leaves them alone", () => {
    for (const w of ["iPhone", "macOS", "iMessage", "x0bot.com", "x0bot.com/pricing", "support@x0bot.com"])
      expect(asWritten(`<p>see ${w}, now</p>`)).toBe(`<p>see <span class="nc">${w}</span>, now</p>`);
    expect(asWritten("<p>on iPhone.</p>")).toBe('<p>on <span class="nc">iPhone</span>.</p>');
  });
  it("and everything else is left as it was written", () => {
    for (const s of ["<p>You say it. X0 does it, e.g. a trip.</p>", "<code>npm i x0bot.com</code>", '<span class="nc">iPhone</span>', '<p lang="hi">iPhone par</p>', '<a href="https://x0bot.com/faq">FAQ</a>', "<script>var iPhone = 1 < 2;</script>", "<p>R&amp;D</p>"])
      expect(asWritten(s)).toBe(s);
  });
  it("a time is written with capitals", () => expect(asWritten("<p>at 5 pm or 10:30 am</p>")).toBe("<p>at 5 PM or 10:30 AM</p>"));
});

describe("every page", () => {
  const html = siteShell({ title: "A page for you", main: "<h1>Say it once.</h1>" });
  it("draws each word with a capital, and keeps the words in ordinary case for whoever reads them by machine", () => {
    expect(html).toContain("body, button { text-transform: capitalize; }");
    expect(html).toContain("<h1>Say it once.</h1>");
    expect(html).toContain("<title>A Page For You — X0 Bot</title>");
  });
  it("lets nothing be selected but what someone types", () => {
    expect(html).toMatch(/html \{[^}]*user-select: none/);
    expect(html).toMatch(/input, textarea, select \{[^}]*user-select: text/);
  });
});

describe("the name, spelled another way", () => {
  it("is told to search engines, to AI tools and to people, and never claims somebody else's", () => {
    expect((appLd() as { alternateName: string[] }).alternateName).toEqual(NAME_SPELLINGS);
    const said = faqGroups().flatMap((g) => g.items).find((x) => /Xobot/.test(x.q));
    for (const n of ["Xobot", "XO Bot", "X0Bot"]) { expect(NAME_SPELLINGS).toContain(n); expect(llmsTxt()).toContain(n); expect(said?.a).toContain(n); }
    for (const n of NAME_SPELLINGS) expect(n).not.toMatch(/^(exo ?bot|x ?bot|xo)$/i);
  });
});
