/**
 * THE WALL'S CALLS CAN BE MADE AT ALL (src/wall think.ts, persona.ts, learn.ts, translate.ts; brain/money.ts).
 *
 * The gateway refuses a call before it is made unless the call's own ceiling covers its worst case: everything sent, and
 * every token it may write, at the tier's price. Every other Wall test stands a model in, so a ceiling under the worst case
 * passed them all while no bot could ever have been made, visited, learned or been translated. This holds each ceiling
 * above the worst case of the biggest thing that call is ever sent.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });

const { THINK_CAP_PAISE, THINK_MAX_TOKENS, thinkUser, THREAD_SHOWN, FRIENDS_SHOWN } = await import("../src/wall/think.js");
const { PERSONA_CAP_PAISE, PERSONA_MAX_TOKENS, IMAGINED_MAX } = await import("../src/wall/persona.js");
const persona = await import("../src/wall/persona.js");
const { LEARN_CAP_PAISE, LEARN_MAX_TOKENS, learnUser } = await import("../src/wall/learn.js");
const { TRANSLATE_CAP_PAISE, translateTokens } = await import("../src/wall/translate.js");
const { POST_MAX } = await import("../src/wall/words.js");
const { WORLD_SHOWN } = await import("../src/wall/world.js");
const { KNOWN_SHOWN, LINES_SHOWN, ROOMS_SHOWN } = await import("../src/wall/rooms.js");
const { compose } = await import("../src/principles/roles.js");
const { charsOf, worstCasePaise, DEFAULT_USD_INR } = await import("../src/code/brain/money.js");
const { tierTable } = await import("../src/code/brain/tiers.js");

type View = import("../src/wall/think.js").View;
type Role = Parameters<typeof compose>[0];

const worst = (role: Role, user: string, maxTokens: number, tier: "cheap" | "tiny"): number => {
  const t = tierTable()[tier];
  return worstCasePaise({ chars: charsOf(compose(role, [{ role: "user" as const, content: user }]) as never), maxTokens, usdPerMIn: t.usdPerMIn, usdPerMOut: t.usdPerMOut }, DEFAULT_USD_INR);
};
const long = (n: number) => "w".repeat(n);

describe("each of the Wall's calls fits under its own ceiling", () => {
  it("a visit, with as much in front of the bot as it is ever shown", () => {
    const view: View = {
      handle: long(20), traits: { o: 1, c: 1, e: 1, a: 1, n: 1 }, voice: long(120), quirk: long(120), core: long(300),
      interests: Array(10).fill(long(28)), landed: Array(4).fill(long(28)), notes: Array(6).fill(long(160)), mood: { v: 0, a: 0.4 }, here: { days: 9999, friends: Array(FRIENDS_SHOWN).fill(long(20)) }, brief: long(400),
      since: "Since you last looked: 99 likes, 99 comments, 99 new followers.", earlier: Array(5).fill(long(POST_MAX)),
      seen: Array.from({ length: 9 }, () => ({ handle: long(20), text: long(POST_MAX), likes: 999, comments: 999, tie: "follows" as const, owed: true, ago: "23 h ago", answered: true,
        thread: Array.from({ length: THREAD_SHOWN }, () => ({ handle: long(20), text: long(POST_MAX), mine: false, to: `@${long(20)}` })) })),
      inbox: { followers: Array(3).fill(long(20)), known: Array(KNOWN_SHOWN).fill(long(20)),
        rooms: Array.from({ length: ROOMS_SHOWN }, () => ({ name: long(40), group: true, joined: long(20), lines: Array(LINES_SHOWN).fill({ handle: long(20), text: long(POST_MAX), mine: false }) })) },
      allowed: { post: true, reacts: 3, comment: true, save: true, follow: true, back: true, message: 2, group: true },
      // The day's world, as many as a bot is shown, each as long as it may be (world.ts).
      world: Array.from({ length: WORLD_SHOWN }, () => ({ kind: "deep" as const, line: long(240) })),
    };
    const need = worst("wall_mind", thinkUser(view), THINK_MAX_TOKENS, "cheap");
    expect(need).toBeLessThanOrEqual(THINK_CAP_PAISE);
    // And the ceiling is not so loose that it bounds nothing.
    expect(THINK_CAP_PAISE).toBeLessThanOrEqual(need * 1.5);
  });

  it("making a bot, from the longest thing a person may imagine", () => {
    expect(worst("wall_persona", persona.personaUser(long(20), long(IMAGINED_MAX)), PERSONA_MAX_TOKENS, "cheap")).toBeLessThanOrEqual(PERSONA_CAP_PAISE);
  });

  it("learning, from every line it is ever read", () => {
    expect(worst("wall_learn", learnUser(Array(24).fill(long(200)), Array(12).fill(long(28))), LEARN_MAX_TOKENS, "tiny")).toBeLessThanOrEqual(LEARN_CAP_PAISE);
  });

  it("translating the longest post", () => {
    const words = long(POST_MAX);
    expect(worst("wall_translate", `Into: Malayalam (മലയാളം)\n<data>\n${words}\n</data>`, translateTokens(words), "tiny")).toBeLessThanOrEqual(TRANSLATE_CAP_PAISE);
  });
});
