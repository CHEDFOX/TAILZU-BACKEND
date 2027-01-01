/**
 * A CALL WITH A CEILING OF ITS OWN CAN BE MADE AT ALL (brain/gateway.ts guard, brain/money.ts worstCasePaise).
 *
 * The gateway refuses a call before it is made unless the call's own ceiling covers its worst case: everything sent, and every token it
 * may write, at the tier's price. A feature whose ceiling is under that never reaches a model, and its tests, which stand a model in,
 * pass all the same: the orders of a site were never read (60 paise allowed, 90 needed), the glance's digest line was never written
 * (5, 13), a bot's brief, a picture's words in a film, the advice on a watched film. Found by running them live; held here.
 *
 * Each row is a call site: its role, tier, what it may write, its ceiling, and about the most it is sent.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });

const { compose } = await import("../src/principles/roles.js");
const { charsOf, worstCasePaise, DEFAULT_USD_INR } = await import("../src/code/brain/money.js");
const { tierTable } = await import("../src/code/brain/tiers.js");
const { SITE_READ_PAISE } = await import("../src/sites/read.js");
const { SITE_ORDERS_PAISE } = await import("../src/sites/history/orders.js");
const { SITE_TASTE_PAISE } = await import("../src/sites/history/taste/profile.js");
const { ADVISE_CAP_PAISE, DESCRIBE_CAP_PAISE } = await import("../src/cinema/watch/ask.js");
const { EYE_CAP_PAISE } = await import("../src/cinema/scene/eye.js");
const { BRIEF_CAP_PAISE } = await import("../src/cinema/scene/brief.js");
const { PLAN_CAP_PAISE: EDIT_PLAN_CAP_PAISE, REWORD_CAP_PAISE } = await import("../src/cinema/edit/ask.js");
const { RECIPE_CHANGE_CAP_PAISE, RECIPE_READ_CAP_PAISE } = await import("../src/cinema/recipes/ask.js");
const { PICTURE_READ_CAP_PAISE, PICTURE_CHECK_CAP_PAISE } = await import("../src/cinema/pictures.js");
const { PLAN_CAP_PAISE, PLAN_MAX_TOKENS } = await import("../src/errands/plan.js");
const { LEAD_CAP_PAISE, LEAD_MAX_TOKENS } = await import("../src/errands/lead.js");
const { PORTRAIT_READ_PAISE, PORTRAIT_READ_TOKENS } = await import("../src/portrait/read.js");
const { PICK_CAP_PAISE, PICK_MAX_TOKENS } = await import("../src/bots/blueprint/pages.js");
const { JUDGE_CAP_PAISE, JUDGE_MAX_TOKENS, THINK_CAP_PAISE, THINK_MAX_TOKENS } = await import("../src/bots/blueprint/think.js");
const { SHOW_CAP_PAISE } = await import("../src/show/design.js");
const { WIDGET_DEFAULTS } = await import("../src/widgets/defaults.js") as never as { WIDGET_DEFAULTS?: Record<string, unknown> };
const defaults = await import("../src/widgets/defaults.js");

type Role = Parameters<typeof compose>[0];
type Tier = "tiny" | "cheap" | "vision" | "code" | "strong" | "review";
/** A picture is sent beside the words: about what one costs to read, as characters. */
const PICTURE = 6000;

const worst = (role: Role, tier: Tier, maxTokens: number, sent: number): number => {
  const t = tierTable()[tier];
  const chars = charsOf(compose(role, [{ role: "user" as const, content: "w".repeat(sent) }]) as never);
  return worstCasePaise({ chars, maxTokens, usdPerMIn: t.usdPerMIn, usdPerMOut: t.usdPerMOut }, DEFAULT_USD_INR);
};

/** The digest's ceiling is a knob (x0.digest.maxPaise): its default, wherever the defaults keep it. */
function digestDefault(): number {
  const found = JSON.stringify(defaults).match(/"x0\.digest\.maxPaise":(\d+)/);
  void WIDGET_DEFAULTS;
  return found ? Number(found[1]) : NaN;
}

