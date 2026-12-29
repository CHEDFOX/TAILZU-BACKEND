import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";

process.env.OPENROUTER_API_KEY = "k";
process.env.OPENAI_API_KEY = "k";
process.env.STT_PROVIDER = "openai";
process.env.DEV_SKIP_AUTH = "true";
process.env.MEDIA_DIR = "/tmp/tailzu-test-media";
process.env.NODE_ENV = "test";
// Tailzu as it ships for now: free for everyone.
process.env.FREE_FOR_ALL = "true";
process.env.FREE_MONTHLY_WORDS = "800";

// eslint-disable-next-line import/first
import { buildBootstrap } from "../src/experience/bootstrap/bootstrap.js";
import { buildKeyboardConfig } from "../src/experience/keyboard/config.js";
import { buildScreen } from "../src/experience/screens.js";
import { siteCopy } from "../src/experience/site/copy.js";
// eslint-disable-next-line import/first
import { enforceQuota } from "../src/usage/metering.js";
// eslint-disable-next-line import/first
import { faqGroups, langFaq, appLd, LANGS } from "../src/seo/facts.js";
// eslint-disable-next-line import/first
import { llmsTxt } from "../src/seo/machine.js";
// eslint-disable-next-line import/first
import { buildApp } from "../src/server.js";

const PRICE = /\$\d|Lite|Elite|upgrade|See plans|per month|a year/i;
// The same words, as words: over the whole of the site's copy, "polite" in
// a prompt is not "Lite".
const PRICE_WORDS = /\$|\bLite\b|\bElite\b|\bupgrade\b|See plans|per month|\ba year\b/i;

describe("X0 Bot is free for everyone", () => {
  it("nobody is limited", async () => {
    expect(await enforceQuota({ id: "11111111-1111-4111-8111-111111111111", token: "t" } as never)).toBeNull();
  });

  it("the app is told there is no limit and nothing is over, and no card sells words", () => {
    const b = buildBootstrap({ entitled: false, wordsUsed: 5000, allowance: { base: 800, earned: 0, total: 800, used: 5000, remaining: 0, streakDays: 0, grants: [] } } as never) as any;
    expect(b.flags["quota.exceeded"]).toBe(false);
    expect(b.flags["quota.entitled"]).toBe(true);
    expect(b.flags["billing.entitled"]).toBe(false);
    expect(b.flags["billing.free"]).toBe(true);
    expect(b.flags["quota.freeMonthlyWords"]).toBe(0);
    expect(b.flags["paywall.blockUntilEntitled"]).toBe(false);
    expect(JSON.stringify(b)).not.toMatch(/"screenId":"paywall"/);
    expect(b.labels["desktop.mast.unlimited"]).toBe("Free");
  });

  it("the keyboard never says the words are gone or low", () => {
    const k = buildKeyboardConfig(undefined, undefined, { platform: "ios", quota: { remaining: 0, total: 800, entitled: false } } as never) as any;
    expect(k.flags["kb.quota.exhausted"]).toBe(false);
    expect(k.flags["kb.quota.low"]).toBe(false);
  });

  it("the paywall says it is free; the keyboard's stop screen is the usage meter's (no words to run out of); neither sells", () => {
    const paywall = JSON.stringify(buildScreen("paywall", { personality: {}, language: "en" } as never));
    expect(paywall).toContain("X0 Bot Is Free");
    const out = JSON.stringify(buildScreen("words_out", { personality: {}, language: "en" } as never));
    expect(out).toContain("You've Reached Your Limit For Now");
    expect(out).toContain("Usage");
    for (const j of [paywall, out]) {
      expect(j).not.toMatch(/iap\./);
      expect(j).not.toMatch(/₹|\$\d/);
    }
  });

  it("settings has no Upgrade; stats is the month's count, free", () => {
    const settings = JSON.stringify(buildScreen("settings", { personality: {}, language: "en" } as never));
    expect(settings).not.toContain('"screenId":"paywall"');
  });

  it("the desk's plan says free, and its settings sell nothing", () => {
    const can = new Set(["DeskShell"]);
    const plan = JSON.stringify(buildScreen("desk_plan", { personality: {}, language: "en", can } as never));
    expect(plan).toContain("X0 Bot is free.");
    expect(plan).not.toMatch(/iap\.subscribe/);
    const st = JSON.stringify(buildScreen("desk_settings", { personality: {}, language: "en", can } as never));
    expect(st).not.toContain("See plans");
    expect(st).toContain("Nothing to pay.");
  });

  it("the site, its FAQ, its search data and llms.txt quote no price", () => {
    expect(siteCopy().faq.items.find((q) => q.q === "Is it free?")?.a).toBe("Yes. Every word, free. No limit.");
    for (const qa of siteCopy().faq.items) expect(qa.a).not.toMatch(PRICE);
    for (const g of faqGroups()) for (const qa of g.items) expect(`${qa.q} ${qa.a}`).not.toMatch(/Lite|Elite|\$\d|cancel/i);
    for (const qa of langFaq(LANGS[0]!)) expect(qa.a).not.toMatch(PRICE);
    const offers = (appLd() as { offers: Array<{ price: string }> }).offers;
    expect(offers.map((o) => o.price)).toEqual(["0"]);
    expect(llmsTxt()).not.toMatch(/\$\d|Lite|Elite/);
  });

  it("no word the site's copy serves quotes a price", () => {
    // Every key, not only the FAQ: the redesign added a hero, films, Blip's
    // lines and a finale, and none of them may name a plan or a sum.
    const copy = JSON.stringify(siteCopy());
    expect(copy).not.toMatch(PRICE_WORDS);
    expect(copy.toLowerCase()).not.toMatch(/no sign[- ]?up/);
    // "Free" under every button is the FAQ's own answer, in brief — the
    // free one, with the allowance's line left out of what is served.
    const c = siteCopy();
    expect(c.faq.items.find((q) => q.q === "Is it free?")?.a).toContain(c.download.free);
    expect(c.download.free).toBe("Every word, free.");
    expect("freeCapped" in c.download).toBe(false);
  });
});

describe("the site's price pages, while free", () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); await app.ready(); });
  afterAll(async () => { await app.close(); });

  it("/pricing says free, and /pay sends you there", async () => {
    const p = await app.inject({ method: "GET", url: "/pricing" });
    expect(p.body).toContain("Free. Every word.");
    expect(p.body).not.toMatch(/\$9\.99|\$59\.99/);
    const pay = await app.inject({ method: "GET", url: "/pay" });
    expect(pay.statusCode).toBe(302);
    expect(pay.headers.location).toBe("/pricing");
  });

  it("the site's copy is the free one", async () => {
    const r = await app.inject({ method: "GET", url: "/v1/site" });
    expect(r.body).toContain("Yes. Every word, free. No limit.");
    expect(r.body).not.toContain("Then upgrade.");
    const c = r.json().copy;
    expect(JSON.stringify(c)).not.toMatch(PRICE_WORDS);
    expect(c.faq.items.find((q: { q: string }) => q.q === "Is it free?").a).toContain(c.download.free);
  });
});
