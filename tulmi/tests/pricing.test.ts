import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

process.env.DEV_SKIP_AUTH = "true";
process.env.OPENROUTER_API_KEY = "test-openrouter-key";
process.env.OPENAI_API_KEY = "test-openai-key";
process.env.STT_PROVIDER = "openai";
process.env.NODE_ENV = "test";

// eslint-disable-next-line import/first
import { pricingHtml } from "../src/routes/site/policies/pricing.js";
import { PAYWALL_CONFIG, paywallScreen } from "../src/experience/phone/paywall.js";
import { POLICY } from "../src/experience/policy.js";
import { TERMS_HTML } from "../src/routes/site/policies/terms.js";
import { whatIsLeft } from "../src/you/planMaths.js";

describe("what the paywall says a plan adds", () => {
  const texts = (n: unknown): string[] => !n || typeof n !== "object" ? [] : Array.isArray(n) ? n.flatMap(texts)
    : Object.entries(n).flatMap(([k, v]) => (k === "content" && typeof v === "string" ? [v] : texts(v)));

  it("says how much bigger a paid month is, from the limits the server enforces, before the terms", () => {
    const all = texts(paywallScreen(false, null)).map((t) => t.toLowerCase());
    expect(all).toContain("11× as much as free. billed monthly, cancel anytime");
    expect(all).toContain("150× as much as free. billed monthly, cancel anytime");
  });

  it("promises nothing Free already has, and no queue that isn't there", () => {
    const said = JSON.stringify([PAYWALL_CONFIG.title, PAYWALL_CONFIG.subtitle, PAYWALL_CONFIG.features]);
    expect(said).not.toMatch(/preset|tone|language|speech|unlimited|no limit/i);
  });
});

describe("docs/pricing.md", () => {
  it("shows what the calculator says at today's prices, so a price is chosen on real numbers", () => {
    const doc = readFileSync(new URL("../../docs/pricing.md", import.meta.url), "utf8");
    const cell = (n: number) => (n < 0 ? `**−$${(-n).toFixed(2)}**` : `$${n.toFixed(2)}`);
    const lite = whatIsLeft({ usd: 50, inr: 5000, monthUsd: 35 }, 92.4);
    const elite = whatIsLeft({ usd: 500, inr: 50000, monthUsd: 450 }, 92.4);
    lite.forEach((l, i) => {
      expect(doc).toContain(`| ${[l.way, ...[l.half, l.all, elite[i]!.half, elite[i]!.all].map(cell)].join(" | ")} |`);
    });
  });
});

describe("the pricing page", () => {
  const html = pricingHtml({
    plans: PAYWALL_CONFIG.plans, freeWords: 800, earnMaxWords: 1700,
    terms: POLICY.terms, privacy: POLICY.privacy,
  });

  it("quotes the paywall's own plans, so the site and the app cannot disagree", () => {
    for (const p of PAYWALL_CONFIG.plans.filter((x) => !x.free && x.price)) {
      expect(html).toContain(p.price);
      expect(html).toContain(`<h2>${p.label}</h2>`);
    }
    expect(html).toContain("800 words a month");
  });

  it("says who sells it, how, and what happens about refunds", () => {
    expect(html).toContain("Razorpay");
    expect(html).not.toContain("Paddle");
    expect(html).toContain("XOOTEQ LAB PRIVATE LIMITED");
    expect(html).toMatch(/non-refundable, except where the law requires a refund/);
    expect(html).toContain("https://xooteq.com/refunds");
  });

  it("keeps the words earned by coming back a surprise: no amount, no rule", () => {
    expect(html).not.toMatch(/1,700|consecutive|earned/i);
  });

  it("carries nothing unfilled", () => {
    expect(html).not.toMatch(/undefined|null|NaN|\{\w+\}/);
  });
});

describe("the terms", () => {
  it("show no operator notes or placeholders to the public", () => {
    expect(TERMS_HTML).not.toMatch(/NOTE FOR OPERATOR|\[Add |placeholder/i);
  });
  it("name the company, the web seller and the refund rule", () => {
    expect(TERMS_HTML).toContain("XOOTEQ LAB PRIVATE LIMITED");
    expect(TERMS_HTML).toContain("Razorpay");
    // Earlier web subscriptions were sold by Paddle, and still are theirs.
    expect(TERMS_HTML).toContain("Paddle.com");
    expect(TERMS_HTML).toContain("x0bot.com/pricing");
    expect(TERMS_HTML).toMatch(/non-refundable, except where the law requires a refund/);
  });
});