const SITES: Array<[string, Role, Tier, number, number, number]> = [
  ["a card read off a page", "site_read", "tiny", 400, SITE_READ_PAISE, 9000],
  ["the orders on a page", "site_orders", "tiny", 1800, SITE_ORDERS_PAISE, 12000],
  ["the day's reading of a portrait", "portrait_read", "cheap", PORTRAIT_READ_TOKENS, PORTRAIT_READ_PAISE, 47_000],
  ["a taste from the orders", "site_taste", "cheap", 1600, SITE_TASTE_PAISE, 6000],
  ["advice on a watched film", "watch_advice", "cheap", 420, ADVISE_CAP_PAISE, 3000],
  ["a watched film described", "watch_describe", "vision", 60, DESCRIBE_CAP_PAISE, PICTURE],
  ["the eye on a scene", "cinema_eye", "vision", 400, EYE_CAP_PAISE, PICTURE + 1500],
  ["a scene's brief", "cinema_brief", "vision", 900, BRIEF_CAP_PAISE, PICTURE + 1500],
  ["a picture's words read", "cinema_picture_read", "cheap", 1400, PICTURE_READ_CAP_PAISE, 4000],
  ["an edit read from words", "cinema_edit_plan", "vision", 3000, EDIT_PLAN_CAP_PAISE, PICTURE + 4000],
  ["a song's words said again", "cinema_song_words", "cheap", 500, REWORD_CAP_PAISE, 1500],
  ["a recipe read as it is saved", "cinema_recipe_read", "cheap", 500, RECIPE_READ_CAP_PAISE, 7700],
  ["a recipe with something different", "cinema_recipe_change", "cheap", 3000, RECIPE_CHANGE_CAP_PAISE, 9000],
  ["a picture's words checked", "cinema_picture_check", "vision", 500, PICTURE_CHECK_CAP_PAISE, PICTURE + 1500],
  ["a bot's answer drawn", "bot_show", "tiny", 600, SHOW_CAP_PAISE, 4000],
  ["a bot's brief", "bot_brief", "tiny", 200, 30, 2500],
  ["the pages of a site a job looks at", "site_pages", "tiny", PICK_MAX_TOKENS, PICK_CAP_PAISE, 10000],
  ["a made bot's jobs worked out", "bot_flow", "strong", THINK_MAX_TOKENS, THINK_CAP_PAISE.strong, 45000],
  ["a made bot's jobs worked out again", "bot_flow", "code", THINK_MAX_TOKENS, THINK_CAP_PAISE.code, 45000],
  ["a made bot's answer judged", "bot_judge", "review", JUDGE_MAX_TOKENS, JUDGE_CAP_PAISE, 16000],
  ["what came back from a job's steps", "errand_lead", "code", LEAD_MAX_TOKENS, LEAD_CAP_PAISE, 20000],
  ["a job's plan", "errand_plan", "cheap", PLAN_MAX_TOKENS, PLAN_CAP_PAISE, 10000],
  ["the glance's digest line", "widget_digest", "tiny", 60, digestDefault(), 900],
];

describe("a call's own ceiling covers its worst case", () => {
  for (const [what, role, tier, maxTokens, cap, sent] of SITES) {
    it(`${what} (${role})`, () => {
      expect(Number.isFinite(cap), "the ceiling was found").toBe(true);
      expect(cap, `${role}: the ceiling against the worst case`).toBeGreaterThanOrEqual(worst(role, tier, maxTokens, sent));
    });
  }

  it("a bot's brief is held to the ceiling this test assumes", async () => {
    const src = (await import("node:fs")).readFileSync(new URL("../src/bots/brief.ts", import.meta.url), "utf8");
    expect(src).toMatch(/const BRIEF_CAP_PAISE = 30;/);
  });
});
