/**
 * MAKING A BOT CAN AFFORD ITS OWN DESIGN CALL. The gateway refuses a call whose WORST case (all of the prompt, and every
 * token it may write) would pass the call's cap (code/brain/gateway.ts guard), and it does so before anything is sent. The
 * maker's caps were below that worst case on every tier, so every "Make it" was refused for budget without a model ever being
 * asked, and the screen said "Couldn't make that just now. Try saying it another way." whatever was typed.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; });

const { MAKE_CAP_PAISE, makeTokens, designUser } = await import("../src/bots/blueprint/maker.js");
const { compose } = await import("../src/principles/roles.js");
const { DEFAULT_TIERS } = await import("../src/code/brain/tiers.js");
const { charsOf, worstCasePaise, DEFAULT_USD_INR } = await import("../src/code/brain/money.js");

describe("the maker's budget", () => {
  // A person with a full catalog: the most apps the prompt ever lists, each with a long line, and a few signed-in sites.
  const reach = {
    apps: Array.from({ length: 80 }, (_, i) => ({ id: `app_${i}`, name: `Some App ${i}`, oneLine: "Reads and writes things in a service the person uses every day, at length.", connected: i % 3 === 0 })),
    sites: ["amazon.in", "flipkart.com", "swiggy.com", "zomato.com"],
  };
  const sentence = "a bot that remembers all my stuff and keeps me updated about everything that matters to me every day ".repeat(5).slice(0, 600);

  for (const tier of ["code", "cheap", "strong"] as const) {
    it(`covers the worst case of one design call on the ${tier} tier, with room to repair it`, () => {
      const answers = { when: "every evening", how: "short" };
      const problems = ["there is no app \"x\"; use an id from the list or none", "table notes: its title \"t\" is not one of its fields", "job daily: it watches gmail, which is not one of its connections"];
      const user = designUser(sentence, reach, answers, problems);
      const chars = charsOf(compose("bot_blueprint", [{ role: "user" as const, content: user }]) as never);
      const p = DEFAULT_TIERS[tier];
      const need = worstCasePaise({ chars, maxTokens: makeTokens(tier), usdPerMIn: p.usdPerMIn, usdPerMOut: p.usdPerMOut }, DEFAULT_USD_INR);
      expect(need, `${tier}: ${need} paise in the worst case against a cap of ${MAKE_CAP_PAISE[tier]}`).toBeLessThanOrEqual(MAKE_CAP_PAISE[tier]);
      // Not so loose that it stops meaning anything.
      expect(MAKE_CAP_PAISE[tier]).toBeLessThan(need * 2);
    });
  }
});
