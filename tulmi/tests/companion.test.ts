/**
 * A COMPANION, NOT A LIST OF FEATURES, IN EVERY CHAT (src/principles/self.ts; docs/talk-door.md section 6q).
 *
 *   - one line says who it is to the person and that nothing it says is a stock line, and every voice that talks is told it:
 *     the desktop's Ask and its conversation, the live voice and the video call, Xobe's mind, the manner of every answer in Talk
 *   - "who are you" and "what can you do" no longer hand Ask the app's guide to read out; the guide says it is the manual
 *   - the live voice's hello is its own each time: no line is given it to say
 *   - the words on the screen say the same, and the first starter is one that is only talk
 *   - a bot the person made, and the bot whose words are theirs to send, are not told it
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { COMPANION, COMPANION_SHORT } = await import("../src/principles/self.js");
const { ASK_PERSONALITY } = await import("../src/agent/prompt.js");
const { aboutX0, X0_GUIDE, X0_NOTE } = await import("../src/agent/x0Guide.js");
const { talkUser } = await import("../src/talk/prompt.js");
const { talkInstructions, helloDirective, XOBE_CHARACTER } = await import("../src/botsBots/talkLiveWords.js");
const { TALK_MANNER, talksAsXobe } = await import("../src/bots/mind.js");
const { builtinBot } = await import("../src/bots/builtin.js");
const { ROLES } = await import("../src/principles/roles.js");
const { HELLO_LINE, TALK_BODY } = await import("../src/experience/bots/screens/bots/talkWelcome.js");
const { runBot } = await import("../src/bots/run.js");
const { MemoryBotStore } = await import("../src/bots/store.js");
const { ALICE, brain } = await import("./bots-rig.js");

describe("who it is to them", () => {
  it("a companion to talk to about anything who gets things done on a word; never a list of what the app can do; no stock lines", () => {
    expect(COMPANION).toMatch(/^Who you are to them: a companion\./);
    expect(COMPANION).toMatch(/talk to about anything at all/);
    expect(COMPANION).toMatch(/gets things done for them the moment they say so/);
    expect(COMPANION).toMatch(/never a list of features, bots, apps or skills/);
    expect(COMPANION).toMatch(/never what you can code, make, generate or see on a screen/);
    expect(COMPANION).toMatch(/Nothing you say is a stock line/);
    expect(COMPANION_SHORT).toMatch(/their companion/);
  });

  it("the desktop's Ask is told it in every message that can speak, and in its conversation's own message", () => {
    expect(ASK_PERSONALITY).toContain(COMPANION);
    const u = talkUser({ words: "who are you?", now: Date.UTC(2026, 11, 22, 14, 10), tz: 330 });
    expect(u.indexOf(COMPANION)).toBeGreaterThan(u.indexOf("Today: "));
    expect(u.indexOf(COMPANION)).toBeLessThan(u.indexOf("<said>"));
  });

  it("the live voice is told it as Xobe; a person's own bot on a call keeps its own tone", () => {
    expect(XOBE_CHARACTER).toContain(COMPANION);
    const person = { name: "Aanya", language: "en", localTime: "" };
    expect(talkInstructions({ name: "Xobe", isXobe: true, person, recent: [] })).toContain(COMPANION);
    expect(talkInstructions({ name: "Gym buddy", isXobe: false, person, recent: [] })).not.toContain("a companion");
  });

  it("Xobe's mind, and the manner every answer in Talk is said in, say it in their own few words", () => {
    expect(ROLES.talk_mind.contract).toMatch(/their companion, to talk to about anything and to get things done on a word/);
    expect(ROLES.talk_mind.contract).toMatch(/never a list of features or bots/);
    expect(TALK_MANNER).toContain(COMPANION_SHORT);
    expect(TALK_MANNER).toMatch(/never a stock line/);
  });

  it("a built-in bot is told the manner whole, in Talk and in its own chat; a made bot and Keylessbord are not", async () => {
    const ask = async (slug: string, asXobe: boolean) => {
      const model = brain(() => "ok");
      const bot = builtinBot(slug)!;
      await runBot({ store: new MemoryBotStore(), ports: {}, call: model.call }, { bot, userId: ALICE, message: "who are you?", surface: "chat", capPaise: bot.budgets.perRequestPaise, ...(asXobe ? { asXobe: true } : {}) });
      return model.of("bot.run")[0]!.user;
    };
    const told = await ask("plan", true);
    expect(told).toContain(`Here: ${TALK_MANNER}`);
    expect(told).toMatch(/never a list of features or bots\nSkills:/);
    expect(await ask("plan", false)).not.toContain("Here: ");
    expect(await ask("keybot", true)).not.toContain("Here: ");
    expect(talksAsXobe({ ownerId: ALICE, slug: "gym-buddy" })).toBe(false);
    // Talk's own bot says it in its purpose and its rules too
    const talk = builtinBot("talk")!;
    expect(talk.purpose).toMatch(/^Talk to it about anything/);
    expect(talk.principles.join(" ")).toMatch(/their companion.*Never a list of features/);
    for (const r of talk.principles) expect(r.length, r).toBeLessThanOrEqual(120);
  });
});

describe("the guide is the manual, not who Ask is", () => {
  it("'who are you' and 'what can you do' do not bring it; the app's name, its parts and how to use it still do", () => {
    for (const said of ["who are you", "what can you do", "so what can you do for me?"]) expect(aboutX0({ app: "Chrome" }, said), said).toBe(false);
    for (const said of ["how do I use you", "why is dictation not working", "where are your settings", "what is nudj"]) expect(aboutX0({ app: "Chrome" }, said), said).toBe(true);
    expect(aboutX0({ app: "X0 Bot" }, "who are you")).toBe(true);
    expect(X0_NOTE).toMatch(/It is the manual, not who you are: never recite it to say what you can do\./);
  });

  it("opens with the companion, then the bots that do the work behind it", () => {
    const first = X0_GUIDE.split("\n")[1]!;
    expect(first).toMatch(/^X0 Bot is a companion on your phone and computer: talk to it about anything/);
    expect(first.indexOf("companion")).toBeLessThan(first.indexOf("Xode"));
  });
});

describe("nothing is a set line", () => {
  it("the live voice greets in its own words: no line is given it to say", () => {
    const d = helloDirective();
    expect(d).toMatch(/Greet them in a few words of your own/);
    expect(d).toMatch(/never a set line, never the same one twice/);
    expect(d).not.toMatch(/I'm listening/);
  });

  it("the words on the screen say who it is, not what it is made of", () => {
    expect(HELLO_LINE).toBe("Talk to me about anything. Need something done? Just say it.");
    expect(TALK_BODY).toBe("Talk about anything, or hand me something to do. Just say it.");
    for (const s of [HELLO_LINE, TALK_BODY]) expect(s).not.toMatch(/\bbots?\b/i);
  });
});
